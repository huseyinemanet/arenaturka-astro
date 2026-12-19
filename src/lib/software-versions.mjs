import {readFile, writeFile, rename, rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join, dirname} from 'node:path';
const require = createRequire(import.meta.url);
const HOUR = 3600000;
let pending;

export function compareVersions(installed, latest) {
 const parse = value => typeof value === 'string' && /^v?\d+\.\d+\.\d+(?:\.\d+)?$/.test(value) ? value.replace(/^v/,'').split('.').map(Number) : null;
 const a=parse(installed), b=parse(latest);
 if(!a || !b) return null;
 for(let i=0;i<Math.max(a.length,b.length);i++) {const d=(a[i]||0)-(b[i]||0);if(d) return Math.sign(d);}
 return 0;
}
export function versionResult(row, now=Date.now()) {
 const checked=Date.parse(row.checkedAt), fresh=!row.failed&&Number.isFinite(checked)&&now-checked<=2*HOUR&&checked-now<=60000;
 const comparison=compareVersions(row.installed,row.latest);
 const state=!fresh||comparison===null?'unknown':comparison<0?'warning':comparison>0?'unknown':'ok';
 const label=state==='warning'?'Güncelleme var':state==='ok'?'Güncel':comparison>0&&fresh?'Sürüm kanalı farklı':'Doğrulanamadı';
 return {...row,state,statusLabel:label};
}
export function classifyUpdate(row, now=Date.now()) {
 if(row.state!=='warning') return row;
 const wait = (statusLabel,reason) => ({...row,state:'waiting',statusLabel,reason});
 if(row.key==='sqlite') {
  if(row.runtimeNode&&row.nodeLtsVersion&&row.runtimeNode.split('.')[0]!==row.nodeLtsVersion.split('.')[0]) return wait('Uyumluluk incelemesi','Yeni Node.js ana sürümü için uyumluluk kontrolü gerekiyor.');
  const checked=Date.parse(row.nodeLtsCheckedAt);
  if(!row.nodeLtsFailed&&Number.isFinite(checked)&&now-checked<=2*HOUR&&checked-now<=60000&&compareVersions(row.installed,row.nodeLtsSqlite)===-1)
   return {...row,targetVersion:row.nodeLtsSqlite,statusLabel:'Uygulanabilir',reason:`Node.js ${row.nodeLtsVersion} LTS imajıyla güncellenebilir.`};
  return wait('Node.js bekleniyor',row.nodeLtsFailed||!Number.isFinite(checked)||now-checked>2*HOUR||checked-now>60000?'Uygun Node.js LTS imajı henüz doğrulanamadı.':`Güncel Node.js LTS, SQLite ${row.nodeLtsSqlite} içeriyor; yeni imaj bekleniyor.`);
 }
 if(['nginx','docker'].includes(row.key)) {
  const pkg=row.package;
  if(!pkg?.verified||!pkg.installed?.replace(/^\d+:/,'').startsWith(row.installed+'-')) return wait('Kanal kontrolü bekleniyor','Ubuntu paket adayı henüz doğrulanamadı.');
  if(pkg.updateAvailable) return {...row,targetVersion:pkg.candidate,statusLabel:'Uygulanabilir',reason:'Yapılandırılmış Ubuntu kanalında daha yeni paket var.'};
  return wait('Ubuntu kanalı bekleniyor',row.key==='docker'?'Ubuntu kanalında daha yeni paket yok; kanal değişimi canlı uygulamayı etkileyebilir.':'Ubuntu kanalında daha yeni paket yok; upstream sürümü ayrı.');
 }
 const major=value=>Number(value.replace(/^v/,'').split('.')[0]);
 if(major(row.installed)!==major(row.latest)) return wait('Uyumluluk incelemesi','Ana sürüm geçişi için uyumluluk kontrolü gerekiyor.');
 return {...row,statusLabel:'Uygulanabilir'};
}

