(function () {
    var dir=File($.fileName).parent.fsName+"/";
    var old=app.userInteractionLevel;
    app.userInteractionLevel=UserInteractionLevel.DONTDISPLAYALERTS;
    var d;
    try{
        var response=VectorCraftAI.openSVG(dir+testName+".svg",info.boards,info.native,info.layout);
        if(response.indexOf("ok:")!==0) return response;
        d=app.activeDocument;
        var result=[response,d.layers.length,d.layers[0].name,d.layers[1] && d.layers[1].name,d.artboards.length,d.artboards[1].name,d.textFrames.length];
        if(d.layers.length>1 && d.layers[1].layers.length){
            var sublayers=d.layers[1].layers;
            if(sublayers.length!==3)throw Error("Lost a sublayer");
            var nested, hidden, empty;
            for(var layerIndex=0;layerIndex<sublayers.length;layerIndex++) {
                var layer=sublayers[layerIndex];
                if(layer.name==="空のサブレイヤー")empty=layer;
                if(layer.name==="図形") {
                    if(layer.visible)nested=layer;
                    else hidden=layer;
                }
            }
            if(!hidden || !hidden.locked || hidden.pageItems.length!==1 || !empty || empty.pageItems.length!==0 || !nested) {
                throw Error("Sublayer visibility, contents, or name changed");
            }
            result.push(nested.name,nested.opacity,nested.blendingMode);
        }
        for(var i=0;i<d.textFrames.length;i++){
            var f=d.textFrames[i];result.push(f.name,f.orientation,f.kind);
            if(f.kind===TextType.AREATEXT)result.push(f.textPath.width,f.textPath.height);
            if(f.name==="body" && (f.contents!=="A  文字\r二段落" || f.columnCount!==2 || Math.abs(f.columnGutter-14)>0.01 ||
                f.paragraphs[0].paragraphAttributes.justification!==Justification.CENTER ||
                f.paragraphs[1].paragraphAttributes.justification!==Justification.RIGHT ||
                f.paragraphs[1].paragraphAttributes.rightIndent!==6 || f.characters[0].characterAttributes.size!==21 ||
                f.characters[0].characterAttributes.baselineShift!==2 || Math.abs(f.characters[0].characterAttributes.horizontalScale-90)>0.01 ||
                f.characters[0].characterAttributes.fillColor.blue!==224 || f.characters[3].characterAttributes.size!==15)) {
                throw Error("Mixed text styles, whitespace, or area settings changed");
            }
        }
        d.artboards.setActiveArtboardIndex(0);
        var png=new ExportOptionsPNG24();png.artBoardClipping=true;png.transparency=false;
        d.exportFile(File(dir+testName+".png"),ExportType.PNG24,png);
        return result.join(";");
    }finally{
        if(d)d.close(SaveOptions.DONOTSAVECHANGES);
        app.userInteractionLevel=old;
    }
}())
