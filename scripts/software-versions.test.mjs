import {mkdtempSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import {nginxPackageResult,clearSoftwareVersionCache,readSoftwareVersions,compareVersions,versionResult,classifyUpdate,summarizeSoftware,securityResult} from '../src/lib/software-versions.mjs';
import {overallState} from '../src/lib/technical-status.mjs';
test('waiting releases stay visible without degrading healthy checks or hiding real issues',()=>{
 const waiting=[{key:'sqlite',state:'waiting'},{key:'nginx',state:'waiting'},{key:'docker',state:'waiting'}];
 const summary=summarizeSoftware(waiting);
 assert.equal(summary.waiting,3);assert.equal(summary.updates,0);assert.equal(summary.state,'ok');
 assert.equal(overallState([summary.state,'ok','ok']),'ok');
 assert.equal(overallState([summary.state,'error']),'error');
 assert.equal(overallState([summary.state,'warning']),'warning');
 assert.equal(summarizeSoftware([...waiting,{state:'warning'}]).state,'warning');
 assert.equal(summarizeSoftware([...waiting,{state:'unknown'}]).state,'unknown');
});
test('version comparison uses numbers and rejects prereleases or missing versions',()=>{
 assert.equal(compareVersions('7.9.0','7.10.0'),-1);
 assert.equal(compareVersions('v24.21.0','24.21.0'),0);
 assert.equal(compareVersions('3.53.1','3.52.0'),1);
 for(const value of [null,'','1.0.0-beta.1','garbage'])assert.equal(compareVersions(value,'1.0.0'),null);
});
test('SQLite waits for a verified LTS bundle and uses its actual version when available',()=>{
 const now=Date.now(), checkedAt=new Date(now).toISOString();
 const row={key:'sqlite',state:'warning',installed:'3.53.4',latest:'3.54.1',nodeLtsVersion:'24.22.0',nodeLtsSqlite:'3.53.4',nodeLtsCheckedAt:checkedAt};
 assert.equal(classifyUpdate(row,now).state,'waiting');
 const next=classifyUpdate({...row,nodeLtsSqlite:'3.54.0'},now);
 assert.equal(next.state,'warning');assert.equal(next.targetVersion,'3.54.0');
 assert.equal(classifyUpdate({...row,nodeLtsFailed:true},now).state,'waiting');
 assert.equal(classifyUpdate({...row,nodeLtsSqlite:'3.54.1'},now+7200001).state,'waiting');
});
test('Ubuntu updates use the configured package candidate, not the upstream number',()=>{
 const row={key:'nginx',state:'warning',installed:'1.24.0',latest:'1.30.6',package:{verified:true,installed:'1.24.0-2ubuntu7.18',candidate:'1.24.0-2ubuntu7.18',updateAvailable:false}};
 assert.equal(classifyUpdate(row).state,'waiting');
 const next=classifyUpdate({...row,package:{...row.package,candidate:'1.24.0-2ubuntu7.19',updateAvailable:true}});
 assert.equal(next.state,'warning');assert.equal(next.targetVersion,'1.24.0-2ubuntu7.19');
 assert.equal(classifyUpdate({...row,package:undefined}).statusLabel,'Kanal kontrolü bekleniyor');
 assert.equal(classifyUpdate({...row,installed:'1.30.0'}).statusLabel,'Kanal kontrolü bekleniyor');
 assert.equal(classifyUpdate({...row,state:'unknown'}).state,'unknown');
});
test('major transitions require review while same-major application updates are available',()=>{
 const row={key:'npm:astro',state:'warning',installed:'7.4.0',latest:'7.5.0'};
 assert.equal(classifyUpdate(row).statusLabel,'Uygulanabilir');
 assert.equal(classifyUpdate({...row,latest:'8.0.0'}).state,'waiting');
});
test('unverified and stale upstream results never claim current',()=>{
 const now=Date.now(), row={label:'Astro',installed:'7.4.0',latest:'7.4.0',checkedAt:new Date(now).toISOString()};
 assert.equal(versionResult(row,now).state,'ok');
 assert.equal(versionResult({...row,latest:'7.5.0'},now).state,'warning');
 assert.equal(versionResult({...row,installed:null},now).state,'unknown');
 assert.equal(versionResult(row,now+7200001).state,'unknown');
 assert.equal(versionResult(row,now-61000).state,'unknown');
 assert.equal(versionResult({...row,installed:'8.0.0'},now).state,'unknown');
 assert.equal(versionResult(row,now).label,'Astro');
});

test('Version cache invalidation removes the saved report, preserves other data and is repeatable',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'arena-version-clear-'));
 try{writeFileSync(join(directory,'software-versions.json'),'{}');writeFileSync(join(directory,'keep.json'),'retained');await clearSoftwareVersionCache(directory);assert.equal(existsSync(join(directory,'software-versions.json')),false);assert.equal(existsSync(join(directory,'keep.json')),true);await clearSoftwareVersionCache(directory);}finally{rmSync(directory,{recursive:true,force:true});}
});
test('Version invalidation waits for an in-flight writer and removes its completed report',async t=>{
 const directory=mkdtempSync(join(tmpdir(),'arena-version-writer-'));let release,started;
 const gate=new Promise(resolve=>{release=resolve;}),began=new Promise(resolve=>{started=resolve;});
 t.mock.method(globalThis,'fetch',async()=>{started();await gate;throw new Error('Synthetic offline source');});
 try{const reading=readSoftwareVersions(directory,{software:[]},'3.0.0');await began;let finished=false;const clearing=clearSoftwareVersionCache(directory).then(()=>{finished=true;});await new Promise(resolve=>setImmediate(resolve));assert.equal(finished,false);release();await Promise.all([reading,clearing]);assert.equal(existsSync(join(directory,'software-versions.json')),false);}finally{release();rmSync(directory,{recursive:true,force:true});}
});

