(() => {
  'use strict';
  const cep = window.__adobe_cep__;
  const env = cep ? JSON.parse(cep.getHostEnvironment()) : {};
  const locale = (env.appUILocale || navigator.language).slice(0,2);
  const labels = {
    ja: ['開く', '書き出す', '文字をアウトライン化', 'gzip 圧縮で書き出す',
      'SVG経由で変換します。効果・色・フォントが変わる場合があります。編集後は別名で保存してください。',
      '上書きしますか？','先に書類を開いてください。','変換中…','開きました','書き出しました','変換できませんでした','アートボード','対応範囲','Illustrator 編集情報を保持','未変更時にレイヤー効果や組版を復元します。非表示の要素も含まれます。','編集情報を使用'],
    zh: ['打开', '导出', '将文字转换为轮廓', '使用 gzip 压缩导出',
      '通过 SVG 转换。效果、颜色和字体可能会发生变化。编辑后请另存为新文件。',
      '是否覆盖？','请先打开文档。','正在转换…','已打开','已导出','转换失败','画板','兼容性','保留 Illustrator 编辑数据','作品未更改时恢复图层效果和排版。包含隐藏对象。','使用编辑数据'],
    en: ['Open', 'Export', 'Outline text', 'Use gzip on export',
      'Conversion uses SVG. Effects, colors and fonts may change. Use Save As to keep edits.',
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
  native.nextElementSibling.textContent=t[13];
  native.parentElement.title=t[14];
  controls.push(native);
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
    info.title = photo ? photoText.help : t[4]+' '+t[14];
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
      const photo = usingPhotoCraft();
      const file=await host('choose',opening,t[opening?0:1]+' · '+document.title,t[5],photo?'pcraft':'vectorcraft');
      if(!file) return;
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
      const snapshot=native.checked && !outlines ? path.join(dir,'source-data.svg') : '';
      const portable=path.join(dir,'artwork.svg');
      let result;
      if(opening) {
        result=await convert(node,program,['decode',file,svg,outlines?'outlines':native.checked?'text':'portable'],[]);
        let opened;
        try {
          opened=await host('openSVG',svg,result.boards,result.native,result.layout||null);
        } catch (error) {
          if(!result.native) throw error;
          result=await convert(node,program,['decode',file,svg,'portable'],[]);
          result.warnings.push(({ja:'編集情報を復元できず、VectorCraft データを使用しました。',zh:'无法恢复编辑数据，已使用 VectorCraft 内容。'}[locale]||'Could not restore Illustrator data. Opened VectorCraft artwork.'));
          opened=await host('openSVG',svg,result.boards,false,result.layout);
        }
        const skipped=Number(opened.split(',')[1]);
        if(skipped) result.warnings.push(({ja:'元のSVG表示を保持した項目',zh:'保留 SVG 外观的项目',en:'Items kept as SVG artwork'}[locale]||'Items kept as SVG artwork')+' '+skipped);
      } else {
        const layout=parseLayout(await host('exportSVG',portable,outlines,snapshot));
        result=await convert(node,program,['encode',portable,file,get('gzip').checked?'gzip':'plain'].concat(snapshot?[snapshot]:[]),layout);
      }
      status.textContent=[t[opening?8:9]+' · '+path.basename(file),
        'v'+result.version+'   '+t[11]+' '+result.boards.length+(result.native?' · '+t[15]:''),...result.warnings].join('\n');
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
