import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import parseLayout from '../illustrator/layout.js';

const precise = process.argv.includes('--precision');
const recorded = precise || process.argv.includes('--recorded');
const workspace = fs.mkdtempSync(path.join('target', recorded ? 'pen-input-' : 'tablet-brushes-'));
const bridge = 'target/release/vectorcraft-illustrator';
const vectorcraft = process.env.VECTORCRAFT_CLI || '/Applications/VectorCraft.app/Contents/MacOS/vectorcraft-cli';
const marker = Buffer.from('\0VCBLOBS\0');
const brushNames = ['Transfer Scatter', 'Transfer Pattern', 'Transfer Bristle'];
const pathNames = ['ScatterLine', 'PatternLine', 'BristleLine'];
const tileNames = ['ScatterTile', 'PatternSide', 'PatternOuter', 'PatternInner', 'PatternStart', 'PatternEnd'];
const tileColors = ['000000', '137a91', '17945f', '1751a6', 'e17e29', 'bc2a5b'];
const testEnv = precise ? {...process.env, VECTORCRAFT_AI_TEST_TIMEOUT:'240'} : process.env;
const run = (program, args, input) =>
  execFileSync(program, args, {input, encoding:'utf8', timeout:precise ? 270000 : 90000, env:testEnv, maxBuffer:8<<20}).trim();
const convert = (args, input) => JSON.parse(run(bridge, args, input));

function read(file) {
  const bytes = fs.readFileSync(file);
  const offset = bytes.indexOf(marker);
  return {
    metadata: JSON.parse(bytes.subarray(0, offset < 0 ? bytes.length : offset).toString('utf8')),
    blobs: offset < 0 ? Buffer.alloc(0) : bytes.subarray(offset),
  };
}

function write(file, data) {
  fs.writeFileSync(file, Buffer.concat([Buffer.from(JSON.stringify(data.metadata)), data.blobs]));
}

function named(file, name) {
  const nodes = file.metadata.document.layers.flatMap(layer => layer.kind.children);
  const node = nodes.find(node => node.name === name);
  assert(node?.kind.type === 'path', name + ' must remain a path');
  return node;
}

function near(actual, expected) {
  assert(Math.abs(actual - expected) < 1e-4, `expected ${expected}, received ${actual}`);
}

function penCurves(index, edited) {
  const positions = precise ? [0, .2431678901234567, .5361928374659187, .7922222283333444, 1] : [0, .24, .53, .79, 1];
  const points = values => {
    const samples = values.map((value, i) => [
      positions[i], precise ? value + .0001728394056173 * (i+1) : value
    ]);
    if (!precise || index !== 0) return {points:samples};
    // A dense path exercises every channel at VectorCraft's sample limit.
    let segment = 0;
    return {points:Array.from({length:512}, (_, sample) => {
      const t = sample / 511;
      while (t > samples[segment+1][0]) segment++;
      const [[start, a], [end, b]] = samples.slice(segment, segment+2);
      return [t, a + (b-a) * ((t-start) / (end-start))];
    })};
  };
  return {
    pressure:points([.12+index*.09, edited ? .58 : .91, .32, .86, .24]),
    wheel:points([.09, .35, edited ? .84 : .74, .63, .26]),
    tilt:points([.14, .45, .81-index*.12, .67, edited ? .44 : .31]),
    bearing:points([166, 186, 216, 194, 171]),
    rotation:points([-110, -20, 70, 151, edited ? 190 : 210]),
  };
}

function verifyPen(stroke, curves, name) {
  for (const [channel, expected] of Object.entries(curves)) {
    const measured = stroke[channel]?.points;
    if (precise) {
      assert.deepEqual(measured, expected.points, name + ' ' + channel + ' exact samples');
      continue;
    }
    assert.equal(measured?.length, expected.points.length, name + ' ' + channel + ' samples');
    const degrees = channel === 'bearing' || channel === 'rotation';
    for (const [i, [t, value]] of expected.points.entries()) {
      assert(Math.abs(measured[i][0] - t) <= .05, `${name} ${channel} sample ${i} position: ${measured[i][0]} vs ${t}`);
      assert(Math.abs(measured[i][1] - value) <= (degrees ? 1.5 : .006), `${name} ${channel} sample ${i} value: ${measured[i][1]} vs ${value}`);
    }
  }
}

