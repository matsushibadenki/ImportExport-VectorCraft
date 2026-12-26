'use strict';
  function parseLayout(data) {
    const [records,layerList,frameList,styleList]=data.split(';');
    const layers=layerList ? layerList.split('|').map(row=>{
      const [name,locked,visible,printable,opacity,blend,key]=row.split(',');
      return {name:decodeURIComponent(name),locked:!!+locked,visible:!!+visible,printable:!!+printable,opacity:Number(opacity),blend,key};
    }):[];
    const frames=frameList ? frameList.split('|').map(row=>{
      const [name,text,vertical,leading,...details]=row.split(',');
      const last=details[details.length-1];
      const typography=last && last.startsWith('@') ? parseTypography(details.pop()) : undefined;
      return {name:decodeURIComponent(name),text:decodeURIComponent(text),vertical:!!+vertical,
        leading:Number(leading),rect:details.length?details.map(Number):null,typography};
    }):[];
    const appearances = styleList ? styleList.split('|').map(row => {
      const [name,kind,blend,clip,left,top,right,bottom,fill,stroke]=row.split(',');
      return {name:decodeURIComponent(name),kind,blend,clip:!!+clip,
        bounds:[left,top,right,bottom].map(Number),fill:parseGradient(fill),stroke:parseGradient(stroke)};
    }) : [];
    return {layers,frames,appearances,boards:parseBoards(records)};
  }
  function parseGradient(field) {
    if (!field) return null;
    return {stops:decodeURIComponent(field).split('|').map(row => {
      const [offset,midpoint,opacity,...rgb] = row.split(':').map(Number);
      return {offset,midpoint,opacity,rgb};
    })};
  }
  function parseTypography(field) {
    const [runList, paragraphList, area] = decodeURIComponent(field.slice(1)).split(';');
    const runs = runList ? runList.split('|').map(row => {
      const [text, postscript, family, style, ...values] = row.split(',');
      const [size, leading, autoLeading, tracking, baselineShift, hScale, vScale, rotation,
        red, green, blue, underline, strikethrough] = values.map(Number);
      return {text:decodeURIComponent(text), postscript:decodeURIComponent(postscript),
        family:decodeURIComponent(family), style:decodeURIComponent(style), size, leading,
        autoLeading:!!autoLeading, tracking, baselineShift, hScale, vScale, rotation,
        rgb:[red,green,blue], underline:!!underline, strikethrough:!!strikethrough};
    }) : [];
    const paragraphs = paragraphList ? paragraphList.split('|').map(row => {
      const [justify, ...values] = row.split(',');
      const [leftIndent, rightIndent, firstLineIndent, spaceBefore, spaceAfter, hyphenate] = values.map(Number);
      return {justify, leftIndent, rightIndent, firstLineIndent, spaceBefore, spaceAfter, hyphenate:!!hyphenate};
    }) : [];
    const [rows, columns, rowGutter, columnGutter, flowByRows] = area.split(',').map(Number);
    return {runs, paragraphs, area:area ? {rows, columns, rowGutter, columnGutter, flowByRows:!!flowByRows} : null};
  }
  function parseBoards(records) {
    return records.split('|').map(row=>{
      const fields=row.split(',');
      return {name:decodeURIComponent(fields[4]),rect:fields.slice(0,4).map(Number)};
    });
  }

if (typeof module!=='undefined') module.exports=parseLayout;
