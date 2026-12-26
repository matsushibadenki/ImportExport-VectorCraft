#include "../illustrator/host.jsx"
(function () {
    var old = app.userInteractionLevel, doc;
    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    var root = File($.fileName).parent.parent.fsName;
    function rgb(r, g, b) {
        var ink = new RGBColor(); ink.red = r; ink.green = g; ink.blue = b;
        return ink;
    }
    function linked(spot, tint) {
        var ink = new SpotColor(); ink.spot = spot; ink.tint = tint;
        return ink;
    }
    function swatch(name, type, color) {
        var spot = doc.spots.add();
        spot.name = name; spot.colorType = type; spot.color = color;
        return spot;
    }
    try {
        doc = app.open(new File(root + "/tests/advanced-appearance.svg"));
        var origin = doc.artboards[0].artboardRect;
        function rectangle(name, x, y, width, height, owner) {
            var path = (owner || doc).pathItems.rectangle(origin[1]-y, origin[0]+x, width, height);
            path.name = name; path.filled = false; path.stroked = false;
            return path;
        }
        var global = swatch("Brand, 青:青 | 青", ColorModel.PROCESS, rgb(24, 96, 184));
        var spot = swatch("Print Orange", ColorModel.SPOT, rgb(225, 83, 18));
        var a = rectangle("Linked A", 280, 25, 28, 36);
        a.filled = true; a.fillColor = linked(global, 100);
        var b = rectangle("Linked B", 322, 25, 28, 36);
        b.filled = true; b.fillColor = linked(global, 65);
        b.stroked = true; b.strokeWidth = 2; b.strokeColor = linked(spot, 40);
        var plain = rectangle("Unlinked", 365, 25, 28, 36);
        plain.filled = true; plain.fillColor = rgb(24, 96, 184);

        var unrelated = doc.groupItems.add(); unrelated.name = "Separate shapes";
        var bottom = rectangle("", 165, 125, 48, 40, unrelated);
        bottom.filled = true; bottom.fillColor = rgb(230, 45, 28);
        var top = rectangle("", 165, 125, 48, 40, unrelated);
        top.stroked = true; top.strokeWidth = 3; top.strokeColor = rgb(35, 40, 175);
        var stack = rectangle("Editable Stack", 150, 30, 100, 64);
        doc.selection = [stack];
        app.executeMenuCommand("Adobe New Fill Shortcut");
        doc.defaultFillColor = rgb(230, 35, 30);
        app.redraw();
        app.executeMenuCommand("Adobe New Stroke Shortcut");
        doc.defaultStrokeColor = rgb(0, 150, 240); doc.defaultStrokeWidth = 12;
        app.redraw();
        app.executeMenuCommand("Adobe New Fill Shortcut");
        doc.defaultFillColor = linked(global, 82);
        app.redraw();
        app.executeMenuCommand("Adobe New Stroke Shortcut");
        doc.defaultStrokeColor = rgb(0, 218, 130); doc.defaultStrokeWidth = 4;
        app.redraw();
        doc.selection = null;

        return VectorCraftAI.exportSVG(root + "/target/advanced-appearance.svg", false,
            root + "/target/advanced-appearance-native.svg");
    } catch (error) {
        return "error:" + error.message;
    } finally {
        if (doc) doc.close(SaveOptions.DONOTSAVECHANGES);
        app.userInteractionLevel = old;
    }
}())