// Ubuntu backports security fixes without changing the upstream version.
export function nginxPackageResult(row, host) {
 if(row.key!=='nginx') return row;
 const pkg=row.package;
 if(!host || host.stale || !pkg?.verified || !pkg.installed || !pkg.candidate)
  return {...row,state:'unknown',statusLabel:'Kanal kontrolü bekleniyor'};
 return {...row,installed:pkg.installed,targetVersion:pkg.candidate,
  state:pkg.updateAvailable?'warning':'ok',
  statusLabel:pkg.updateAvailable?'Uygulanabilir':'Güncel',
  reason:'Yapılandırılmış Ubuntu paket kanalı esas alınır.',
  checkedAt:host.collectedAt};
}
export function summarizeSoftware(rows) {
 const updates=rows.filter(row=>row.state==='warning').length, waiting=rows.filter(row=>row.state==='waiting').length, unknown=rows.filter(row=>row.state==='unknown').length;
 const securityFindings=rows.filter(row=>row.securityStatus==='vulnerable').length,securityUnknown=rows.filter(row=>row.securityStatus==='unknown').length;
 return {rows,updates,waiting,unknown,securityFindings,securityUnknown,state:updates||securityFindings?'warning':unknown||securityUnknown?'unknown':'ok'};
}
async function get(url, json=true) {
 const response=await fetch(url,{signal:AbortSignal.timeout(10000),headers:{'User-Agent':'ArenaTurka-Version-Check','Accept':json?'application/json':'text/html'}});
 if(!response.ok) throw new Error('Source unavailable');
 return json?response.json():response.text();
}
function packageVersion(name) {
 try {return require(join(process.cwd(),'node_modules',name,'package.json')).version;} catch {
 try {return require(`${name}/package.json`).version;} catch {}
  try {let dir=dirname(require.resolve(name));for(let i=0;i<8;i++,dir=dirname(dir)){try{const p=require(join(dir,'package.json'));if(p.name===name)return p.version;}catch{}}} catch {}
  return null;
 }
}
async function inventory(host, sqlite) {
 const manifest=JSON.parse(await readFile(join(process.cwd(),'package.json'),'utf8'));
 const packages=Object.keys({...manifest.dependencies,...manifest.devDependencies});
 return [
  {key:'node',label:'Node.js (LTS)',installed:process.versions.node,source:'https://nodejs.org/dist/index.json'},
  {key:'sqlite',label:'SQLite',installed:sqlite,runtimeNode:process.versions.node,source:'https://www.sqlite.org/changes.html',note:'Node.js ile birlikte gelir'},
  ...(host?.software||['nginx','docker','compose'].map(key=>({key,label:({nginx:'Nginx',docker:'Docker Engine',compose:'Docker Compose'})[key],installed:null}))).map(row=>({...row,source:({nginx:'https://nginx.org/en/download.html',docker:'https://api.github.com/repos/moby/moby/releases/latest',compose:'https://api.github.com/repos/docker/compose/releases/latest'})[row.key],note:row.key==='nginx'?'Kararlı upstream sürümü; dağıtım yamaları ayrı tutulur':undefined})),
  ...packages.map(name=>({key:`npm:${name}`,label:name,installed:packageVersion(name),source:`https://registry.npmjs.org/${encodeURIComponent(name)}/latest`,note:manifest.devDependencies?.[name]?'Geliştirme bağımlılığı':undefined}))
 ];
}
async function latest(row) {
 const value=await get(row.source,!['sqlite','nginx'].includes(row.key));
 if(row.key==='node') return value.find(item=>item.lts)?.version?.replace(/^v/,'');
 if(row.key==='sqlite') return value.match(/<h3[^>]*>\s*\d{4}-\d{2}-\d{2}\s+\((\d+\.\d+\.\d+)\)/i)?.[1];
 if(row.key==='nginx') return value.match(/Stable version[\s\S]*?nginx-(\d+\.\d+\.\d+)\.tar/i)?.[1];
 if(['docker','compose'].includes(row.key)) return value.tag_name?.replace(/^(?:docker-)?v/,'');
 return value.version;
}
export function securityResult(row,audit,now=Date.now()){
 const checked=Date.parse(audit?.checkedAt),fresh=!audit?.failed&&Number.isFinite(checked)&&now-checked<=24*HOUR&&checked-now<=60000;
 if(row.key==='node'){const baseline=({'22':'22.23.4','24':'24.22.1','26':'26.12.1'})[String(row.installed).replace(/^v/,'').split('.')[0]],comparison=baseline?compareVersions(row.installed,baseline):null;return {...row,securityStatus:comparison===null?'unknown':comparison<0?'vulnerable':'baseline',securityLabel:comparison===null?'Node güvenlik tabanı doğrulanamadı':comparison<0?'Bilinen güvenlik açığı':'21 Ekim Node güvenlik tabanı sağlandı'};}
 if(!row.key.startsWith('npm:'))return row;
 const vulnerability=fresh?audit.vulnerabilities?.[row.key.slice(4)]:null;
 return {...row,securityStatus:!fresh?'unknown':vulnerability?'vulnerable':'verified',securityLabel:!fresh?'Güvenlik taraması güncel değil':vulnerability?'Bilinen güvenlik açığı':'Son npm taramasında açık yok',securityCheckedAt:audit?.checkedAt};
}
export async function readSoftwareVersions(dataDir,host,sqlite,{wait=true}={}) {
 let rows;
 try {rows=await inventory(host,sqlite);} catch {return {rows:[],state:'unknown',updates:0,waiting:0,unknown:1,checkedAt:null};}
 const path=join(dataDir,'software-versions.json');
 let cache={};
 try {cache=JSON.parse(await readFile(path,'utf8'));} catch {}
 const now=Date.now(), age=now-Date.parse(cache.attemptedAt);
 if(!('nodeLtsFailed' in (cache.entries?.sqlite||{}))||rows.some(row=>!cache.entries?.[row.key])||!Number.isFinite(age)||age<0||age> (cache.failed?300000:HOUR)) {
  if(!pending) pending=(async()=>{
   const entries=await Promise.all(rows.map(async row=>{
    try {const value=await latest(row);if(compareVersions(value,value)!==0)throw new Error('Invalid version');return [row.key,{latest:value,checkedAt:new Date().toISOString()}];}
    catch {return [row.key,{...cache.entries?.[row.key],failed:true}];}
   }));
   const values=Object.fromEntries(entries);
   try {
    if(values.node.failed)throw new Error('Node LTS unverified');
    const header=await get(`https://raw.githubusercontent.com/nodejs/node/v${values.node.latest}/deps/sqlite/sqlite3.h`,false);
    const sqlite=header.match(/#define SQLITE_VERSION\s+"([\d.]+)"/)?.[1];
    if(compareVersions(sqlite,sqlite)!==0)throw new Error('SQLite version missing');
    Object.assign(values.sqlite,{nodeLtsVersion:values.node.latest,nodeLtsSqlite:sqlite,nodeLtsCheckedAt:new Date().toISOString(),nodeLtsFailed:false});
   } catch {values.sqlite.nodeLtsFailed=true;}
   const result={attemptedAt:new Date().toISOString(),failed:entries.some(([,v])=>v.failed)||values.sqlite.nodeLtsFailed,entries:values};
   const temp=path+'.tmp';
   try {await writeFile(temp,JSON.stringify(result),{mode:0o600});await rename(temp,path);} catch {}
   return result;
  })().finally(()=>{pending=null;});
  // The dashboard must not wait for registries. Only the detailed view
  // waits for refreshed values. Never label expired data as current.
  if(wait) cache=await pending;
  else cache={};
 }
 let audit;try{audit=JSON.parse(await readFile(join(dataDir,'security-audit.json'),'utf8'));}catch{}
 rows=rows.map(row=>securityResult(classifyUpdate(versionResult({...row,...cache.entries?.[row.key],...(['nginx','docker','compose'].includes(row.key)&&host?.stale?{installed:null}:{})})),audit));
 rows=rows.map(row=>nginxPackageResult(row,host));
 const securityAge=now-Date.parse(audit?.checkedAt),securityFresh=!audit?.failed&&Number.isFinite(securityAge)&&securityAge>=-60000&&securityAge<=24*HOUR;
 if(audit?.os){const high=Number(audit.os.HIGH||0),critical=Number(audit.os.CRITICAL||0);if(high||critical)rows.push({key:'os-security',label:'Container işletim sistemi güvenliği',installed:'Debian 12',source:'https://security-tracker.debian.org/tracker/',state:securityFresh?'waiting':'unknown',statusLabel:securityFresh?'Dağıtım yaması bekleniyor':'Güvenlik taraması güncel değil',reason:`Son Trivy taraması: ${critical} kritik, ${high} yüksek paket kaydı. Düzeltmesi bulunan yüksek/kritik kayıtlar yayını engeller. Paket kaydı sayısı, uygulamada kanıtlanmış açık sayısı değildir.`,checkedAt:audit.checkedAt});}
 return {...summarizeSoftware(rows),checkedAt:cache.attemptedAt};
}

// Wait for any in-flight writer before removing the saved version report.
export async function clearSoftwareVersionCache(dataDir) {
 if(pending)await pending;
 await rm(join(dataDir,'software-versions.json'),{force:true});
}
