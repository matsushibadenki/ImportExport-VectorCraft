import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const win=process.platform==='win32';
const arch=(win?'windows':'macos')+'-'+process.arch;
const ext='target/extension-'+arch;
const app='vectorcraft-illustrator'+(win?'.exe':'');
const pluginName='ImportExport-VectorCraft';
const photoName = 'ImportExport-PhotoCraft';
const photoScript = photoName + '.jsxinc';
const defaultPhotoPackages = [
  path.join('..', 'PhotoCraft', 'dist', 'illustrator', win ? 'windows' : '', photoName),
  path.join('..', 'PhotoCraft', 'dist', win ? 'windows' : '', photoName),
];
function isIllustratorPhotoPackage(folder) {
  const script = path.join(folder, photoScript);
  if (!fs.existsSync(script)) return false;
  const source = fs.readFileSync(script, 'utf8');
  return /function\s+write\s*\(\s*doc\s*,\s*file\s*,\s*separate\s*\)/.test(source)
    && source.includes('ExportOptionsPNG24');
}
const photoPackage = process.env.PHOTOCRAFT_PACKAGE_DIR || defaultPhotoPackages.find(isIllustratorPhotoPackage);
if (photoPackage && !isIllustratorPhotoPackage(photoPackage)) {
  throw Error('PHOTOCRAFT_PACKAGE_DIR must contain the Illustrator edition of ImportExport-PhotoCraft.');
}
const zxp='dist/'+pluginName+'-'+arch+'.zxp';
const sign=process.env.ZXP_SIGN_CMD||'target/tools/ZXPSignCmd'+(win?'.exe':'');
const run=(c,args)=>execFileSync(c,args,{stdio:'inherit'});
const target=execFileSync('rustc',['-vV'],{encoding:'utf8'}).match(/^host: (.*)$/m)[1];
const metadata=JSON.parse(execFileSync('cargo',['metadata','--format-version','1','--locked','--offline','--filter-platform',target],{maxBuffer:32<<20}));
fs.mkdirSync('dist',{recursive:true});
fs.rmSync(ext,{recursive:true,force:true});
fs.cpSync('illustrator',ext,{recursive:true,filter:p=>!p.endsWith('.DS_Store')});
fs.mkdirSync(ext+'/bin');
fs.copyFileSync('target/release/'+app,ext+'/bin/'+app);
if(!win){
  fs.chmodSync(ext+'/bin/'+app,0o755);
  run('codesign',['--force','--sign','-',ext+'/bin/'+app]);
  run('codesign',['--verify',ext+'/bin/'+app]);
}
if (photoPackage) {
  const photoDestination = path.join(ext, 'photocraft');
  const module = photoName + (win ? '.dll' : '.bundle');
  if (!win) {
    const bundle = path.join(photoPackage, module);
    run('codesign', ['--verify', '--deep', bundle]);
    const cpu = process.arch === 'x64' ? 'x86_64' : process.arch;
    for (const name of [photoName, 'pcraft-engine']) {
      run('lipo', ['-verify_arch', cpu, path.join(bundle, 'Contents', 'MacOS', name)]);
    }
  }
  fs.mkdirSync(photoDestination);
  const files = [module, photoScript, 'Notices'];
  if (win) files.push('pcraft-engine.exe');
  for (const file of files) {
    fs.cpSync(path.join(photoPackage, file), path.join(photoDestination, file), {recursive: true});
  }
  console.log('Bundled PhotoCraft from ' + photoPackage);
} else {
  console.log('No Illustrator-compatible PhotoCraft package found. Building with VectorCraft support only.');
}
const notices=[];
for(const repo of ['vectorcraft','craft-libs']){
  for(const name of ['NOTICE','LICENSE-MIT','LICENSE-APACHE']){
    notices.push(repo+' / '+name,fs.readFileSync('upstream/'+repo+'/'+name,'utf8'));
  }
}
notices.push(fs.readFileSync('upstream/vectorcraft/assets/fonts/OFL-SourceSans3.txt','utf8'));
const texts=new Map();
for(const pkg of metadata.packages) {
  if(pkg.name==='vectorcraft-illustrator')continue;
  const label=pkg.name+' '+pkg.version+' '+(pkg.license||'')+' '+(pkg.repository||'');
  notices.push(label);
  const dir=path.dirname(pkg.manifest_path);
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
    if(entry.isFile()&&/^(copying|licen[sc]e|notice|copyright)([.-]|$)/i.test(entry.name)){
      const text=fs.readFileSync(path.join(dir,entry.name),'utf8');
      if(!texts.has(text))texts.set(text,[]);
      texts.get(text).push(pkg.name);
    }
  }
}
for(const [text,names] of texts) notices.push(names.join(', '),text);
fs.writeFileSync(ext+'/Notices.txt',notices.join('\n\n'));
const tmp=fs.mkdtempSync('target/sign-');
try{
  const cert=process.env.ZXP_CERT||tmp+'/local.p12';
  const password=process.env.ZXP_PASSWORD||randomBytes(18).toString('hex');
  if(!process.env.ZXP_CERT)run(sign,['-selfSignedCert','JP','Tokyo',pluginName,'Local development',password,cert]);
  run(sign,['-sign',ext,tmp+'/signed.zxp',cert,password]);
  run(sign,['-verify',tmp+'/signed.zxp']);
  fs.copyFileSync(tmp+'/signed.zxp',zxp);
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
if(!win){
  const hash=execFileSync('shasum',['-a','256',zxp],{encoding:'utf8'}).split(' ')[0];
  fs.writeFileSync('dist/Install-'+pluginName+'.command',fs.readFileSync('scripts/install-mac.sh','utf8').replace('@ZXP@',path.basename(zxp)).replace('@HASH@',hash),{mode:0o755});
}
console.log(zxp);
