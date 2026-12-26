(function () {
    var dir = File($.fileName).parent.fsName + "/";
    var previous = app.userInteractionLevel, doc;
    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    function check(condition, message) { if (!condition) throw Error(message); }
    function near(a, b) { return Math.abs(a-b) < 0.015; }
    try {
        var reply = VectorCraftAI.openSVG(dir + "advanced-back.ait", info.boards, true, info.layout);
        check(/^ok:/.test(reply), reply);
        check(reply.split(",")[1] === "0", reply);
        doc = app.activeDocument;
        check(!doc.path.fsName, "Template opens as an unsaved document");
        var stack = doc.pathItems.getByName("Editable Stack");
        check(stack.typename === "PathItem" && near(stack.opacity, 100), "Native stack path and opacity");
        var unrelated = doc.groupItems.getByName("Separate shapes");
        check(unrelated.pathItems.length === 2, "Separate coincident paths");
        var name = "Brand, 青:青 | 青";
        var a = doc.pathItems.getByName("Linked A");
        var b = doc.pathItems.getByName("Linked B");
        var base = doc.spots.getByName(name);
        check(a.fillColor.typename === "SpotColor" && b.fillColor.typename === "SpotColor", "Native links");
        check(a.fillColor.spot.name === name && b.fillColor.spot.name === name, "Shared swatch");
        check(near(a.fillColor.tint, 100) && near(b.fillColor.tint, 65), "Global tints");
        check(base.colorType === ColorModel.PROCESS && near(base.color.green, 135), "Edited process swatch");
        check(b.strokeColor.spot.colorType === ColorModel.SPOT && near(b.strokeColor.tint, 40), "Spot ink and tint");
        var ink = base.color; ink.green = 150; base.color = ink;
        check(near(a.fillColor.spot.color.green, 150) && near(b.fillColor.spot.color.green, 150), "Shared swatch updates each linked path");
        check(doc.pathItems.getByName("Unlinked").fillColor.typename === "RGBColor", "Independent matching color");
        check(doc.rasterItems.length === 0, "Vector art retained");
        var result = VectorCraftAI.exportSVG(dir + "advanced-checked.svg", false, dir + "advanced-checked-native.svg");
        check(/^ok:/.test(result), result);
        return result;
    } catch (error) {
        return "error:" + error.message;
    } finally {
        if (doc) doc.close(SaveOptions.DONOTSAVECHANGES);
        app.userInteractionLevel = previous;
    }
}())
