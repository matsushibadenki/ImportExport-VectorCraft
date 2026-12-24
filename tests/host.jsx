#include "../illustrator/host.jsx"
(function(){
    var folder = File($.fileName).parent.parent.fsName + "/target/";
    var src = app.documents.add(DocumentColorSpace.RGB, 320, 200);
    var result, testDoc;
    try {
        src.artboards[0].name = "表紙 | 一";
        src.artboards.add([350,200,750,0]).name = "页面,二";
        src.artboards.setActiveArtboardIndex(1);
        src.pathItems.rectangle(175,30,100,80).stroked = false;
        src.pathItems.ellipse(160,400,75,75);
        var t=src.textFrames.add(); t.contents="VectorCraft"; t.position=[25,65];
        result = VectorCraftAI.exportSVG(folder+"illustrator.svg",false);
        if(result.indexOf("ok:")!==0) throw Error(result);
        if(src.artboards.getActiveArtboardIndex()!==1) throw Error("index");
    } finally {src.close(SaveOptions.DONOTSAVECHANGES);}
    var imported=VectorCraftAI.openSVG(folder+"illustrator.svg",[{name:"表紙 | 一",rect:[0,0,320,200]},{name:"页面,二",rect:[350,0,750,200]}]);
    if(imported.indexOf("ok:")!==0) throw Error(imported);
    testDoc=app.activeDocument;
    try {
        return result+" / "+imported+" / "+testDoc.pathItems.length+" / "+testDoc.textFrames.length+" / "+testDoc.artboards[1].name+" / "+testDoc.artboards[1].artboardRect;
    } finally {testDoc.close(SaveOptions.DONOTSAVECHANGES);}
}())
