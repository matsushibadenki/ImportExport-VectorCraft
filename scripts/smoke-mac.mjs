// Launch with Illustrator running. The fixture creates and closes only test documents.
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {strict as assert} from 'node:assert';
import parseLayout from '../illustrator/layout.js';
const run=(command,args,input)=>execFileSync(command,args,{encoding:'utf8',input,timeout:90000,maxBuffer:8<<20}).trim();
const ai=file=>run('swift',['scripts/illustrator-test.swift',file]);
const convert=(...args)=>run('target/release/vectorcraft-illustrator',args);
const serialized=process.argv.includes('--repeat')?fs.readFileSync('target/test-layout.txt','utf8').trim():ai('tests/fixture.jsx');
assert(serialized.startsWith('ok:'),serialized);
fs.writeFileSync('target/test-layout.txt',serialized);
const layout=parseLayout(serialized.slice(3));
assert.equal(layout.frames.filter(f=>f.rect).length,2);
assert.equal(layout.layers.length,3);
for (const native of [true,false]){
  const name=native?'roundtrip':'standard';
  const base='target/'+name;
  const options=native?['gzip','target/source-data.svg']:['plain'];
  console.log(run('target/release/vectorcraft-illustrator',['encode','target/artwork.svg',base+'.vectorcraft',...options],JSON.stringify(layout)));
  const info=JSON.parse(convert('decode',base+'.vectorcraft',base+'.svg','text'));
  assert.equal(info.native,native);
  assert.deepEqual(info.boards,layout.boards);
  fs.writeFileSync(base+'.jsx','#include "../illustrator/host.jsx"\nvar testName="'+name+'",info='+JSON.stringify(info)+';\n'+fs.readFileSync('tests/check.jsx','utf8'));
  const response=ai(base+'.jsx');
  console.log(name,response);
  assert.match(response,/^ok:\d+(,0)?;2;文字;背景;2;画板二;2;図形;73;BlendModes\.MULTIPLY;/);
  assert(response.includes('v_box;TextOrientation.VERTICAL;TextType.AREATEXT;160;260'));
  assert(response.includes('body;TextOrientation.HORIZONTAL;TextType.AREATEXT;230;90'));
  if(native) assert(fs.readFileSync('target/before.png').equals(fs.readFileSync(base+'.png')));
  else {
    run("cargo",["run","--quiet","--locked","--offline","--release","--ignore-rust-version","--example","check_preview"]);
  }
}
