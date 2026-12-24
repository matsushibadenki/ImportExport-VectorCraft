'use strict';
  function parseLayout(data) {
    const [records,layerList,frameList]=data.split(';');
    const layers=layerList ? layerList.split('|').map(row=>{
      const [name,locked,visible,printable,opacity,blend]=row.split(',');
      return {name:decodeURIComponent(name),locked:!!+locked,visible:!!+visible,printable:!!+printable,opacity:Number(opacity),blend};
    }):[];
    const frames=frameList ? frameList.split('|').map(row=>{
      const [name,text,vertical,leading,...rect]=row.split(',');
      return {name:decodeURIComponent(name),text:decodeURIComponent(text),vertical:!!+vertical,leading:Number(leading),rect:rect.length?rect.map(Number):null};
    }):[];
    return {layers,frames,boards:parseBoards(records)};
  }
  function parseBoards(records) {
    return records.split('|').map(row=>{
      const fields=row.split(',');
      return {name:decodeURIComponent(fields[4]),rect:fields.slice(0,4).map(Number)};
    });
  }

if (typeof module!=='undefined') module.exports=parseLayout;
