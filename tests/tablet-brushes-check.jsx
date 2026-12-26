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
        var names = ["ScatterLine", "PatternLine", "BristleLine"];
        var brushes = ["Transfer Scatter", "Transfer Pattern", "Transfer Bristle"];
        for (var i = 0; i < names.length; i++) {
            var stroke = doc.pathItems.getByName(names[i]);
            if (stroke.typename !== "PathItem") {
                return "error: expected an editable path for " + names[i];
            }
            doc.brushes.getByName(brushes[i]);
            if (recorded) {
                // Invalidate the cached look so Illustrator renders the editable stroke again.
                stroke.translate(1, 0);
                stroke.strokeWidth += 0.15;
            }
        }
        if (precise) {
            var file = new File(dir + fileName + "-saved.ai");
            var save = new IllustratorSaveOptions();
            save.pdfCompatible = true;
            doc.saveAs(file, save);
            doc.close(SaveOptions.DONOTSAVECHANGES);
            doc = null;
            doc = app.open(file);
        }
        return VectorCraftAI.exportSVG(dir + fileName + "-check.svg", false, dir + fileName + "-source.svg");
    } catch (error) {
        return "error:" + error.message;
    } finally {
        if (doc) doc.close(SaveOptions.DONOTSAVECHANGES);
        app.userInteractionLevel = previous;
    }
}())
