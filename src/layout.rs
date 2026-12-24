use craft_geom::{Affine, Rect, shapes};
use serde::Deserialize;
use std::sync::Arc;
use vectorcraft_doc::{Document, LayerColor, Node, NodeKind, TextKind};

#[derive(Deserialize, Default)]
pub struct Layout {
    pub boards: Vec<crate::Board>,
    #[serde(default)]
    pub frames: Vec<Frame>,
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
}
#[derive(Deserialize)]
pub struct Layer {
    name: String,
    locked: bool,
    visible: bool,
    printable: bool,
    opacity: Option<f32>,
    blend: Option<String>,
}

fn same_name(ai: &str, svg: &str) -> bool {
    ai == svg || ai.replace('_', "_x5F_").replace(' ', "_") == svg
}
fn flat(text: &str) -> String {
    text.chars().filter(|c| !c.is_whitespace()).collect()
}

impl Layout {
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
    fn visit(&mut self, node: &mut Node) {
        let name = node.name.as_deref().unwrap_or("");
        if matches!(node.kind, NodeKind::Group { .. } | NodeKind::Layer { .. }) {
            if let Some(index) = self.layers.iter().position(|l| same_name(&l.name, name)) {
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
            let f = self.frames.remove(i);
            if !f.name.is_empty() {
                node.name = Some(f.name);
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
        if let Some(children) = node.children_mut() {
            for n in children {
                self.visit(Arc::make_mut(n))
            }
        }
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
            NodeKind::Layer { printable, .. } => {
                layer = format!("vcLayer{}", n.id.0);
                items.push(json!({"key":layer,"parent":parent,"name":name,"visible":n.visible,"locked":n.locked,"printable":printable,"opacity":n.opacity,"blend":n.blend}));
                n.name = Some(layer.clone());
            }
            NodeKind::Text(t) if !outlines && n.visible => {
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
                            "size":r.style.size,"leading":r.style.leading,
                            "rgb":color.to_rgba8(1.),"tracking":r.style.tracking
                        })
                    })
                    .collect();
                items.push(
                    json!({"key":key,"name":name,"rect":rect,"anchor":[x-origin.0,y-origin.1],
                    "vertical":t.vertical,"runs":runs}),
                );
                n.name = Some(key);
            }
            _ => (),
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
