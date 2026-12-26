#include "../illustrator/host.jsx"
(function () {
 var doc=app.documents.add(DocumentColorSpace.RGB,420,250);
 var old=app.userInteractionLevel;app.userInteractionLevel=UserInteractionLevel.DONTDISPLAYALERTS;
 var dir=File($.fileName).parent.parent.fsName+"/target/";
 function rgb(r,g,b){var c=new RGBColor();c.red=r;c.green=g;c.blue=b;return c;}
 function paint(p,c){p.filled=true;p.fillColor=c;p.stroked=false;return p;}
 try{
    var base=paint(doc.pathItems.rectangle(210,10,140,105),rgb(25,130,255));base.name="Base";
    var overlay=paint(doc.pathItems.rectangle(180,65,150,110),rgb(245,160,53));
    overlay.name="Blend object";
    overlay.opacity=72;overlay.blendingMode=BlendModes.SCREEN;
    var gradient=doc.gradients.add();gradient.name="Shared Ramp";gradient.type=GradientType.LINEAR;
    gradient.gradientStops[0].color=rgb(230,65,20);gradient.gradientStops[0].midPoint=30;
    gradient.gradientStops[1].color=rgb(40,25,230);gradient.gradientStops[1].opacity=65;
    var extra=gradient.gradientStops.add();extra.color=rgb(25,225,100);extra.rampPoint=45;extra.midPoint=72;extra.opacity=50;
    var gc=new GradientColor();gc.gradient=gradient;
    var filled=paint(doc.pathItems.rectangle(220,242,145,95),gc);filled.name="Ramp";
    filled.stroked=true;filled.strokeWidth=4;filled.strokeDashes=[6,3];filled.strokeDashOffset=2;filled.strokeCap=StrokeCap.ROUNDENDCAP;filled.strokeJoin=StrokeJoin.ROUNDENDJOIN;
    var radial=doc.gradients.add();radial.name="Radial Ramp";radial.type=GradientType.RADIAL;
    radial.gradientStops[0].color=rgb(235,210,55);radial.gradientStops[0].midPoint=65;
    radial.gradientStops[1].color=rgb(70,25,215);radial.gradientStops[1].opacity=24;
    var radialColor=new GradientColor();radialColor.gradient=radial;
    var radialPath=paint(doc.pathItems.ellipse(95,31,121,75),radialColor);radialPath.name="Radial";
    var group=doc.groupItems.add();group.name="Clip group";
    var background=paint(group.pathItems.rectangle(123,260,140,100),rgb(48,190,140));background.name="Clipped art";
    var ellipse=group.pathItems.ellipse(110,280,83,80);ellipse.name="Crop";ellipse.clipping=true;ellipse.move(background,ElementPlacement.PLACEBEFORE);group.clipped=true;
    var result=VectorCraftAI.exportSVG(dir+"shared-feature-probe.svg",false,dir+"shared-feature-probe-native.svg");
    return result;
 }finally{doc.close(SaveOptions.DONOTSAVECHANGES);app.userInteractionLevel=old;}
}())
