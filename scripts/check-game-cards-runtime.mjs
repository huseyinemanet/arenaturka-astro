// Destructive fixture setup is allowed ONLY in an explicitly marked temporary copy.
import assert from 'node:assert/strict';
import {readFileSync,existsSync,writeFileSync,mkdirSync,copyFileSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as pause} from 'node:timers/promises';
import {createHash} from 'node:crypto';
import {atomic,putGame,editAssignment,loadArticle} from '../src/lib/games/repository.mjs';
const data=resolve(process.env.DATA_DIR||'');assert(data.startsWith(resolve(tmpdir())+'/arena-game-preview-')&&existsSync(join(data,'.game-cards-test')),'Requires marked temporary database copy');
const {db}=await import('../src/lib/db.mjs');
const run=(sql,...a)=>db.prepare(sql).run(...a),one=(sql,...a)=>db.prepare(sql).get(...a);
run('DELETE FROM background_jobs');run("UPDATE settings SET value='0' WHERE key='indexnow_enabled'");
const author=one('SELECT id FROM members ORDER BY id LIMIT 1').id,category=one('SELECT id FROM categories ORDER BY id LIMIT 1').id;
const postId=900001;
run("INSERT OR REPLACE INTO posts(id,title,slug,content,excerpt,category_id,author_id,status,created_at,updated_at) VALUES(?,?,?,'<p>Yerel oyun kartı önizlemesi. Bu haber ve oyun bilgileri test verisidir.</p>','',?,?,'published',1,1)",postId,'GTA 6 oyun kartı yerel önizlemesi','game-card-local-preview',category,author);
const gameId=atomic(db,()=>putGame(db,{id:900001,name:'Grand Theft Auto VI',url:'https://www.igdb.com/games/grand-theft-auto-vi',coverId:'fixture_cover',aliases:['GTA 6','GTA VI'],metadata:{developers:['Rockstar Games'],genres:['Aksiyon','Macera'],platforms:['PS5','Xbox Series X|S'],ratings:[]}}));
const article=loadArticle(db,postId);atomic(db,()=>editAssignment(db,{postId,contentVersion:article.version,controlVersion:1,mode:'manual',gameId}));
run("UPDATE settings SET value='0' WHERE key='game_cards_visible'");
run("DELETE FROM sessions WHERE admin_id IN (SELECT id FROM admins WHERE username='game-card-local-test')");run("DELETE FROM admins WHERE username='game-card-local-test'");
const adminId=Number(one('SELECT COALESCE(MAX(id),0)+1 id FROM admins').id);run("INSERT INTO admins(id,username,password_hash) VALUES(?,'game-card-local-test','disabled')",adminId);
const token='local-game-card-runtime-fixture',csrf='game-card-runtime-csrf';run('INSERT OR REPLACE INTO sessions(token_hash,admin_id,csrf,expires_at) VALUES(?,?,?,?)',createHash('sha256').update(token).digest('hex'),adminId,csrf,Math.floor(Date.now()/1000)+3600);
// Actual previous migration reader on this upgraded copy, including an old-style post write.
const old=join(data,'old-reader');mkdirSync(old,{recursive:true});const manifest=JSON.parse(readFileSync('src/lib/migrations/manifest.json','utf8'));manifest.migrations=manifest.migrations.slice(0,20);for(const entry of manifest.migrations)copyFileSync('src/lib/migrations/'+entry.name,join(old,entry.name));writeFileSync(join(old,'manifest.json'),JSON.stringify(manifest));const {verifyMigrations}=await import('../src/lib/schema-migrations.mjs');assert.equal(verifyMigrations(db,{directory:old}).version,21);run('UPDATE posts SET title=title WHERE id=?',postId);assert(one('SELECT 1 FROM game_match_state WHERE post_id=?',postId));rmSync(old,{recursive:true});
const port=Number(process.env.GAME_TEST_PORT||14783),origin='http://127.0.0.1:'+port;
const env={...process.env,HOST:'127.0.0.1',PORT:String(port),SITE_ENV:'staging',INDEXNOW_ENABLED:'0',IGDB_CLIENT_ID:'',IGDB_CLIENT_SECRET:''};
const server=spawn(process.execPath,['dist/server/entry.mjs'],{env,stdio:['ignore','pipe','pipe']});let output='';server.stdout.on('data',b=>output+=b);server.stderr.on('data',b=>output+=b);let worker;
const request=(path,options={})=>fetch(origin+path,{redirect:'manual',...options,headers:{host:'arenaturka.com','x-forwarded-host':'arenaturka.com','x-forwarded-proto':'https',...options.headers}});
const headers={cookie:'arena_admin='+token,origin:'https://arenaturka.com'};
async function postForm(values,extra={}){return request('/api/game-cards',{method:'POST',headers:{...headers,...extra},body:new URLSearchParams({csrf,...values})});}
try{
 for(let i=0;i<100;i++){try{if((await request('/game-card-local-preview')).status===200)break;}catch{}await pause(100);if(i===99)throw new Error('Server did not start: '+output.slice(-1000));}
 assert.equal((await request('/api/game-cards',{method:'POST',headers:{origin:'https://arenaturka.com'},body:new URLSearchParams()})).status,401);
 assert.equal((await postForm({operation:'visibility',csrf:'bad'})).status,403);
 assert.equal((await postForm({operation:'visibility'},{origin:'https://foreign.example'})).status,403);
 let html=await (await request('/game-card-local-preview')).text();assert(!html.includes('class="article-game-card"'));
 const preview=await request('/admin/oyunlar?sekme=eslesmeler&post='+postId,{headers});assert.equal(preview.status,200);assert((await preview.text()).includes('class="article-game-card"'));
 let version=one('SELECT control_version FROM game_runtime').control_version;
 assert.equal((await postForm({operation:'visibility',visible:'1',controlVersion:String(version)})).status,303);
 assert.equal((await postForm({operation:'visibility',visible:'0',controlVersion:String(version)})).status,409);
 html=await(await request('/game-card-local-preview')).text();assert(html.includes('class="article-game-card"'));assert(html.includes('Grand Theft Auto VI'));
 const s=one('SELECT * FROM game_match_state WHERE post_id=?',postId),v=loadArticle(db,postId).version;
 assert.equal((await postForm({operation:'assignment',postId:String(postId),mode:'hidden',contentVersion:'0',controlVersion:String(s.control_version)})).status,409);
 assert.equal((await postForm({operation:'assignment',postId:String(postId),mode:'manual',gameId:String(gameId),contentVersion:String(v),controlVersion:String(s.control_version)})).status,303);
 // Sequential HTTP samples while the independently running worker scans real copied content.
 async function measure(){const samples=[];let errors=0;for(let i=0;i<80;i++){const start=performance.now();const response=await request('/game-card-local-preview');await response.arrayBuffer();if(response.status!==200)errors++;samples.push(performance.now()-start);}samples.sort((a,b)=>a-b);return {requests:samples.length,errors,p50Ms:samples[40],p95Ms:samples[76]};}
 async function measureWrites(){const times=[];for(let i=0;i<20;i++){const p=loadArticle(db,postId);const form=new URLSearchParams({csrf,action:'save-post',id:String(postId),version:String(p.version),title:'GTA 6 oyun kartı yerel önizlemesi',slug:p.slug,content:p.content,excerpt:p.excerpt,category_id:String(p.category_id),author_id:String(p.author_id),status:'published'});const start=performance.now();const response=await request('/api/manage',{method:'POST',headers:{...headers,accept:'application/json'},body:form});assert.equal(response.status,200,await response.text());times.push(performance.now()-start);}times.sort((a,b)=>a-b);return {requests:20,p50Ms:times[10],p95Ms:times[19]};}
 await measure();const idle=await measure(),idleWrites=await measureWrites();
 worker=spawn(process.execPath,['scripts/background-worker.mjs'],{env,stdio:['ignore','pipe','pipe']});worker.stdout.on('data',()=>{});worker.stderr.on('data',()=>{});
 const busy=await measure(),busyWrites=await measureWrites();const scanned=one('SELECT COUNT(*) n FROM game_match_state WHERE scanned_at>0').n;
 assert.equal(busy.errors,0);assert(busy.p95Ms<Math.max(100,idle.p95Ms*3),'Material HTTP latency regression');
 const report={httpChecks:9,previousReaderVersion:20,schemaVersion:21,idle,backfill:busy,idleWrites,backfillWrites:busyWrites,scannedDuringSample:scanned,fixtureOnly:true};writeFileSync(join(data,'runtime-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{
 for(const child of [worker,server])if(child&&child.exitCode===null){child.kill('SIGTERM');await Promise.race([once(child,'exit'),pause(5000)]);if(child.exitCode===null&&child.signalCode===null){child.kill('SIGKILL');await once(child,'exit');}}
 db.close();
}
