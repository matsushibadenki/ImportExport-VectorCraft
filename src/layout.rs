use craft_geom::{Affine, Rect, shapes};
use serde::Deserialize;
use std::sync::Arc;
use vectorcraft_doc::{Document, LayerColor, Node, NodeKind, TextKind};

mod illustrator_layers;

#[derive(Deserialize, Default)]
pub struct Layout {
    pub boards: Vec<crate::Board>,
    #[serde(default)]
    pub(crate) discard_illustrator_snapshot: bool,
    #[serde(default)]
    pub visible_only: bool,
    #[serde(default)]
    pub frames: Vec<Frame>,
    #[serde(default)]
    pub(crate) appearances: Vec<crate::artwork_style::ArtworkStyle>,
    #[serde(default)]
    pub layers: Vec<Layer>,
}
#[derive(Deserialize)]
pub struct Frame {
    text: String,
    name: String,
    rect: Option<[f64; 4]>,
    vertical: bool,
    leading: Option<f64>,
    typography: Option<crate::typography::Typography>,
}
#[derive(Deserialize)]
pub struct Layer {
    name: String,
    locked: bool,
    visible: bool,
    printable: bool,
    opacity: Option<f32>,
    blend: Option<String>,
    key: Option<String>,
    #[serde(skip)]
    marker: Option<String>,
}

fn same_name(ai: &str, svg: &str) -> bool {
    ai == svg || ai.replace('_', "_x5F_").replace(' ', "_") == svg
}
fn flat(text: &str) -> String {
    text.chars().filter(|c| !c.is_whitespace()).collect()
}

impl Layout {
    pub(crate) fn identify_layers<'a>(
        &mut self,
        svg: &'a str,
    ) -> crate::Result<std::borrow::Cow<'a, str>> {
        illustrator_layers::identify(&mut self.layers, svg)
    }

    pub fn apply(&mut self, doc: &mut Document, warnings: &mut Vec<String>) {
        for node in &mut doc.layers {
            self.visit(Arc::make_mut(node));
        }
        if !self.frames.is_empty() {
            warnings.push(format!(
                "{} text frames could not be matched exactly",
                self.frames.len()
            ));
        }
        if !self.layers.is_empty() {
            warnings.push(format!(
                "{} layers could not be matched exactly",
                self.layers.len()
            ));
        }
    }

    pub(crate) fn has_unmatched_hidden_layers(&self) -> bool {
        self.layers.iter().any(|layer| !layer.visible)
    }
    fn visit(&mut self, node: &mut Node) {
        let name = node.name.as_deref().unwrap_or("");
        if matches!(node.kind, NodeKind::Group { .. } | NodeKind::Layer { .. }) {
            if let Some(index) = self.layers.iter().position(|l| match &l.marker {
                Some(marker) => marker == name,
                None => l.key.is_none() && same_name(&l.name, name),
            }) {
                let layer = self.layers.remove(index);
                if let Some(value) = layer.opacity {
                    node.opacity = (value / 100.).clamp(0., 1.);
                }
                if let Some(blend) = layer.blend
                    && let Some(mode) = vectorcraft_color::BlendMode::ALL
                        .into_iter()
                        .find(|m| format!("{m:?}").eq_ignore_ascii_case(&blend))
                {
                    node.blend = mode;
                }
                node.locked = layer.locked;
                node.visible = layer.visible;
                node.name = Some(layer.name);
                if let NodeKind::Group { children, clip } = &mut node.kind {
                    let mut kind = Node::layer(node.id, "", LayerColor::Preset(0)).kind;
                    if let NodeKind::Layer {
                        children: items,
                        clip: clipped,
                        ..
                    } = &mut kind
                    {
                        *items = std::mem::take(children);
                        *clipped = *clip;
                    }
                    node.kind = kind;
                }
                if let NodeKind::Layer { printable, .. } = &mut node.kind {
                    *printable = layer.printable
                }
                if let Some(marker) = layer.marker {
                    let placeholder = format!("{marker}Empty");
                    if let Some(children) = node.children_mut() {
                        children
                            .retain(|child| child.name.as_deref() != Some(placeholder.as_str()));
                    }
                }
            }
        } else if let NodeKind::Text(t) = &mut node.kind {
            let source = flat(&t.plain_text());
            let mut candidates = self
                .frames
                .iter()
                .enumerate()
                .filter(|(_, f)| flat(&f.text) == source);
            let Some((first, _)) = candidates.next() else {
                return;
            };
            let i = if candidates.next().is_none() {
                first
            } else {
                let Some(i) = self.frames.iter().position(|f| {
                    !name.is_empty() && same_name(&f.name, name) && flat(&f.text) == source
                }) else {
                    return;
                };
                i
            };
            apply_frame(t, &mut node.name, self.frames.remove(i));
        }
        if let Some(children) = node.children_mut() {
            self.merge_text_fragments(children);
            for n in children {
                self.visit(Arc::make_mut(n))
            }
        }
    }

    fn merge_text_fragments(&mut self, siblings: &mut Vec<Arc<Node>>) {
        let mut start = 0;
        while start + 1 < siblings.len() {
            let Some(first) = text_fragment(&siblings[start]) else {
                start += 1;
                continue;
            };
            let first_text = flat(&first.plain_text());
            if first_text.is_empty() {
                start += 1;
                continue;
            }
            let mut matches = self.frames.iter().enumerate().filter_map(|(index, frame)| {
                let rect = frame.rect?;
                if !anchor_in(first, rect) || !frame.typography.as_ref()?.complete(&frame.text) {
                    return None;
                }
                let original = flat(&frame.text);
                let mut remaining = original.strip_prefix(&first_text)?;
                if remaining.is_empty() {
                    return None;
                }
                for (end, node) in siblings.iter().enumerate().skip(start + 1) {
                    if node.opacity != siblings[start].opacity
                        || node.blend != siblings[start].blend
                    {
                        return None;
                    }
                    let part = text_fragment(node)?;
                    if !anchor_in(part, rect) {
                        return None;
                    }
                    remaining = remaining.strip_prefix(&flat(&part.plain_text()))?;
                    if remaining.is_empty() {
                        return Some((index, end));
                    }
                }
                None
            });
            if let Some((index, end)) = matches.next()
                && matches.next().is_none()
            {
                // Illustrator emits independent SVG text elements when formatting spans differ.
                let node = Arc::make_mut(&mut siblings[start]);
                if let NodeKind::Text(text) = &mut node.kind {
                    apply_frame(text, &mut node.name, self.frames.remove(index));
                }
                siblings.drain(start + 1..=end);
            }
            start += 1;
        }
    }
}

