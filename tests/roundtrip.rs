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

#[test]
fn adobe_layer_scope_preserves_duplicate_hidden_and_empty_layers() {
    use vectorcraft_doc::NodeKind;
    use vectorcraft_illustrator::{decode_mode, encode_layout, layout::Layout};

    let tmp = tempdir().unwrap();
    let src = tmp.path().join("illustrator.svg");
    let file = tmp.path().join("layers.vectorcraft");
    let dst = tmp.path().join("roundtrip.svg");
    fs::write(
        &src,
        r##"<svg xmlns="http://www.w3.org/2000/svg" id="Art__x2F__Layout" viewBox="0 0 300 150">
          <g id="Notes"><rect x="20" y="10" width="10" height="10" fill="#e89510"/></g>
          <g id="Notes_00000170274423259163287030000017163723018228276622_" display="none">
            <rect x="40" y="10" width="10" height="10" fill="#63c4ba"/>
          </g>
          <g id="Empty" display="none"/>
          <g id="Regular_Art"><rect x="60" y="10" width="10" height="10"/></g>
        </svg>"##,
    )
    .unwrap();

    let mut metadata = serde_json::json!({"boards":[],"layers":[
        {"key":"/0","name":"Art / Layout","visible":true,"locked":false,"printable":true},
        {"key":"/0/0","name":"Empty","visible":false,"locked":false,"printable":true},
        {"key":"/0/1","name":"Notes","visible":false,"locked":true,"printable":true},
        {"key":"/0/2","name":"Notes","visible":true,"locked":false,"printable":true}
    ]});
    let layout: Layout = serde_json::from_value(metadata.clone()).unwrap();
    let info = encode_layout(&src, &file, layout, false, None).unwrap();
    assert!(info.warnings.is_empty(), "{:?}", info.warnings);
    let doc = vc::load(&fs::read(&file).unwrap()).unwrap();
    assert_eq!(doc.layers.len(), 1);
    assert_eq!(doc.layers[0].name.as_deref(), Some("Art / Layout"));
    let children = doc.layers[0].children().unwrap();
    assert_eq!(children.len(), 4);
    assert_eq!(children[0].name.as_deref(), Some("Notes"));
    assert_eq!(children[1].name.as_deref(), Some("Notes"));
    assert!(children[0].visible && !children[1].visible && children[1].locked);
    assert_eq!(children[1].children().unwrap().len(), 1);
    assert!(
        children[2].children().unwrap().is_empty(),
        "placeholder escaped into output"
    );
    assert!(matches!(children[3].kind, NodeKind::Group { .. }));

    let info = decode_mode(&file, &dst, false, false).unwrap();
    let layout = info.layout.as_array().unwrap();
    assert!(
        layout
            .iter()
            .any(|entry| entry["name"] == "Notes" && entry["visible"] == false)
    );
    assert!(
        layout
            .iter()
            .any(|entry| entry["name"] == "Empty" && entry["empty"] == true)
    );

    metadata["visible_only"] = true.into();
    let layout: Layout = serde_json::from_value(metadata).unwrap();
    encode_layout(&src, &file, layout, true, None).unwrap();
    let doc = vc::load(&fs::read(file).unwrap()).unwrap();
    let children = doc.layers[0].children().unwrap();
    assert_eq!(children.len(), 2);
    assert!(children.iter().all(|child| child.visible));
    assert_eq!(children[0].name.as_deref(), Some("Notes"));
}

#[test]
fn appearance_recovery_does_not_guess_between_overlapping_objects() {
    use vectorcraft_color::BlendMode;
    use vectorcraft_illustrator::{encode_layout, layout::Layout};

    let tmp = tempdir().unwrap();
    let input = tmp.path().join("overlap.svg");
    let output = tmp.path().join("overlap.vectorcraft");
    fs::write(
        &input,
        r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
          <rect x="10" y="10" width="30" height="25" fill="#aa1022"/>
          <rect x="10" y="10" width="30" height="25" fill="#1133dd"/>
        </svg>"##,
    )
    .unwrap();
    let layout: Layout = serde_json::from_value(serde_json::json!({
        "boards":[],
        "appearances":[{"name":"","kind":"path","bounds":[10,10,40,35],"blend":"SCREEN","clip":false}]
    }))
    .unwrap();
    let report = encode_layout(&input, &output, layout, false, None).unwrap();
    assert_eq!(
        report.warnings,
        ["Kept SVG fallback for 1 object appearance records"]
    );
    let doc = vc::load(&fs::read(output).unwrap()).unwrap();
    doc.walk(|node| assert_eq!(node.blend, BlendMode::Normal));
}

