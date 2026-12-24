fn main() {
    let bytes = std::fs::read("target/standard.vectorcraft").unwrap();
    let png = vectorcraft_format::preview_checked(&bytes)
        .unwrap()
        .unwrap();
    std::fs::write("target/vectorcraft-preview.png", png).unwrap();
}