fn text_fragment(node: &Node) -> Option<&vectorcraft_doc::TextObject> {
    match &node.kind {
        NodeKind::Text(text)
            if node.appearance.effects.is_empty() && node.extras().mask.is_none() =>
        {
            Some(text)
        }
        _ => None,
    }
}

fn anchor_in(text: &vectorcraft_doc::TextObject, rect: [f64; 4]) -> bool {
    let [x, y, width, height] = rect;
    let [_, _, _, _, tx, ty] = text.xf.as_coeffs();
    (x - 0.01..=x + width + 0.01).contains(&tx) && (y - 0.01..=y + height + 0.01).contains(&ty)
}

fn apply_frame(t: &mut vectorcraft_doc::TextObject, name: &mut Option<String>, f: Frame) {
    if !f.name.is_empty() {
        *name = Some(f.name);
    }
    t.vertical = f.vertical;
    if let Some([x, y, w, h]) = f
        .rect
        .filter(|r| r.iter().all(|v| v.is_finite()) && r[2] > 0. && r[3] > 0.)
    {
        t.kind = TextKind::Area {
            frame: shapes::rectangle(Rect::new(x, y, x + w, y + h)),
        };
        t.xf = Affine::IDENTITY;
    } else if f.vertical && matches!(t.kind, TextKind::OnPath { .. }) {
        t.kind = TextKind::Point;
    }
    if let Some(style) = f.typography
        && style.apply(t, &f.text)
    {
        return;
    }
    for r in &mut t.runs {
        if let Some(leading) = f.leading.filter(|n| *n > 0.) {
            r.style.leading = Some(leading);
        }
        r.style.font_family = r
            .style
            .font_family
            .trim_end_matches("_SVGVertStyle")
            .to_owned();
    }
    if t.runs.len() == 1 {
        t.runs[0].text = f.text.replace('\r', "\n");
    }
}

pub(crate) fn omit_hidden_artwork(doc: &mut Document) {
    fn visit(node: &mut Node) {
        if !matches!(node.kind, NodeKind::Layer { .. } | NodeKind::Group { .. }) {
            return;
        }
        let clipped = node.clips();
        if let Some(children) = node.children_mut() {
            let mut first = true;
            children.retain(|child| {
                let required = clipped && (first || child.is_clipping_path());
                first = false;
                child.visible || required
            });
            for child in children {
                visit(Arc::make_mut(child));
            }
        }
    }
    doc.layers.retain(|layer| layer.visible);
    for layer in &mut doc.layers {
        visit(Arc::make_mut(layer));
    }
    if doc.layers.is_empty() {
        let id = doc.alloc_id();
        doc.layers
            .push(Arc::new(Node::layer(id, "Layer 1", LayerColor::Preset(0))));
    }
}

