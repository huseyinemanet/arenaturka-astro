import test from 'node:test';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {migrate} from '../src/lib/schema-migrations.mjs';
test('independent Node caches observe committed generation, rollback and process restart',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'arena-cache-process-')),db=new DatabaseSync(join(dir,'arena.sqlite')),children=[];
 try{
  db.exec('PRAGMA journal_mode=WAL');await migrate(db);db.prepare("INSERT INTO settings VALUES('cache_process_fixture','before')").run();
  const module=name=>new URL('../src/lib/'+name,import.meta.url).href;
  const script=join(dir,'child.mjs');writeFileSync(script,`import {db} from ${JSON.stringify(module('db.mjs'))};import {createHtmlCache,htmlCacheConfig} from ${JSON.stringify(module('html-cache.mjs'))};import {createHtmlInvalidation} from ${JSON.stringify(module('html-invalidation.mjs'))};
const cache=createHtmlCache({config:htmlCacheConfig({ARENA_HTML_CACHE:'1'}),invalidation:createHtmlInvalidation(db),eligible:()=>true,resolve:()=>({})});
process.on('message',async()=>{const response=await cache.serve(new Request('https://arenaturka.com/fixture'),async()=>new Response(db.prepare("SELECT value FROM settings WHERE key='cache_process_fixture'").get().value,{headers:{'Content-Type':'text/html'}}),{verified:()=>true});process.send({body:await response.text(),cache:cache.snapshot()});});process.send('ready');`);
  const start=async()=>{const child=fork(script,[],{env:{...process.env,DATA_DIR:dir,ARENA_SCHEMA_PREPARED:'1'},stdio:['ignore','ignore','ignore','ipc']});children.push(child);await new Promise((resolve,reject)=>{child.once('message',resolve);child.once('error',reject);child.once('exit',code=>reject(Error('Child exit '+code)));});return child;};
  const read=child=>new Promise((resolve,reject)=>{child.once('message',resolve);child.send('read',error=>{if(error)reject(error);});});
  const a=await start(),b=await start();for(const child of [a,b]){assert.equal((await read(child)).body,'before');assert.equal((await read(child)).cache.HIT,1);}
  db.exec("BEGIN IMMEDIATE; UPDATE settings SET value='rolled back' WHERE key='cache_process_fixture'");assert.equal((await read(a)).body,'before');db.exec('ROLLBACK');assert.equal((await read(b)).body,'before');
  db.exec("UPDATE settings SET value='after' WHERE key='cache_process_fixture'");for(const child of [a,b]){const value=await read(child);assert.equal(value.body,'after');assert(value.cache.generationMismatch>0);}
  a.kill('SIGKILL');const restarted=await start();assert.equal((await read(restarted)).body,'after');
  db.exec("UPDATE settings SET value='newest' WHERE key='cache_process_fixture'; UPDATE settings SET value='newest' WHERE key='cache_process_fixture'");assert.equal((await read(b)).body,'newest');assert.equal((await read(restarted)).body,'newest');
 }finally{for(const child of children){if(child.exitCode===null&&child.signalCode===null){const exited=new Promise(r=>child.once('exit',r));child.kill('SIGKILL');await exited;}}db.close();rmSync(dir,{recursive:true,force:true});}
});
