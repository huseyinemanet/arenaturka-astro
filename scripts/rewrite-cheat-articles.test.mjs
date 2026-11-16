import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

const dir=mkdtempSync(join(tmpdir(),'arena-cheat-rewrite-')),data=join(dir,'data'),input=join(dir,'batch.json');
process.env.DATA_DIR=data;
const {db,run,one}=await import('../src/lib/db.mjs');
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'writer','Writer',1)");
run("INSERT INTO categories(id,name,slug) VALUES(1,'Oyun Hileleri','oyun-hileleri')");
run("INSERT INTO posts(id,title,slug,content,excerpt,category_id,author_id,status,created_at,updated_at) VALUES(1,'Test Hileleri','test-hileleri','<p>Eski icerik yeterince uzun degil.</p>','Eski ozet',1,1,'published',1,1)");
db.close();
const content='<p>'+('Dogrulanmis ve guvenli aciklama '.repeat(30))+'</p>';
writeFileSync(input,JSON.stringify({articles:[{id:1,version:1,title:'Test Hileleri',slug:'test-hileleri',content,excerpt:'Dogrulanmis oyun ici yontemleri ve kayit guvenligi uyarilarini aciklayan yeterli uzunlukta ozet metni.',sources:['https://example.com/source']}]}));
const runScript=(...args)=>spawnSync(process.execPath,['scripts/rewrite-cheat-articles.mjs',input,...args],{cwd:process.cwd(),env:{...process.env,DATA_DIR:data},encoding:'utf8'});

test('preview degisiklik yapmaz, apply surumlu gecmisle kaydeder',()=>{
 let result=runScript();assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/"mode": "preview"/);
 let check=new (requireDatabase())(join(data,'arena.sqlite'));assert.equal(check.prepare('SELECT content FROM posts WHERE id=1').get().content,'<p>Eski icerik yeterince uzun degil.</p>');check.close();
 result=runScript('--apply');assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/"mode":"applied"/);
 check=new (requireDatabase())(join(data,'arena.sqlite'));assert.match(check.prepare('SELECT content FROM posts WHERE id=1').get().content,/Dogrulanmis/);assert.equal(check.prepare("SELECT version FROM content_versions WHERE kind='post' AND entity_id=1").get().version,2);assert.equal(check.prepare("SELECT operation FROM content_revisions WHERE kind='post' AND entity_id=1 ORDER BY version DESC LIMIT 1").get().operation,'verified-cheat-rewrite');check.close();
 result=runScript('--apply');assert.notEqual(result.status,0);assert.match(result.stderr,/Surum cakismasi/);
});

function requireDatabase(){return (globalThis.process.getBuiltinModule('node:sqlite')).DatabaseSync;}
test.after(()=>rmSync(dir,{recursive:true,force:true}));
