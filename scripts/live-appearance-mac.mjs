import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import parseLayout from '../illustrator/layout.js';

const workspace = fs.mkdtempSync(path.join('target', 'live-appearance-'));
const bridge = 'target/release/vectorcraft-illustrator';
const seed = path.join(workspace, 'seed.vectorcraft');
const marker = Buffer.from('\0VCBLOBS\0');
const run = (program, args, input) =>
  execFileSync(program, args, {input, encoding:'utf8', timeout:90000, maxBuffer:8<<20}).trim();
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
function effect(id, params) {
  return {id, params, visible:true};
}

let complete = false;
try {
  convert(['encode', 'tests/live-appearance.svg', seed, 'plain']);
  const input = read(seed);
  const doc = input.metadata.document;
  const brushArt = named(input, 'BrushArt');
  const originalVariable = [[0,.27,.68], [.41,1.48,1.05], [1,.24,.1]];
  doc.layers[0].kind.children = doc.layers[0].kind.children.filter(node => node !== brushArt);
  doc.unknown = {...doc.unknown, brushes:[
    {name:'Transfer Pen', type:'calligraphic', angle:32, roundness:53, size:11},
    {name:'Transfer Ribbon', type:'art', art:brushArt, direction:'leftToRight',
      scale:{mode:'stretch'}, width:95, colorization:{method:'tints'}},
  ]};
  named(input,'Variable').appearance.items[0].profile = {points:originalVariable};
  const brushedStroke = named(input,'Calligraphy').appearance.items[0];
  brushedStroke.brush = 'Transfer Pen';
  brushedStroke.effects = [effect('stylize.dropShadow',{
    mode:'multiply', opacity:30, blur:4, x:2, y:3, color:'#171717',
  })];
  named(input,'ArtBrush').appearance.items[0].brush = 'Transfer Ribbon';
  const [fill,stroke] = named(input,'Effects').appearance.items;
  fill.effects = [
    effect('path.offsetPath',{offset:9, joins:'miter', miterLimit:4}),
    effect('stylize.dropShadow',{mode:'multiply', opacity:42, blur:6, x:3, y:4, color:'#202025'}),
  ];
  stroke.effects = [effect('stylize.roundCorners',{radius:12})];
  write(seed,input);

  function roundtrip(file, key) {
    const base = path.join(workspace,key);
    const info = convert(['decode',file,base+'.svg','portable',base+'.ait']);
    assert(info.editable_ai, JSON.stringify(info.warnings));
    const jsx = path.join(workspace,'reopen.jsx');
    fs.writeFileSync(jsx, '#include "../../illustrator/host.jsx"\nvar fileName='+JSON.stringify(key)+';\nvar info='+
      JSON.stringify(info)+';\n'+fs.readFileSync('tests/live-appearance-check.jsx','utf8'));
    const response = run('swift',['scripts/illustrator-test.swift',jsx]);
    assert(response.startsWith('ok:'), response);
    const layout = parseLayout(response.slice(3));
    layout.discard_illustrator_snapshot = true;
    const next = base+'.vectorcraft';
    const report = convert(['encode',base+'-check.svg',next,'plain',base+'-source.svg'],JSON.stringify(layout));
    assert(report.editable_ai, JSON.stringify(report.warnings));
    assert.equal(report.native,false);
    return read(next);
  }

  function verify(file, width, offset, radius, angle, weight, shadowOpacity) {
    const points = named(file,'Variable').appearance.items[0].profile.points;
    assert.equal(points.length, width.length);
    for (let i=0; i<points.length; i++) points[i].forEach((value,j) => near(value,width[i][j]));
    const pen = named(file,'Calligraphy').appearance.items[0];
    assert.equal(pen.brush,'Transfer Pen');
    near(pen.width, weight);
    assert.deepEqual(pen.effects.map(effect=>effect.id),['stylize.dropShadow']);
    assert.equal(named(file,'ArtBrush').appearance.items[0].brush,'Transfer Ribbon');
    const brushes = file.metadata.document.unknown.brushes;
    near(brushes.find(brush => brush.name==='Transfer Pen').angle,angle);
    const ribbon = brushes.find(brush => brush.name==='Transfer Ribbon');
    assert.equal(ribbon.type,'art');
    assert(ribbon.art);
    near(ribbon.width,95);
    const layers = named(file,'Effects').appearance.items;
    assert.deepEqual(layers.map(item=>item.kind),['fill','stroke']);
    assert.deepEqual(layers.map(item=>item.effects.map(effect=>effect.id)),[
      ['path.offsetPath','stylize.dropShadow'],['stylize.roundCorners'],
    ]);
    near(layers[0].effects[0].params.offset,offset);
    near(layers[0].effects[1].params.opacity,shadowOpacity);
    near(layers[1].effects[0].params.radius,radius);
  }

  const first = roundtrip(seed,'first');
  verify(first,originalVariable,9,12,32,1.8,42);

  // Change the current editable model and build a fresh Illustrator document from that model.
  // The original Illustrator snapshot is absent from the source file.
  const changedWidth = [[0,.4,.88], [.41,1.75,.83], [1,.42,.22]];
  const brushes = first.metadata.document.unknown.brushes;
  brushes.find(brush => brush.name==='Transfer Pen').angle = 51;
  named(first,'Calligraphy').appearance.items[0].width = 2.3;
  named(first,'Variable').appearance.items[0].profile.points = changedWidth;
  const editedEffects = named(first,'Effects').appearance.items;
  editedEffects[0].effects[0].params.offset = 6;
  editedEffects[0].effects[1].params.opacity = 59;
  editedEffects[1].effects[0].params.radius = 16;
  const edited = path.join(workspace,'edited.vectorcraft');
  write(edited,first);
  const returned = roundtrip(edited,'returned');
  verify(returned,changedWidth,6,16,51,2.3,59);
  // Leave the verified interchange document in target for inspection or packaging.
  fs.copyFileSync(path.join(workspace,'returned.vectorcraft'),'target/live-appearance-roundtrip.vectorcraft');
  complete = true;
  console.log('Native Illustrator brushes, asymmetric width points, and effects on fill and stroke verified after editing.');
} finally {
  if (complete) fs.rmSync(workspace,{recursive:true,force:true});
  else console.error('Test artwork retained in ' + workspace);
}
