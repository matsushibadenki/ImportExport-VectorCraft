# ImportExport-VectorCraft for Illustrator 0.2.0

ImportExport-VectorCraft opens and exports VectorCraft (`.vectorcraft`) and PhotoCraft (`.pcraft`) files in one Illustrator panel. This development release targets Apple Silicon Macs. File conversion was tested in Illustrator 2027 (31.0.1). The extension bundles both format converters and processes files locally. Using the installed extension requires only Illustrator.

The panel is available in English, Japanese, and Simplified Chinese.

## Install and use

1. Extract the Mac release ZIP. Keep `Install-ImportExport-VectorCraft.command` and `ImportExport-VectorCraft-macos-arm64.zxp` in the same folder. The ZIP includes sample documents for both formats.
2. Run `Install-ImportExport-VectorCraft.command` from Finder. It installs the extension for the current user and preserves any existing installation. To replace an earlier installation, quit Illustrator and move the extension folder listed below out of the CEP extensions directory before running the installer. Administrator privileges and CEP debug mode are unnecessary.
3. Save any open documents, restart Illustrator, and choose **Window → Extensions → ImportExport-VectorCraft**.
4. Select `.vectorcraft` or `.pcraft` under **Format**, then choose **Open** or **Export**. To save the Illustrator document, choose **File → Save As** and select `.ai`. The extension keeps temporary conversion files only for the duration of the operation.

The development ZXP uses a self-signed certificate. The bundled converter has an ad hoc signature and has not been notarized by Apple. Managed Mac policies may restrict installation or execution. The installer and package signature were verified in an isolated user directory. Panel activation after restarting Illustrator was outside that test.

To uninstall, quit Illustrator and move this folder out of the CEP extensions directory.

```text
~/Library/Application Support/Adobe/CEP/extensions/io.vectorcraft.bridge.illustrator
```

## PhotoCraft

PhotoCraft export renders the active Illustrator artboard at 72 ppi in 8-bit RGB and embeds its ICC profile. Open creates an Illustrator RGB document with embedded raster artwork. Shapes, effects, and vertical or horizontal text remain visible as pixels. Keep the original Illustrator document available for editing paths, text, or live effects.

Enable **Separate layers** to retain top-level layer names, stacking order, and visibility where supported. This option can include hidden artwork. If separate layers cannot match the original appearance, the extension can use a merged image. On export, the individual images are retained in a hidden group when the merged image is needed. Exports require a new filename.

