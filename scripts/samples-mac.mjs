// Read the official sample files using the same bridge and Illustrator DOM as the panel.
import {execFileSync} from 'node:child_process';
import {readdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const dir='upstream/vectorcraft/examples';
for (const file of readdirSync(dir).filter(f=>f.endsWith('.vectorcraft'))) {
  const code=execFileSync('target/release/vectorcraft-illustrator',['decode',dir+'/'+file,'target/sample.svg','text'],{encoding:'utf8'});
  writeFileSync('target/sample.jsx',`#include "../illustrator/host.jsx"
(function(){
    var old=app.userInteractionLevel,info=${code};
    app.userInteractionLevel=UserInteractionLevel.DONTDISPLAYALERTS;
    try{
        var result=VectorCraftAI.openSVG(File($.fileName).parent.fsName+"/sample.svg",info.boards,info.native,info.layout);
        if(result.indexOf("ok:")!==0)return result;
        var doc=app.activeDocument;
        try{return result+";"+doc.layers.length+";"+doc.artboards.length;}
        finally{doc.close(SaveOptions.DONOTSAVECHANGES);}
    }finally{app.userInteractionLevel=old;}
}())`);
  const result=execFileSync('swift',['scripts/illustrator-test.swift','target/sample.jsx'],{encoding:'utf8'}).trim();
  console.log(file,result);
  assert.match(result,/^ok:[1-9]/);
  assert.equal(+result.split(';')[2],JSON.parse(code).boards.length);
}
