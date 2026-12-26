//! Keep Illustrator's private graphics stream only while the portable artwork is unchanged.
//! The digest is a change detector, not authentication. Never replay arbitrary saved SVG.
use crate::{Document, Result, vc};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

const KEY: &str = "io.vectorcraft.bridge.illustrator.v1";

#[derive(Serialize, Deserialize)]
pub(crate) struct Snapshot {
    pub(crate) encoding: String,
    version: u32,
    pub(crate) pgf: String,
    digest: String,
}

fn digest(doc: &Document, pgf: &str) -> Result<String> {
    let mut hash = Sha256::new();
    hash.update(vc::save_with(
        doc,
        &vc::SaveOptions {
            include_linked: true,
            ..Default::default()
        },
    )?);
    hash.update(pgf.as_bytes());
    Ok(format!("{:x}", hash.finalize()))
}

fn attr<'a>(tag: &'a str, key: &str) -> Result<&'a str> {
    Ok(tag
        .split_once(&format!("{key}=\""))
        .and_then(|(_, v)| v.split_once('"'))
        .ok_or("Missing Illustrator PGF attribute")?
        .0)
}
fn valid(s: &Snapshot) -> bool {
    matches!(
        s.encoding.as_str(),
        "zstd/base64" | "base64" | "gzip/base64" | "deflate/base64"
    ) && !s.pgf.is_empty()
        && s.pgf
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"+/=\n".contains(&b))
}

pub(crate) fn read(source: &str) -> Result<Snapshot> {
    let (_, tail) = source
        .rsplit_once("<i:aipgf ")
        .ok_or("Illustrator did not export editable data")?;
    let (tag, tail) = tail.split_once('>').ok_or("Invalid PGF tag")?;
    // Each CDATA block is a separately padded base64 chunk, including the final one.
    let mut data = Vec::new();
    let mut remaining = tail
        .split_once("</i:aipgf>")
        .ok_or("Missing PGF end")?
        .0
        .trim();
    while !remaining.is_empty() {
        let (block, rest) = remaining
            .strip_prefix("<![CDATA[")
            .and_then(|t| t.split_once("]]>"))
            .ok_or("Invalid PGF block")?;
        data.push(block.split_ascii_whitespace().collect::<String>());
        remaining = rest.trim_start();
    }
    let snap = Snapshot {
        encoding: attr(tag, "i:pgfEncoding")?.to_string(),
        version: attr(tag, "i:pgfVersion")?.parse()?,
        pgf: data.join("\n"),
        digest: String::new(),
    };
    if !valid(&snap) {
        return Err("Unsupported Illustrator PGF encoding".into());
    }
    Ok(snap)
}

pub(crate) fn attach(doc: &mut Document, mut snap: Snapshot) -> Result<()> {
    let normalized = vc::load(&vc::save_with(
        doc,
        &vc::SaveOptions {
            include_linked: true,
            ..Default::default()
        },
    )?)?;
    snap.digest = digest(&normalized, &snap.pgf)?;
    doc.unknown.insert(KEY.into(), serde_json::to_value(snap)?);
    Ok(())
}

pub fn restore(doc: &mut Document, warnings: &mut Vec<String>) -> Result<Option<String>> {
    let Some(data) = doc.unknown.remove(KEY) else {
        return Ok(None);
    };
    let Ok(snap) = serde_json::from_value::<Snapshot>(data) else {
        warnings.push("Invalid Illustrator snapshot".into());
        return Ok(None);
    };
    if !valid(&snap) || digest(doc, &snap.pgf)? != snap.digest {
        warnings.push("Artwork changed. Using current VectorCraft objects.".into());
        return Ok(None);
    }
    let rect = doc.artboards.first().ok_or("No artboard")?.rect;
    let (width, height) = (rect.width(), rect.height());
    let Snapshot {
        encoding,
        version,
        pgf,
        ..
    } = snap;
    let pgf = pgf
        .split('\n')
        .map(|chunk| {
            let lines = chunk
                .as_bytes()
                .chunks(76)
                .map(|l| std::str::from_utf8(l).unwrap())
                .collect::<Vec<_>>()
                .join("\n");
            format!("\t<![CDATA[\n\t{lines}\n\t]]>")
        })
        .collect::<Vec<_>>()
        .join("\n");
    Ok(Some(format!(
        r##"<?xml version="1.0" encoding="utf-8"?>
<svg version="1.1" xmlns:i="http://ns.adobe.com/AdobeIllustrator/10.0/"
 xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 {width} {height}">
<switch><foreignObject requiredExtensions="http://ns.adobe.com/AdobeIllustrator/10.0/" x="0" y="0" width="1" height="1">
<i:aipgfRef xlink:href="#adobe_illustrator_pgf"></i:aipgfRef>
</foreignObject><g i:extraneous="self"></g></switch>
<i:aipgf id="adobe_illustrator_pgf" i:pgfEncoding="{encoding}" i:pgfVersion="{version}">
{pgf}
</i:aipgf>
</svg>"##
    )))
}