// Give Illustrator's SVG reader stable names for objects that need DOM reconstruction.
// Keep the original SVG art until its replacement has been created successfully.
pub fn mark(doc: &mut Document, outlines: bool) -> serde_json::Value {
    use serde_json::{Value, json};
    fn visit(
        n: &mut Node,
        parent: &str,
        origin: (f64, f64),
        outlines: bool,
        items: &mut Vec<Value>,
    ) {
        let name = n.name.clone().unwrap_or_default();
        let mut layer = String::new();
        match &n.kind {
            NodeKind::Layer {
                printable,
                children,
                ..
            } => {
                layer = format!("vcLayer{}", n.id.0);
                let keep_group =
                    !n.appearance.effects.is_empty() || n.extras().mask.is_some() || n.isolate;
                items.push(json!({
                    "key":layer,"parent":parent,"name":name,"visible":n.visible,"locked":n.locked,
                    "printable":printable,"opacity":n.opacity,"blend":n.blend,
                    "empty":children.is_empty(),"keepGroup":keep_group
                }));
                // Illustrator can discard display:none groups. Deliver hidden layer artwork
                // in the temporary SVG and restore visibility from the layout in the host.
                n.visible = true;
                n.edit_attrs(|attrs| attrs.svg_id = None);
                n.name = Some(layer.clone());
            }
            NodeKind::Text(t) if !outlines && n.visible => {
                if !n.appearance.effects.is_empty()
                    || n.extras().mask.is_some()
                    || !t.ruby.is_empty()
                {
                    // Keep the rendered art when rebuilding text would discard appearance.
                    return;
                }
                let [a, b, c, d, x, y] = t.xf.as_coeffs();
                if (a - 1.).abs() + b.abs() + c.abs() + (d - 1.).abs() > 0.00001 {
                    return;
                }
                let rect = match &t.kind {
                    TextKind::Area { frame } => {
                        let Some(r) = frame.bounds() else { return };
                        if frame.subpaths.len() != 1 || frame.subpaths[0].anchors.len() != 4 {
                            return;
                        }
                        let contour = &frame.subpaths[0];
                        if !contour.closed
                            || contour.anchors.iter().any(|a| {
                                a.p != a.h_in
                                    || a.p != a.h_out
                                    || (a.p.x != r.x0 && a.p.x != r.x1)
                                    || (a.p.y != r.y0 && a.p.y != r.y1)
                            })
                        {
                            return;
                        }
                        Some([
                            r.x0 + x - origin.0,
                            r.y0 + y - origin.1,
                            r.width(),
                            r.height(),
                        ])
                    }
                    TextKind::Point if t.vertical => None,
                    _ => return,
                };
                if t.runs.is_empty()
                    || t.runs.iter().any(|r| {
                        r.inline.is_some()
                            || !matches!(r.style.fill, vectorcraft_color::Paint::Solid { .. })
                            || !matches!(r.style.stroke, vectorcraft_color::Paint::None)
                    })
                {
                    return;
                }
                let key = format!("vcText{}", n.id.0);
                let runs: Vec<_> = t
                    .runs
                    .iter()
                    .map(|r| {
                        let vectorcraft_color::Paint::Solid { color, .. } = &r.style.fill else {
                            unreachable!()
                        };
                        json!({
                            "text":r.text,"font":r.style.font_family,"style":r.style.font_style,
                            "postscript":r.style.font_postscript,
                            "size":r.style.size,"leading":r.style.leading,
                            "rgb":color.to_rgba8(1.),"tracking":r.style.tracking,
                            "baselineShift":r.style.baseline_shift,"rotation":r.style.rotation,
                            "hScale":r.style.h_scale,"vScale":r.style.v_scale,
                            "underline":r.style.underline,"strikethrough":r.style.strikethrough,
                        })
                    })
                    .collect();
                let paragraphs: Vec<_> = t.paragraph_styles().iter().map(|p| json!({
                    "justify":p.justify,"leftIndent":p.left_indent,"rightIndent":p.right_indent,
                    "firstLineIndent":p.first_line_indent,"spaceBefore":p.space_before,
                    "spaceAfter":p.space_after,"hyphenate":p.hyphenate,
                    "kinsoku":p.kinsoku_set.is_none().then_some(p.kinsoku),
                    "kinsokuType":p.kinsoku_type,"burasagari":p.burasagari,"bunriKinshi":p.bunri_kinshi,
                })).collect();
                items.push(
                    json!({"key":key,"name":name,"rect":rect,"anchor":[x-origin.0,y-origin.1],
                    "vertical":t.vertical,"runs":runs,"paragraphs":paragraphs,"area":t.area}),
                );
                n.edit_attrs(|attrs| attrs.svg_id = None);
                n.name = Some(key);
            }
            _ => (),
        }
        if let Some(style) = crate::artwork_style::export(n) {
            let key = format!("vcStyle{}", n.id.0);
            items.push(json!({"key":key,"name":name,"artworkStyle":style}));
            n.edit_attrs(|attrs| attrs.svg_id = None);
            n.name = Some(key);
        }
        if matches!(n.kind, NodeKind::Layer { .. } | NodeKind::Group { .. })
            && let Some(children) = n.children_mut()
        {
            for child in children {
                visit(Arc::make_mut(child), &layer, origin, outlines, items);
            }
        }
    }
    let mut items = Vec::new();
    if let Some(board) = doc.artboards.first() {
        let origin = (board.rect.x0, board.rect.y0);
        for n in &mut doc.layers {
            visit(Arc::make_mut(n), "", origin, outlines, &mut items);
        }
    }
    Value::Array(items)
}
