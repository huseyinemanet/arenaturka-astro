import {matchingIndex,affectedPosts} from './matching-index.mjs';
import {config,nextReleaseBatch,applyBatch} from './releases.mjs';
import {notices} from './notices.mjs';
import {readScoreSync,scoreSyncBatch,saveScoreBatch,failScoreBatch} from './score-sync.mjs';
import {readBulkImport,fetchBulkStep,applyBulkStep,failBulkPreview,importBulkChunk} from './bulk-import.mjs';
import {nextAdminSearch,finishAdminSearch,decodeAdminResults} from './admin-search.mjs';
import {cachedAI,nextAI,runAI,withAI,aiAvailable} from './ai-worker.mjs';
import {nextTranslation,runTranslate,nextPrice,runPrice,translationEnabled,readRecord,writeRecord,timeToBeatKey} from './enrichment.mjs';
import {ENGINE_VERSION,ruleDetector,validateDetection,normalize} from './detection.mjs';
import {atomic,loadArticle,putGame,bumpCatalog,isCatalogGameExcluded} from './repository.mjs';
import {createIGDB,selectExact,decodeGame,decodeTimeToBeat,exactRows,gameAliases} from './igdb.mjs';
const DAY=86400000;
let provider;
export function scheduleGames(queue,now=Date.now()){
 const db=queue.db;
 // Catalog scans can outlast the entire web write budget. Only the queue
 // reservation needs the writer lock. The worker selects fresh work at claim.
 const canSchedule=()=>!db.prepare("SELECT 1 FROM background_jobs WHERE operation='game-cycle' AND status IN ('queued','running','failed')").get()
  &&db.prepare("SELECT COUNT(*) n FROM background_jobs WHERE status IN ('queued','running')").get().n<90;
 if(!canSchedule())return false;
 const runtime=db.prepare('SELECT * FROM game_runtime WHERE id=1').get();
 const due=db.prepare("SELECT 1 FROM game_match_state WHERE status='pending' AND next_at<=? LIMIT 1").get(now);
 const bulk=readBulkImport(db);
 const bulkOnly=process.env.ARENA_LOCAL_IGDB_BULK_ONLY==='1';
 const settings=config(db);
 const noticesDue=settings.visible&&settings.tick<=now;
 const network=!runtime.auth_error&&runtime.next_api_at<=now&&(process.env.IGDB_CLIENT_ID&&process.env.IGDB_CLIENT_SECRET)&& (bulk?.status==='previewing'||readScoreSync(db)?.status==='running'||(!bulkOnly&&(nextReleaseBatch(db,now)||nextAdminSearch(db,now)||db.prepare("SELECT 1 FROM game_candidates WHERE status IN ('pending','not_found','ambiguous','context_rejected','error') AND next_at<=? AND EXISTS(SELECT 1 FROM game_candidate_posts cp WHERE cp.candidate_id=game_candidates.id) LIMIT 1").get(now)||db.prepare('SELECT 1 FROM games WHERE igdb_id>0 AND next_at<=? LIMIT 1').get(now))));
 if(bulk?.status!=='importing'&&!noticesDue&&!due&&!network&&!(process.env.OPENAI_API_KEY&&nextAI(db,now))&&!(translationEnabled(db)&&process.env.OPENAI_API_KEY&&aiAvailable(db,now)&&nextTranslation(db,now))&&!nextPrice(db,now)&&runtime.backfill_after>=runtime.backfill_max&&(runtime.catalog_epoch===runtime.applied_epoch||(!runtime.catalog_target_epoch&&runtime.catalog_due_at>now))&&runtime.engine===ENGINE_VERSION)return false;
 return atomic(db,()=>{
 if(!canSchedule())return false;
 db.prepare("DELETE FROM background_jobs WHERE id IN (SELECT id FROM background_jobs WHERE operation='game-cycle' AND status='succeeded' ORDER BY id DESC LIMIT 20 OFFSET 100)").run();
 queue.enqueue('maintenance','game-cycle');return true;
 });
}
export async function runGameChunk(job,{queue,batchSize=20,detector=ruleDetector,client,now=Date.now(),beforeWrite=()=>{},aiClient,priceFetcher}){
 const db=queue.db;
 const indexed=detector===ruleDetector;
 detector=withAI(db,detector);
 const commit=write=>{beforeWrite(job);return queue.commit(job,{done:true,phase:'Oyun kartları işlendi',processed:1},write);};
 const bulk=readBulkImport(db);
 if(bulk?.status==='importing')return commit(()=>importBulkChunk(db,bulk,now));
 const settings=config(db);
 if(settings.visible&&settings.tick<=now)return commit(()=>notices(db,now));
 // One bounded job completes each time, allowing normal FIFO work to proceed.
 const rows=db.prepare("SELECT * FROM game_match_state WHERE status='pending' AND next_at<=? ORDER BY priority DESC,post_id DESC LIMIT ?").all(now,Math.min(20,batchSize));
 if(rows.length){
 const epoch=db.prepare('SELECT catalog_epoch FROM game_runtime WHERE id=1').get().catalog_epoch;
 const index=matchingIndex(db);
 const results=rows.map(state=>{
  const article=loadArticle(db,state.post_id);
  if(!article||state.mode!=='auto')return {state,article};
  const aliases=indexed?index.select(article,cachedAI(db,article)?.candidates?.[0]?.name):index.all;
  const evidence=detector.detect(article,aliases);
  return {state,article,evidence,decision:validateDetection(evidence)};
 });
 return commit(()=>{if(db.prepare('SELECT catalog_epoch FROM game_runtime WHERE id=1').get().catalog_epoch!==epoch)return;for(const {state,article,evidence,decision} of results){
 const fresh=db.prepare('SELECT * FROM game_match_state WHERE post_id=?').get(state.post_id);
 const version=db.prepare("SELECT version FROM content_versions WHERE kind='post' AND entity_id=? AND deleted=0").get(state.post_id)?.version;
 if(!fresh||!article||fresh.generation!==state.generation||fresh.control_version!==state.control_version||version!==article.version)continue;
 db.prepare("UPDATE game_match_state SET processed_generation=generation,content_version=?,engine=?,status=?,reason=?,scanned_at=?,priority=0 WHERE post_id=?").run(article.version,detector.version,decision?.status||state.mode,decision?.reason||'Yönetici tercihi',now,state.post_id);
 if(!decision)continue;
 if(!decision.gameId)db.prepare("DELETE FROM post_games WHERE post_id=? AND source='auto'").run(state.post_id);
 if(decision.gameId)db.prepare("INSERT INTO post_games VALUES(?,?,'auto',?,?) ON CONFLICT(post_id) DO UPDATE SET game_id=excluded.game_id,source='auto',content_version=excluded.content_version,generation=excluded.generation WHERE post_games.game_id<>excluded.game_id OR post_games.source<>excluded.source OR post_games.content_version<>excluded.content_version OR post_games.generation<>excluded.generation").run(state.post_id,decision.gameId,article.version,state.generation);
 const previousCandidates=new Set(db.prepare('SELECT candidate_id FROM game_candidate_posts WHERE post_id=?').all(state.post_id).map(row=>row.candidate_id));
 db.prepare('DELETE FROM game_candidate_posts WHERE post_id=?').run(state.post_id);
 if(!decision.gameId)for(const query of evidence.queries){
 const normalized=normalize(query);
 db.prepare('INSERT OR IGNORE INTO game_candidates(query,normalized) VALUES(?,?)').run(query,normalized);
 const candidate=db.prepare('SELECT * FROM game_candidates WHERE normalized=?').get(normalized);
 const previous=previousCandidates.has(candidate.id);
 db.prepare('INSERT OR IGNORE INTO game_candidate_posts VALUES(?,?)').run(candidate.id,state.post_id);
 if(state.priority&&candidate.status!=='resolved'&&(!previous||state.content_version!==article.version))db.prepare("UPDATE game_candidates SET next_at=0 WHERE id=?").run(candidate.id);
 }
 }});
 }
 const runtime=db.prepare('SELECT * FROM game_runtime WHERE id=1').get();
 if(runtime.engine!==ENGINE_VERSION)return commit(()=>{db.prepare('UPDATE game_runtime SET engine=? WHERE id=1').run(ENGINE_VERSION);bumpCatalog(db,now);});
 if(runtime.catalog_epoch!==runtime.applied_epoch&&(runtime.catalog_target_epoch||runtime.catalog_due_at<=now)){
 const target=runtime.catalog_target_epoch||runtime.catalog_epoch;
 const max=runtime.catalog_target_epoch?runtime.catalog_scan_max:db.prepare('SELECT COALESCE(MAX(post_id),0) n FROM game_match_state').get().n;
 const cursor=runtime.catalog_target_epoch?runtime.catalog_after:0;
 const ids=db.prepare('SELECT post_id FROM game_match_state WHERE post_id>? AND post_id<=? ORDER BY post_id LIMIT 20').all(cursor,max);
 const affected=indexed?affectedPosts(db,ids,runtime.applied_epoch,target):ids;
 return commit(()=>{
 db.prepare('DELETE FROM game_catalog_additions WHERE epoch<=?').run(ids.length?runtime.applied_epoch:target);
 for(const {post_id} of affected)db.prepare("UPDATE game_match_state SET generation=generation+1,status='pending' WHERE post_id=? AND mode='auto'").run(post_id);
 if(ids.length)db.prepare('UPDATE game_runtime SET catalog_after=?,catalog_target_epoch=?,catalog_scan_max=? WHERE id=1').run(ids.at(-1).post_id,target,max);
 else db.prepare('UPDATE game_runtime SET applied_epoch=?,catalog_after=0,catalog_target_epoch=0,catalog_changed_at=CASE WHEN catalog_epoch=? THEN 0 ELSE catalog_changed_at END WHERE id=1').run(target,target);
 });
 }
 const scoreSync=readScoreSync(db);
 const syncScores=scoreSync?.status==='running'&&!runtime.auth_error;
 if(bulk?.status!=='previewing'&&!syncScores){
  if(await runAI(job,{queue,now,client:aiClient}))return;
  if(await runTranslate(job,{queue,now,client:aiClient}))return;
  if(await runPrice(job,{queue,now,fetcher:priceFetcher}))return;
 }
 // Network work is one bounded request, outside all transactions and below the lease deadline.
 const api=client||(provider??=createIGDB({onRequest:status=>{const day=new Date().toISOString().slice(0,10);db.prepare('INSERT INTO game_api_usage(day,requests,errors,limited) VALUES(?,1,?,?) ON CONFLICT(day) DO UPDATE SET requests=requests+1,errors=errors+excluded.errors,limited=limited+excluded.limited').run(day,Number(status<200||status>=300),Number(status===429));db.prepare("DELETE FROM game_api_usage WHERE day<date('now','-30 days')").run();}}));
 const bulkOnly=process.env.ARENA_LOCAL_IGDB_BULK_ONLY==='1';
 const refresh=bulkOnly?null:db.prepare('SELECT * FROM games WHERE igdb_id>0 AND next_at<=? ORDER BY next_at,id LIMIT 1').get(now);
 const candidate=bulkOnly||refresh?.next_at<0?null:db.prepare("SELECT * FROM game_candidates WHERE status IN ('pending','not_found','ambiguous','context_rejected','error') AND next_at<=? AND EXISTS(SELECT 1 FROM game_candidate_posts cp WHERE cp.candidate_id=game_candidates.id) ORDER BY next_at,id LIMIT 1").get(now);
 const search=bulkOnly?null:nextAdminSearch(db,now);
 const previewBulk=!search&&bulk?.status==='previewing';
 const updateScores=!search&&!previewBulk&&syncScores;
 const calendar=!bulkOnly&&!search&&!previewBulk&&!updateScores&&api.calendarGames&&nextReleaseBatch(db,now);
 if(api.configured&&!runtime.auth_error&&runtime.next_api_at<=now&&(search||previewBulk||updateScores||calendar||candidate||refresh)){
 // Reserve a persistent global API slot under the current job's lease.
 let reserved=false;queue.commit(job,{},()=>{const r=db.prepare('SELECT next_api_at FROM game_runtime WHERE id=1').get();if(r.next_api_at<=now){db.prepare('UPDATE game_runtime SET next_api_at=? WHERE id=1').run(now+1000);reserved=true;}});
 if(!reserved)return commit(()=>{});
 try{
 if(calendar){const result=await api.calendarGames(calendar,now);return commit(()=>applyBatch(db,calendar,result,now));}
 if(previewBulk){
  const result=await fetchBulkStep(api,bulk);
  return commit(()=>applyBulkStep(db,bulk,result,now));
 }
 if(updateScores){
  const batch=scoreSyncBatch(db,scoreSync);
  const result=batch.length?await api.gameScores(batch.map(game=>game.igdb_id)):[];
  return commit(()=>saveScoreBatch(db,scoreSync,batch,result));
 }
 if(!search&&!candidate&&refresh&&api.gameTimeToBeat){
  const key=timeToBeatKey(refresh.id);
  const previous=readRecord(db,key);
  if(!previous.checkedAt||previous.checkedAt+6*DAY<=now){
   const response=await api.gameTimeToBeat(refresh.igdb_id);
   if(response.tokenReady)return commit(()=>{});
   const estimate=decodeTimeToBeat(response,refresh.igdb_id);
   return commit(()=>{
    if(db.prepare('SELECT 1 FROM games WHERE id=? AND igdb_id=?').get(refresh.id,refresh.igdb_id))
     writeRecord(db,key,{checkedAt:now,estimate});
   });
  }
 }
 const response=await api.games(search?JSON.parse(search.value).query:candidate?candidate.query:refresh.igdb_id,{exact:!search&&!!candidate?.exact_search});
 if(response.tokenReady)return commit(()=>{});
 if(search){
  const results=decodeAdminResults(response);
  return commit(()=>finishAdminSearch(db,search,results));
 }
 // One fallback per search attempt, in a separate persisted/rate-limited worker cycle.
 if(candidate&&api.supportsExactSearch&&!candidate.exact_search&&!exactRows(response,candidate.query).length)return commit(()=>{
 db.prepare("UPDATE game_candidates SET exact_search=1,status='pending',error='exact-search-pending',next_at=? WHERE id=?").run(now+1000,candidate.id);
 });
 const linked=candidate?db.prepare("SELECT cp.post_id FROM game_candidate_posts cp JOIN game_match_state s ON s.post_id=cp.post_id WHERE cp.candidate_id=? AND s.mode='auto' ORDER BY cp.post_id DESC LIMIT 20").all(candidate.id).map(r=>loadArticle(db,r.post_id)).filter(Boolean):[];
 const game=candidate?selectExact(response,candidate.query,linked,detector):response.length===1?decodeGame(response[0]):null;
 // A real provider record alone is not proof of the article's subject.
 // Analyse outside the write transaction, then recheck versions/ownership at commit.
 const supporting=game&&candidate?db.prepare("SELECT cp.post_id FROM game_candidate_posts cp JOIN game_match_state s ON s.post_id=cp.post_id WHERE cp.candidate_id=? AND s.mode='auto' ORDER BY cp.post_id DESC LIMIT 20").all(candidate.id).flatMap(({post_id})=>{
 const article=loadArticle(db,post_id),state=db.prepare('SELECT mode,generation,control_version FROM game_match_state WHERE post_id=?').get(post_id);if(!article||state?.mode!=='auto')return [];
 const aliases=gameAliases(game);
 const decision=validateDetection(detector.detect(article,aliases));
 return decision.gameId===game.id?[{id:post_id,version:article.version,generation:state.generation,controlVersion:state.control_version}]:[];
 }):[];

 return commit(()=>{
 if(!candidate&&!db.prepare('SELECT 1 FROM games WHERE id=? AND igdb_id=?').get(refresh.id,refresh.igdb_id))return;
 if(game&&isCatalogGameExcluded(db,game.id)){
  if(candidate)db.prepare("UPDATE game_candidates SET status='context_rejected',error='',exact_search=0,next_at=? WHERE id=?").run(now+7*DAY,candidate.id);
  return;
 }
 if(game&&candidate&&supporting.length&&!supporting.some(a=>db.prepare("SELECT 1 FROM content_versions v JOIN game_match_state s ON s.post_id=v.entity_id JOIN game_candidate_posts cp ON cp.post_id=s.post_id WHERE v.kind='post' AND v.entity_id=? AND v.version=? AND v.deleted=0 AND s.mode='auto' AND s.generation=? AND s.control_version=? AND cp.candidate_id=?").get(a.id,a.version,a.generation,a.controlVersion,candidate.id)))return;
 if(game&&(!candidate||supporting.length)){const id=putGame(db,game,now);if(candidate){db.prepare("UPDATE game_candidates SET status='resolved',exact_search=0,game_id=?,error='',failures=0 WHERE id=?").run(id,candidate.id);db.prepare("UPDATE game_match_state SET generation=generation+1,status='pending',priority=1 WHERE mode='auto' AND post_id IN (SELECT post_id FROM game_candidate_posts WHERE candidate_id=?)").run(candidate.id);}}
 else if(candidate){const matches=exactRows(response,candidate.query);const status=game?'context_rejected':matches.length>1?'ambiguous':matches.length?'context_rejected':'not_found';const days=status==='not_found'?[7,30,90][Math.min(candidate.attempts,2)]:status==='ambiguous'?30:90;const reason=status==='not_found'?'no-exact-result':status==='ambiguous'?'conflicting-provider-records':'context-unverified';db.prepare("UPDATE game_candidates SET status=?,exact_search=0,attempts=attempts+1,next_at=?,error=?,failures=0 WHERE id=?").run(status,now+days*DAY,reason,candidate.id);}
 else db.prepare('UPDATE games SET next_at=? WHERE id=?').run(now+7*DAY,refresh.id);
 });
 }catch(error){return commit(()=>{
 const auth=error.status===401||error.status===403;const delay=Math.max(60000,Math.min(86400000,Number(error.retryAfter||0)*1000||60000*2**Math.min(candidate?.failures||0,10)));
 db.prepare('UPDATE game_runtime SET next_api_at=?,auth_error=? WHERE id=1').run(now+delay,auth?'IGDB erişimini kontrol et':'');
 if(search)finishAdminSearch(db,search,[],'error');
 else if(previewBulk){if(error.status!==429)failBulkPreview(db,bulk);}
 else if(calendar)db.prepare("UPDATE game_release_sync SET error=?,next_at=?").run(auth?"IGDB yetkisi":"IGDB bağlantısı",now+delay);
 else if(updateScores)failScoreBatch(db,scoreSync,{auth,rateLimited:error.status===429});
 else if(candidate)db.prepare("UPDATE game_candidates SET status='error',error=?,next_at=?,failures=failures+1 WHERE id=?").run(auth?'igdb-auth':'igdb-temporary',now+delay,candidate.id);
 else db.prepare('UPDATE games SET next_at=? WHERE id=?').run(now+delay,refresh.id);
 const day=new Date(now).toISOString().slice(0,10);db.prepare('INSERT INTO game_api_usage(day,retries) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET retries=retries+1').run(day);
 });}
 }
 if(runtime.backfill_after<runtime.backfill_max){const ids=db.prepare('SELECT id FROM posts WHERE id>? AND id<=? ORDER BY id LIMIT 20').all(runtime.backfill_after,runtime.backfill_max);return commit(()=>{for(const {id} of ids)db.prepare('INSERT OR IGNORE INTO game_match_state(post_id) VALUES(?)').run(id);db.prepare('UPDATE game_runtime SET backfill_after=? WHERE id=1').run(ids.at(-1)?.id||runtime.backfill_max);});}
 return commit(()=>{});
}
