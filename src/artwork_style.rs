//! Shared object attributes that Illustrator's SVG export expands or omits.
use craft_geom::Rect;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{collections::HashMap, sync::Arc};
use vectorcraft_color::{
    BlendMode, Color, GradientKind, GradientMethod, GradientPaint, GradientSpread, GradientStop,
    Paint,
};
use vectorcraft_doc::{Document, Node, NodeId, NodeKind};

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Group,
    Path,
}

#[derive(Deserialize)]
pub(crate) struct ArtworkStyle {
    name: String,
    kind: Kind,
    bounds: [f64; 4],
    blend: String,
    clip: bool,
    fill: Option<Colors>,
    stroke: Option<Colors>,
}

#[derive(Deserialize)]
struct Colors {
    stops: Vec<Stop>,
}

#[derive(Deserialize)]
struct Stop {
    offset: f32,
    midpoint: f32,
    opacity: f32,
    rgb: [f32; 3],
}

impl ArtworkStyle {
    fn candidate(&self, node: &Node, bounds: Rect) -> bool {
        let correct_kind = match self.kind {
            Kind::Group => matches!(node.kind, NodeKind::Group { .. }),
            Kind::Path => matches!(node.kind, NodeKind::Path { .. } | NodeKind::Compound { .. }),
        };
        let same_name = self.name.is_empty()
            || node.name.as_deref().is_some_and(|name| {
                name == self.name || name == self.name.replace('_', "_x5F_").replace(' ', "_")
            });
        correct_kind
            && same_name
            && [bounds.x0, bounds.y0, bounds.x1, bounds.y1]
                .into_iter()
                .zip(self.bounds)
                .all(|(a, b)| (a - b).abs() < 0.035)
    }

    fn apply(&self, node: &mut Node) -> bool {
        if !self.name.is_empty() {
            node.name = Some(self.name.clone());
        }
        let mut complete = true;
        if let Some(blend) = BlendMode::ALL
            .into_iter()
            .find(|mode| format!("{mode:?}").eq_ignore_ascii_case(&self.blend))
        {
            node.blend = blend;
        } else {
            complete = false;
        }
        if let Some(fill) = &self.fill {
            complete &= node
                .appearance
                .fill_mut()
                .is_some_and(|layer| fill.replace_stops(&mut layer.paint));
        }
        if let Some(stroke) = &self.stroke {
            complete &= node
                .appearance
                .stroke_mut()
                .is_some_and(|layer| stroke.replace_stops(&mut layer.paint));
        }
        if self.clip && !node.clips() {
            complete &= consolidate_clip(node);
        }
        complete
    }
}

fn consolidate_clip(node: &mut Node) -> bool {
    let NodeKind::Group { children, .. } = &mut node.kind else {
        return false;
    };
    let [wrapper] = children.as_slice() else {
        return false;
    };
    if !wrapper.clips()
        || !wrapper.visible
        || wrapper.opacity != 1.
        || wrapper.blend != BlendMode::Normal
        || wrapper.isolate
        || !wrapper.appearance.items.is_empty()
        || !wrapper.appearance.effects.is_empty()
        || wrapper.extras().mask.is_some()
    {
        return false;
    }
    let mut contents = wrapper.children().cloned().unwrap_or_default();
    // Illustrator can put the clipped object's name on the SVG clip wrapper.
    if let [_, art] = contents.as_mut_slice()
        && art.name.is_none()
    {
        Arc::make_mut(art).name.clone_from(&wrapper.name);
    }
    *children = contents;
    node.set_clips(true);
    true
}

impl Colors {
    fn replace_stops(&self, paint: &mut Paint) -> bool {
        let Paint::Gradient(gradient) = paint else {
            return false;
        };
        if !matches!(
            gradient.gradient.kind,
            GradientKind::Linear | GradientKind::Radial
        ) || !(2..=128).contains(&self.stops.len())
        {
            return false;
        }
        let mut stops = Vec::with_capacity(self.stops.len());
        for source in &self.stops {
            if !(0. ..=100.).contains(&source.offset)
                || !(0. ..=100.).contains(&source.opacity)
                || !(13. ..=87.).contains(&source.midpoint)
            {
                return false;
            }
            let offset = source.offset / 100.;
            let [r, g, b] = source.rgb.map(|component| component.clamp(0., 255.) / 255.);
            // Prefer the corresponding SVG stop's display color if the source document profile
            // caused Illustrator to convert its RGB values during export.
            let color = gradient
                .gradient
                .stops
                .iter()
                .filter(|stop| {
                    (stop.offset - offset).abs() < 0.000005
                        && (stop.opacity - source.opacity / 100.).abs() < 0.000005
                })
                .min_by_key(|stop| {
                    let rgb = stop.color.to_rgba8(1.);
                    rgb.iter()
                        .zip(source.rgb)
                        .map(|(&a, b)| (f32::from(a) - b).abs().round() as u32)
                        .sum::<u32>()
                })
                .map_or(Color::rgb(r, g, b), |stop| stop.color);
            let mut stop = GradientStop::new(offset, color);
            stop.opacity = source.opacity / 100.;
            stop.midpoint = source.midpoint / 100.;
            stops.push(stop);
        }
        stops.sort_by(|a, b| a.offset.total_cmp(&b.offset));
        gradient.gradient.stops = stops;
        true
    }
}

