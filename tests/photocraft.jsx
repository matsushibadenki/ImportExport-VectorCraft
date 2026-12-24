#include "../illustrator/host.jsx"
(function () {
    var target = new Folder(File($.fileName).parent.parent + "/target");
    var extension = new Folder(target + "/extension-macos-arm64");
    var temp = new Folder(target + "/photo-test-" + new Date().getTime());
    if (!temp.create()) return "error: could not create test directory";
    var destination = new File(temp + "/写真 画板.pcraft");
    var source, imported;
    var firstCount = app.documents.length;
    var oldLevel = app.userInteractionLevel;
    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    try {
        source = app.documents.add(DocumentColorSpace.RGB, 320, 200);
        var board = source.artboards.add([350, 200, 530, 80]);
        source.artboards.setActiveArtboardIndex(1);
        var rect = board.artboardRect;
        var visible = source.layers[0];
        visible.name = "Visible";
        visible.pathItems.rectangle(rect[1] - 10, rect[0] + 10, 50, 40).filled = true;
        var hidden = source.layers.add();
        hidden.name = "非表示";
        hidden.pathItems.rectangle(rect[1] - 20, rect[0] + 75, 50, 40).filled = true;
        hidden.visible = false;

        var result = VectorCraftAI.convertPhotoCraft(false, destination.fsName, extension.fsName, true);
        if (result.indexOf("ok:") !== 0 || !destination.exists) throw Error(result);
        if (hidden.visible || !visible.visible || source.artboards.getActiveArtboardIndex() !== 1) {
            throw Error("source document changed");
        }
        result = VectorCraftAI.convertPhotoCraft(false, destination.fsName, extension.fsName, true);
        if (result.indexOf("error:") !== 0) throw Error("overwrote an existing output");
        result = VectorCraftAI.convertPhotoCraft(true, destination.fsName, extension.fsName, true);
        if (result !== "ok:" || app.documents.length !== firstCount + 2) throw Error(result);
        imported = app.activeDocument;
        if (imported.width !== 180 || imported.height !== 120 ||
            imported.layers.length !== 2 || imported.layers[0].name !== "非表示" ||
            imported.layers[0].visible || imported.rasterItems.length !== 2) {
            throw Error("incorrect artboard, layers, or visibility");
        }
        return "ok: PhotoCraft artboard, layers, visibility, and overwrite guard";
    } catch (error) {
        return "error: " + error.message + " (" + error.line + ")";
    } finally {
        if (imported) imported.close(SaveOptions.DONOTSAVECHANGES);
        if (source) source.close(SaveOptions.DONOTSAVECHANGES);
        app.userInteractionLevel = oldLevel;
        if (destination.exists) destination.remove();
        temp.remove();
    }
}())
