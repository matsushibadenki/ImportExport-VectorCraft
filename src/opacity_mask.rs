//! Keep Illustrator's vector mask art free of redundant SVG rendering effects.
use roxmltree::{Document, Node};
use std::{borrow::Cow, collections::HashMap};

const SVG: &str = "http://www.w3.org/2000/svg";
const REGION: [&str; 4] = ["x", "y", "width", "height"];
const IDENTITY: [f64; 20] = [
    1., 0., 0., 0., 0., 0., 1., 0., 0., 0., 0., 0., 1., 0., 0., 0., 0., 0., 1., 0.,
];

fn tag(node: Node<'_, '_>, local: &str) -> bool {
    node.has_tag_name((SVG, local))
}

fn identity_filter(filter: Node<'_, '_>) -> bool {
    if !tag(filter, "filter")
        || filter.attribute("filterUnits") != Some("userSpaceOnUse")
        || filter.attributes().any(|a| {
            a.namespace().is_some()
                || !(matches!(a.name(), "id" | "filterUnits") || REGION.contains(&a.name()))
        })
    {
        return false;
    }
    let mut children = filter.children().filter(Node::is_element);
    let Some(matrix) = children.next() else {
        return false;
    };
    children.next().is_none()
        && tag(matrix, "feColorMatrix")
        && matrix.attribute("type") == Some("matrix")
        && matrix.attributes().len() == 2
        && matrix.attribute("values").is_some_and(|values| {
            values
                .split_ascii_whitespace()
                .map(str::parse::<f64>)
                .eq(IDENTITY.into_iter().map(Ok))
        })
}

pub(crate) fn prepare(source: &str) -> Cow<'_, str> {
    if !source.contains("Adobe_OpacityMaskFilter") {
        return Cow::Borrowed(source);
    }
    let Ok(doc) = Document::parse(source) else {
        return Cow::Borrowed(source);
    };
    let mut filters = HashMap::new();
    for node in doc.descendants() {
        if let Some(id) = node.attribute("id")
            && id.starts_with("Adobe_OpacityMaskFilter")
        {
            filters
                .entry(id)
                .and_modify(|item| *item = None)
                .or_insert(Some(node));
        }
    }
    let mut ranges = Vec::new();
    for node in doc.descendants() {
        let Some(mask) = node.parent().filter(|parent| tag(*parent, "mask")) else {
            continue;
        };
        let Some(attr) = node.attribute_node("filter") else {
            continue;
        };
        let Some(id) = attr
            .value()
            .strip_prefix("url(#")
            .and_then(|id| id.strip_suffix(')'))
        else {
            continue;
        };
        let Some(Some(filter)) = filters.get(id).copied() else {
            continue;
        };
        // The filter's region can clip art. Remove it only when the enclosing mask
        // already clips to the same rectangle in the same user coordinate system.
        if mask.attribute("maskUnits") == Some("userSpaceOnUse")
            && matches!(
                mask.attribute("maskContentUnits"),
                None | Some("userSpaceOnUse")
            )
            && node.attribute("transform").is_none()
            && node.attribute("style").is_none()
            && REGION.iter().all(|key| {
                mask.attribute(*key)
                    .is_some_and(|v| v.parse::<f64>().is_ok() && Some(v) == filter.attribute(*key))
            })
            && identity_filter(filter)
        {
            ranges.push(attr.range());
        }
    }
    if ranges.is_empty() {
        return Cow::Borrowed(source);
    }
    let mut prepared = source.to_owned();
    for range in ranges.into_iter().rev() {
        prepared.replace_range(range, "");
    }
    Cow::Owned(prepared)
}