pub(crate) fn import(doc: &mut Document, records: &[ArtworkStyle], warnings: &mut Vec<String>) {
    if records.is_empty() {
        return;
    }
    let mut locations = HashMap::<(i64, i64), Vec<usize>>::new();
    for (index, style) in records.iter().enumerate() {
        locations
            .entry((
                style.bounds[0].floor() as i64,
                style.bounds[1].floor() as i64,
            ))
            .or_default()
            .push(index);
    }
    let mut matches = vec![None; records.len()];
    let mut ambiguous = vec![false; records.len()];
    doc.walk(|node| {
        if !matches!(
            node.kind,
            NodeKind::Path { .. } | NodeKind::Compound { .. } | NodeKind::Group { .. }
        ) {
            return;
        }
        let Some(bounds) = node.geometric_bounds() else {
            return;
        };
        let x = bounds.x0.floor() as i64;
        let y = bounds.y0.floor() as i64;
        for dx in -1..=1 {
            for dy in -1..=1 {
                if let Some(indices) = locations.get(&(x.saturating_add(dx), y.saturating_add(dy)))
                {
                    for &index in indices {
                        if records[index].candidate(node, bounds) {
                            ambiguous[index] |= matches[index].replace(node.id).is_some();
                        }
                    }
                }
            }
        }
    });
    let mut candidates = HashMap::<NodeId, Option<usize>>::new();
    for (index, id) in matches.into_iter().enumerate() {
        if let Some(id) = id
            && !ambiguous[index]
        {
            candidates
                .entry(id)
                .and_modify(|seen| *seen = None)
                .or_insert(Some(index));
        }
    }
    let mut restored = 0;
    fn apply(
        node: &mut Node,
        candidates: &HashMap<NodeId, Option<usize>>,
        records: &[ArtworkStyle],
        restored: &mut usize,
    ) {
        if let Some(Some(index)) = candidates.get(&node.id) {
            *restored += usize::from(records[*index].apply(node));
        }
        if let Some(children) = node.children_mut() {
            for child in children {
                apply(Arc::make_mut(child), candidates, records, restored);
            }
        }
    }
    for layer in &mut doc.layers {
        apply(Arc::make_mut(layer), &candidates, records, &mut restored);
    }
    if restored < records.len() {
        warnings.push(format!(
            "Kept SVG fallback for {} object appearance records",
            records.len() - restored
        ));
    }
}

fn export_gradient(gradient: &GradientPaint) -> Option<Value> {
    let g = &gradient.gradient;
    if !matches!(g.kind, GradientKind::Linear | GradientKind::Radial)
        || g.method != GradientMethod::Classic
        || g.spread != GradientSpread::Pad
        || g.dither
        || !(2..=128).contains(&g.stops.len())
    {
        return None;
    }
    let stops = g.stops.iter().map(|stop| {
        if stop.swatch.is_some() || !matches!(stop.color,Color::Rgb{..}) || !(0.13..=0.87).contains(&stop.midpoint) {
            return None;
        }
        Some(json!({"offset":stop.offset*100.,"midpoint":stop.midpoint*100.,"opacity":stop.opacity*100.,"rgb":stop.color.to_rgba8(1.)}))
    }).collect::<Option<Vec<_>>>()?;
    Some(json!({"kind":g.kind,"stops":stops}))
}

pub(crate) fn export(node: &Node) -> Option<Value> {
    let group = matches!(node.kind, NodeKind::Group { .. });
    let path = matches!(node.kind, NodeKind::Path { .. } | NodeKind::Compound { .. });
    if !(group || path) || !node.visible || node.is_clipping_path() {
        return None;
    }
    let clip = group && node.clips();
    // A complex appearance may be exported as several shapes instead of a single path.
    let simple = path
        && node.appearance.items.len() <= 2
        && node.appearance.effects.is_empty()
        && node.appearance.items.iter().all(|item| {
            item.effects().is_empty()
                && item.visible()
                && item.opacity() == 1.
                && item.blend() == BlendMode::Normal
        });
    let gradient = |paint: &Paint| match paint {
        Paint::Gradient(g) if simple => export_gradient(g),
        _ => None,
    };
    let fill = node.appearance.fill().and_then(|f| gradient(&f.paint));
    let stroke = node.appearance.stroke().and_then(|s| gradient(&s.paint));
    if node.blend == BlendMode::Normal && !clip && fill.is_none() && stroke.is_none() {
        return None;
    }
    Some(json!({"blend":node.blend,"clip":clip,"fill":fill,"stroke":stroke}))
}
