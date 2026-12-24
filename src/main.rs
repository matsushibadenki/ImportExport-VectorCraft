use std::{
    env,
    io::{self, Read},
    path::Path,
    process::ExitCode,
};
use vectorcraft_illustrator::{Info, decode_mode, encode_layout, layout::Layout};

fn run() -> Result<Info, Box<dyn std::error::Error + Send + Sync>> {
    let args: Vec<_> = env::args_os().skip(1).collect();
    let [op, src, dst, option, extras @ ..] = args.as_slice() else {
        return Err("Expected command, source, destination and option".into());
    };
    let (src, dst) = (Path::new(src), Path::new(dst));
    let ext = dst
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if extras.len() > 1 || src == dst {
        return Err("Identical source and destination".into());
    }
    match (op.to_str(), ext.as_str(), option.to_str()) {
        (Some("decode"), "svg", Some("text" | "outlines" | "portable")) => {
            decode_mode(src, dst, option == "outlines", option == "text")
        }
        (Some("encode"), "vectorcraft", Some("gzip" | "plain")) => {
            let mut metadata = String::new();
            io::stdin().take(16 << 20).read_to_string(&mut metadata)?;
            let layout = if metadata.is_empty() {
                Layout::default()
            } else if metadata.starts_with('[') {
                Layout {
                    boards: serde_json::from_str(&metadata)?,
                    ..Default::default()
                }
            } else {
                serde_json::from_str(&metadata)?
            };
            encode_layout(
                src,
                dst,
                layout,
                option == "gzip",
                extras.first().map(Path::new),
            )
        }
        _ => Err("Invalid command, destination extension or option".into()),
    }
}

fn main() -> ExitCode {
    match run() {
        Ok(info) => {
            println!("{}", serde_json::to_string(&info).unwrap());
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}
