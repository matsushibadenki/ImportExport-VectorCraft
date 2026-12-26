# ImportExport-VectorCraft for Illustrator 0.10.0

ImportExport-VectorCraft opens and exports VectorCraft (`.vectorcraft`) and PhotoCraft (`.pcraft`) files in one Illustrator panel. This development release targets Apple Silicon Macs. File conversion was tested in Illustrator 2027 (31.0.1). The extension bundles both format converters and processes files locally. Using the installed extension requires only Illustrator.

The panel is available in English, Japanese, and Simplified Chinese.

## Install and use

1. Extract the Mac release ZIP. Keep `Install-ImportExport-VectorCraft.command` and `ImportExport-VectorCraft-macos-arm64.zxp` in the same folder. The ZIP includes sample documents for both formats.
2. Run `Install-ImportExport-VectorCraft.command` from Finder. It installs the extension for the current user and preserves any existing installation. To replace an earlier installation, quit Illustrator and move the extension folder listed below out of the CEP extensions directory before running the installer. Administrator privileges and CEP debug mode are unnecessary.
3. Save any open documents, restart Illustrator, and choose **Window → Extensions → ImportExport-VectorCraft**.
4. Choose **Open** and select a `.vectorcraft` or `.pcraft` file. The panel switches to the file's format. For **Export**, select the target format first. To save the Illustrator document, choose **File → Save As** and select `.ai`. The extension keeps temporary conversion files only for the duration of the operation.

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
- **Export visible artwork only** omits hidden layers and independent hidden artwork from the VectorCraft export. It also omits Illustrator editing data, even when **Keep Illustrator data** is selected. Clipping geometry used by visible artwork is retained. Import behavior is unaffected.

## VectorCraft compatibility

| Feature | Support and limits |
| --- | --- |
| File formats | Reads VectorCraft versions 1–6 using the official library. Exports ordinary artboard documents as version 5, with optional gzip compression, embedded images, and a PNG preview of the first artboard. VectorCraft input and output are limited to 256 MiB each. Infinite canvases are fitted to artwork on import. |
| Layers and artboards | Carries multiple artboards, layer names, nested layers, opacity, blend modes, lock and visibility states, and print settings. Matches Illustrator's duplicate SVG IDs by layer hierarchy and paint order. Preserves matching empty layers and retains artwork in matching hidden layers. A sublayer inside a retained clipping group stays in that group. Layers omitted by SVG and ambiguous matches with ordinary groups can still differ. |
| Editable object appearance | Transfers standard object blend modes for matched artwork, and keeps editable RGB linear and radial gradient stops, offsets, opacity, and midpoints on supported paths. SVG supplies the geometry and placement. Basic clipping groups and dashed strokes remain editable. Documents with supported opacity masks, multiple fills or strokes, linked global swatches, brushes, width profiles, or paint-level effects can use the editing-data codecs. Otherwise the bridge uses the SVG artwork and the available layout information. |
| Editable opacity masks | Preserves vector and gradient mask artwork and supported mask settings, including inversion and unlinking. Masks remain accessible through the Transparency panel. |
| Appearance stacks | Keeps supported solid fills and centered strokes in paint order on one editable path, including linked swatches on those rows. Supported brush strokes, variable-width strokes, and paint-level effects use Illustrator art styles. |
| Brushes and width | Keeps compatible calligraphic and left-to-right art brushes, scatter, pattern and bristle brushes, and asymmetric variable-width points. Applied brushes remain linked to their editable definitions. |
| Tablet brush settings | Scatter preserves the size, spacing, scatter and rotation ranges and their tablet response modes. Pattern preserves Stretch to Fit with vector tiles, spacing, flips and the tablet-controlled scale range. Bristle preserves tip shape, size, length, density, thickness, paint opacity and stiffness. |
| Recorded pen input | Keeps pressure, tilt, bearing, barrel rotation and stylus wheel on compatible editable brush paths. Illustrator uses one-percent positions and 8-bit values for its native curves. A path dictionary keeps every original VectorCraft sample. Matching channels recover those samples at full precision. |
| Live effects | Keeps supported Offset Path, Round Corners and Drop Shadow effects attached to their individual solid fill or stroke, in effect order. Other effects or unsupported settings can open as drawn artwork. The template’s PDF preview can omit paint-level raster effects that remain editable when Illustrator opens the template. |
| Text | Supports horizontal and vertical writing and rectangular area text. Supported RGB text preserves mixed fonts and sizes, color, spacing attributes, paragraph alignment and indents, and rows or columns. The converter rejoins matching SVG fragments and restores original spaces and paragraph breaks. Supported rectangular area text also retains built-in Kinsoku settings, Kinsoku Shori Type, Burasagari, and Bunri-Kinshi. Compatible linked area frames carry their story and frame order through the editable Illustrator template. Complex scripts and typesetting, substituted fonts, ruby, custom Kinsoku sets, character strokes, overflow, and rotated or curved frames can still differ. |
| Color and links | Global process and spot fills and strokes can retain their swatch links and tint values. Editing a shared swatch updates its references. ICC profiles, external links, and other swatch types have format-dependent limits. |
| Change detection | The bridge checks a SHA-256 digest of the normalized VectorCraft document and the Illustrator editing data. If the digest differs after editing or saving in VectorCraft, the bridge imports the current VectorCraft objects for the whole document. |

