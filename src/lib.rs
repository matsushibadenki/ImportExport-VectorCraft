//! Point-based interchange between Illustrator's SVG filter and the VectorCraft document model.
pub mod layout;
mod native;
use serde::{Deserialize, Serialize};
use std::{error::Error, fs, io::Read, path::Path};
use vectorcraft_doc::Document;
use vectorcraft_format as vc;
use vectorcraft_svg as svg;

type Result<T> = std::result::Result<T, Box<dyn Error + Send + Sync>>;
const LIMIT: u64 = 256 << 20;

#[derive(Debug, Serialize, Deserialize, PartialEq)]
pub struct Board {
    pub name: String,
    // Illustrator's first artboard is the origin. Positive y points down.
    pub rect: [f64; 4],
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Info {
    pub boards: Vec<Board>,
    pub warnings: Vec<String>,
    pub version: u32,
    pub native: bool,
    pub layout: serde_json::Value,
}

fn read(path: &Path) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    fs::File::open(path)?
        .take(LIMIT + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() as u64 > LIMIT {
        return Err("Input exceeds 256 MiB".into());
    }
    Ok(bytes)
}

fn check_boards(boards: &[Board]) -> Result<()> {
    if boards.len() > 1000 {
        return Err("Illustrator supports at most 1000 artboards".into());
    }
    for board in boards {
        let [x, y, right, bottom] = board.rect;
        if !board.rect.iter().all(|n| n.is_finite())
            || right <= x
            || bottom <= y
            || board.name.contains('\0')
        {
            return Err("Invalid artboard".into());
        }
    }
    Ok(())
}

fn boards_of(doc: &Document) -> Vec<Board> {
    let Some(first) = doc.artboards.first() else {
        return vec![];
    };
    let (x, y) = (first.rect.x0, first.rect.y0);
    doc.artboards
        .iter()
        .map(|a| {
            let r = a.rect;
            Board {
                name: a.name.clone(),
                rect: [r.x0 - x, r.y0 - y, r.x1 - x, r.y1 - y],
            }
        })
        .collect()
}

fn restore_boards(doc: &mut Document, boards: Vec<Board>) -> Result<()> {
    check_boards(&boards)?;
    if boards.is_empty() {
        return Ok(());
    }
    let template = doc.artboards.first().ok_or("Missing SVG viewport")?.clone();
    doc.artboards = boards
        .into_iter()
        .enumerate()
        .map(|(i, b)| {
            let mut a = template.clone();
            a.id = (i + 1) as u32;
            a.name = b.name;
            [a.rect.x0, a.rect.y0, a.rect.x1, a.rect.y1] = b.rect;
            a
        })
        .collect();
    Ok(())
}

// Object attributes from other applications can survive in a native file.
// Do not hand Illustrator script attributes, active content or linked resources.
fn check_svg(text: &str) -> Result<()> {
    let xml = roxmltree::Document::parse(text)?;
    for element in xml.descendants().filter(|n| n.is_element()) {
        let tag = element.tag_name().name().to_ascii_lowercase();
        if matches!(
            tag.as_str(),
            "script" | "foreignobject" | "iframe" | "object" | "embed" | "style"
        ) {
            return Err("Unsupported active SVG content".into());
        }
        for a in element.attributes() {
            let key = a.name().to_ascii_lowercase();
            let v = a.value().trim();
            if key.starts_with("on") || key == "base" {
                return Err("Unsafe attribute in artwork".into());
            }
            if key == "href" || key == "src" {
                if !v.starts_with('#')
                    && !["png", "jpeg", "webp", "gif"]
                        .iter()
                        .any(|t| v.starts_with(&format!("data:image/{t};base64,")))
                {
                    return Err("External reference in artwork".into());
                }
            } else if v
                .to_ascii_lowercase()
                .split("url(")
                .skip(1)
                .any(|s| !s.trim_start().starts_with('#'))
            {
                return Err("External paint reference".into());
            }
        }
    }
    Ok(())
}

pub fn decode(input: &Path, output: &Path, outlines: bool) -> Result<Info> {
    decode_mode(input, output, outlines, true)
}
pub fn decode_mode(
    input: &Path,
    output: &Path,
    outlines: bool,
    allow_native: bool,
) -> Result<Info> {
    let file = vc::load_file_capped(&read(input)?, LIMIT)?;
    let mut doc = file.doc;
    let boards = boards_of(&doc);
    check_boards(&boards)?;
    let mut notes = file.depth_notes;
    if allow_native
        && !outlines
        && let Some(svg) = native::restore(&mut doc, &mut notes)?
    {
        vc::write_atomic(output, svg.as_bytes())?;
        return Ok(Info {
            boards,
            warnings: notes,
            version: file.info.version,
            native: true,
            layout: serde_json::Value::Null,
        });
    }
    vectorcraft_text::FontDb::global().load_system_fonts();
    let layout = layout::mark(&mut doc, outlines);
    let options = svg::ExportOptions {
        artboard: if boards.is_empty() { None } else { Some(0) },
        units: Some(svg::SizeUnit::Pt),
        decimals: 6,
        hidden_layers: true,
        outline_text: outlines,
        ..Default::default()
    };
    let (text, mut warnings) = svg::export_with_report(&doc, &options);
    check_svg(&text)?;
    warnings.extend(notes);
    if boards.is_empty() {
        warnings.push("Infinite canvas fitted to artwork".into());
    }
    if !file.profiles.is_empty() {
        warnings.push("Embedded ICC profiles are not transferred".into());
    }
    vc::write_atomic(output, text.as_bytes())?;
    Ok(Info {
        boards,
        warnings,
        version: file.info.version,
        native: false,
        layout,
    })
}

pub fn encode(input: &Path, output: &Path, boards: Vec<Board>, compress: bool) -> Result<Info> {
    encode_layout(
        input,
        output,
        layout::Layout {
            boards,
            ..Default::default()
        },
        compress,
        None,
    )
}
pub fn encode_layout(
    input: &Path,
    output: &Path,
    mut layout: layout::Layout,
    compress: bool,
    snapshot: Option<&Path>,
) -> Result<Info> {
    let source = read(input)?;
    let (mut doc, mut warnings) =
        svg::import_with_report(std::str::from_utf8(&source)?.trim_start_matches('\u{feff}'))?;
    restore_boards(&mut doc, std::mem::take(&mut layout.boards))?;
    layout.apply(&mut doc, &mut warnings);
    if let Some(file) = snapshot {
        native::attach(&mut doc, std::str::from_utf8(&read(file)?)?)?;
    }
    let version = vc::version_for(&doc);
    vectorcraft_text::FontDb::global().load_system_fonts();
    let preview = vectorcraft_render::encode::first_artboard_png(&doc, vc::PREVIEW_SIDE)
        .unwrap_or_else(|e| {
            warnings.push(e);
            None
        });
    let options = vc::SaveOptions {
        preview,
        version,
        compress,
        include_linked: true,
        ..Default::default()
    };
    let bytes = vc::save_with(&doc, &options)?;
    if bytes.len() as u64 > LIMIT {
        return Err("Output exceeds 256 MiB".into());
    }
    // Validate with the official reader before replacing any existing destination.
    let check = vc::load_file_capped(&bytes, LIMIT)?;
    let boards = boards_of(&check.doc);
    vc::write_atomic(output, &bytes)?;
    Ok(Info {
        boards,
        warnings,
        version,
        native: snapshot.is_some(),
        layout: serde_json::Value::Null,
    })
}
