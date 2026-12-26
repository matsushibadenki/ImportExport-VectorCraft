//! Transfer appearance and threaded text through the editing-data codecs shared with VectorCraft.
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Serialize;
use std::{collections::HashSet, io::Read, sync::Arc};
use vectorcraft_color::{BlendMode, Paint};
use vectorcraft_doc::{AppearanceItem, Document, Node, NodeKind, StrokeAlign};

use crate::{LIMIT, Result, native::Snapshot};

pub(crate) fn needs_editable_ai(doc: &Document) -> bool {
    if doc.text_threads.iter().any(|thread| thread.len() > 1) {
        return true;
    }
    let globals: HashSet<_> = doc
        .swatches_iter()
        .filter(|swatch| swatch.global)
        .map(|swatch| swatch.name.as_str())
        .collect();
    let linked = |paint: &Paint| match paint {
        Paint::Solid {
            swatch: Some(name), ..
        } => globals.contains(name.as_str()),
        Paint::Gradient(gradient) => gradient.gradient.stops.iter().any(|stop| {
            stop.swatch
                .as_deref()
                .is_some_and(|name| globals.contains(name))
        }),
        _ => false,
    };
    let mut found = false;
    doc.walk(|node| {
        if found || node.extras().mask.is_some() {
            found = true;
            return;
        }
        found = multiple_paints(node)
            || advanced_rows(node)
            || node
                .appearance
                .items
                .iter()
                .any(|item| linked(item.paint()))
            || matches!(&node.kind, NodeKind::Text(text)
                if text.runs.iter().any(|run| linked(&run.style.fill) || linked(&run.style.stroke)));
    });
    found
}

fn advanced_rows(node: &Node) -> bool {
    node.appearance.items.iter().any(|item| {
        !item.effects().is_empty()
            || matches!(item, AppearanceItem::Stroke(stroke)
                if stroke.brush.is_some() || stroke.profile.is_some())
    })
}

fn multiple_paints(node: &Node) -> bool {
    let paints = &node.appearance.items;
    paints.len() > 2
        || matches!(
            paints.as_slice(),
            [AppearanceItem::Fill(_), AppearanceItem::Fill(_)]
                | [AppearanceItem::Stroke(_), AppearanceItem::Stroke(_)]
        )
}

#[derive(Serialize)]
pub(crate) struct Stack {
    key: String,
    name: String,
    masked: bool,
    fills: Option<Vec<bool>>,
}

fn basic_row(item: &AppearanceItem) -> Option<bool> {
    if !item.visible()
        || item.opacity() != 1.
        || !item.effects().is_empty()
        || item.blend() != BlendMode::Normal
        || !matches!(item.paint(), Paint::Solid { .. })
    {
        return None;
    }
    match item {
        AppearanceItem::Fill(fill) if !fill.overprint => Some(true),
        AppearanceItem::Stroke(stroke)
            if !stroke.overprint
                && stroke.align == StrokeAlign::Center
                && stroke.profile.is_none()
                && stroke.brush.is_none()
                && stroke.start_arrow.is_none()
                && stroke.end_arrow.is_none()
                && stroke.width > 0. =>
        {
            Some(false)
        }
        _ => None,
    }
}

fn mark_stacks(node: &mut Node, stacks: &mut Vec<Stack>) {
    if matches!(node.kind, NodeKind::Path { .. })
        && node.visible
        && !node.is_clipping_path()
        && multiple_paints(node)
        // The native art style carries these rows, including their attachment points.
        && !advanced_rows(node)
    {
        let fills = node
            .appearance
            .effects
            .is_empty()
            .then(|| {
                node.appearance
                    .items
                    .iter()
                    .map(basic_row)
                    .collect::<Option<Vec<_>>>()
            })
            .flatten();
        let key = format!("vcStack{}", node.id.0);
        let name = node.name.replace(key.clone()).unwrap_or_default();
        stacks.push(Stack {
            key,
            name,
            masked: node.extras().mask.is_some(),
            fills,
        });
    }
    if let Some(children) = node.children_mut() {
        for child in children {
            mark_stacks(Arc::make_mut(child), stacks);
        }
    }
}

pub(crate) fn import(snapshot: &Snapshot) -> Result<(Document, Vec<String>)> {
    // Illustrator base64-encodes each block independently. The joined bytes form
    // one compressed stream containing the same editing program as a modern AI file.
    let prefix: &[u8] = match snapshot.encoding.as_str() {
        "zstd/base64" => b"%AI24_ZStandard_Data",
        "deflate/base64" => b"%AI12_CompressedData",
        "base64" | "gzip/base64" => b"",
        _ => return Err("Unsupported Illustrator editing-data encoding".into()),
    };
    let mut raw = Vec::from(prefix);
    for block in snapshot.pgf.lines() {
        STANDARD.decode_vec(block, &mut raw)?;
    }
    let decoded = if snapshot.encoding == "gzip/base64" {
        let mut decoded = Vec::new();
        flate2::read::GzDecoder::new(raw.as_slice())
            .take(LIMIT + 1)
            .read_to_end(&mut decoded)?;
        decoded
    } else {
        vectorcraft_eps::decode_ai_private(raw.as_slice())?
    };
    if decoded.len() as u64 > LIMIT || !decoded.starts_with(b"%!PS-Adobe-") {
        return Err("Invalid Illustrator editing program".into());
    }
    let (mut doc, mut warnings) =
        vectorcraft_eps::ai_alone_decoded(&decoded, Default::default(), Default::default())?;
    doc.limit_depth_noting(&mut warnings);
    Ok((doc, warnings))
}

pub(crate) fn export(doc: &Document) -> Result<(Vec<u8>, Vec<String>, Vec<Stack>)> {
    let mut doc = doc.clone();
    let mut stacks = Vec::new();
    for layer in &mut doc.layers {
        mark_stacks(Arc::make_mut(layer), &mut stacks);
    }
    let (private_data, mut warnings) =
        vectorcraft_eps::ai_private_data(&doc, &vectorcraft_eps::AiEditingOptions::default())?;
    let report = vectorcraft_pdf::export_with_report(
        &doc,
        &vectorcraft_pdf::PdfOptions {
            private_data: Some(private_data),
            ..Default::default()
        },
    )?;
    if report.bytes.len() as u64 > LIMIT {
        return Err("Illustrator template exceeds 256 MiB".into());
    }
    warnings.extend(report.warnings);
    warnings.extend(report.setting_notes);
    Ok((report.bytes, warnings, stacks))
}
