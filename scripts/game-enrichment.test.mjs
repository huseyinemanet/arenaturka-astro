import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-game-enrich-'));process.env.DATA_DIR=dir;
const {db}=await import('../src/lib/db.mjs');const {jobs}=await import('../src/lib/background-jobs.mjs');
const {decodeGame}=await import('../src/lib/games/igdb.mjs');
const {runTranslate,runPrice,nextTranslation,nextPrice,resetGameScans,trKey,priceKey,readRecord,writeRecord,parsePrice,steamAppId,translationEnabled}=await import('../src/lib/games/enrichment.mjs');
const setSwitch=value=>run("INSERT INTO settings(key,value) VALUES('game_translation_enabled',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",value);
const {validateTranslation,translationRequest,translationHash}=await import('../src/lib/games/openai.mjs');
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
const run=(s,...a)=>{const result=db.prepare(s).run(...a);resetGameScans(db);return result;},one=(s,...a)=>db.prepare(s).get(...a);
const meta={summary:'A co-op shooter set on a ruined Earth.',storyline:'Raiders return to the surface.',websites:['https://store.steampowered.com/app/1808500/ARC_Raiders']};
run("INSERT INTO games(id,igdb_id,name,url,cover_id,metadata) VALUES(1,100,'Test Game','https://www.igdb.com/games/test','cv',?)",JSON.stringify(meta));
const cycle=async fn=>{jobs.enqueue('maintenance','game-cycle');const job=jobs.claim('enrich-test');const used=await fn(job);if(!used)jobs.commit(job,{done:true});return used;};
const ready=()=>run("UPDATE game_ai_runtime SET enabled=1,next_at=0,error='',pilot_limit_micros=1000000,monthly_limit_micros=5000000");
const translate=(result={summary:'Harap bir Dunyâda gecen co-op nisanci.',storyline:'Akinci birlikleri yuzeye doner.'})=>({configured:true,calls:0,async translate(){this.calls++;return {result,error:'',cost:7,inputTokens:5,outputTokens:9};}});

