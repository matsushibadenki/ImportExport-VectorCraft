// Illustrator ExtendScript (ES3). All operations are synchronous within the host.
var VectorCraftAI = (function () {
    function run(fn) {
        var before = app.coordinateSystem;
        try {
            app.coordinateSystem = CoordinateSystem.DOCUMENTCOORDINATESYSTEM;
            return "ok:" + fn();
        } catch (e) {
            return "error:" + e.message + " (" + e.line + ")";
        } finally {
            app.coordinateSystem = before;
        }
    }

    function choose(opening, label, overwrite, format) {
        return run(function () {
            var win = $.os.toLowerCase().indexOf("windows") >= 0;
            var photo = format === "pcraft";
            var extension = photo ? ".pcraft" : ".vectorcraft";
            var suffix = photo ? /\.pcraft$/i : /\.vectorcraft$/i;
            var filter = photo ? "PhotoCraft:*.pcraft" : "VectorCraft:*.vectorcraft";
            var file;
            if (opening) {
                file = File.openDialog(label, win ? filter : function (item) {
                    return item instanceof Folder || suffix.test(item.name);
                }, false);
            } else {
                if (!app.documents.length) return "";
                var base = app.activeDocument.name.replace(/\.[^.]+$/, "");
                file = new File(Folder.myDocuments.fsName + "/" + base + extension)
                    .saveDlg(label, win ? filter : undefined);
                if (file && !suffix.test(file.name)) {
                    file = new File(file.fsName + extension);
                    if (!photo && file.exists && !confirm(file.displayName + "\n" + overwrite)) return "";
                }
            }
            return file ? file.fsName : "";
        });
    }

    function convertPhotoCraft(opening, path, extensionRoot, separateLayers) {
        return run(function () {
            var home = new Folder(extensionRoot + "/photocraft");
            var script = new File(home.fsName + "/ImportExport-PhotoCraft.jsxinc");
            if (!script.exists) throw Error("PhotoCraft components are missing");
            $.evalFile(script);
            var converter = photoCraft(home);
            var file = new File(path);
            if (opening) return converter.read(file, separateLayers).merged ? "merged" : "";
            return converter.write(app.activeDocument, file, separateLayers);
        });
    }

    function layerData(parent, out) {
        for (var i=0; i<parent.layers.length; i++) {
            var layer = parent.layers[i];
            out.push([encodeURIComponent(layer.name), +layer.locked, +layer.visible, +layer.printable, layer.opacity, String(layer.blendingMode).split(".").pop()].join(","));
            layerData(layer, out);
        }
    }

    function textData(doc, origin) {
        var records = [];
        for (var i=0; i<doc.textFrames.length; i++) {
            var frame = doc.textFrames[i];
            if (frame.kind === TextType.PATHTEXT) continue;
            var vertical = frame.orientation === TextOrientation.VERTICAL;
            var leading=0;
            try { leading=frame.textRange.characterAttributes.leading || 0; } catch(unknown){}
            var data = [encodeURIComponent(frame.name), encodeURIComponent(frame.contents), +vertical,leading];
            if (frame.kind === TextType.AREATEXT) {
                var shape = frame.textPath;
                // Only convert a rectangular axis-aligned frame into a rectangular text area.
                var points = shape.pathPoints, rectangle = points.length === 4;
                for (var j=0; rectangle && j<4; j++) {
                    var a=points[j].anchor, b=points[(j+1)%4].anchor;
                    rectangle = (Math.abs(a[0]-b[0])<0.001 || Math.abs(a[1]-b[1])<0.001)
                        && String(points[j].leftDirection)===String(a) && String(points[j].rightDirection)===String(a);
                }
                if (rectangle) data.push(shape.left-origin[0],origin[1]-shape.top,shape.width,shape.height);
            }
            records.push(data.join(","));
        }
        return records;
    }

    function exportSVG(path, outlines, nativePath) {
        return run(function () {
            var doc = app.activeDocument;
            var boards = doc.artboards;
            var original = boards.getActiveArtboardIndex();
            var origin = boards[0].artboardRect;
            var records = [];
            for (var i = 0; i < boards.length; i++) {
                var r = boards[i].artboardRect;
                records.push([r[0]-origin[0],origin[1]-r[1],r[2]-origin[0],origin[1]-r[3],
                    encodeURIComponent(boards[i].name)].join(","));
            }
            var layers = [];
            layerData(doc, layers);
            var frames = outlines ? [] : textData(doc, origin);
            var options = new ExportOptionsSVG();
            options.documentEncoding = SVGDocumentEncoding.UTF8;
            options.cssProperties = SVGCSSPropertyLocation.PRESENTATIONATTRIBUTES;
            options.embedRasterImages = true;
            options.coordinatePrecision = 6;
            options.fontType = outlines ? SVGFontType.OUTLINEFONT : SVGFontType.SVGFONT;
            options.fontSubsetting = SVGFontSubsetting.GLYPHSUSED;
            options.preserveEditability = false;
            options.saveMultipleArtboards = false;
            try {
                boards.setActiveArtboardIndex(0);
                doc.exportFile(new File(path), ExportType.SVG, options);
                if (nativePath && !outlines) {
                    options.preserveEditability = true;
                    doc.exportFile(new File(nativePath), ExportType.SVG, options);
                }
            } finally {
                boards.setActiveArtboardIndex(original);
            }
            return [records.join("|"),layers.join("|"),frames.join("|")].join(";");
        });
    }

    function rebuild(doc, items, origin) {
        if (!items || !items.length) return 0;
        var source = doc.layers[0], layers = {}, skipped=0, i, m, obj;
        var lookup = {};
        for (i=0; i<doc.pageItems.length; i++) {
            obj = doc.pageItems[i];
            if (/^vc(Text|Layer)\d+$/.test(obj.name)) lookup[obj.name]=obj;
        }
        // Keep SVG art as a fallback until the replacement is complete.
        for (i=0; i<items.length; i++) {
            m=items[i]; obj=lookup[m.key];
            if (!m.runs) continue;
            if (!obj) {skipped++;continue;}
            var frame=null, path=null;
            try {
                var direction=m.vertical ? TextOrientation.VERTICAL : TextOrientation.HORIZONTAL;
                if (m.rect) {
                    var r=m.rect;
                    path=doc.pathItems.rectangle(origin[1]-r[1],origin[0]+r[0],r[2],r[3]);
                    path.filled=false; path.stroked=false;
                    frame=doc.textFrames.areaText(path,direction);
                } else {
                    frame=doc.textFrames.pointText([origin[0]+m.anchor[0],origin[1]-m.anchor[1]],direction);
                }
                var text="", j, k, offset=0, run;
                for(j=0;j<m.runs.length;j++) text+=m.runs[j].text;
                frame.contents=text.replace(/\n/g,"\r");
                frame.name=m.name;
                for(j=0;j<m.runs.length;j++) {
                    run=m.runs[j];
                    var font=null, color=new RGBColor();
                    try {font=app.textFonts.getByName(run.font.replace(/-\d+pv-RKSJ-[HV]$/,""));} catch(unavailable) {
                        try {font=app.textFonts.getByName(run.font.replace(/ /g,"")+"-"+run.style.replace(/ /g,""));}catch(missing){}
                    }
                    color.red=run.rgb[0]; color.green=run.rgb[1]; color.blue=run.rgb[2];
                    var len=m.runs.length===1?1:run.text.length;
                    for(k=0;k<len;k++) {
                        var attrs=(m.runs.length===1?frame.textRange:frame.characters[offset++]).characterAttributes;
                        if(font) attrs.textFont=font;
                        attrs.size=run.size;
                        if(run.leading){attrs.autoLeading=false;attrs.leading=run.leading;}
                        attrs.tracking=Math.round(run.tracking);
                        attrs.fillColor=color;
                    }
                }
                frame.move(obj,ElementPlacement.PLACEBEFORE);
                frame.opacity=obj.opacity;
                frame.blendingMode=obj.blendingMode;
                obj.remove();
            } catch(badType) {
                if(frame) frame.remove();
                else if(path) path.remove();
                skipped++;
            }
        }
        // Layers arrive bottom first. Creating each at the top preserves paint order.
        for(i=0;i<items.length;i++){
            m=items[i]; if(m.runs) continue;
            obj=lookup[m.key];
            var parent=m.parent?layers[m.parent]:doc;
            if(!parent || !obj || obj.typename!=="GroupItem") {skipped++;continue;}
            var layer=parent.layers.add();
            layer.name=m.name;
            layer.printable=m.printable;
            layer.opacity=Math.round(m.opacity*100000)/1000;
            var mode=BlendModes[m.blend.toUpperCase()];
            if(mode!==undefined) layer.blendingMode=mode;
            obj.opacity=100;
            obj.blendingMode=BlendModes.NORMAL;
            layers[m.key]=layer;
            obj.move(layer,ElementPlacement.PLACEATBEGINNING);
            obj.name=m.name;
            if(!obj.clipped && obj.opacity===100 && obj.blendingMode===BlendModes.NORMAL) {
                for (var left=obj.pageItems.length; left>0; left--) obj.pageItems[0].move(obj,ElementPlacement.PLACEBEFORE);
                obj.remove();
            }
        }
        if (doc.layers.length>1 && !source.pageItems.length && !source.layers.length) source.remove();
        for(i=items.length-1;i>=0;i--) {
            m=items[i];
            if(layers[m.key]) {
                layers[m.key].visible=m.visible;
                layers[m.key].locked=m.locked;
            }
        }
        return skipped;
    }

    function openSVG(path, boards, nativeData, layout) {
        return run(function () {
            var count = app.documents.length;
            var doc = app.open(new File(path));
            if (!doc || app.documents.length <= count) throw Error("SVG");
            try {
                if (nativeData) {
                    if (doc.pageItems.length === 0 || doc.artboards.length !== boards.length) throw Error("Illustrator PGF");
                    doc.saved = false;
                    return doc.pageItems.length;
                }
                var origin = doc.artboards[0].artboardRect;
                for (var i = 0; i < boards.length; i++) {
                    var b = boards[i], r = b.rect;
                    var bounds = [origin[0]+r[0],origin[1]-r[1],origin[0]+r[2],origin[1]-r[3]];
                    var artboard = i ? doc.artboards.add(bounds) : doc.artboards[0];
                    if (!i) artboard.artboardRect = bounds;
                    if (b.name) artboard.name = b.name;
                }
                var skipped=rebuild(doc,layout,origin);
                doc.artboards.setActiveArtboardIndex(0);
                doc.saved = false;
                return doc.pageItems.length + "," + skipped;
            } catch (e) {
                doc.close(SaveOptions.DONOTSAVECHANGES);
                throw e;
            }
        });
    }
    return {choose:choose, convertPhotoCraft:convertPhotoCraft, exportSVG:exportSVG, openSVG:openSVG,
        hasDocument:function () {return "ok:" + app.documents.length;}};
}());
