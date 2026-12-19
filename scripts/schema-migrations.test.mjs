import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {migrate,verifyMigrations} from '../src/lib/schema-migrations.mjs';
function fixture(t,sources){
 const directory=mkdtempSync(join(tmpdir(),'arena-migrations-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const migrations=sources.map((source,index)=>{const name=`${String(index+1).padStart(4,'0')}-test.mjs`;writeFileSync(join(directory,name),source);return {version:index+1,minimumReaderVersion:index+1,name,checksum:createHash('sha256').update(source).digest('hex')};});
 writeFileSync(join(directory,'manifest.json'),JSON.stringify({format:1,migrations}));return directory;
}
test('bootstrap, legacy adoption and repeated startup preserve existing content',async(t)=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec("CREATE TABLE guest_comments(id INTEGER PRIMARY KEY,post_id INTEGER,author_name TEXT,content TEXT,created_at INTEGER,status TEXT); INSERT INTO guest_comments VALUES(4313,42,'Legacy','Preserved',123,'approved')");
 const result=await migrate(db);assert.equal(result.version,38);assert.equal(result.applied,38);
 assert.equal(db.prepare('SELECT content FROM guest_comments WHERE id=4313').get().content,'Preserved');
 assert.ok(db.prepare('PRAGMA table_info(guest_comments)').all().some(row=>row.name==='member_id'));
 db.exec('DELETE FROM pages');
 assert.equal((await migrate(db)).applied,0);assert.equal(db.prepare('SELECT count(*) AS n FROM pages').get().n,0);
 assert.equal(verifyMigrations(db).version,38);
});
test('failure rolls back the entire batch, schema, data and ledger',async(t)=>{
 const directory=fixture(t,["export function up(db){db.exec('CREATE TABLE example(id INTEGER); INSERT INTO example VALUES(1)')}","export function up(db){db.exec('CREATE TABLE partial(id INTEGER)');throw new Error('deliberate failure')}"]);
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 await assert.rejects(migrate(db,{directory}),/deliberate failure/);
 assert.deepEqual(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all(),[]);
 assert.equal(db.prepare('PRAGMA user_version').get().user_version,0);
});
test('file checksum, applied checksum, future schema and missing migrations fail closed',async(t)=>{
 const directory=fixture(t,["export function up(db){db.exec('CREATE TABLE example(id INTEGER)')}"]);
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());await migrate(db,{directory});
 const path=join(directory,'0001-test.mjs'),original=readFileSync(path,'utf8');
 writeFileSync(path,original+'\n');await assert.rejects(migrate(db,{directory}),/checksum mismatch/);writeFileSync(path,original);
 db.exec("UPDATE schema_migrations SET checksum='changed'");assert.throws(()=>verifyMigrations(db,{directory}),/modified applied/);
 db.exec('DELETE FROM schema_migrations');assert.throws(()=>verifyMigrations(db,{directory}),/disagree/);
 db.exec('PRAGMA user_version=2');await assert.rejects(migrate(db,{directory}),/disagree/);
 db.exec('PRAGMA user_version=0');writeFileSync(join(directory,'0002-unregistered.mjs'),'');assert.throws(()=>verifyMigrations(db,{directory}),/Unregistered/);
});
test('prepared children cannot create or upgrade schema',()=>{
 const db=new DatabaseSync(':memory:');try{assert.throws(()=>verifyMigrations(db),/must complete/);assert.equal(db.prepare('SELECT count(*) AS n FROM sqlite_master').get().n,0);}finally{db.close();}
});
test('two processes serialize on SQLite lock and apply each migration exactly once',async(t)=>{
 const directory=fixture(t,["export function up(db){db.exec('CREATE TABLE example(id INTEGER); INSERT INTO example VALUES(1)'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,250)}"]);
 const path=join(directory,'test.sqlite');
 const source=`import {DatabaseSync} from 'node:sqlite';import {migrate} from ${JSON.stringify(new URL('../src/lib/schema-migrations.mjs',import.meta.url).href)};const db=new DatabaseSync(${JSON.stringify(path)});try{await migrate(db,{directory:${JSON.stringify(directory)}})}finally{db.close()}`;
 const run=()=>new Promise((resolve,reject)=>{const child=spawn(process.execPath,['--input-type=module','-e',source],{stdio:['ignore','ignore','pipe']});let error='';child.stderr.on('data',chunk=>error+=chunk);child.on('error',reject);child.on('exit',code=>code===0?resolve():reject(new Error(error)));});
 await Promise.all([run(),run()]);const db=new DatabaseSync(path);t.after(()=>db.close());assert.equal(db.prepare('SELECT count(*) AS n FROM example').get().n,1);assert.equal(db.prepare('SELECT count(*) AS n FROM schema_migrations').get().n,1);
});
test('feature modules do not initialize schema',()=>{
 for(const name of ['pages','polls','category-order','member-credentials','member-mail-queue','contact-mail','contact-form','background-jobs'])assert.doesNotMatch(readFileSync(resolve(`src/lib/${name}.mjs`),'utf8'),/CREATE TABLE|ALTER TABLE|CREATE INDEX/i);
});
test('failed later upgrade preserves an already applied ledger and existing records',async(t)=>{
 const first="export function up(db){db.exec('CREATE TABLE example(id INTEGER); INSERT INTO example VALUES(7)')}";
 const directory=fixture(t,[first]);const db=new DatabaseSync(':memory:');t.after(()=>db.close());await migrate(db,{directory});
 const next="export function up(db){db.exec('UPDATE example SET id=99');throw new Error('upgrade failed')}";
 const manifest=JSON.parse(readFileSync(join(directory,'manifest.json'),'utf8'));writeFileSync(join(directory,'0002-test.mjs'),next);
 manifest.migrations.push({version:2,minimumReaderVersion:2,name:'0002-test.mjs',checksum:createHash('sha256').update(next).digest('hex')});writeFileSync(join(directory,'manifest.json'),JSON.stringify(manifest));
 await assert.rejects(migrate(db,{directory}),/upgrade failed/);assert.equal(db.prepare('SELECT id FROM example').get().id,7);assert.equal(db.prepare('PRAGMA user_version').get().user_version,1);assert.equal(db.prepare('SELECT count(*) AS n FROM schema_migrations').get().n,1);
});
test('production supervisor stops before either child when migration fails',async(t)=>{
 const directory=fixture(t,["export function up(){}"]);const db=new DatabaseSync(join(directory,'arena.sqlite'));db.exec('PRAGMA user_version=999');db.close();
 const result=await new Promise((resolve,reject)=>{const child=spawn(process.execPath,['scripts/start-production.mjs'],{env:{...process.env,DATA_DIR:directory},stdio:['ignore','pipe','pipe']});let output='';child.stdout.on('data',chunk=>output+=chunk);child.stderr.on('data',chunk=>output+=chunk);child.on('error',reject);child.on('exit',code=>resolve({code,output}));});
 assert.notEqual(result.code,0);assert.match(result.output,/Schema version and migration ledger disagree/);assert.doesNotMatch(result.output,/Server listening|worker started/);
});
test('previous reader accepts explicitly compatible additive upgrade without lowering version',async(t)=>{
 const first="export function up(db){db.exec('CREATE TABLE example(id INTEGER); INSERT INTO example VALUES(7)')}";
 const oldDirectory=fixture(t,[first]);const newDirectory=fixture(t,[first,"export function up(db){db.exec('ALTER TABLE example ADD COLUMN extra TEXT')}"]);
 const path=join(newDirectory,'manifest.json'),manifest=JSON.parse(readFileSync(path,'utf8'));manifest.migrations[1].minimumReaderVersion=1;writeFileSync(path,JSON.stringify(manifest));
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());await migrate(db,{directory:oldDirectory});await migrate(db,{directory:newDirectory});
 assert.equal(verifyMigrations(db,{directory:oldDirectory}).version,2);assert.equal((await migrate(db,{directory:oldDirectory})).applied,0);assert.equal(db.prepare('PRAGMA user_version').get().user_version,2);assert.equal(db.prepare('SELECT id FROM example').get().id,7);
});
test('previous reader rejects a breaking upgrade and a modified compatibility contract',async(t)=>{
 const first="export function up(db){db.exec('CREATE TABLE example(id INTEGER)')}";
 const oldDirectory=fixture(t,[first]),newDirectory=fixture(t,[first,"export function up(){}"]);
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());await migrate(db,{directory:newDirectory});
 assert.throws(()=>verifyMigrations(db,{directory:oldDirectory}),/reader requirement/);await assert.rejects(migrate(db,{directory:oldDirectory}),/reader requirement/);
 db.exec('UPDATE schema_migrations SET minimum_reader_version=1 WHERE version=2');assert.throws(()=>verifyMigrations(db,{directory:newDirectory}),/modified applied/);
});
test('Game scheduling upgrade preserves v21 records and remains readable by the v21 reader',async(t)=>{
 const directory=mkdtempSync(join(tmpdir(),'arena-v21-reader-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const manifest=JSON.parse(readFileSync(resolve('src/lib/migrations/manifest.json'),'utf8'));
 const old={...manifest,migrations:manifest.migrations.slice(0,21)};
 const target=mkdtempSync(join(tmpdir(),'arena-v25-reader-'));t.after(()=>rmSync(target,{recursive:true,force:true}));
 const targetManifest={...manifest,migrations:manifest.migrations.slice(0,25)};
 for(const m of targetManifest.migrations)writeFileSync(join(target,m.name),readFileSync(resolve('src/lib/migrations',m.name)));
 writeFileSync(join(target,'manifest.json'),JSON.stringify(targetManifest));

 writeFileSync(join(directory,'manifest.json'),JSON.stringify(old));for(const m of old.migrations)writeFileSync(join(directory,m.name),readFileSync(resolve('src/lib/migrations',m.name)));
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());await migrate(db,{directory});
 db.exec("INSERT INTO game_candidates(query,normalized,status,error,next_at) VALUES('Frozen Game','frozen game','not_found','context-unverified',12345);UPDATE settings SET value='0' WHERE key='game_cards_visible'");
 const before=db.prepare('SELECT * FROM game_candidates').all();const ledger=db.prepare('SELECT * FROM schema_migrations').all();
 assert.equal((await migrate(db,{directory:target})).applied,4);assert.deepEqual(db.prepare('SELECT * FROM game_candidates').all().map(row=>({...row})),before.map(row=>({...row,exact_search:0})));assert.deepEqual(db.prepare('SELECT * FROM schema_migrations WHERE version<=21').all(),ledger);
 assert.equal(verifyMigrations(db,{directory}).version,25);assert.equal((await migrate(db,{directory})).applied,0);
 db.exec("INSERT INTO game_candidates(query,normalized) VALUES('Old Writer','old writer')");assert.equal(db.prepare('SELECT catalog_target_epoch FROM game_runtime').get().catalog_target_epoch,0);assert.equal(db.prepare("SELECT value FROM settings WHERE key='game_cards_visible'").get().value,'0');
});
test('game isolation upgrade preserves every previous table including the projection counters',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'arena-reader-35-'));
 const db=new DatabaseSync(':memory:');
 t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
 const source=resolve('src/lib/migrations');
 const manifest=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
 manifest.migrations=manifest.migrations.slice(0,35);
 for(const entry of manifest.migrations)writeFileSync(join(dir,entry.name),readFileSync(join(source,entry.name)));
 writeFileSync(join(dir,'manifest.json'),JSON.stringify(manifest));
 await migrate(db,{directory:dir});
 db.exec("INSERT INTO games(igdb_id,name,url) VALUES(1,'Previous','')");
 const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name!='schema_migrations'").all();
 const snapshot=()=>tables.map(({name})=>db.prepare('SELECT * FROM "'+name+'"').all());
 const before=snapshot();
 await migrate(db);
 assert.deepEqual(snapshot(),before);
 assert.equal(verifyMigrations(db,{directory:dir}).version,38);
 db.exec("UPDATE games SET name='Changed' WHERE igdb_id=1");
 assert.equal(db.prepare("SELECT revision FROM game_projection_revision_work WHERE domain='identity'").get().revision,1);
});
