use std::fs;
use tempfile::tempdir;
use vectorcraft_format as vc;
use vectorcraft_illustrator::{Board, decode, encode};

const SVG: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200">
<path fill="#4078fb" stroke="#231819" d="M0 0C20 30 40 50 60 70L130 80Z"/>
<text x="25" y="160" font-family="Arial" font-size="12">VectorCraft</text>
<circle cx="437.5" cy="77.5" r="37.5"/></svg>"##;

#[test]
fn gzip_and_plain_preserve_artboards_curves_and_live_type() {
    let tmp = tempdir().unwrap();
    let src = tmp.path().join("図 形.svg");
    let file = tmp.path().join("图.vectorcraft");
    let dst = tmp.path().join("out.svg");
    fs::write(&src, SVG).unwrap();
    for compress in [false, true] {
        let boards = vec![
            Board {
                name: "表紙 | 一".into(),
                rect: [0., 0., 320., 200.],
            },
            Board {
                name: "页面,二".into(),
                rect: [350., 0., 750., 200.],
            },
        ];
        let info = encode(&src, &file, boards, compress).unwrap();
        let bytes = fs::read(&file).unwrap();
        assert_eq!(bytes.starts_with(&[31, 139]), compress);
        assert_eq!(vc::load_info(&bytes).unwrap().1.version, 5);
        let back = decode(&file, &dst, false).unwrap();
        assert_eq!(info.boards, back.boards);
        assert_eq!(back.boards[1].rect, [350., 0., 750., 200.]);
        let text = fs::read_to_string(&dst).unwrap();
        assert!(
            text.contains("<text") && text.contains("VectorCraft"),
            "{text}"
        );
        assert!(text.contains("<path") && text.contains("437.5") && text.contains("#4078fb"));
        decode(&file, &dst, true).unwrap();
        assert!(!fs::read_to_string(&dst).unwrap().contains("<text"));
    }
}

#[test]
fn reads_every_native_version() {
    let tmp = tempdir().unwrap();
    let (mut doc, _) = vectorcraft_svg::import_with_report(SVG).unwrap();
    for version in 1..=6 {
        if version == 6 {
            doc.canvas = vectorcraft_doc::CanvasKind::Infinite;
        }
        let bytes = vc::save_with(
            &doc,
            &vc::SaveOptions {
                version,
                compress: version >= 3,
                ..Default::default()
            },
        )
        .unwrap();
        let src = tmp.path().join("old.vectorcraft");
        fs::write(&src, bytes).unwrap();
        let back = decode(&src, &tmp.path().join("out.svg"), false).unwrap();
        assert_eq!(back.version, version);
    }
}

#[test]
fn invalid_input_keeps_destination_intact() {
    let tmp = tempdir().unwrap();
    let src = tmp.path().join("broken");
    let dst = tmp.path().join("keep");
    fs::write(&dst, "original").unwrap();
    for data in [
        "oops",
        r#"{"version":99,"format":"vectorcraft","document":{}}"#,
    ] {
        fs::write(&src, data).unwrap();
        assert!(decode(&src, &dst, false).is_err());
        assert!(encode(&src, &dst, vec![], true).is_err());
    }
    fs::write(&src, SVG).unwrap();
    assert!(
        encode(
            &src,
            &dst,
            vec![Board {
                name: String::new(),
                rect: [0.; 4]
            }],
            true
        )
        .is_err()
    );
    assert_eq!(fs::read_to_string(dst).unwrap(), "original");
}

#[test]
fn official_samples_are_readable() {
    let tmp = tempdir().unwrap();
    let mut count = 0;
    for item in fs::read_dir("upstream/vectorcraft/examples").unwrap() {
        let file = item.unwrap().path();
        if file.extension().is_some_and(|e| e == "vectorcraft") {
            let out = tmp.path().join("out.svg");
            let info = decode(&file, &out, false).unwrap();
            assert!(!info.boards.is_empty());
            let xml = fs::read_to_string(out).unwrap();
            assert!(
                roxmltree::Document::parse(&xml)
                    .unwrap()
                    .descendants()
                    .count()
                    > 5
            );
            count += 1;
        }
    }
    assert!(count >= 7);
}

#[test]
fn private_data_survives_in_chunks_but_never_overrides_changed_art() {
    use vectorcraft_illustrator::{encode_layout, layout::Layout};
    let tmp = tempdir().unwrap();
    let src = tmp.path().join("drawing.svg");
    let pgf = tmp.path().join("private.svg");
    let out = tmp.path().join("drawing.vectorcraft");
    let svg = tmp.path().join("back.svg");
    fs::write(&src, SVG).unwrap();
    fs::write(
        &pgf,
        r#"<i:aipgf i:pgfEncoding="zstd/base64" i:pgfVersion="24">
        <![CDATA[YWJj]]> <![CDATA[ZGVm]]></i:aipgf>"#,
    )
    .unwrap();
    encode_layout(&src, &out, Layout::default(), true, Some(&pgf)).unwrap();
    assert!(decode(&out, &svg, false).unwrap().native);
    let private = fs::read_to_string(&svg).unwrap();
    assert_eq!(private.matches("<![CDATA[").count(), 2);
    let bytes = fs::read(&out).unwrap();
    assert!(vc::preview(&bytes).is_some());
    let mut doc = vc::load(&bytes).unwrap();
    doc.artboards[0].name = "Changed".to_string();
    fs::write(&out, vc::save_file(&doc)).unwrap();
    let report = decode(&out, &svg, false).unwrap();
    assert!(!report.native);
    assert_eq!(report.boards[0].name, "Changed");
    assert!(!fs::read_to_string(svg).unwrap().contains("aipgf"));
}
