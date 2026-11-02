import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {aiRequest,validateAI,createOpenAI,aiFingerprint,reservationMicros} from '../src/lib/games/openai.mjs';
import {runAI,withAI,aiStats,nextAI} from '../src/lib/games/ai-worker.mjs';
import {validateDetection} from '../src/lib/games/detection.mjs';
const dir=mkdtempSync(join(tmpdir(),'arena-game-ai-'));process.env.DATA_DIR=dir;
const {db}=await import('../src/lib/db.mjs');const {jobs}=await import('../src/lib/background-jobs.mjs');
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
const run=(s,...a)=>db.prepare(s).run(...a),one=(s,...a)=>db.prepare(s).get(...a);
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'ai-test','Test',1)");run("INSERT INTO categories VALUES(1,'Oyun Haberleri','','ai-games')");
let id=0;
function post(title='Future Quest yenilikleri',content='<p>Future Quest yeni bir oyun.</p>'){const n=++id;run('INSERT INTO posts(id,title,slug,content,category_id,author_id,created_at,updated_at) VALUES(?,?,?,?,1,1,1,1)',n,title,'ai-test-'+n,content);run("UPDATE game_match_state SET status='unmatched' WHERE post_id=?",n);return n;}
const article={title:'Future Quest yenilikleri',content:'Future Quest yeni bir oyun.',category:'Oyun Haberleri'};
const result={kind:'single',candidates:[{name:'Future Quest',title_quote:'Future Quest',lead_quote:'Future Quest yeni bir oyun.'}]};
const success={configured:true,extract:async()=>({result,cost:10,inputTokens:10,outputTokens:10,error:''})};
async function cycle(client=success){const j=jobs.enqueue('maintenance','game-cycle'),job=jobs.claim('ai-test');const used=await runAI(job,{queue:jobs,client});if(!used)jobs.commit(job,{done:true});return used;}
function ready(){run('UPDATE game_ai_runtime SET enabled=1,next_at=0,error=\'\',pilot_limit_micros=1000000,monthly_limit_micros=5000000');}
test('Strict, bounded non-stored extraction; fabricated quotes and multi-game outputs cannot supply candidates',()=>{
 assert.equal(aiRequest(article).store,false);assert.equal(aiRequest(article).service_tier,'default');assert.equal(aiRequest(article).text.format.strict,true);assert.deepEqual(validateAI(result,article),result);
 assert.equal(validateAI({...result,candidates:[{...result.candidates[0],lead_quote:'Invented evidence'}]},article).candidates.length,0);
 assert.equal(validateAI({...result,kind:'multiple'},article).candidates.length,0);
 assert.equal(aiFingerprint(article),aiFingerprint({...article,version:99}));assert(reservationMicros(article)>100);
});
test('Provider uses fixed HTTPS endpoint, no tools, safe HTTP errors and bills malformed output',async()=>{
 let options;const client=createOpenAI({apiKey:'test',fetcher:async(url,o)=>{assert.equal(url,'https://api.openai.com/v1/responses');options=o;return {ok:true,json:async()=>({status:'completed',usage:{input_tokens:100,output_tokens:20},output:[{content:[{type:'output_text',text:'invalid'}]}]})};}});
 const response=await client.extract(article);assert.equal(response.error,'openai-invalid-output');assert.equal(response.cost,20);assert(!JSON.parse(options.body).tools);assert.equal(options.redirect,'error');
 await assert.rejects(createOpenAI({apiKey:'test',fetcher:async()=>({ok:false,status:401})}).extract(article),/openai-auth/);
});
test('Disabled by default; reserve once, cache across rescans and identical content versions',async()=>{
 const p=post();assert.equal(nextAI(db),null);ready();assert(await cycle());assert.equal(aiStats(db).requests,1);assert.equal(one('SELECT status FROM game_match_state WHERE post_id=?',p).status,'pending');
 run("UPDATE game_match_state SET status='unmatched',generation=generation+1 WHERE post_id=?",p);ready();assert.equal(await cycle(),false);assert.equal(aiStats(db).requests,1);
 run('UPDATE posts SET updated_at=2 WHERE id=?',p);run("UPDATE game_match_state SET status='unmatched' WHERE post_id=?",p);ready();await cycle({configured:true,extract:()=>{throw Error('must not call');}});assert.equal(aiStats(db).requests,1);
});
test('Budget hard stop and manual/hidden exclusions',async()=>{
 const p=post();ready();run('UPDATE game_ai_runtime SET pilot_limit_micros=11');assert.equal(await cycle(),false);assert.equal(aiStats(db).requests,1);
 ready();run("UPDATE game_match_state SET mode='hidden' WHERE post_id=?",p);assert.equal(await cycle(),false);
});
test('Edit during request caches usage but cannot apply stale candidate',async()=>{
 const p=post();ready();await cycle({configured:true,extract:async()=>{run("UPDATE posts SET title='Yeni donanim' WHERE id=?",p);return await success.extract();}});
 assert.equal(one('SELECT generation FROM game_match_state WHERE post_id=?',p).generation,2);assert.equal(aiStats(db).requests,2);
 run("UPDATE game_match_state SET mode='hidden' WHERE post_id=?",p);
});
test('Timeout remains charged at reserved upper bound and is not retried automatically',async()=>{
 const p=post();ready();await cycle({configured:true,extract:async()=>{throw Error('secret upstream content');}});const r=one('SELECT * FROM game_ai_runs WHERE post_id=?',p);assert.equal(r.error,'openai-uncertain-request');assert.equal(one('SELECT status FROM game_ai_spend ORDER BY id DESC').status,'reserved');ready();assert.equal(await cycle(),false);
});
test('AI only adds unique exact alias context; sequel, comparison and collision guards remain',()=>{
 const p=1,a={...article,id:p};const base={version:'test',detect:()=>({comparison:false,queries:[],candidates:[{gameId:9,title:true,lead:true,subject:true,eligible:false}]})};const alias=[{game_id:9,normalized:'future quest'}];
 assert.equal(validateDetection(withAI(db,base).detect(a,alias)).gameId,9);
 const blocked={...base,detect:()=>({...base.detect(),candidates:[{...base.detect().candidates[0],identityBlocked:true}]})};assert.equal(validateDetection(withAI(db,blocked).detect(a,alias)).gameId,null);
 assert.equal(validateDetection(withAI(db,base).detect(a,[...alias,{game_id:10,normalized:'future quest'}])).gameId,null);
 assert.equal(validateDetection(withAI(db,{...base,detect:()=>({...base.detect(),comparison:true})}).detect(a,alias)).gameId,null);
});
test('Credentials confined to content worker, never web environment',()=>{const source=readFileSync('scripts/start-production.mjs','utf8');assert(source.includes("!key.startsWith('OPENAI_')"));assert(source.includes('OPENAI_API_KEY:openAIKey'));assert(source.includes('/run/secrets/openai_api_key'));assert(!readFileSync('compose.yaml','utf8').includes('path: .openai.env'));});
test('Lease loss keeps reservation without applying a result or duplicate request',async()=>{
 const p=post();ready();await cycle({configured:true,extract:async()=>{run("UPDATE background_jobs SET lease_until=0 WHERE status='running'");return await success.extract();}});
 assert.equal(one('SELECT status FROM game_ai_runs WHERE post_id=?',p).status,'reserved');assert.equal(one('SELECT status FROM game_match_state WHERE post_id=?',p).status,'unmatched');
 run("UPDATE background_jobs SET status='succeeded' WHERE status='running'");ready();assert.equal(await cycle(),false);
});
test('Deletion during request preserves cost ledger and never recreates article relations',async()=>{
 const p=post(),before=aiStats(db).requests;ready();await cycle({configured:true,extract:async()=>{run('DELETE FROM posts WHERE id=?',p);return await success.extract();}});
 assert.equal(aiStats(db).requests,before+1);assert.equal(one('SELECT 1 FROM game_ai_runs WHERE post_id=?',p),undefined);
});
test('Monthly cap still applies after pilot completion',async()=>{
 post();ready();run('UPDATE game_ai_runtime SET pilot_limit_micros=0,monthly_limit_micros=1');assert.equal(nextAI(db),null);assert.equal(await cycle(),false);
});
test('AI spending controls require administrator, CSRF and a fresh settings version',async()=>{
 const {POST}=await import('../src/pages/api/game-cards.ts');
 const request=(mode,version,csrf='valid',admin=true)=>{const form=new FormData();form.set('operation','ai');form.set('aiMode',mode);form.set('controlVersion',String(version));form.set('csrf',csrf);return POST({locals:admin?{admin:{csrf:'valid',username:'test'}}:{},request:new Request('https://arenaturka.com/api/game-cards',{method:'POST',body:form}),redirect:()=>new Response(null,{status:303})});};
 const version=one('SELECT control_version FROM game_runtime').control_version;
 assert.equal((await request('monthly',version,'valid',false)).status,403);
 assert.equal((await request('monthly',version,'wrong')).status,403);
 assert.equal((await request('invalid',version)).status,400);
 assert.equal((await request('monthly',version)).status,303);
 assert.equal(one('SELECT monthly_limit_micros FROM game_ai_runtime').monthly_limit_micros,5000000);
 assert.equal((await request('off',version)).status,409);
 assert.equal(one('SELECT enabled FROM game_ai_runtime').enabled,1);
 assert.equal((await request('off',version+1)).status,303);
 assert.equal(one('SELECT enabled FROM game_ai_runtime').enabled,0);
});