function verifyTile(node, index) {
  const find = art => art.name === tileNames[index] ? art :
    (art.kind.children || []).map(find).find(Boolean);
  assert(node, 'missing tile ' + tileNames[index]);
  const tile = find(node);
  assert(tile?.kind.type === 'path', 'missing editable artwork for ' + tileNames[index]);
  const color = tile.appearance.items[0].paint.color;
  assert.equal(color.model, 'rgb');
  ['r', 'g', 'b'].forEach((channel, i) => near(color[channel], parseInt(tileColors[index].slice(2*i, 2*i+2), 16) / 255));
}

function roundtrip(file, key) {
  const base = path.join(workspace, key);
  const info = convert(['decode', file, base+'.svg', 'portable', base+'.ait']);
  assert(info.editable_ai, JSON.stringify(info.warnings));
  const jsx = path.join(workspace, 'reopen.jsx');
  fs.writeFileSync(jsx, '#include "../../illustrator/host.jsx"\nvar fileName=' + JSON.stringify(key) +
    ';\nvar info=' + JSON.stringify(info) + ';\nvar recorded=' + recorded +
    ';\nvar precise=' + precise +
    ';\n' + fs.readFileSync('tests/tablet-brushes-check.jsx', 'utf8'));
  const response = run('swift', ['scripts/illustrator-test.swift', jsx]);
  assert(response.startsWith('ok:'), response);
  const layout = parseLayout(response.slice(3));
  layout.discard_illustrator_snapshot = true;
  const next = base+'.vectorcraft';
  const report = convert(['encode', base+'-check.svg', next, 'plain', base+'-source.svg'], JSON.stringify(layout));
  assert(report.editable_ai, JSON.stringify(report.warnings));
  assert.equal(report.native, false);
  return read(next);
}

function verify(file, expected, edited = false) {
  for (const [index, name] of pathNames.entries()) {
    const items = named(file, name).appearance.items;
    assert.deepEqual(items.map(item => [item.kind, item.brush]), [['stroke', brushNames[index]]]);
    if (recorded) verifyPen(items[0], penCurves(index, edited), name);
  }
  const [scatter, pattern, bristle] = brushNames.map(name =>
    file.metadata.document.unknown.brushes.find(brush => brush.name === name));
  assert.equal(scatter.type, 'scatter');
  assert.deepEqual(scatter.modes, expected.scatterModes);
  for (const [field, range] of Object.entries(expected.scatterRanges)) {
    scatter[field].forEach((value, i) => near(value, range[i]));
  }
  assert.equal(scatter.rotation_relative_to_path, true);
  verifyTile(scatter.art, 0);
  assert.equal(pattern.type, 'pattern');
  near(pattern.scale, expected.patternScale[0]);
  near(pattern.scale_max, expected.patternScale[1]);
  near(pattern.spacing, 12);
  assert.equal(pattern.scale_mode, expected.patternMode);
  assert.equal(pattern.fit, 'stretch');
  assert.equal(pattern.flip_across, true);
  ['side', 'outer_corner', 'inner_corner', 'start', 'end'].forEach((role, index) => verifyTile(pattern[role], index+1));
  const frame = pattern.side_frame;
  assert(frame, 'missing explicit pattern frame');
  near(frame.x1 - frame.x0, 16);
  near(frame.y1 - frame.y0, 12);
  assert.equal(bristle.type, 'bristle');
  assert.equal(bristle.shape, expected.bristleShape);
  for (const [key, value] of Object.entries(expected.bristleValues)) near(bristle[key], value);
}

