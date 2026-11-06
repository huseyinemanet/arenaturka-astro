import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHostStatus,resourceState,overallState} from '../src/lib/technical-status.mjs';
const now = Date.parse('2026-10-19T09:00:00Z');
const sample = {schema:1,collectedAt:new Date(now).toISOString(),disk:{total:100,used:70,free:25},memory:{total:100,available:40},checks:[]};
test('invalid resources cannot report health',()=>{
 for(const value of [{}, {...sample,disk:{total:0,used:0,free:0}},{...sample,memory:{total:100,available:101}},{...sample,disk:{total:100,used:-1,free:50}}]) assert.throws(()=>parseHostStatus(JSON.stringify(value),now));
});
test('stale and future host metrics are unverified',()=>{
 assert.equal(parseHostStatus(JSON.stringify(sample),now).stale,false);
 assert.equal(parseHostStatus(JSON.stringify(sample),now+181000).stale,true);
 assert.equal(parseHostStatus(JSON.stringify(sample),now-61000).stale,true);
});
test('OS available disk space preserves reserved space',()=>{
 const disk=parseHostStatus(JSON.stringify(sample),now).disk;
 assert.equal(disk.free,25);assert.equal(disk.used,70);
});
test('thresholds and unknown checks prevent all healthy result',()=>{
 assert.equal(resourceState(84),'ok');assert.equal(resourceState(85),'warning');assert.equal(resourceState(95),'error');
 assert.equal(overallState(['ok','unknown']),'unknown');assert.equal(overallState(['warning','error']),'error');assert.equal(overallState(['ok','ok']),'ok');
});

test('Drive card never inherits legacy Mac health and hides stale evidence',async()=>{
 const {driveBackupStatus}=await import('../src/lib/technical-status.mjs');
 assert.equal(driveBackupStatus({backup:{state:'ok',retained:0}}).state,'unknown');
 const host={backup:{provider:'google-drive',state:'ok',retained:3,createdAt:new Date(now).toISOString(),scheduled:true}};
 assert.equal(driveBackupStatus(host).retained,3);
 assert.equal(driveBackupStatus({...host,stale:true}).retained,null);
 assert.equal(driveBackupStatus({...host,backup:{...host.backup,retained:-1}}).retained,null);
});

test('CPU sample is optional and only valid percentages are shown',async()=>{
 const {cpuStatus}=await import('../src/lib/technical-status.mjs');
 assert.equal(parseHostStatus(JSON.stringify(sample),now).cpu,null);
 const cpu={percent:7.5,average1h:6,peak1h:20,average24h:5,peak24h:61.2,samples:90};
 assert.deepEqual(parseHostStatus(JSON.stringify({...sample,cpu}),now).cpu,cpu);
 assert.deepEqual(cpuStatus({percent:null,average24h:4,peak24h:9,samples:2}),{percent:null,average1h:null,peak1h:null,average24h:4,peak24h:9,samples:2});
 for(const bad of [{},{percent:101},{percent:-1},{percent:'7'},{percent:NaN},[],'x',7]) assert.equal(cpuStatus(bad),null);
 assert.equal(cpuStatus({percent:5,average1h:'x',peak24h:500,samples:-3}).average1h,null);
 assert.equal(cpuStatus({percent:5,samples:-3}).samples,0);
});