test('IGDB decoding keeps only well-formed bounded media, dates and facts',()=>{
 const g=decodeGame({id:1,name:'G',url:'https://www.igdb.com/games/g',summary:' Text ',storyline:'Story',screenshots:[{image_id:'abc123'},{image_id:'bad id!'}],videos:[{video_id:'dQw4w9WgXcQ',name:'Trailer'},{video_id:'short'}],release_dates:[{date:200,platform:{name:'PC'},release_region:{region:'worldwide'},status:{name:'Released'}},{date:100,platform:{name:'PS5'}},{platform:{name:'none'}}],game_engines:[{name:'Unreal Engine 5'}],franchises:[{name:'Seri'}],player_perspectives:[{name:'Third person'}]});
 assert.equal(g.metadata.summary,'Text');assert.deepEqual(g.metadata.screenshots,['abc123']);assert.deepEqual(g.metadata.videos,[{id:'dQw4w9WgXcQ',name:'Trailer'}]);
 assert.deepEqual(g.metadata.releaseDates.map(d=>d.platform),['PS5','PC']);assert.deepEqual(g.metadata.engines,['Unreal Engine 5']);assert.deepEqual(g.metadata.perspectives,['Third person']);
});
test('translation: strict non-stored request, cleaned output, budget ledger and no repeat for unchanged text',async()=>{
 const game={name:'Test Game',summary:meta.summary,storyline:meta.storyline};
 assert.equal(translationRequest(game).store,false);assert.equal(translationRequest(game).text.format.strict,true);
 assert.equal(validateTranslation({summary:'D̂unya',storyline:''}).summary,'Dunya');
 assert.throws(()=>validateTranslation({summary:1}));
 assert.equal(await cycle(job=>runTranslate(job,{queue:jobs,client:translate()})),false,'disabled switch means no paid request');
 ready();
 assert.equal(translationEnabled(db),false);
 const idle=translate();assert.equal(await cycle(job=>runTranslate(job,{queue:jobs,client:idle})),false,'game AI on and key present still does not translate while the translation switch is off');assert.equal(idle.calls,0);
 setSwitch('1');assert.equal(translationEnabled(db),true);
 const client=translate();
 assert.equal(await cycle(job=>runTranslate(job,{queue:jobs,client})),true);
 const rec=readRecord(db,trKey(1));
 assert.equal(rec.done,true);assert.equal(rec.hash,translationHash(game));assert.ok(!/̂/.test(rec.summary+rec.storyline));
 assert.equal(one("SELECT status,charged_micros FROM game_ai_spend ORDER BY id DESC").status,'settled');
 ready();assert.equal(nextTranslation(db),null);assert.equal(await cycle(job=>runTranslate(job,{queue:jobs,client})),false);assert.equal(client.calls,1);
 // Changed provider text translates again.
 run("UPDATE games SET metadata=? WHERE id=1",JSON.stringify({...meta,summary:'New text.'}));ready();
 assert.ok(nextTranslation(db));
});
test('translation failures back off instead of retrying immediately and exhausted budget blocks the request',async()=>{
 run("UPDATE games SET metadata=? WHERE id=1",JSON.stringify({...meta,summary:'Another text.'}));ready();
 const failing={configured:true,async translate(){throw new Error('openai-limited');}};
 assert.equal(await cycle(job=>runTranslate(job,{queue:jobs,client:failing})),true);
 assert.equal(nextTranslation(db),null);assert.ok(readRecord(db,trKey(1)).retryAt>Date.now());
 run('UPDATE settings SET value=? WHERE key=?',JSON.stringify({}),trKey(1));ready();run("UPDATE game_ai_runtime SET monthly_limit_micros=1");
 assert.equal(await cycle(job=>runTranslate(job,{queue:jobs,client:translate()})),false);
});
test('Steam price: only store app links, TRY validation, free titles, daily refresh and failure backoff',async()=>{
 assert.equal(steamAppId(meta),1808500);assert.equal(steamAppId({websites:['https://evil.test/https://store.steampowered.com/app/1/']}),0);
 assert.deepEqual(parsePrice({'1':{success:true,data:{price_overview:{currency:'TRY',initial:100000,final:75000,discount_percent:25}}}},1),{free:false,currency:'TRY',initial:100000,final:75000,discount:25});
 assert.deepEqual(parsePrice({'1':{success:true,data:[]}},1),{free:true});
 assert.throws(()=>parsePrice({'1':{success:true,data:{price_overview:{currency:'USD',initial:1,final:1}}}},1));
 assert.throws(()=>parsePrice({'1':{success:false}},1));
 const calls=[];const fetcher=async url=>{calls.push(url);return {ok:true,json:async()=>({'1808500':{success:true,data:{price_overview:{currency:'TRY',initial:120000,final:90000,discount_percent:25}}}})};};
 assert.equal(await cycle(job=>runPrice(job,{queue:jobs,fetcher})),true);
 assert.ok(calls[0].startsWith('https://store.steampowered.com/api/appdetails?appids=1808500&cc=tr'));
 const rec=readRecord(db,priceKey(1));assert.equal(rec.final,90000);assert.equal(rec.discount,25);
 assert.equal(nextPrice(db),null,'refreshed within a day and globally spaced');
 run('UPDATE settings SET value=? WHERE key=?',JSON.stringify({at:0}),'game_price_next_at');
 assert.equal(nextPrice(db),null);
 const old={...rec,at:Date.now()-2*86400000};run('UPDATE settings SET value=? WHERE key=?',JSON.stringify(old),priceKey(1));
 assert.ok(nextPrice(db));
 const bad=async()=>({ok:false,json:async()=>({})});
 assert.equal(await cycle(job=>runPrice(job,{queue:jobs,fetcher:bad})),true);
 const failed=readRecord(db,priceKey(1));assert.equal(failed.final,90000,'previous price kept');assert.ok(failed.retryAt>Date.now());assert.equal(failed.error,'steam-http');
});

test('idle scheduling scans are memoised, follow this process own record writes and refresh on reset',()=>{
 setSwitch('1');ready();run("DELETE FROM settings WHERE key LIKE 'game_price%'");
 const first=nextPrice(db);assert.ok(first);
 db.prepare("UPDATE games SET metadata=? WHERE id=1").run(JSON.stringify({...meta,websites:[]}));
 assert.deepEqual(nextPrice(db),first,'a cached scan is reused within its short lifetime');
 resetGameScans(db);assert.equal(nextPrice(db),null,'reset reloads the games');
 db.prepare("UPDATE games SET metadata=? WHERE id=1").run(JSON.stringify(meta));resetGameScans(db);
 const queued=nextPrice(db);assert.ok(queued);
 writeRecord(db,priceKey(1),{appId:queued.appId,at:Date.now()});
 assert.equal(nextPrice(db),null,'an own record write is visible without rescanning');
});
