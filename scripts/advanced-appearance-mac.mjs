import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import parseLayout from '../illustrator/layout.js';

const dir = 'target/';
const bridge = dir + 'release/vectorcraft-illustrator';
const original = dir + 'advanced-appearance.svg';
const file = dir + 'advanced-appearance.vectorcraft';
const snapshot = dir + 'advanced-appearance-native.svg';
const template = dir + 'advanced-back.ait';
const global = 'Brand, 青:青 | 青';
const run = (program, args, input) =>
  execFileSync(program, args, {input, encoding:'utf8', timeout:90000, maxBuffer:8<<20}).trim();
const ai = script => run('swift', ['scripts/illustrator-test.swift', script]);
const source = ai('tests/advanced-appearance-fixture.jsx');
assert(source.startsWith('ok:'), source);
const layout = parseLayout(source.slice(3));
const report = JSON.parse(run(bridge, ['encode', original, file, 'plain', snapshot], JSON.stringify(layout)));
assert.deepEqual(report.warnings, []);
assert(report.editable_ai, JSON.stringify(report.warnings));

const bytes = fs.readFileSync(file);
const offset = bytes.indexOf('\x00VCBLOBS\x00');
const doc = JSON.parse(bytes.subarray(0, offset < 0 ? undefined : offset).toString('utf8'));
function* walk(nodes) {
  for (const node of nodes) {
    yield node;
    if (node.kind.children) yield* walk(node.kind.children);
  }
}
const nodes = [...walk(doc.document.layers)];
const node = name => {
  const found = nodes.find(shape => shape.name === name);
  assert(found, name + ' was not imported');
  return found;
};
const stack = node('Editable Stack');
assert.equal(stack.kind.type, 'path');
assert.deepEqual(stack.appearance.items.map(row => row.kind), ['fill','stroke','fill','stroke']);
assert.equal(stack.appearance.items[1].width, 12);
assert.equal(stack.appearance.items[3].width, 4);
assert.equal(node('Separate shapes').kind.children.length, 2);

const mask = node('Masked').mask;
assert(mask.clip && !mask.invert && !mask.disabled);
const maskArt = [...walk([mask.art])].find(shape => shape.name === 'maskArt');
assert.equal(maskArt.kind.type, 'path');
assert.equal(maskArt.appearance.effects, undefined);
const maskStops = maskArt.appearance.items[0].paint.gradient.stops;
assert.equal(maskStops.length, 2);

const brand = doc.document.swatches.find(swatch => swatch.name === global);
const spot = doc.document.swatches.find(swatch => swatch.name === 'Print Orange');
assert(brand.global && !brand.spot && spot.global && spot.spot);
const fillA = node('Linked A').appearance.items.find(item => item.kind === 'fill').paint;
const fillB = node('Linked B').appearance.items.find(item => item.kind === 'fill').paint;
const strokeB = node('Linked B').appearance.items.find(item => item.kind === 'stroke').paint;
assert.equal(fillA.swatch, global);
assert.equal(stack.appearance.items[2].paint.swatch, global);
assert.equal(fillB.swatch, global);
assert(Math.abs(fillB.tint - 0.65) < 1e-5);
assert.equal(strokeB.swatch, 'Print Orange');
assert.equal(node('Unlinked').appearance.items[0].paint.swatch, undefined);

// Edit the current document model as an editor would, so the private snapshot is stale.
stack.appearance.items[3].width = 5;
maskStops[1].color.r = maskStops[1].color.g = maskStops[1].color.b = 0.25;
mask.invert = true;
mask.linked = false;
// Change the mask's named gradient definition too when Illustrator linked it.
const gradientSwatch = doc.document.swatches.find(swatch => swatch.name === maskArt.appearance.items[0].paint.swatch);
if (gradientSwatch) gradientSwatch.paint.gradient.stops[1].color = maskStops[1].color;
brand.paint.color.g = 135 / 255;
fillA.color.g = 135 / 255;
fillB.color.g = 1 - (1 - 135 / 255) * fillB.tint;
const linkedRow = stack.appearance.items[2].paint;
linkedRow.color.g = 1 - (1 - 135 / 255) * linkedRow.tint;
fs.writeFileSync(file, Buffer.concat([
  Buffer.from(JSON.stringify(doc)),
  offset < 0 ? Buffer.alloc(0) : bytes.subarray(offset),
]));
const info = JSON.parse(run(bridge, ['decode', file, dir+'advanced-back.svg', 'text', template]));
assert(info.editable_ai, JSON.stringify(info.warnings));
assert.equal(info.native, false);
assert(info.warnings.some(warning => warning.includes('Artwork changed')));
const check = dir + 'advanced-appearance-check.jsx';
fs.writeFileSync(check, '#include "../illustrator/host.jsx"\nvar info='+JSON.stringify(info)+';\n'+
  fs.readFileSync('tests/advanced-appearance-check.jsx','utf8'));
const result = ai(check);
assert(result.startsWith('ok:'), result);

// Re-export the actual Illustrator document so assertions cover the native rows,
// mask flags and links that Illustrator accepted from the new template.
const reencoded = dir + 'advanced-roundtrip.vectorcraft';
const currentLayout = parseLayout(result.slice(3));
currentLayout.discard_illustrator_snapshot = true;
const finalReport = JSON.parse(run(bridge, ['encode', dir+'advanced-checked.svg', reencoded, 'plain', dir+'advanced-checked-native.svg'],
  JSON.stringify(currentLayout)));
assert.deepEqual(finalReport.warnings, []);
assert(finalReport.editable_ai, JSON.stringify(finalReport.warnings));
assert.equal(finalReport.native, false);
const roundtrip = JSON.parse(fs.readFileSync(reencoded).toString('utf8').split('\x00VCBLOBS\x00')[0]);
const all = [...walk(roundtrip.document.layers)];
const restored = all.find(shape => shape.name === 'Editable Stack');
assert.deepEqual(restored.appearance.items.map(row => row.kind), ['fill','stroke','fill','stroke']);
assert.equal(restored.appearance.items[1].width, 12);
assert.equal(restored.appearance.items[3].width, 5);
const artifact = all.find(shape => shape.mask);
assert(artifact.mask.clip && artifact.mask.invert && !artifact.mask.linked);
const editedMask = [...walk([artifact.mask.art])].find(shape => shape.name === 'maskArt');
const stops = editedMask.appearance.items[0].paint.gradient.stops;
assert.equal(restored.appearance.items[2].paint.swatch, global);
assert(Math.abs(restored.appearance.items[2].paint.tint - 0.82) < 1e-5);
assert(Math.abs(stops.at(-1).color.r - 0.25) < 0.015);
console.log('Native Illustrator opacity mask, ordered fills and strokes, global swatch and spot tint verified.');
