use serde::Deserialize;
use vectorcraft_color::{Color, Paint};
use vectorcraft_doc::{CharStyle, Justify, ParaStyle, TextFlow, TextKind, TextObject, TextRun};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Typography {
    runs: Vec<CharacterRun>,
    paragraphs: Vec<Paragraph>,
    area: Option<Area>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CharacterRun {
    text: String,
    postscript: String,
    family: String,
    style: String,
    size: f64,
    leading: f64,
    tracking: f64,
    baseline_shift: f64,
    h_scale: f64,
    v_scale: f64,
    rotation: f64,
    rgb: [f32; 3],
    underline: bool,
    strikethrough: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Paragraph {
    justify: String,
    left_indent: f64,
    right_indent: f64,
    first_line_indent: f64,
    space_before: f64,
    space_after: f64,
    hyphenate: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Area {
    rows: usize,
    columns: usize,
    row_gutter: f64,
    column_gutter: f64,
    flow_by_rows: bool,
}

impl CharacterRun {
    fn into_text_run(self) -> TextRun {
        let [r, g, b] = self.rgb.map(|c| c.clamp(0.0, 255.0) / 255.0);
        let style = CharStyle {
            font_family: self.family,
            font_style: self.style,
            font_postscript: Some(self.postscript),
            size: self.size,
            leading: (self.leading > 0.0).then_some(self.leading),
            tracking: self.tracking,
            baseline_shift: self.baseline_shift,
            h_scale: self.h_scale,
            v_scale: self.v_scale,
            rotation: self.rotation,
            fill: Paint::solid(Color::rgb(r, g, b)),
            underline: self.underline,
            strikethrough: self.strikethrough,
            ..Default::default()
        };
        TextRun::new(self.text.replace('\r', "\n"), style)
    }
}

impl Paragraph {
    fn apply(&self, para: &mut ParaStyle) {
        para.justify = match self.justify.as_str() {
            "LEFT" => Justify::Left,
            "RIGHT" => Justify::Right,
            "CENTER" => Justify::Center,
            "LEFTJUSTIFIED" => Justify::JustifyLeft,
            "RIGHTJUSTIFIED" => Justify::JustifyRight,
            "CENTERJUSTIFIED" => Justify::JustifyCenter,
            "FULLJUSTIFY" => Justify::JustifyAll,
            _ => para.justify,
        };
        para.left_indent = self.left_indent;
        para.right_indent = self.right_indent;
        para.first_line_indent = self.first_line_indent;
        para.space_before = self.space_before;
        para.space_after = self.space_after;
        para.hyphenate = self.hyphenate;
    }
}

impl Typography {
    pub(crate) fn complete(&self, contents: &str) -> bool {
        let mut remaining = contents;
        for run in &self.runs {
            let Some(tail) = remaining.strip_prefix(&run.text) else {
                return false;
            };
            if run.size <= 0. || run.h_scale <= 0. || run.v_scale <= 0. {
                return false;
            }
            remaining = tail;
        }
        remaining.is_empty() && !self.runs.is_empty()
    }

    pub(crate) fn apply(self, text: &mut TextObject, contents: &str) -> bool {
        // A partial capture must never replace the editable text that made it through SVG.
        if !self.complete(contents) {
            return false;
        }
        text.runs = self
            .runs
            .into_iter()
            .map(CharacterRun::into_text_run)
            .collect();
        let mut paragraphs = text.paragraph_styles();
        for (original, imported) in self.paragraphs.iter().zip(&mut paragraphs) {
            original.apply(imported);
        }
        text.set_paragraph_styles(paragraphs);
        if matches!(text.kind, TextKind::Area { .. })
            && let Some(area) = self.area
        {
            text.area.rows = area.rows.clamp(1, 100);
            text.area.columns = area.columns.clamp(1, 100);
            text.area.gutter = area.column_gutter.max(0.);
            text.area.row_gutter = Some(area.row_gutter.max(0.));
            text.area.flow = if area.flow_by_rows {
                TextFlow::Rows
            } else {
                TextFlow::Columns
            };
        }
        true
    }
}