Keep Illustrator data restores the original editing data for unchanged documents. Shared curves across brush rows on the same path are portable. Independent curves per appearance row, automatically generated pattern corners, settings applied to an individual stroke and unrecognized pen records can require the drawn fallback. Brush renderers can show different scatter placement or bristle texture.

Full-precision recovery is built into the exported path and works independently of the Illustrator snapshot. Save the document as an Illustrator file to retain the path dictionary. If Illustrator changes a channel or the dictionary is removed, the converter uses the current native samples for that channel. Files containing only the rounded native samples carry that precision into VectorCraft.

The Mac smoke test verified matching PNG output for an unchanged Illustrator document with a drop shadow, a nested layer set to Multiply at 73% opacity, and horizontal and vertical area text. A separate test edits a gradient stop in the VectorCraft file model and reads the document back in Illustrator, verifying editable gradients, clipping, dashes, Screen, and opacity after the original editing snapshot becomes stale. An advanced-appearance test edits a mask, an appearance stack, and a linked swatch in the VectorCraft document, reopens it as a new Illustrator document, and checks the editable data after a second export. The live-appearance test changes brush settings, width points and effects in the VectorCraft document, opens them in Illustrator and checks the artwork after re-export. All seven official samples passed the file-reading test. The large Still Life sample timed out in the previous Illustrator regression test.

## Build from source

The build pins specific revisions of the VectorCraft 0.25.3 and craft-libs repositories. The preparation script checks them out locally, applies the included Illustrator appearance, brush and tablet patches, and rewrites the dependency paths. The upstream toolchain is Rust 1.100.0. This development build and its tests also ran on Rust 1.99.1 with `--ignore-rust-version`. [VectorCraft source](https://github.com/storytold/vectorcraft/tree/3be159900a577891583601df400eca7c0ee0ede6) · [craft-libs source](https://github.com/storytold/craft-libs/tree/0b7026e9672bbad2d3af5b10591b78fe47958862)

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

For a combined build, set `PHOTOCRAFT_PACKAGE_DIR` to the Illustrator edition of ImportExport-PhotoCraft. The script also checks the sibling PhotoCraft release folders for that edition. The Photoshop edition has a different scripting interface and is excluded. The 0.10.0 Mac release reuses the Illustrator converter from 0.2.0. To reproduce that build from the older signed ZXP, extract its `photocraft/` directory and set `PHOTOCRAFT_PACKAGE_DIR` to the extracted folder. Without an Illustrator-compatible package, the build contains the VectorCraft converter and hides the format selector.

## Test with Illustrator

After building, launch Illustrator on a Mac and run:

```sh
node scripts/smoke-mac.mjs
node scripts/appearance-mac.mjs
node scripts/advanced-appearance-mac.mjs
node scripts/live-appearance-mac.mjs
node scripts/tablet-brushes-mac.mjs
node scripts/tablet-brushes-mac.mjs --recorded
node scripts/tablet-brushes-mac.mjs --precision
node scripts/samples-mac.mjs
```

The tablet brush test opens editable strokes in Illustrator, exports to VectorCraft, uses VectorCraft's `brush.options` command to edit all three brushes, then verifies the settings in a second Illustrator round trip without an embedded snapshot. The `--recorded` test also verifies all five recorded channels after a path edit in Illustrator and a curve edit in the VectorCraft file. Set `VECTORCRAFT_CLI` if VectorCraft is installed outside the default Applications folder.

The `--precision` test compares non-grid sample positions and values across five trips, including a path with 512 original samples in each channel. Each trip saves and reopens an Illustrator file, then exports current editable artwork without an embedded snapshot.

The Mac ZIP includes `Samples/Tablet-Brushes.vectorcraft` and `Samples/Recorded-Pen-Input.vectorcraft`. Open either sample and visit **Window → Brushes** in Illustrator to inspect the editable definitions. The second sample includes all five recorded curves on each brush path.

These scripts close only the documents opened or created by the tests. After packaging, the following command checks the panel's conversion calls and the bundled executable using simulated Illustrator callbacks.

```sh
node tests/panel.cjs target/extension-macos-arm64
```

With the PhotoCraft package included, open Illustrator and run `swift scripts/illustrator-test.swift tests/photocraft.jsx` to verify export, reimport, layer visibility, and overwrite protection through the shared host code.

## Implementation

The CEP panel passes temporary file paths and layout data between Illustrator and the local Rust converter. The VectorCraft editing-data reader can decode Illustrator's PGF stream into editable VectorCraft objects. For linked area text, the converter distributes the story across the frames on export to VectorCraft. The reverse conversion writes current VectorCraft artwork into an Illustrator template, opens a new unsaved document, and rebuilds supported Appearance rows on the original path. Keep Illustrator data controls whether the original PGF is also saved in the VectorCraft file for unchanged round trips. Outline text and visible-only export use the SVG workflow. The bridge checks SVG sent to Illustrator and reopens each generated VectorCraft file with the official reader before replacing the destination.

See [ROADMAP.md](ROADMAP.md) for the status of Windows packaging, standard Illustrator file menu integration, and improvements to effect and text fidelity.
