//! Match Illustrator's SVG groups against the exported layer hierarchy without editing the AI document.
use super::Layer;
use crate::Result;
use roxmltree::Node;
use std::{
    borrow::Cow,
    collections::{HashMap, HashSet},
    ops::Range,
};

struct Edit {
    range: Range<usize>,
    value: String,
}

pub(super) fn identify<'a>(layers: &mut [Layer], source: &'a str) -> Result<Cow<'a, str>> {
    let mut children = HashMap::<String, Vec<usize>>::new();
    for (index, layer) in layers.iter().enumerate() {
        if let Some((parent, _)) = layer.key.as_ref().and_then(|key| key.rsplit_once('/')) {
            children.entry(parent.to_owned()).or_default().push(index);
        }
    }
    let Some(top) = children.get("") else {
        return Ok(Cow::Borrowed(source));
    };
    let xml = roxmltree::Document::parse(source)?;
    let root = xml.root_element();
    let prefix = (0..)
        .map(|i| format!("ievBridge{i}Layer"))
        .find(|p| !source.contains(p))
        .expect("a finite source has finitely many prefixes");
    let mut edits = Vec::new();
    let mut matcher = Matcher {
        source,
        prefix: &prefix,
        children: &children,
        layers,
        edits: &mut edits,
    };
    if let [index] = top.as_slice()
        && matches_name(root, &matcher.layers[*index].name)
        && !source[root.range()].ends_with("/>")
    {
        // Illustrator often puts its sole top-level layer's ID on <svg>.
        // Wrap its artwork so the SVG importer does not promote ordinary groups into layers.
        let marker = matcher.mark(*index);
        let tags_end = root
            .attributes()
            .next_back()
            .map_or(root.range().start, |a| a.range().end);
        let start = tags_end
            + source[tags_end..]
                .find('>')
                .ok_or("Missing SVG start tag")?
            + 1;
        let end = closing_tag(root, source).ok_or("Missing SVG end tag")?;
        let placeholder = if root.children().any(|n| n.is_element()) {
            String::new()
        } else {
            placeholder(&marker)
        };
        matcher.edits.push(Edit {
            range: start..start,
            value: format!("<g id=\"{marker}\">{placeholder}"),
        });
        matcher.edits.push(Edit {
            range: end..end,
            value: "</g>".to_owned(),
        });
        let key = matcher.layers[*index].key.clone().unwrap_or_default();
        matcher.scope(root, &key);
    } else {
        matcher.scope(root, "");
    }
    if edits.is_empty() {
        return Ok(Cow::Borrowed(source));
    }
    edits.sort_by_key(|edit| edit.range.start);
    let mut output = String::with_capacity(source.len());
    let mut cursor = 0;
    for edit in edits {
        output.push_str(&source[cursor..edit.range.start]);
        output.push_str(&edit.value);
        cursor = edit.range.end;
    }
    output.push_str(&source[cursor..]);
    Ok(Cow::Owned(output))
}

struct Matcher<'a, 'b> {
    source: &'a str,
    prefix: &'b str,
    children: &'b HashMap<String, Vec<usize>>,
    layers: &'b mut [Layer],
    edits: &'b mut Vec<Edit>,
}

impl Matcher<'_, '_> {
    fn mark(&mut self, index: usize) -> String {
        let marker = format!("{}{index}", self.prefix);
        self.layers[index].marker = Some(marker.clone());
        marker
    }