#[test]
fn portable_opacity_mask_is_written_to_an_editable_illustrator_template() {
    use base64::{Engine, engine::general_purpose::STANDARD};
    use vectorcraft_illustrator::{decode_with_template, encode_layout, layout::Layout};

    let tmp = tempdir().unwrap();
    let svg = tmp.path().join("artwork.svg");
    let native = tmp.path().join("artwork.vectorcraft");
    let returned = tmp.path().join("returned.svg");
    let template = tmp.path().join("returned.ait");
    fs::write(&svg, include_str!("advanced-appearance.svg")).unwrap();
    encode(&svg, &native, vec![], false).unwrap();
    let info = decode_with_template(&native, &returned, false, false, Some(&template)).unwrap();
    assert!(info.editable_ai && !info.native);
    assert!(!returned.exists());

    let bytes = fs::read(template).unwrap();
    let data = vectorcraft_pdf::illustrator_data(&bytes, None).unwrap();
    let (reopened, warnings) = vectorcraft_eps::ai_alone(&data).unwrap();
    assert!(warnings.is_empty(), "{warnings:?}");
    let mut has_editable_mask = false;
    reopened.walk(|node| has_editable_mask |= node.extras().mask.is_some());
    assert!(has_editable_mask);

    // Illustrator's editable SVG stores the same compressed bytes as separately
    // padded CDATA blocks, without the marker used by the AI container.
    let pgf = data.strip_prefix(b"%AI24_ZStandard_Data").unwrap();
    let mut snapshot = r#"<i:aipgf i:pgfEncoding="zstd/base64" i:pgfVersion="24">"#.to_owned();
    for block in pgf.chunks(25) {
        snapshot.push_str(&format!("<![CDATA[{}]]>", STANDARD.encode(block)));
    }
    snapshot.push_str("</i:aipgf>");
    let saved = tmp.path().join("snapshot.svg");
    fs::write(&saved, snapshot).unwrap();
    let report = encode_layout(&svg, &native, Layout::default(), false, Some(&saved)).unwrap();
    assert!(report.editable_ai, "{:?}", report.warnings);
}

#[test]
fn a_single_variable_stroke_and_solid_row_effects_survive_native_interchange() {
    use std::sync::Arc;
    use vectorcraft_doc::{Effect, WidthProfile};
    use vectorcraft_illustrator::decode_with_template;

    let tmp = tempdir().unwrap();
    let svg = tmp.path().join("artwork.svg");
    let file = tmp.path().join("artwork.vectorcraft");
    let display = tmp.path().join("display.svg");
    let template = tmp.path().join("artwork.ait");
    fs::write(&svg, include_str!("live-appearance.svg")).unwrap();
    encode(&svg, &file, vec![], false).unwrap();
    let mut doc = vc::load(&fs::read(&file).unwrap()).unwrap();
    let nodes = Arc::make_mut(&mut doc.layers[0]).children_mut().unwrap();
    nodes.retain(|n| matches!(n.name.as_deref(), Some("Variable" | "Effects")));
    let profile = WidthProfile {
        points: vec![(0., 0.5, 0.75), (0.4, 0.25, 1.5), (1., 1., 0.5)],
    };
    let variable = Arc::make_mut(&mut nodes[0]);
    variable.appearance.stroke_mut().unwrap().profile = Some(profile.clone());
    let node = Arc::make_mut(&mut nodes[1]);
    node.appearance.fill_mut().unwrap().effects.push(Effect {
        id: "path.offsetPath".into(),
        params: serde_json::json!({"offset": 4.5, "joins": "miter", "miterLimit": 4.0}),
        visible: true,
    });
    node.appearance.stroke_mut().unwrap().effects.push(Effect {
        id: "stylize.roundCorners".into(),
        params: serde_json::json!({"radius": 9.0}),
        visible: true,
    });
    vc::write_atomic(&file, &vc::save_file(&doc)).unwrap();
    let report = decode_with_template(&file, &display, false, false, Some(&template)).unwrap();
    assert!(report.editable_ai && report.layout.is_null());
    assert!(report.warnings.is_empty(), "{:?}", report.warnings);

    let program = vectorcraft_pdf::illustrator_data(&fs::read(template).unwrap(), None).unwrap();
    let (restored, notes) = vectorcraft_eps::ai_alone(&program).unwrap();
    assert!(notes.is_empty(), "{notes:?}");
    let layers = restored.layers[0].children().unwrap();
    assert_eq!(layers.len(), 2);
    assert_eq!(
        layers[0].appearance.stroke().unwrap().profile,
        Some(profile)
    );
    let appearance = &layers[1].appearance;
    assert!(appearance.effects.is_empty());
    assert_eq!(appearance.fill().unwrap().effects[0].params["offset"], 4.5);
    assert_eq!(
        appearance.stroke().unwrap().effects[0].params["radius"],
        9.0
    );
}

