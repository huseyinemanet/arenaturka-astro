import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('Release gates run the entire sequence in isolated data and stop at each failure',()=>{
 const root=mkdtempSync(join(tmpdir(),'arena-gate-contract-'));
 try {
  const log=join(root,'calls.jsonl');
  const fake=join(root,'npm');
  writeFileSync(fake,`#!/usr/bin/env node
import {appendFileSync,writeFileSync} from 'node:fs';
const step=process.argv.slice(2).join(' ');
appendFileSync(process.env.GATE_LOG,JSON.stringify({step,data:process.env.DATA_DIR})+'\\n');
writeFileSync(process.env.DATA_DIR+'/gate-marker','isolated');
process.exit(step===process.env.FAIL_GATE?7:0);
`,{mode:0o755});
  const expected=['test','run typecheck','run build:production'];
  for(const fail of [...expected,'none']) {
   writeFileSync(log,'');
   const result=spawnSync(process.execPath,[fileURLToPath(new URL('./verify-release.mjs',import.meta.url))],{
    encoding:'utf8',env:{...process.env,PATH:root+':'+process.env.PATH,DATA_DIR:root,GATE_LOG:log,FAIL_GATE:fail},
   });
   const calls=readFileSync(log,'utf8').trim().split('\n').map(line=>JSON.parse(line));
   const count=fail==='none'?3:expected.indexOf(fail)+1;
   assert.equal(result.status,fail==='none'?0:1,result.stderr);
   assert.deepEqual(calls.map(call=>call.step),expected.slice(0,count));
   assert.notEqual(calls[0].data,root,'Inherited data must never be used');
   assert.equal(new Set(calls.map(call=>call.data)).size,1);
   assert.equal(existsSync(calls[0].data),false,'Disposable data is removed on success and failure');
   assert.equal(existsSync(join(root,'gate-marker')),false);
  }
 } finally {rmSync(root,{recursive:true,force:true});}
});
