// CEP boundary test. Uses the packaged CLI with file names containing spaces and punctuation.
// Only the DOM and the file picker/Illustrator callbacks are substitutes.
const {readFileSync,copyFileSync,existsSync,mkdtempSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const root=path.resolve(process.argv[2]||'illustrator');
const title=readFileSync(path.join(root,'index.html'),'utf8').match(/<title>([^<]+)<\/title>/)[1];
const dir=mkdtempSync(path.join(tmpdir(),'vc test-'));
const destination=path.join(dir,"表紙 'A' 画板.vectorcraft");
const photoDestination=path.join(dir,"写真 'A' 画板.pcraft");
const ids={};
function get(id) {return ids[id]??={nextElementSibling:{},parentElement:{},checked:true,querySelector(){return {}},setAttribute(){}}}
get('outlines').checked=false;
let restored=false;
const photoCalls=[];
const api={
  choose(_opening,label,_overwrite,format){
    assert(label.endsWith(' · ImportExport-VectorCraft'));
    return format==='pcraft' ? photoDestination : destination;
  },
  convertPhotoCraft(opening,file,extensionRoot,separate){
    assert.equal(file,photoDestination);
    assert.equal(extensionRoot,root);
    photoCalls.push({opening,separate});
    return opening ? 'merged' : 'proof';
  },
  hasDocument(){return '1'},
  exportSVG(file,outlines,privateFile){
    assert.equal(outlines,false);
    copyFileSync('target/artwork.svg',file);
    copyFileSync('target/source-data.svg',privateFile);
    return readFileSync('target/test-layout.txt','utf8').trim().slice(3);
  },
  openSVG(file,boards,privateData,layout){
    assert.equal(boards[1].name,'画板二');
    const svg=readFileSync(file,'utf8');
    assert.equal(privateData,get('native').checked);
    if (privateData) assert(svg.includes('i:aipgf'));
    else {
      assert(!svg.includes('i:aipgf'));
      assert(layout.some(e=>e.vertical && e.rect[2]===160));
    }
    restored=true;
    return '3,0';
  }
};
const context=vm.createContext({
  window:{require,__adobe_cep__:{
    getHostEnvironment:()=>JSON.stringify({appUILocale:'ja_JP',appSkinInfo:{panelBackgroundColor:{color:{red:50}}}}),
    getSystemPath:()=>pathToFileURL(root).href,addEventListener(){},
    evalScript(src,done) {done('ok:'+vm.runInNewContext(src,{VectorCraftAI:api}));}
  }},
  document:{title,documentElement:{classList:{toggle(){}}},getElementById:get,querySelector:get},
});
for(const name of ['layout.js','panel.js'])vm.runInContext(readFileSync(path.join(root,name),'utf8'),context);
(async()=>{
  try{
    await get('save').onclick();
    assert(existsSync(destination),get('output').textContent);
    for (const mode of [true,false]) {
      get('native').checked=mode;restored=false;
      await get('open').onclick();
      assert(restored,get('output').textContent);
      assert.equal(get('output').className,'');
      console.log(get('output').textContent);
    }
    if (!get('format-row').hidden) {
      get('format').value='pcraft';
      get('format').onchange();
      assert(get('vector-options').hidden && !get('photo-options').hidden);
      get('separate').checked=true;
      await get('open').onclick();
      assert.match(get('output').textContent,/画像を統合/);
      await get('save').onclick();
      assert.match(get('output').textContent,/非表示グループ/);
      assert.deepEqual(photoCalls,[{opening:true,separate:true},{opening:false,separate:true}]);
      get('format').value='vectorcraft';
      get('format').onchange();
      assert(!get('vector-options').hidden && get('photo-options').hidden);
    }
  }finally{rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
