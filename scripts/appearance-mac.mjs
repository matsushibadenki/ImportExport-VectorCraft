// Exercise shared editing features through Illustrator and the VectorCraft file model.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import parseLayout from '../illustrator/layout.js';

const target = 'target/';
const svg = target + 'shared-feature-probe.svg';
const snapshot = target + 'shared-feature-probe-native.svg';
const file = target + 'shared-appearance.vectorcraft';
const bridge = target + 'release/vectorcraft-illustrator';
const run = (program, args, input) =>
  execFileSync(program, args, {input, encoding:'utf8', timeout:90000, maxBuffer:8<<20}).trim();
const ai = script => run('swift', ['scripts/illustrator-test.swift', script]);
const source = ai('tests/appearance-fixture.jsx');
assert(source.startsWith('ok:'), source);
const layout = parseLayout(source.slice(3));
assert(layout.appearances.some(record => record.name === 'Blend object' && record.blend === 'SCREEN'));
assert(layout.appearances.some(record => record.name === 'Ramp' && record.fill.stops.length === 3));
assert(layout.appearances.some(record => record.name === 'Clip group' && record.clip));

const report = JSON.parse(run(bridge, ['encode', svg, file, 'plain', snapshot], JSON.stringify(layout)));
assert.deepEqual(report.warnings, []);
const bytes = fs.readFileSync(file);
const offset = bytes.indexOf('\x00VCBLOBS\x00');
const doc = JSON.parse(bytes.subarray(0, offset < 0 ? undefined : offset).toString('utf8'));
const shapes = doc.document.layers.flatMap(layer => layer.kind.children);
const ramp = shapes.find(shape => shape.name === 'Ramp');
const stops = ramp.appearance.items.find(item => item.kind === 'fill').paint.gradient.stops;
assert.equal(stops.length, 3);
assert(Math.abs(stops[0].midpoint - 0.3) < 1e-5);
assert(shapes.some(shape => shape.name === 'Blend object' && shape.blend === 'Screen'));
assert(shapes.some(shape => shape.name === 'Clip group' && shape.kind.clip));
assert.equal(shapes.find(shape => shape.name === 'Radial').appearance.items[0].paint.gradient.kind, 'Radial');

// Change one editable stop using the VectorCraft model so the private Illustrator snapshot is stale.
stops[0].color.g = 102 / 255;
fs.writeFileSync(file, Buffer.concat([
  Buffer.from(JSON.stringify(doc)),
  offset < 0 ? Buffer.alloc(0) : bytes.subarray(offset),
]));
const decoded = JSON.parse(run(bridge, ['decode', file, target+'appearance-back.svg', 'text']));
assert.equal(decoded.native, false);
assert(decoded.warnings.some(warning => warning.includes('Artwork changed')));
const check = target + 'appearance-check.jsx';
fs.writeFileSync(check, '#include "../illustrator/host.jsx"\nvar appearanceInfo='+JSON.stringify(decoded)+';\n'+fs.readFileSync('tests/appearance-check.jsx','utf8'));
const result = ai(check);
assert(result.startsWith('ok:'), result);
console.log(result);
