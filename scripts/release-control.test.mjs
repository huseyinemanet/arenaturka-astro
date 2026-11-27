import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,readFileSync,existsSync,symlinkSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseReleaseStatus,readReleaseStatus,releaseBlock,createReleaseRequest,REQUEST_FILE,STATUS_FILE} from '../src/lib/release-control.mjs';

const A='a'.repeat(40),B='b'.repeat(40),now=Date.parse('2026-11-27T12:00:00Z');
const status=(extra={})=>({schema:1,state:'idle',checkedAt:'2026-11-27T11:55:00Z',current:A,available:B,dirty:false,branch:'main',pending:[{commit:B,subject:'Add feature'}],run:null,...extra});
const parsed=(extra,at=now)=>parseReleaseStatus(JSON.stringify(status(extra)),at);
const dir=()=>mkdtempSync(join(tmpdir(),'arena-release-'));

test('Status parsing keeps only expected fields and detects stale data',()=>{
 const value=parsed({secret:'x',pending:[{commit:B,subject:'ok',extra:1},{commit:'bad',subject:'dropped'}]});
 assert.deepEqual(value.pending,[{commit:B,subject:'ok'}]);assert.equal('secret' in value,false);assert.equal(value.stale,false);
 assert.equal(parsed({},now+31*60*1000).stale,true);
 assert.equal(parseReleaseStatus('{',now),null);assert.equal(parseReleaseStatus(JSON.stringify({schema:2}),now),null);
 assert.equal(parsed({state:'running',run:{result:null,stage:'build'}}).state,'running');
 assert.equal(parsed({state:'running'}).state,'idle');
});

test('Release is blocked unless fresh, clean, idle, behind and for the exact commit the admin saw',()=>{
 assert.equal(releaseBlock(parsed(),B),null);
 for(const [extra,commit] of [[{},A],[{available:A},A],[{dirty:true},B],[{branch:'x'},B],[{state:'running',run:{result:null}},B]])assert.ok(releaseBlock(parsed(extra),commit),JSON.stringify(extra));
 assert.ok(releaseBlock(null,B));assert.ok(releaseBlock(parsed({},now+60*60*1000),B));
});

test('A request is one strictly shaped, owner-only file and a second one is refused',async()=>{
 const d=dir();try{
  const first=await createReleaseRequest(d,{commit:B,actor:'member:7',status:parsed(),now});
  assert.equal(first.ok,true);
  const body=JSON.parse(readFileSync(join(d,REQUEST_FILE),'utf8'));
  assert.deepEqual(Object.keys(body).sort(),['actor','commit','id','requested_at']);
  assert.match(body.id,/^[a-f0-9]{32}$/);assert.equal(body.requested_at,'2026-11-27T12:00:00Z');
  assert.equal(readdirSync(d).filter(name=>name.endsWith('.tmp')).length,0);
  assert.equal((await createReleaseRequest(d,{commit:B,actor:'member:7',status:parsed(),now})).status,409);
 }finally{rmSync(d,{recursive:true,force:true});}
});

test('Blocked or malformed requests write nothing',async()=>{
 const d=dir();try{
  assert.equal((await createReleaseRequest(d,{commit:A,actor:'member:7',status:parsed(),now})).status,409);
  assert.equal((await createReleaseRequest(d,{commit:B,actor:'x; reboot',status:parsed(),now})).status,400);
  assert.equal(existsSync(join(d,REQUEST_FILE)),false);
 }finally{rmSync(d,{recursive:true,force:true});}
});

test('Status reads never follow a symlink',async()=>{
 const d=dir();try{
  writeFileSync(join(d,'real.json'),JSON.stringify(status()));
  symlinkSync(join(d,'real.json'),join(d,STATUS_FILE));
  assert.equal(await readReleaseStatus(d,now),null);
  rmSync(join(d,STATUS_FILE));writeFileSync(join(d,STATUS_FILE),JSON.stringify(status()));
  assert.equal((await readReleaseStatus(d,now)).available,B);
 }finally{rmSync(d,{recursive:true,force:true});}
});
