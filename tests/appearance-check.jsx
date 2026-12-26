(function () {
    var dir = File($.fileName).parent.fsName + "/";
    var old = app.userInteractionLevel;
    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    var doc;
    function check(condition,message) { if (!condition) throw Error(message); }
    function near(a,b) { return Math.abs(a-b)<0.01; }
    function verifyRamp(path, count, firstMidpoint, lastOpacity) {
        check(path.fillColor.typename === "GradientColor", "editable gradient fill");
        var stops = path.fillColor.gradient.gradientStops;
        check(stops.length === count, "color stops " + stops.length);
        check(near(stops[0].midPoint,firstMidpoint), "first midpoint " + stops[0].midPoint);
        check(near(stops[count-1].opacity,lastOpacity), "final opacity");
        return stops;
    }
    try {
        var reply = VectorCraftAI.openSVG(dir+"appearance-back.svg",appearanceInfo.boards,false,appearanceInfo.layout);
        check(/^ok:/.test(reply),reply);
        doc=app.activeDocument;
        check(reply.split(",")[1]==="0",reply);
        var blend=doc.pathItems.getByName("Blend object");
        check(String(blend.blendingMode)==="BlendModes.SCREEN" && near(blend.opacity,72),"editable blend and opacity");
        var ramp=doc.pathItems.getByName("Ramp");
        var stops=verifyRamp(ramp,3,30,65);
        check(near(stops[1].rampPoint,45) && near(stops[1].midPoint,72) && near(stops[1].opacity,50),"middle gradient stop");
        check(near(stops[0].color.green,102),"edited RGB stop");
        check(String(ramp.strokeDashes)==="6,3" && near(ramp.strokeDashOffset,2),"editable dash offset");
        check(String(ramp.strokeCap)==="StrokeCap.ROUNDENDCAP" && String(ramp.strokeJoin)==="StrokeJoin.ROUNDENDJOIN","editable cap and join");
        verifyRamp(doc.pathItems.getByName("Radial"),2,65,24);
        var clip=doc.groupItems.getByName("Clip group");
        var clipped=clip.clipped;
        for(var i=0; !clipped && i<clip.groupItems.length; i++) clipped=clip.groupItems[i].clipped;
        check(clipped,"editable clipping group");
        return "ok: linear and radial gradients, stops, blend, opacity, dashes, and clipping";
    } catch(error) {
        return "error:" + error.message;
    } finally {
        if(doc)doc.close(SaveOptions.DONOTSAVECHANGES);
        app.userInteractionLevel=old;
    }
}())
