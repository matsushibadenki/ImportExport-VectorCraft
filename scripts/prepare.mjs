// Use shallow checkouts instead of fetching several GB of historical binary fixtures.
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const revisions = {
  vectorcraft:'3be159900a577891583601df400eca7c0ee0ede6',
  'craft-libs':'0b7026e9672bbad2d3af5b10591b78fe47958862'
};
for (const [name,rev] of Object.entries(revisions)) {
  const dir='upstream/'+name;
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir,{recursive:true});
    const git=(...args)=>execFileSync('git',['-C',dir,...args],{stdio:'inherit'});
    git('init');
    git('fetch','--depth=1','https://github.com/storytold/'+name+'.git',rev);
    git('checkout','--detach',rev);
  }
  const head=execFileSync('git',['-C',dir,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
  if(head!==rev) throw Error('Unexpected revision in '+dir);
}
const root='upstream/craft-libs/';
const paths=new Map();
for (const group of ['crates','vendor']) {
  for(const dir of fs.readdirSync(root+group)) {
    const path=group+'/'+dir;
    const file=root+path+'/Cargo.toml';
    if(!fs.existsSync(file)) continue;
    const match=fs.readFileSync(file,'utf8').match(/^name\s*=\s*"([^"]+)"/m);
    if(match) paths.set(match[1],path);
  }
}
const file='upstream/vectorcraft/Cargo.toml';
const original=fs.readFileSync(file,'utf8');
const local=original.replace(/^([\w-]+) = \{ (?:version = "[^"]+", )?git = "https:\/\/github.com\/storytold\/craft-libs", rev = "[0-9a-f]+"/gm,
  (all,name)=>paths.has(name)?name+' = { path = "../craft-libs/'+paths.get(name)+'"':all);
if(local!==original)fs.writeFileSync(file,local);

// Apply the Illustrator interoperability patches in order. Later patches overlap
// the reverse checks for earlier patches.
const patches=[
  'vectorcraft-ai-appearance.patch',
  'vectorcraft-ai-tablet-brushes.patch',
  'vectorcraft-ai-pen-input.patch',
  'vectorcraft-ai-pen-precision.patch'
].map(file=>fs.readFileSync('patches/'+file));
const apply=(patch,...args)=>execFileSync('git',['-C','upstream/vectorcraft','apply',...args],{
  input:patch,stdio:['pipe','pipe','pipe']
});
const applied=patch=>{
  try {
    apply(patch,'--reverse','--check');
    return true;
  } catch {
    return false;
  }
};
const lastApplied=patches.findLastIndex(applied);
for (const patch of patches.slice(lastApplied+1)) {
  apply(patch,'--check');
  apply(patch);
}