let complete = false;
try {
  const seed = path.join(workspace, 'seed.vectorcraft');
  convert(['encode', 'tests/tablet-brushes.svg', seed, 'plain']);
  const input = read(seed);
  const [art, side, outer, inner, start, end] = tileNames.map(name => named(input, name));
  const settings = {
    scatterModes: ['pressure', 'tilt', 'bearing', 'rotation'],
    scatterRanges: {size:[75,135], spacing:[70,130], scatter:[-65,80], rotation:[-40,55]},
    patternScale: [78,145],
    patternMode: 'stylusWheel',
    bristleShape: 'flatFan',
    bristleValues: {size:3.5 * 72 / 25.4, length:120, density:35, thickness:45, opacity:65, stiffness:62},
  };
  const doc = input.metadata.document;
  for (const layer of doc.layers) layer.kind.children = layer.kind.children.filter(node => !tileNames.includes(node.name));
  doc.unknown = {...doc.unknown, brushes:[
    {name:brushNames[0], type:'scatter', art, modes:settings.scatterModes, ...settings.scatterRanges,
      rotation_relative_to_path:true, colorization:{method:'tints'}},
    {name:brushNames[1], type:'pattern', side, side_frame:{x0:-1, y0:0, x1:15, y1:12}, outer_corner:outer, inner_corner:inner, start, end,
      scale:settings.patternScale[0], scale_max:settings.patternScale[1], scale_mode:settings.patternMode,
      spacing:12, fit:'stretch', flip_along:false, flip_across:true, colorization:{method:'none'}},
    {name:brushNames[2], type:'bristle', shape:settings.bristleShape, ...settings.bristleValues},
  ]};
  pathNames.forEach((name, index) => {
    const stroke = named(input, name).appearance.items[0];
    stroke.brush = brushNames[index];
    if (recorded) Object.assign(stroke, penCurves(index, false));
  });
  write(seed, input);
  const first = roundtrip(seed, 'first');
  verify(first, settings);
  if (precise) console.log('Illustrator save and reopen 1/5 verified.');

  // Rebuild fresh Illustrator data after editing VectorCraft's brush definitions.
  settings.scatterModes = ['tilt', 'pressure', 'rotation', 'bearing'];
  settings.scatterRanges.size = [69, 158];
  settings.patternScale = [90, 173];
  settings.patternMode = 'pressure';
  settings.bristleShape = 'roundAngle';
  settings.bristleValues.stiffness = 80;
  const edited = path.join(workspace, 'edited.vectorcraft');
  const options = [
    {modes:settings.scatterModes, size:settings.scatterRanges.size},
    {scale:90, scale_max:173, scale_mode:'pressure'},
    {shape:settings.bristleShape, stiffness:80},
  ];
  const commands = options.map((params, i) => ({command:'brush.options', params:{name:brushNames[i], params}}));
  commands.push({command:'file.saveAs', params:{path:path.resolve(edited)}});
  run(vectorcraft, ['--safe-mode', 'run', '--in', path.join(workspace, 'first.vectorcraft'), '--commands', '-'],
    JSON.stringify(commands));
  const revised = read(edited);
  verify(revised, settings);
  if (recorded) {
    pathNames.forEach((name, index) => Object.assign(named(revised, name).appearance.items[0], penCurves(index, true)));
    write(edited, revised);
  }
  let returned = roundtrip(edited, 'returned');
  verify(returned, settings, recorded);
  if (precise) {
    console.log('Illustrator save and reopen 2/5 verified.');
    const previous = path.join(workspace, 'again.vectorcraft');
    for (let i=1; i<=3; i++) {
      write(previous, returned);
      returned = roundtrip(previous, 'repeat-'+i);
      verify(returned, settings, true);
      console.log(`Illustrator save and reopen ${i+2}/5 verified.`);
    }
  }
  write(recorded ?
    'target/pen-input-roundtrip.vectorcraft' : 'target/tablet-brushes-roundtrip.vectorcraft', returned);
  complete = true;
  console.log(precise ? 'Verified exact values across five Illustrator save and reopen cycles.' :
    recorded ? 'Verified editable brush paths with five recorded pen channels and curve edits.' :
    'Verified editable scatter, pattern, and bristle brushes and the changed tablet response settings.');
} finally {
  if (complete) fs.rmSync(workspace, {recursive:true, force:true});
  else console.error('Test artwork retained in ' + workspace);
}
