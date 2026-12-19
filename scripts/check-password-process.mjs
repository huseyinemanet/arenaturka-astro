import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
const state=JSON.parse(readFileSync(resolve(process.env.ARENA_PASSWORD_HEALTH_DIR||process.env.DATA_DIR||'./data','.password-worker-health.json'),'utf8'));
assert(state.ready&&Date.now()-state.heartbeat<20000&&state.pid!==state.webPid);
const command=pid=>readFileSync('/proc/'+pid+'/cmdline','utf8').split('\0');
assert(command(state.pid).some(arg=>arg.endsWith('/scripts/password-worker.mjs')));
assert(command(state.webPid).includes('dist/server/entry.mjs'));
const parent=Number(readFileSync('/proc/'+state.pid+'/status','utf8').match(/^PPid:\s+(\d+)/m)?.[1]);assert.equal(parent,state.webPid);
const keys=readFileSync('/proc/'+state.pid+'/environ','utf8').split('\0').filter(Boolean).map(entry=>entry.split('=',1)[0]);
// Node adds these IPC bookkeeping keys to the explicitly supplied environment.
const allowed=new Set(['NODE_ENV','NODE_CHANNEL_FD','NODE_CHANNEL_SERIALIZATION_MODE']);
assert(keys.includes('NODE_ENV')&&keys.every(key=>allowed.has(key)));
assert.equal(state.limits.active,1);assert.equal(state.limits.waiting,8);assert(state.active<=1&&state.waiting<=8);
console.log('PASS isolated password process, shared capacity bounds and credential-free environment');