#[test]
fn area_text_layout_preserves_japanese_line_breaking_settings() {
    use vectorcraft_illustrator::{encode_layout, layout::Layout};

    let tmp = tempdir().unwrap();
    let svg = tmp.path().join("text.svg");
    let file = tmp.path().join("text.vectorcraft");
    let display = tmp.path().join("display.svg");
    fs::write(
        &svg,
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><text id="Paragraph" x="20" y="35" font-size="12">「禁則」、文の続き。</text></svg>"#,
    )
    .unwrap();
    let paragraph = serde_json::json!({
        "justify":"LEFT", "leftIndent":0, "rightIndent":0, "firstLineIndent":0,
        "spaceBefore":0, "spaceAfter":0, "hyphenate":false,
        "kinsoku":"soft", "kinsokuType":"pushOutFirst", "burasagari":"forced", "bunriKinshi":true,
    });
    let layout: Layout = serde_json::from_value(serde_json::json!({
        "boards":[],
        "frames":[{
            "name":"Paragraph", "text":"「禁則」、文の続き。", "vertical":false, "rect":[20,20,100,60],
            "typography":{
                "runs":[{
                    "text":"「禁則」、文の続き。", "postscript":"ArialMT", "family":"Arial", "style":"Regular",
                    "size":12, "leading":14, "tracking":0, "baselineShift":0,
                    "hScale":100, "vScale":100, "rotation":0, "rgb":[0,0,0],
                    "underline":false, "strikethrough":false,
                }],
                "paragraphs":[paragraph],
            },
        }],
    }))
    .unwrap();
    encode_layout(&svg, &file, layout, false, None).unwrap();
    let opened = decode(&file, &display, false).unwrap();
    let frame = opened
        .layout
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["name"] == "Paragraph")
        .unwrap();
    for option in ["kinsoku", "kinsokuType", "burasagari", "bunriKinshi"] {
        assert_eq!(
            frame["paragraphs"][0][option], paragraph[option],
            "{option}"
        );
    }
}

#[test]
fn area_text_keeps_thread_order_without_a_snapshot() {
    use base64::{Engine, engine::general_purpose::STANDARD};
    use craft_geom::{Point, Rect, shapes};
    use vectorcraft_doc::{CharStyle, Document, Node, NodeKind, TextKind, TextObject};
    use vectorcraft_illustrator::{decode_with_template, encode_layout, layout::Layout};

    let tmp = tempdir().unwrap();
    let svg = tmp.path().join("source.svg");
    let editing = tmp.path().join("editing.svg");
    let file = tmp.path().join("story.vectorcraft");
    let display = tmp.path().join("display.svg");
    let template = tmp.path().join("story.ait");
    fs::write(&svg, SVG).unwrap();
    let mut doc = Document::new(320., 200.);
    let layer = doc.layers[0].id;
    let story = "One story that flows from the first frame into the second frame.";
    let mut frames = Vec::new();
    // Insert in reverse story order. Stacking order and text flow are independent.
    for (name, content, left) in [("Second", "", 140.), ("First", story, 20.)] {
        let style = CharStyle {
            size: 12.,
            ..CharStyle::default()
        };
        let mut text = TextObject::point(Point::ZERO, content, style);
        text.kind = TextKind::Area {
            frame: shapes::rectangle(Rect::new(left, 20., left + 90., 52.)),
        };
        let mut node = Node::new(doc.alloc_id(), NodeKind::Text(Box::new(text)));
        node.name = Some(name.into());
        frames.push(node.id);
        doc.insert(Some(layer), usize::MAX, node).unwrap();
    }
    frames.reverse();
    doc.text_threads.push(frames);
    let program = vectorcraft_eps::export_ai_editing(&doc, &Default::default()).unwrap();
    fs::write(
        &editing,
        format!(
            "<i:aipgf i:pgfEncoding=\"base64\" i:pgfVersion=\"24\"><![CDATA[{}]]></i:aipgf>",
            STANDARD.encode(program.program),
        ),
    )
    .unwrap();
    let layout: Layout = serde_json::from_value(serde_json::json!({
        "boards": [{"name": "Page", "rect": [0, 0, 320, 200]}],
        "discard_illustrator_snapshot": true,
    }))
    .unwrap();
    let report = encode_layout(&svg, &file, layout, false, Some(&editing)).unwrap();
    assert!(
        report.editable_ai && !report.native,
        "{:?}",
        report.warnings
    );
    let mut saved = vc::load(&fs::read(&file).unwrap()).unwrap();
    let thread = &saved.text_threads[0];
    assert_eq!(saved.story_text(thread[0]), story);
    let second = thread[1];
    let NodeKind::Text(text) = &saved.node(second).unwrap().kind else {
        panic!("expected editable continuation")
    };
    assert!(!text.plain_text().is_empty());
    let NodeKind::Text(text) = &mut saved.node_mut(second).unwrap().kind else {
        unreachable!()
    };
    text.runs.last_mut().unwrap().text.push_str(" Edited.");
    fs::write(&file, vc::save_file(&saved)).unwrap();

    let report = decode_with_template(&file, &display, false, false, Some(&template)).unwrap();
    assert!(
        report.editable_ai && !report.native,
        "{:?}",
        report.warnings
    );
    let program = vectorcraft_pdf::illustrator_data(&fs::read(&template).unwrap(), None).unwrap();
    let (restored, notes) = vectorcraft_eps::ai_alone(&program).unwrap();
    assert!(notes.is_empty(), "{notes:?}");
    let [thread] = restored.text_threads.as_slice() else {
        panic!("expected one story")
    };
    let nodes: Vec<_> = thread
        .iter()
        .map(|id| restored.node(*id).unwrap())
        .collect();
    let names: Vec<_> = nodes.iter().map(|node| node.name.as_deref()).collect();
    assert_eq!(names, [Some("First"), Some("Second")]);
    let NodeKind::Text(text) = &nodes[0].kind else {
        panic!("expected editable text")
    };
    assert_eq!(text.plain_text(), format!("{story} Edited."));

    let outlines = decode_with_template(&file, &display, true, false, Some(&template)).unwrap();
    assert!(!outlines.editable_ai);
    assert!(!fs::read_to_string(&display).unwrap().contains("<text"));
}

