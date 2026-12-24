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
            var nested=d.layers[1].layers[0];
            result.push(nested.name,nested.opacity,nested.blendingMode);
        }
        for(var i=0;i<d.textFrames.length;i++){
            var f=d.textFrames[i];result.push(f.name,f.orientation,f.kind);
            if(f.kind===TextType.AREATEXT)result.push(f.textPath.width,f.textPath.height);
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