The integrated Apple Silicon build uses the existing ImportExport-PhotoCraft package and its converter. [PhotoCraft upstream source](https://github.com/storytold/photocraft/tree/f1707fe6d3c058b392aa10fcef045ddaaa404780)

## VectorCraft conversion options

- **Keep Illustrator data** is enabled by default. On export, it embeds Illustrator's private editing data alongside the VectorCraft objects. On import, it restores that data when the document matches the saved copy. The embedded data may include hidden artwork and original text. Turn this option off when opening files from untrusted sources or exporting files that should omit private editing data.
- **Outline text** converts text to paths and disables the use of Illustrator editing data. To preserve the intended shape, make sure the document's fonts are available before converting.
- **Use gzip on export** compresses the resulting VectorCraft file.

## VectorCraft compatibility

| Feature | Support and limits |
| --- | --- |
| File formats | Reads VectorCraft versions 1–6 using the official library. Exports ordinary artboard documents as version 5, with optional gzip compression, embedded images, and a PNG preview of the first artboard. VectorCraft input and output are limited to 256 MiB each. Infinite canvases are fitted to artwork on import. |
| Layers and artboards | Carries multiple artboards, layer names, nested layers, opacity, blend modes, lock and visibility states, and print settings. Empty or hidden layers omitted by SVG, duplicate layer names, and mixed stacking order may differ after conversion. |
| Effects | The bridge can restore live Illustrator effects from the saved editing data when the artwork is unchanged. Portable conversion depends on SVG support. Effects such as drop shadows may be rasterized. |
| Text | Supports horizontal and vertical writing and rectangular area text. Font substitutions, spacing, Japanese line-breaking rules, tate-chu-yoko, ruby, mixed formatting, rotation, overflow, threaded frames, and curved frames may differ. |
| Color and links | Portable conversion uses SVG color representations. Preservation of ICC profiles, spot colors, CMYK values, and external links is limited. |
| Change detection | The bridge checks a SHA-256 digest of the normalized VectorCraft document and the Illustrator editing data. If the digest differs after editing or saving in VectorCraft, the bridge imports the current VectorCraft objects for the whole document. |

The Mac smoke test verified matching PNG output for an unchanged Illustrator document with a drop shadow, a nested layer set to Multiply at 73% opacity, and horizontal and vertical area text. Seven official VectorCraft samples also opened successfully in Illustrator.

## Build from source

The build pins specific revisions of the VectorCraft 0.25.3 and craft-libs repositories. The preparation script checks them out locally and rewrites the dependency paths. The upstream toolchain is Rust 1.100.0. This development build and its tests also ran on Rust 1.99.1 with `--ignore-rust-version`. [VectorCraft source](https://github.com/storytold/vectorcraft/tree/3be159900a577891583601df400eca7c0ee0ede6) · [craft-libs source](https://github.com/storytold/craft-libs/tree/0b7026e9672bbad2d3af5b10591b78fe47958862)

Run the following commands with Git, Node.js, and Rust available.

```sh
node scripts/prepare.mjs
cargo build --release --locked
cargo test --release --locked
```

For packaging, put the Adobe signing tool at `target/tools/ZXPSignCmd` on Mac or `target/tools/ZXPSignCmd.exe` on Windows. You can also set `ZXP_SIGN_CMD` to its path. Set `ZXP_CERT` and `ZXP_PASSWORD` to use your own PKCS#12 signing certificate. When no certificate is supplied, the script generates a temporary development certificate. [Adobe ZXPSignCmd](https://github.com/Adobe-CEP/CEP-Resources/tree/master/ZXPSignCMD/4.1.3)

```sh
node scripts/package.mjs
```

The package is written to `dist/` and includes dependency license notices. Windows packaging uses the shared CEP panel, ExtendScript, and Rust converter with the MSVC toolchain. The Windows and Intel Mac releases are pending host testing.

The package script includes PhotoCraft when it finds a built ImportExport-PhotoCraft package in the sibling `PhotoCraft/dist/ImportExport-PhotoCraft` folder on macOS or `PhotoCraft/dist/windows/ImportExport-PhotoCraft` on Windows. Set `PHOTOCRAFT_PACKAGE_DIR` to use a package from a different path. Without a PhotoCraft package, the build contains the VectorCraft converter and hides the format selector. Build the matching PhotoCraft package first to reproduce the combined release.

## Test with Illustrator

After building, launch Illustrator on a Mac and run:

```sh
node scripts/smoke-mac.mjs
node scripts/samples-mac.mjs
```

These scripts close only the documents opened or created by the tests. After packaging, the following command checks the panel's conversion calls and the bundled executable using simulated Illustrator callbacks.

```sh
node tests/panel.cjs target/extension-macos-arm64
```

With the PhotoCraft package included, open Illustrator and run `swift scripts/illustrator-test.swift tests/photocraft.jsx` to verify export, reimport, layer visibility, and overwrite protection through the shared host code.

## Implementation

The CEP panel passes temporary file paths and layout data between Illustrator and the local Rust converter. For round trips, the bridge preserves Illustrator's PGF data as separate CDATA blocks. When importing portable artwork, it checks the intermediate SVG for active content and external references. The bridge reopens each generated VectorCraft file with the official reader before replacing the destination.

See [ROADMAP.md](ROADMAP.md) for the status of Windows packaging, standard Illustrator file menu integration, and improvements to effect and text fidelity.