#[test]
fn recorded_pen_channels_survive_in_an_editable_template_path() {
    use std::fmt::Write as _;
    use std::sync::Arc;
    use vectorcraft_doc::{AngleProfile, NodeKind, PressureProfile};
    use vectorcraft_illustrator::decode_with_template;

    let tmp = tempdir().unwrap();
    let svg = tmp.path().join("pen.svg");
    let file = tmp.path().join("pen.vectorcraft");
    let display = tmp.path().join("display.svg");
    let template = tmp.path().join("pen.ait");
    fs::write(
        &svg,
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 80"><path d="M20 40C60 10 110 70 160 40" fill="none" stroke="black"/></svg>"#,
    )
    .unwrap();
    encode(&svg, &file, vec![], false).unwrap();
    let mut doc = vc::load(&fs::read(&file).unwrap()).unwrap();
    doc.unknown.insert(
        "brushes".into(),
        serde_json::json!([{
            "name": "Test Nib", "type": "calligraphic", "angle": 0, "roundness": 65,
            "size": 12, "variation": [30, 20, 5], "modes": ["rotation", "tilt", "pressure"]
        }]),
    );
    let children = Arc::make_mut(&mut doc.layers[0]).children_mut().unwrap();
    let input = Arc::make_mut(&mut children[0])
        .appearance
        .stroke_mut()
        .unwrap();
    input.brush = Some("Test Nib".into());
    // Exercise the full-size dictionary payload and values off both Illustrator grids.
    let curve = |f: fn(f64) -> f64| {
        (0..PressureProfile::MAX_POINTS)
            .map(|i| {
                let t = i as f64 / (PressureProfile::MAX_POINTS - 1) as f64;
                (t, f(t))
            })
            .collect()
    };
    input.pressure = Some(PressureProfile {
        points: curve(|t| 0.123456789 + t * 0.4),
    });
    input.wheel = Some(PressureProfile {
        points: curve(|t| 0.191818181 + t * 0.333333333),
    });
    input.tilt = Some(PressureProfile {
        points: curve(|t| 0.811821987 - t * 0.6),
    });
    input.bearing = Some(AngleProfile {
        points: curve(|t| 150.123456789 + t * 63.45678901),
    });
    input.rotation = Some(AngleProfile {
        points: curve(|t| -80.13579 + t * 205.678901),
    });
    let input = input.clone();
    vc::write_atomic(&file, &vc::save_file(&doc)).unwrap();

    let report = decode_with_template(&file, &display, false, false, Some(&template)).unwrap();
    assert!(
        report.editable_ai && report.warnings.is_empty(),
        "{:?}",
        report.warnings
    );
    let program = vectorcraft_pdf::illustrator_data(&fs::read(template).unwrap(), None).unwrap();
    let (restored, notes) = vectorcraft_eps::ai_alone(&program).unwrap();
    assert!(notes.is_empty(), "{notes:?}");
    let node = &restored.layers[0].children().unwrap()[0];
    assert!(matches!(node.kind, NodeKind::Path { .. }));
    let stroke = node.appearance.stroke().unwrap();
    assert_eq!(stroke.brush, input.brush);
    assert_eq!(stroke.pressure, input.pressure);
    assert_eq!(stroke.wheel, input.wheel);
    assert_eq!(stroke.tilt, input.tilt);
    assert_eq!(stroke.bearing, input.bearing);
    assert_eq!(stroke.rotation, input.rotation);

    let decoded =
        String::from_utf8(vectorcraft_eps::decode_ai_private(program.as_slice()).unwrap()).unwrap();
    let serialize = |saves: u8| {
        let mut saved = String::with_capacity(decoded.len());
        for line in decoded.lines() {
            if line.starts_with("%%VectorCraftTabletEncoding:") {
                continue;
            }
            let record = line
                .strip_prefix("%_(")
                .and_then(|line| line.split_once(") Xt "))
                .filter(|(_, suffix)| suffix.ends_with(" XD"));
            if let Some((hex, suffix)) = record {
                // Illustrator serializes long channels with 15 samples per Xt fragment.
                let mut fragments = hex.as_bytes().chunks(15 * 4).peekable();
                while let Some(fragment) = fragments.next() {
                    saved.push_str("%_(");
                    for pair in fragment.chunks_exact(4) {
                        let at = std::str::from_utf8(&pair[..2]).unwrap();
                        let value =
                            u8::from_str_radix(std::str::from_utf8(&pair[2..]).unwrap(), 16)
                                .unwrap();
                        let value = value.saturating_sub(saves).max(128).min(value);
                        write!(saved, "{at}{value:02X}").unwrap();
                    }
                    if fragments.peek().is_some() {
                        saved.push_str(") Xt\n");
                    } else {
                        writeln!(saved, ") Xt {suffix}").unwrap();
                    }
                }
            } else {
                writeln!(saved, "{line}").unwrap();
            }
        }
        saved
    };
    for saves in [1, 2, 11, 127] {
        let saved = serialize(saves);
        let (restored, notes) = vectorcraft_eps::ai_alone_decoded(
            saved.as_bytes(),
            Default::default(),
            Default::default(),
        )
        .unwrap();
        assert!(notes.is_empty(), "{notes:?}");
        let stroke = restored.layers[0].children().unwrap()[0]
            .appearance
            .stroke()
            .unwrap();
        assert_eq!(stroke.pressure, input.pressure, "after {saves} saves");
        assert_eq!(stroke.wheel, input.wheel, "after {saves} saves");
        assert_eq!(stroke.tilt, input.tilt, "after {saves} saves");
        assert_eq!(stroke.bearing, input.bearing, "after {saves} saves");
        assert_eq!(stroke.rotation, input.rotation, "after {saves} saves");
    }

    // Change the native pressure and remove the native wheel record after two saves.
    let mut saved = serialize(2);
    let pressure_end = saved.find(" Xt 0 XD\n").unwrap();
    let wheel_start = pressure_end + " Xt 0 XD\n".len();
    let wheel_end = saved.find(" Xt 1 XD\n").unwrap() + " Xt 1 XD\n".len();
    saved.replace_range(wheel_start..wheel_end, "");
    saved.replace_range(pressure_end - 3..pressure_end - 1, "A0");
    let (edited, notes) =
        vectorcraft_eps::ai_alone_decoded(saved.as_bytes(), Default::default(), Default::default())
            .unwrap();
    assert!(notes.is_empty(), "{notes:?}");
    let stroke = edited.layers[0].children().unwrap()[0]
        .appearance
        .stroke()
        .unwrap();
    assert_eq!(
        stroke.pressure.as_ref().unwrap().points.last(),
        Some(&(1.0, 161.0 / 256.0))
    );
    assert_eq!(stroke.wheel, None);
    assert_eq!(stroke.tilt, input.tilt);
    assert_eq!(stroke.bearing, input.bearing);
    assert_eq!(stroke.rotation, input.rotation);
}