test('security findings remain separate from update availability and stale scans are never verified',()=>{
 const now=Date.now(),audit={checkedAt:new Date(now).toISOString(),vulnerabilities:{astro:{severity:'high'}}};
 assert.equal(securityResult({key:'npm:astro',state:'ok'},audit,now).securityStatus,'vulnerable');
 assert.equal(securityResult({key:'npm:react'},audit,now).securityStatus,'verified');
 assert.equal(securityResult({key:'npm:react'},audit,now+86400001).securityStatus,'unknown');
 assert.equal(securityResult({key:'npm:react'},undefined,now).securityStatus,'unknown');
 assert.equal(securityResult({key:'npm:react'},{...audit,failed:true},now).securityStatus,'unknown');
 assert.equal(securityResult({key:'node',installed:'24.22.0'},audit,now).securityStatus,'vulnerable');
});

test('Nginx uses fresh Ubuntu package versions even when upstream differs',()=>{
 const row={key:'nginx',installed:'1.24.0',latest:'1.30.6',package:{verified:true,installed:'1.24.0-2ubuntu7.23',candidate:'1.24.0-2ubuntu7.23',updateAvailable:false}};
 const host={collectedAt:new Date().toISOString(),stale:false};
 assert.equal(nginxPackageResult(row,host).state,'ok');
 assert.equal(nginxPackageResult(row,host).installed,'1.24.0-2ubuntu7.23');
 assert.equal(nginxPackageResult({...row,package:{...row.package,updateAvailable:true}},host).state,'warning');
 assert.equal(nginxPackageResult(row,{...host,stale:true}).state,'unknown');
});

test('dashboard returns before remote checks without reporting a stale version as current',async t=>{
 const directory=mkdtempSync(join(tmpdir(),'arena-version-summary-'));
 let release;
 const gate=new Promise(resolve=>{release=resolve;});
 t.mock.method(globalThis,'fetch',async()=>{await gate;throw new Error('Offline');});
 try{
  const summary=await readSoftwareVersions(directory,{software:[]},'3.0.0',{wait:false});
  assert.equal(summary.checkedAt,undefined);
  assert.equal(summary.rows.find(row=>row.key==='sqlite').state,'unknown');
  release();
  const detail=await readSoftwareVersions(directory,{software:[]},'3.0.0');
  assert.ok(detail.checkedAt);
 }finally{release();await clearSoftwareVersionCache(directory);rmSync(directory,{recursive:true,force:true});}
});
