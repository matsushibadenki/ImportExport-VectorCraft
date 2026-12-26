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
        var foreground=bg.pathItems.rectangle(300,95,70,65);
        var warm=new RGBColor();warm.red=240;warm.green=73;warm.blue=38;
        foreground.filled=true;foreground.fillColor=warm;foreground.stroked=false;
        foreground.move(nested,ElementPlacement.PLACEBEFORE);
        var hidden=bg.layers.add();hidden.name="図形";
        var hiddenPath=hidden.pathItems.rectangle(360,205,50,25);
        hiddenPath.filled=true;hiddenPath.fillColor=warm;hiddenPath.stroked=false;
        var empty=bg.layers.add();empty.name="空のサブレイヤー";
        var top=doc.layers.add();top.name="文字";doc.activeLayer=top;
        hidden.visible=false;hidden.locked=true;
        var v=doc.textFrames.areaText(top.pathItems.rectangle(360,220,160,260),TextOrientation.VERTICAL);
        v.contents="縦書きのテスト\r二列目";v.name="v_box";v.textRange.characterAttributes.size=20;
        var h=doc.textFrames.areaText(top.pathItems.rectangle(110,15,230,90));
        h.contents="A  文字\r二段落";h.name="body";h.textRange.characterAttributes.size=15;
        h.columnCount=2;h.columnGutter=14;
        h.paragraphs[0].paragraphAttributes.justification=Justification.CENTER;
        h.paragraphs[1].paragraphAttributes.justification=Justification.RIGHT;
        h.paragraphs[1].paragraphAttributes.rightIndent=6;
        h.characters[0].characterAttributes.size=21;
        h.characters[0].characterAttributes.baselineShift=2;
        h.characters[0].characterAttributes.horizontalScale=90;
        h.characters[0].characterAttributes.fillColor=c;
        var p=new ExportOptionsPNG24();p.artBoardClipping=true;p.transparency=false;
        doc.artboards.setActiveArtboardIndex(0);
        doc.exportFile(File(dir+"before.png"),ExportType.PNG24,p);
        doc.artboards.setActiveArtboardIndex(1);
        var result=VectorCraftAI.exportSVG(dir+"artwork.svg",false,dir+"source-data.svg");
        if(doc.artboards.getActiveArtboardIndex()!==1)throw Error("artboard selection changed");
        return result;
    }finally{doc.close(SaveOptions.DONOTSAVECHANGES);app.userInteractionLevel=old;}
}())
