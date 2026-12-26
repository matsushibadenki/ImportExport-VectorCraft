(() => {
  'use strict';
  const cep = window.__adobe_cep__;
  const env = cep ? JSON.parse(cep.getHostEnvironment()) : {};
  const locale = (env.appUILocale || navigator.language).slice(0,2);
  const labels = {
    ja: ['開く', '書き出す', '文字をアウトライン化', 'gzip 圧縮で書き出す',
      '対応するブラシ、筆圧などの入力記録、不透明マスク、可変幅、塗り・線の効果、スウォッチの編集情報を保持します。',
      '上書きしますか？','先に書類を開いてください。','変換中…','開きました','書き出しました','変換できませんでした','アートボード','対応範囲','Illustrator 編集情報を保持','未変更時にレイヤー効果や組版を復元します。非表示の要素も含まれます。','編集情報を使用'],
    zh: ['打开', '导出', '将文字转换为轮廓', '使用 gzip 压缩导出',
      '转换时保留受支持的画笔、压感等数位笔记录、不透明度蒙版、可变宽度、填色与描边效果和色板的可编辑性。',
      '是否覆盖？','请先打开文档。','正在转换…','已打开','已导出','转换失败','画板','兼容性','保留 Illustrator 编辑数据','作品未更改时恢复图层效果和排版。包含隐藏对象。','使用编辑数据'],
    en: ['Open', 'Export', 'Outline text', 'Use gzip on export',
      'Supported brushes, recorded pen input, opacity masks, width profiles, paint effects and swatches stay editable.',
      'Overwrite this file?', 'Open a document first.', 'Converting…','Opened','Exported','Conversion failed','Artboards','Compatibility','Keep Illustrator data','Restores effects and type on unchanged artwork. Includes hidden objects.','Illustrator data']
  };
  const t = labels[locale] || labels.en;
  const photoLabels = {
    ja: {
      format: '形式', separate: 'レイヤーを分ける',
      help: '8ビットRGB画像として変換します。書き出しは現在のアートボードが対象です。レイヤーを分けると非表示の最上位レイヤーも含まれます。',
      merged: '外観を保つため、画像を統合して開きました。',
      proof: '合成画像を表示し、個別のレイヤーは非表示グループに保存しました。'
    },
    zh: {
      format: '格式', separate: '分离图层',
      help: '转换为 8 位 RGB 图像。导出当前画板。分离模式包含隐藏的顶层图层。',
      merged: '为保留外观，已合并为一张图像。',
      proof: '合成图可见，各图层存放在隐藏组中。'
    },
    en: {
      format: 'Format', separate: 'Separate layers',
      help: 'Converts to 8-bit RGB images. Export uses the active artboard. Separate layers includes hidden top-level layers.',
      merged: 'Opened as a merged image to preserve appearance.',
      proof: 'The composite is visible. Individual layers are in a hidden group.'
    }
  };
  const photoText = photoLabels[locale] || photoLabels.en;
  document.documentElement.lang = labels[locale] ? locale : 'en';
  const get = id => document.getElementById(id);
  const status = document.querySelector('output');
  const controls = ['open','save','outlines','gzip'].map(get);
  controls.forEach((el,i) => {
    (i<2 ? el.querySelector('span') : el.nextElementSibling).textContent=t[i];
  });
  const native=get('native');
  const visibleOnly=get('visible-only');
  const visibleText = {
    ja: ['表示中のアートのみ書き出す', '非表示のレイヤーとアートを除き、Illustrator編集情報を埋め込まずに書き出します。読み込みには影響しません。'],
    zh: ['仅导出可见图稿', '导出时排除隐藏的图层和图稿，并省略 Illustrator 编辑数据。导入不受影响。'],
    en: ['Export visible artwork only', 'Excludes hidden layers and artwork and omits Illustrator editing data on export. Import is unaffected.']
  }[locale] || ['Export visible artwork only', 'Excludes hidden layers and artwork and omits Illustrator editing data on export. Import is unaffected.'];
  visibleOnly.nextElementSibling.textContent=visibleText[0];
  visibleOnly.parentElement.title=visibleText[1];
  native.nextElementSibling.textContent=t[13];
  native.parentElement.title=t[14];
  controls.push(native, visibleOnly);
  get('outlines').onchange=()=>{native.disabled=get('outlines').checked;};
  const format = get('format');
  const separate = get('separate');
  const formatRow = get('format-row');
  const node = window.cep_node ? window.cep_node.require : window.require;
  function extensionRoot() {
    const base = cep.getSystemPath('extension');
    return base.startsWith('file:') ? node('url').fileURLToPath(base) : base;
  }
  const photoAvailable = !!(node && cep && node('fs').existsSync(node('path').join(
    extensionRoot(), 'photocraft', 'ImportExport-PhotoCraft.jsxinc')));
  formatRow.hidden = !photoAvailable;
  formatRow.querySelector('span').textContent = photoText.format;
  separate.nextElementSibling.textContent = photoText.separate;
  separate.parentElement.title = photoText.help;
  controls.push(format, separate);
  const info=get('info');
  info.setAttribute('aria-label', t[12]);
  function usingPhotoCraft() {
    return photoAvailable && format.value === 'pcraft';
  }
  format.onchange = () => {
    const photo = usingPhotoCraft();
    get('vector-options').hidden = photo;
    get('photo-options').hidden = !photo;
    info.title = photo ? photoText.help : t[4]+' '+t[14]+' '+visibleText[1];
    get('help').textContent = info.title;
    status.textContent = '';
    status.className = '';
  };
  format.onchange();
  info.onclick=()=>{
    const hidden=get('help').hidden=!get('help').hidden;
    info.setAttribute('aria-expanded', String(!hidden));
  };
  function theme() {
    if(!cep) return;
    const skin=JSON.parse(cep.getHostEnvironment()).appSkinInfo;
    document.documentElement.classList.toggle('light',skin.panelBackgroundColor.color.red>145);
  }
  theme();
  if(cep) cep.addEventListener('com.adobe.csxs.events.ThemeColorChanged',theme);
  function host(method,...args) {
    return new Promise((resolve,reject) => {
      // Only call our fixed API. File names and artwork data are literals, never source code.
      const literals=args.map(x=>JSON.stringify(x).replace(/[\u2028\u2029]/g,
        c=>c==='\u2028'?'\\u2028':'\\u2029'));
      cep.evalScript('VectorCraftAI.'+method+'('+literals.join(',')+')', reply => {
        if(reply && reply.startsWith('ok:')) resolve(reply.slice(3));
        else reject(Error(String(reply).replace(/^error:/,'')));
      });
    });
  }
  function convert(node, program, args, boards) {
    return new Promise((resolve,reject)=>{
      const child=node('child_process').execFile(program,args,
        {encoding:'utf8',windowsHide:true,maxBuffer:24*1024*1024},
        (err,stdout,stderr)=>{
          if(err) return reject(Error(stderr || err.message));
          try { resolve(JSON.parse(stdout)); } catch(e) { reject(e); }
        });
      child.stdin.on('error',e=>{if(e.code!=='EPIPE')reject(e);});
      child.stdin.end(JSON.stringify(boards));
    });
  }
  async function perform(opening) {
    status.textContent='';
    status.className='';
    controls.forEach(el=>el.disabled=true);
    let dir,fs;
    try {
      if(!opening && Number(await host('hasDocument'))===0) {
        status.textContent=t[6];return;
      }
      const filter = opening && photoAvailable ? 'supported' : usingPhotoCraft() ? 'pcraft' : 'vectorcraft';
      const file=await host('choose',opening,t[opening?0:1]+' · '+document.title,t[5],filter);
      if(!file) return;
      if (opening && photoAvailable) {
        format.value = /\.pcraft$/i.test(file) ? 'pcraft' : 'vectorcraft';
        format.onchange();
      }
      const photo = usingPhotoCraft();
      status.textContent=t[7];
      const path=node('path'), os=node('os');
      const root = extensionRoot();
      if (photo) {
        const outcome = await host('convertPhotoCraft', opening, file, root, separate.checked);
        const description = outcome === 'merged' ? photoText.merged : outcome === 'proof' ? photoText.proof : '';
        status.textContent = [t[opening?8:9]+' · '+path.basename(file), description].filter(Boolean).join('\n');
        return;
      }
      fs=node('fs');
      const program=path.join(root,'bin','vectorcraft-illustrator'+(os.platform()==='win32'?'.exe':''));
      dir=fs.mkdtempSync(path.join(os.tmpdir(),'vc-'));
      const svg=path.join(dir,path.basename(file).replace(/\.vectorcraft$/i,'')+'.svg');
      const outlines=get('outlines').checked;
      const snapshot=!outlines && !visibleOnly.checked ? path.join(dir,'source-data.svg') : '';
      const portable=path.join(dir,'artwork.svg');
      let result;
      if(opening) {
        const template=path.join(dir,path.basename(svg,'.svg')+'.ait');
        result=await convert(node,program,['decode',file,svg,outlines?'outlines':native.checked?'text':'portable',template],[]);
        let opened;
        try {
          opened=await host('openSVG',result.editable_ai?template:svg,result.boards,
            result.native||!!result.editable_ai,result.layout||null);
        } catch (error) {
          if(!result.native && !result.editable_ai) throw error;
          result=await convert(node,program,['decode',file,svg,'portable'],[]);
          result.warnings.push(({ja:'編集情報を復元できず、VectorCraft データを使用しました。',zh:'无法恢复编辑数据，已使用 VectorCraft 内容。'}[locale]||'Could not restore Illustrator data. Opened VectorCraft artwork.'));
          opened=await host('openSVG',svg,result.boards,false,result.layout);
        }
        const skipped=Number(opened.split(',')[1]);
        if (skipped) {
          const kept = result.editable_ai ?
            ({ja:'個別の図形として保持したアピアランス',zh:'保留为独立图形的外观'}[locale] || 'Appearance stacks kept as separate artwork') :
            ({ja:'元のSVG表示を保持した項目',zh:'保留 SVG 外观的项目'}[locale] || 'Items kept as SVG artwork');
          result.warnings.push(kept+' '+skipped);
        }
      } else {
        const layout=parseLayout(await host('exportSVG',portable,outlines,snapshot));
        layout.visible_only=visibleOnly.checked;
        layout.discard_illustrator_snapshot=!native.checked;
        result=await convert(node,program,['encode',portable,file,get('gzip').checked?'gzip':'plain'].concat(snapshot?[snapshot]:[]),layout);
      }
      const exportMode = !opening && visibleOnly.checked ? visibleText[0] : result.native ? t[15] : '';
      status.textContent=[t[opening?8:9]+' · '+path.basename(file),
        'v'+result.version+'   '+t[11]+' '+result.boards.length+(exportMode?' · '+exportMode:''),...result.warnings].join('\n');
    } catch(e) {
      status.className='error';
      status.textContent=t[10]+'\n'+String(e.message||e);
    } finally {
      controls.forEach(el=>el.disabled=false);
      native.disabled=get('outlines').checked;
      if(dir) {
        if(fs.rmSync) fs.rmSync(dir,{recursive:true,force:true});
        else fs.rmdirSync(dir,{recursive:true});
      }
    }
  }
  get('open').onclick=()=>perform(true);
  get('save').onclick=()=>perform(false);
})();
