(function () {
    var previous = app.userInteractionLevel;
    var dir = File($.fileName).parent.fsName + "/";
    var doc;
    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    try {
        var result = VectorCraftAI.openSVG(dir + fileName + ".ait", info.boards, true, info.layout);
        if (!/^ok:/.test(result) || result.split(",")[1] !== "0") return "error:" + result;
        doc = app.activeDocument;
        if (doc.path.fsName) return "error: expected a new untitled document";
        var names = ["Variable", "Calligraphy", "ArtBrush", "Effects"];
        for (var i = 0; i < names.length; i++) {
            if (doc.pathItems.getByName(names[i]).typename !== "PathItem") {
                return "error: expected an editable path for " + names[i];
            }
        }
        doc.brushes.getByName("Transfer Pen");
        doc.brushes.getByName("Transfer Ribbon");
        return VectorCraftAI.exportSVG(dir + fileName + "-check.svg", false, dir + fileName + "-source.svg");
    } catch (error) {
        return "error:" + error.message;
    } finally {
        if (doc) doc.close(SaveOptions.DONOTSAVECHANGES);
        app.userInteractionLevel = previous;
    }
}())
