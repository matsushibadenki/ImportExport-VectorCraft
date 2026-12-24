#include "../illustrator/host.jsx"
// Only creates and closes its own test document.
(function () {
    var dir=File($.fileName).parent.parent.fsName+"/target/";
    var doc=app.documents.add(DocumentColorSpace.RGB,500,400);
    var old=app.userInteractionLevel;
    app.userInteractionLevel=UserInteractionLevel.DONTDISPLAYALERTS;
    try {
        doc.artboards[0].name="表紙";
        doc.artboards.add([540,400,840,0]).name="画板二";
        var bg=doc.layers[0];bg.name="背景";
        var nested=bg.layers.add();nested.name="図形";
        var path=nested.pathItems.rectangle(340,20,160,155);
        var c=new RGBColor();c.red=32;c.green=134;c.blue=224;
        path.fillColor=c;path.stroked=false;
        path.applyEffect('<LiveEffect name="Adobe Drop Shadow"><Dict data="R opac 0.65 R blur 6 R xoff 6 R yoff 8 B usePSLBlur 1 I blnd 2 "/></LiveEffect>');
        nested.opacity=73; nested.blendingMode=BlendModes.MULTIPLY;
        var top=doc.layers.add();top.name="文字";doc.activeLayer=top;
        var v=doc.textFrames.areaText(top.pathItems.rectangle(360,220,160,260),TextOrientation.VERTICAL);
        v.contents="縦書きのテスト\r二列目";v.name="v_box";v.textRange.characterAttributes.size=20;
        var h=doc.textFrames.areaText(top.pathItems.rectangle(110,15,230,90));
        h.contents="テキストボックス";h.name="body";h.textRange.characterAttributes.size=15;
        var p=new ExportOptionsPNG24();p.artBoardClipping=true;p.transparency=false;
        doc.artboards.setActiveArtboardIndex(0);
        doc.exportFile(File(dir+"before.png"),ExportType.PNG24,p);
        doc.artboards.setActiveArtboardIndex(1);
        var result=VectorCraftAI.exportSVG(dir+"artwork.svg",false,dir+"source-data.svg");
        if(doc.artboards.getActiveArtboardIndex()!==1)throw Error("artboard selection changed");
        return result;
    }finally{doc.close(SaveOptions.DONOTSAVECHANGES);app.userInteractionLevel=old;}
}())