    fn scope(&mut self, parent: Node<'_, '_>, key: &str) {
        let Some(expected) = self.children.get(key) else {
            return;
        };
        // Illustrator's layer collection is top-first and its SVG paints bottom-first.
        let groups: Vec<_> = parent
            .children()
            .rev()
            .filter(|node| {
                node.has_tag_name(("http://www.w3.org/2000/svg", "g")) && node.has_attribute("id")
            })
            .collect();
        let mut used = HashSet::new();
        let mut names = HashSet::new();
        for &index in expected {
            let name = self.layers[index].name.clone();
            if !names.insert(name.clone()) {
                continue;
            }
            let layers: Vec<_> = expected
                .iter()
                .copied()
                .filter(|&i| self.layers[i].name == name)
                .collect();
            let candidates: Vec<_> = groups
                .iter()
                .copied()
                .filter(|g| !used.contains(&g.id()) && matches_name(*g, &name))
                .collect();
            let pairs = if layers.len() == candidates.len() {
                layers.into_iter().zip(candidates).collect::<Vec<_>>()
            } else {
                // A normal artwork group can share the name of a layer. If the counts differ,
                // only pair the sets we can distinguish by their explicit visibility.
                let mut pairs = Vec::new();
                for visible in [true, false] {
                    let matching_layers: Vec<_> = layers
                        .iter()
                        .copied()
                        .filter(|&i| self.layers[i].visible == visible)
                        .collect();
                    let matching_groups: Vec<_> = candidates
                        .iter()
                        .copied()
                        .filter(|g| (g.attribute("display") != Some("none")) == visible)
                        .collect();
                    if matching_layers.len() == matching_groups.len() {
                        pairs.extend(matching_layers.into_iter().zip(matching_groups));
                    }
                }
                pairs
            };
            for (index, group) in pairs {
                used.insert(group.id());
                self.annotate(index, group);
                let key = self.layers[index].key.clone().unwrap_or_default();
                self.scope(group, &key);
            }
        }
    }

    fn annotate(&mut self, index: usize, group: Node<'_, '_>) {
        let marker = self.mark(index);
        if let Some(attribute) = group.attribute_node("data-name") {
            self.edits.push(Edit {
                range: attribute.range_value(),
                value: marker.clone(),
            });
        } else if let Some(id) = group.attribute_node("id") {
            let pos = id.range().start;
            self.edits.push(Edit {
                range: pos..pos,
                value: format!("data-name=\"{marker}\" "),
            });
        }
        // An empty SVG group may be discarded by the renderer used during SVG import.
        // Keep its position with a sentinel that is removed from the document model.
        if !group.children().any(|child| child.is_element()) {
            let end = group.range().end;
            if self.source[group.range()].ends_with("/>") {
                self.edits.push(Edit {
                    range: end - 2..end,
                    value: format!(">{}</g>", placeholder(&marker)),
                });
            } else if let Some(pos) = closing_tag(group, self.source) {
                self.edits.push(Edit {
                    range: pos..pos,
                    value: placeholder(&marker),
                });
            }
        }
    }
}

fn matches_name(node: Node<'_, '_>, name: &str) -> bool {
    if node.attribute("data-name") == Some(name) {
        return true;
    }
    let Some(id) = node.attribute("id") else {
        return false;
    };
    let base = id
        .strip_suffix('_')
        .and_then(|stem| stem.rsplit_once('_'))
        .filter(|(_, digits)| digits.len() >= 16 && digits.bytes().all(|c| c.is_ascii_digit()))
        .map_or(id, |(base, _)| base);
    if base == name {
        return true;
    }
    let mut encoded = String::new();
    for c in name.chars() {
        if c == ' ' {
            encoded.push('_');
        } else if c.is_ascii() && !c.is_ascii_alphanumeric() && !matches!(c, '-' | '.') {
            use std::fmt::Write;
            let _ = write!(encoded, "_x{:02X}_", u32::from(c));
        } else {
            encoded.push(c);
        }
    }
    base == encoded || base == name.replace(' ', "_")
}

fn closing_tag(node: Node<'_, '_>, source: &str) -> Option<usize> {
    source[node.range()]
        .rfind("</")
        .map(|i| node.range().start + i)
}

fn placeholder(marker: &str) -> String {
    format!("<path id=\"{marker}Empty\" d=\"M0 0h1v1z\"/>")
}
