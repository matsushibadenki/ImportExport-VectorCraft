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
            var both = opening && format === "supported";
            var extension = photo ? ".pcraft" : ".vectorcraft";
            var suffix = both ? /\.(vectorcraft|pcraft)$/i : photo ? /\.pcraft$/i : /\.vectorcraft$/i;
            var filter = photo ? "PhotoCraft:*.pcraft" : "VectorCraft:*.vectorcraft";
            if (both) filter = "VectorCraft and PhotoCraft:*.vectorcraft;*.pcraft,VectorCraft:*.vectorcraft,PhotoCraft:*.pcraft";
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

    function layerData(parent, out, parentKey) {
        for (var i=0; i<parent.layers.length; i++) {
            var layer = parent.layers[i];
            var key = parentKey + "/" + i;
            out.push([encodeURIComponent(layer.name), +layer.locked, +layer.visible, +layer.printable,
                layer.opacity, String(layer.blendingMode).split(".").pop(), key].join(","));
            layerData(layer, out, key);
        }
    }

    var kinsokuSets = {none: "", hard: "Hard", soft: "Soft"};
    var kinsokuOrders = {pushInFirst: "PUSHIN", pushOutFirst: "PUSHOUTFIRST", pushOutOnly: "PUSHOUTONLY"};
    var burasagariTypes = {none: "None", standard: "Standard", forced: "Forced"};

    function paragraphSetting(options, value) {
        for (var key in options) {
            if (options[key] === value) return key;
        }
        return "";
    }

    function paragraphAttribute(attributes, name, fallback) {
        try {
            var value = attributes[name];
            return value === undefined ? fallback : value;
        } catch (unset) {
            return fallback;
        }
    }

    function textStyleData(frame, isArea) {
        var content = frame.contents;
        var runs = [], paragraphs = [];
        var textRange = frame.textRange;
        var first = textRange.start;
        for (var offset = 0; offset < content.length;) {
            if (runs.length >= 4000) return "";
            var range = frame.textRange;
            range.start = first + offset;
            var end = Math.min(content.length, range.getTextRunLength() - first);
            if (!(end > offset)) return "";
            var a = frame.characters[offset].characterAttributes;
            var fill = a.fillColor;
            if (!fill || fill.typename !== "RGBColor" || a.strokeColor.typename !== "NoColor") return "";
            var font = a.textFont;
            runs.push([
                encodeURIComponent(content.substring(offset,end)), encodeURIComponent(font.name),
                encodeURIComponent(font.family), encodeURIComponent(font.style), a.size, a.leading, +a.autoLeading,
                a.tracking, a.baselineShift, a.horizontalScale, a.verticalScale, a.rotation,
                fill.red, fill.green, fill.blue, +a.underline, +a.strikeThrough
            ].join(","));
            offset = end;
        }
        for (var i = 0; i < frame.paragraphs.length; i++) {
            if (i >= 4000) return "";
            var p = frame.paragraphs[i].paragraphAttributes;
            var data = [String(p.justification).split(".").pop(), p.leftIndent, p.rightIndent,
                p.firstLineIndent, p.spaceBefore, p.spaceAfter, +p.hyphenation];
            if (isArea) {
                var bunri = paragraphAttribute(p, "bunriKinshi", "");
                data.push(paragraphSetting(kinsokuSets, paragraphAttribute(p, "kinsoku", "")),
                    paragraphSetting(kinsokuOrders, String(paragraphAttribute(p, "kinsokuOrder", "")).split(".").pop()),
                    paragraphSetting(burasagariTypes, String(paragraphAttribute(p, "burasagariType", "")).split(".").pop()),
                    typeof bunri === "boolean" ? +bunri : "");
            }
            paragraphs.push(data.join(","));
        }
        var area = isArea ? [frame.rowCount, frame.columnCount, frame.rowGutter,
            frame.columnGutter, +frame.flowLinksHorizontally].join(",") : "";
        return [runs.join("|"), paragraphs.join("|"), area].join(";");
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
            var rectangle = false;
            if (frame.kind === TextType.AREATEXT) {
                var shape = frame.textPath;
                // Only convert a rectangular axis-aligned frame into a rectangular text area.
                var points = shape.pathPoints;
                rectangle = points.length === 4;
                for (var j=0; rectangle && j<4; j++) {
                    var a=points[j].anchor, b=points[(j+1)%4].anchor;
                    rectangle = (Math.abs(a[0]-b[0])<0.001 || Math.abs(a[1]-b[1])<0.001)
                        && String(points[j].leftDirection)===String(a) && String(points[j].rightDirection)===String(a);
                }
                if (rectangle) data.push(shape.left-origin[0],origin[1]-shape.top,shape.width,shape.height);
            }
            try {
                var style = textStyleData(frame, rectangle);
                if (style) data.push("@" + encodeURIComponent(style));
            } catch (unavailableStyle) {
                // Leave the SVG's type intact when a run cannot be represented.
            }
            records.push(data.join(","));
        }
        return records;
    }

    function gradientData(color) {
        if (!color || color.typename !== "GradientColor") return "";
        var gradient = color.gradient;
        if (gradient.gradientStops.length < 2 || gradient.gradientStops.length > 128) return "";
        var stops = [];
        for (var i = 0; i < gradient.gradientStops.length; i++) {
            var stop = gradient.gradientStops[i];
            var ink = stop.color;
            if (ink.typename !== "RGBColor") return "";
            stops.push([stop.rampPoint, stop.midPoint, stop.opacity, ink.red, ink.green, ink.blue].join(":"));
        }
        return encodeURIComponent(stops.join("|"));
    }

    function clippingBounds(group) {
        for (var i = 0; i < group.pageItems.length; i++) {
            var item = group.pageItems[i];
            if (item.parent !== group) continue;
            var path = item.typename === "CompoundPathItem" ? item.pathItems[0] : item;
            if (path && path.typename === "PathItem" && path.clipping) return item.geometricBounds;
        }
        return null;
    }

    function artworkStyles(doc, origin) {
        var records = [];
        for (var i = 0; i < doc.pageItems.length; i++) {
            var item = doc.pageItems[i];
            var group = item.typename === "GroupItem";
            var compound = item.typename === "CompoundPathItem";
            if (!group && !compound && item.typename !== "PathItem") continue;
            if (item.parent.typename === "CompoundPathItem") continue;
            var path = compound ? item.pathItems[0] : item;
            var blend = String(item.blendingMode).split(".").pop();
            var clip = group && item.clipped;
            if (!group && (!path || path.guides || path.clipping)) continue;
            var fill = !group && path.filled ? gradientData(path.fillColor) : "";
            var stroke = !group && path.stroked ? gradientData(path.strokeColor) : "";
            if (!clip && blend === "NORMAL" && !fill && !stroke) continue;
            var bounds = clip ? clippingBounds(item) : item.geometricBounds;
            if (!bounds) continue;
            records.push([encodeURIComponent(item.name), group ? "group" : "path", blend, +clip,
                bounds[0]-origin[0], origin[1]-bounds[1], bounds[2]-origin[0], origin[1]-bounds[3],
                fill, stroke].join(","));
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
            layerData(doc, layers, "");
            var frames = outlines ? [] : textData(doc, origin);
            var styles = artworkStyles(doc, origin);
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
            return [records.join("|"),layers.join("|"),frames.join("|"),styles.join("|")].join(";");
        });
    }

    function textFont(run) {
        var candidates = [run.postscript, run.font.replace(/-\d+pv-RKSJ-[HV]$/, ""),
            run.font.replace(/ /g, "") + "-" + run.style.replace(/ /g, "")];
        for (var i = 0; i < candidates.length; i++) {
            if (!candidates[i]) continue;
            try { return app.textFonts.getByName(candidates[i]); } catch (missing) {}
        }
        return null;
    }

    function restoreTypography(frame, item) {
        var text = "", i;
        for (i = 0; i < item.runs.length; i++) text += item.runs[i].text;
        frame.contents = text.replace(/\n/g, "\r");
        var offset = frame.textRange.start;
        for (i = 0; i < item.runs.length; i++) {
            var run = item.runs[i];
            if (!run.text.length) continue;
            var range = frame.textRange;
            range.start = offset;
            offset += run.text.length;
            range.end = offset;
            var attrs = range.characterAttributes;
            var font = textFont(run), color = new RGBColor();
            if (font) attrs.textFont = font;
            attrs.size = run.size;
            if (run.leading) { attrs.autoLeading = false; attrs.leading = run.leading; }
            attrs.tracking = Math.round(run.tracking);
            color.red = run.rgb[0]; color.green = run.rgb[1]; color.blue = run.rgb[2];
            attrs.fillColor = color;
            if (run.baselineShift) attrs.baselineShift = run.baselineShift;
            if (run.hScale) attrs.horizontalScale = run.hScale;
            if (run.vScale) attrs.verticalScale = run.vScale;
            if (run.rotation) attrs.rotation = run.rotation;
            if (run.underline) attrs.underline = true;
            if (run.strikethrough) attrs.strikeThrough = true;
        }
        if (!item.rect) return;
        var area = item.area;
        if (area) {
            frame.rowCount = area.rows;
            frame.columnCount = area.columns;
            if (area.rows > 1) frame.rowGutter = area.rowGutter == null ? area.gutter : area.rowGutter;
            if (area.columns > 1) frame.columnGutter = area.gutter;
            if (area.rows > 1 && area.columns > 1) frame.flowLinksHorizontally = area.flow === "rows";
        }
        var justification = {
            Left: "LEFT", Right: "RIGHT", Center: "CENTER", JustifyLeft: "LEFTJUSTIFIED",
            JustifyRight: "RIGHTJUSTIFIED", JustifyCenter: "CENTERJUSTIFIED", JustifyAll: "FULLJUSTIFY"
        };
        var paragraphs = item.paragraphs || [];
        for (i = 0; i < paragraphs.length && i < frame.paragraphs.length; i++) {
            var p = paragraphs[i], target = frame.paragraphs[i].paragraphAttributes;
            var mode = Justification[justification[p.justify]];
            if (mode !== undefined) target.justification = mode;
            target.leftIndent = p.leftIndent;
            target.rightIndent = p.rightIndent;
            target.firstLineIndent = p.firstLineIndent;
            target.spaceBefore = p.spaceBefore;
            target.spaceAfter = p.spaceAfter;
            target.hyphenation = p.hyphenate;
            if (kinsokuSets.hasOwnProperty(p.kinsoku)) target.kinsoku = kinsokuSets[p.kinsoku];
            if (kinsokuOrders.hasOwnProperty(p.kinsokuType)) target.kinsokuOrder = KinsokuOrderEnum[kinsokuOrders[p.kinsokuType]];
            if (burasagariTypes.hasOwnProperty(p.burasagari)) target.burasagariType = BurasagariTypeEnum[burasagariTypes[p.burasagari]];
            if (typeof p.bunriKinshi === "boolean") target.bunriKinshi = p.bunriKinshi;
        }
    }

    function restoreGradient(doc, path, channel, record) {
        if (!record) return true;
        if (!path || path.typename !== "PathItem") return false;
        var color = path[channel];
        if (!color || color.typename !== "GradientColor") return false;
        var kind = record.kind === "Radial" ? GradientType.RADIAL : GradientType.LINEAR;
        var gradient = doc.gradients.add();
        try {
            gradient.type = kind;
            var stops = gradient.gradientStops;
            var last = record.stops.length - 1;
            stops[0].rampPoint = record.stops[0].offset;
            stops[1].rampPoint = record.stops[last].offset;
            // Moving a stop can reorder Illustrator's collection and change what a saved
            // index refers to. Establish positions first, then apply attributes by index.
            for (var i = 1; i < last; i++) stops.add().rampPoint = record.stops[i].offset;
            for (i = 0; i <= last; i++) {
                var values = record.stops[i];
                var ink = new RGBColor();
                ink.red = values.rgb[0]; ink.green = values.rgb[1]; ink.blue = values.rgb[2];
                stops[i].midPoint = Math.max(13, Math.min(87, values.midpoint));
                stops[i].color = ink;
                stops[i].opacity = values.opacity;
            }
            // Retain the placement and transform already imported from SVG.
            color.gradient = gradient;
            path[channel] = color;
            return true;
        } catch (unsupported) {
            gradient.remove();
            return false;
        }
    }

    function restoreArtworkStyle(doc, obj, style, name) {
        var isClipped = !style.clip || (obj.typename === "GroupItem" && obj.clipped);
        if (!isClipped && obj.typename === "GroupItem" && obj.parent.typename === "GroupItem" && obj.parent.clipped) {
            // Illustrator wraps a named SVG clip in an unnamed native clipping group.
            // Apply the name and blend to that group when the named art is its only content.
            var wrapper = obj.parent;
            var hasOtherArtwork = false;
            for (var i = 0; i < wrapper.pageItems.length; i++) {
                var member = wrapper.pageItems[i];
                if (member.parent !== wrapper || member === obj) continue;
                var mask = member.typename === "CompoundPathItem" ? member.pathItems[0] : member;
                if (!mask || mask.typename !== "PathItem" || !mask.clipping) hasOtherArtwork = true;
            }
            if (!hasOtherArtwork) {
                obj.name = "";
                obj = wrapper;
                isClipped = true;
            }
        }
        obj.name = name;
        var mode = BlendModes[style.blend.toUpperCase()];
        if (mode !== undefined) obj.blendingMode = mode;
        var path = obj.typename === "CompoundPathItem" ? obj.pathItems[0] : obj;
        var fill = restoreGradient(doc, path, "fillColor", style.fill);
        var stroke = restoreGradient(doc, path, "strokeColor", style.stroke);
        return fill && stroke && isClipped && mode !== undefined;
    }

    function rebuild(doc, items, origin) {
        if (!items || !items.length) return 0;
        var source = doc.layers[0], layers = {}, skipped=0, i, m, obj;
        var lookup = {};
        for (i=0; i<doc.pageItems.length; i++) {
            obj = doc.pageItems[i];
            if (/^vc(Text|Layer|Style)\d+$/.test(obj.name)) {
                lookup[obj.name] = lookup.hasOwnProperty(obj.name) ? null : obj;
            }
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
                restoreTypography(frame, m);
                frame.name=m.name;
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
        for (i = 0; i < items.length; i++) {
            m = items[i];
            if (!m.artworkStyle) continue;
            obj = lookup[m.key];
            try {
                if (!obj || !restoreArtworkStyle(doc, obj, m.artworkStyle, m.name)) skipped++;
            } catch (unsupportedAppearance) { skipped++; }
        }
        // Layers arrive bottom first. Creating each at the top preserves paint order.
        for(i=0;i<items.length;i++){
            m=items[i]; if(m.runs || m.artworkStyle) continue;
            obj=lookup[m.key];
            var parent=m.parent?layers[m.parent]:doc;
            if (!obj && !m.empty && !m.visible) throw Error("Could not identify hidden layer: " + m.name);
            if (!parent || (obj && (obj.typename !== "GroupItem" || m.parent && obj.parent !== parent)) || (!obj && !m.empty)) {
                // Keep artwork inside its clipping group when we cannot promote the layer in place.
                if (obj) {
                    obj.name = m.name;
                    if (!m.visible) obj.hidden = true;
                }
                skipped++;
                continue;
            }
            var layer=parent.layers.add();
            if (m.parent && obj) {
                try {
                    layer.move(obj, ElementPlacement.PLACEBEFORE);
                } catch (placementUnavailable) {
                    layer.remove();
                    obj.name = m.name;
                    if (!m.visible) obj.hidden = true;
                    skipped++;
                    continue;
                }
            }
            layer.name=m.name;
            layer.printable=m.printable;
            layer.opacity=Math.round(m.opacity*100000)/1000;
            var mode=BlendModes[m.blend.toUpperCase()];
            if(mode!==undefined) layer.blendingMode=mode;
            layers[m.key]=layer;
            if (!obj) continue;
            obj.opacity=100;
            obj.blendingMode=BlendModes.NORMAL;
            obj.move(layer,ElementPlacement.PLACEATBEGINNING);
            obj.name=m.name;
            if(!m.keepGroup && !obj.clipped && obj.opacity===100 && obj.blendingMode===BlendModes.NORMAL) {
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

    function rebuildStack(doc, group, stack) {
        group.name = stack.name;
        // Some Appearance styles already open as a native path.
        if (group.typename === "PathItem") return true;
        if (!stack.fills || group.typename !== "GroupItem" || group.clipped) return false;
        var paths = [], i, j;
        // The template draws the rows as coincident paths. Illustrator enumerates
        // topmost first, while the source appearance is bottom first.
        for (i = group.pageItems.length - 1; i >= 0; i--) {
            var item = group.pageItems[i];
            if (item.parent !== group || item.typename !== "PathItem" || item.clipping) return false;
            paths.push(item);
        }
        if (paths.length !== stack.fills.length || !paths.length) return false;
        var shape = paths[0];
        for (i = 0; i < paths.length; i++) {
            if (paths[i].filled !== stack.fills[i] || paths[i].stroked === stack.fills[i]
                || paths[i].pathPoints.length !== shape.pathPoints.length || paths[i].closed !== shape.closed) return false;
            for (j = 0; j < paths[i].pathPoints.length; j++) {
                var a = paths[i].pathPoints[j], b = shape.pathPoints[j];
                if (String(a.anchor) !== String(b.anchor) || String(a.leftDirection) !== String(b.leftDirection)
                    || String(a.rightDirection) !== String(b.rightDirection)) return false;
            }
        }
        var previousSelection = doc.selection, path = null;
        try {
            path = shape.duplicate(group, ElementPlacement.PLACEATBEGINNING);
            path.filled = false; path.stroked = false;
            doc.selection = [path];
            for (i = 0; i < paths.length; i++) {
                var donor = paths[i];
                if (stack.fills[i]) {
                    app.executeMenuCommand("Adobe New Fill Shortcut");
                    doc.defaultFillColor = donor.fillColor;
                } else {
                    app.executeMenuCommand("Adobe New Stroke Shortcut");
                    doc.defaultStrokeColor = donor.strokeColor;
                    doc.defaultStrokeWidth = donor.strokeWidth;
                    doc.defaultStrokeCap = donor.strokeCap;
                    doc.defaultStrokeJoin = donor.strokeJoin;
                    doc.defaultStrokeMiterLimit = donor.strokeMiterLimit;
                    doc.defaultStrokeDashes = donor.strokeDashes;
                    doc.defaultStrokeDashOffset = donor.strokeDashOffset;
                }
                // Flush the active Appearance row before adding the next one.
                app.redraw();
            }
            path.name = stack.name;
            if (!stack.masked) {
                path.opacity = group.opacity;
                path.blendingMode = group.blendingMode;
                path.move(group, ElementPlacement.PLACEBEFORE);
            }
        } catch (unavailableAppearance) {
            if (path) path.remove();
            return false;
        } finally {
            doc.selection = previousSelection;
        }
        if (stack.masked) {
            // The mask belongs to this Illustrator group. Keep the new path inside it.
            group.name = "";
            for (i = 0; i < paths.length; i++) paths[i].remove();
        } else {
            group.remove();
        }
        return true;
    }

    function rebuildTemplateAppearance(doc, stacks) {
        if (!stacks || !stacks.length) return 0;
        var artwork = {}, skipped = 0, i;
        for (i = 0; i < doc.pageItems.length; i++) {
            var item = doc.pageItems[i];
            if (/^vcStack\d+$/.test(item.name)) {
                artwork[item.name] = artwork.hasOwnProperty(item.name) ? null : item;
            }
        }
        for (i = 0; i < stacks.length; i++) {
            var stack = stacks[i], group = artwork[stack.key];
            try {
                if (!group || !rebuildStack(doc, group, stack)) skipped++;
            } catch (unavailableStack) { skipped++; }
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
                    var skippedStacks = 0;
                    if (/\.ait$/i.test(path)) {
                        if (doc.path.fsName) throw Error("Illustrator template did not open as a new document");
                        skippedStacks = rebuildTemplateAppearance(doc, layout);
                    }
                    doc.saved = false;
                    return doc.pageItems.length + "," + skippedStacks;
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
