import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
const directory=mkdtempSync(join(tmpdir(),'arena-album-race-'));process.env.DATA_DIR=directory;
const {db,run}=await import('../src/lib/db.mjs');
const {writeDatabase}=await import('../src/lib/db-write.mjs');
const {saveAlbum,loadAlbum}=await import('../src/lib/albums.mjs');
test('Concurrent album writers recheck captured versions after database admission',async()=>{
 run("INSERT INTO media(id,filename,sha256,mime,size,created_at) VALUES(1,'race.png','race','image/png',1,1)");
 const initial=await writeDatabase(()=>saveAlbum({name:'Race',mediaIds:[1]}));
 const source=`import {db} from ${JSON.stringify(new URL('../src/lib/db.mjs',import.meta.url).href)};import {writeDatabase} from ${JSON.stringify(new URL('../src/lib/db-write.mjs',import.meta.url).href)};import {saveAlbum} from ${JSON.stringify(new URL('../src/lib/albums.mjs',import.meta.url).href)};try{console.log(JSON.stringify(await writeDatabase(()=>{const result=saveAlbum({id:${JSON.stringify(initial.id)},name:process.argv[1],version:1,mediaIds:[1]});Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,75);return result;})));}finally{db.close();}`;
 const writer=name=>new Promise((resolve,reject)=>{const child=spawn(process.execPath,['--input-type=module','-e',source,name],{env:{...process.env,DATA_DIR:directory}});let output='',error='';child.stdout.on('data',c=>output+=c);child.stderr.on('data',c=>error+=c);child.on('error',reject);child.on('exit',code=>code===0?resolve(JSON.parse(output)):reject(new Error(error)));});
 const results=await Promise.all([writer('One'),writer('Two')]);assert.equal(results.filter(r=>r.conflict).length,1);assert.equal(results.filter(r=>r.id).length,1);assert.equal(loadAlbum(initial.id).version,2);assert.equal(loadAlbum(initial.id).items.length,1);
});
test.after(()=>{db.close();rmSync(directory,{recursive:true,force:true});});
