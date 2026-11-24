import {AI_VERSION,aiFingerprint,reservationMicros,createOpenAI,validateAI} from './openai.mjs';
import {loadArticle} from './repository.mjs';
import {normalize,ruleDetector} from './detection.mjs';
let provider;
export function aiStats(db){const config=db.prepare('SELECT * FROM game_ai_runtime WHERE id=1').get();return {...config,...db.prepare("SELECT COUNT(*) requests,COALESCE(SUM(CASE WHEN status='reserved' THEN reserved_micros ELSE charged_micros END),0) total_micros,COALESCE(SUM(CASE WHEN month=strftime('%Y-%m','now') THEN CASE WHEN status='reserved' THEN reserved_micros ELSE charged_micros END ELSE 0 END),0) month_micros FROM game_ai_spend").get(),states:db.prepare('SELECT status,COUNT(*) n FROM game_ai_runs GROUP BY status').all()};}
function available(db,now){const r=aiStats(db);return r.enabled===1&&!r.error&&r.next_at<=now&&(!r.pilot_limit_micros||r.total_micros<r.pilot_limit_micros)&&r.month_micros<r.monthly_limit_micros;}
export function nextAI(db,now=Date.now()){
 if(!available(db,now))return null;
 return db.prepare(`SELECT s.post_id,s.control_version,s.generation,v.version FROM game_match_state s JOIN posts p ON p.id=s.post_id JOIN content_versions v ON v.kind='post' AND v.entity_id=p.id AND v.deleted=0 WHERE s.mode='auto' AND s.status IN ('unmatched','ambiguous') AND p.status='published' AND NOT EXISTS(SELECT 1 FROM game_ai_runs a WHERE a.post_id=p.id AND a.content_version=v.version AND a.provider=?) ORDER BY p.updated_at DESC,p.id DESC LIMIT 1`).get(AI_VERSION);
}
export function cachedAI(db,article){const row=db.prepare("SELECT result FROM game_ai_runs WHERE post_id=? AND fingerprint=? AND provider=? AND status='completed' ORDER BY content_version DESC LIMIT 1").get(article.id,aiFingerprint(article),AI_VERSION);if(!row)return null;try{return validateAI(JSON.parse(row.result),article);}catch{return null;}}
export function withAI(db,base=ruleDetector){return {version:base.version,detect(article,aliases){
 const result=base.detect(article,aliases),cached=cachedAI(db,article);
 if(cached?.kind!=='single'||cached.candidates.length!==1)return result;
 const name=normalize(cached.candidates[0].name),owners=new Set(aliases.filter(a=>a.normalized===name).map(a=>a.game_id));
 // AI supports context only for an exact, unique provider/local-verified alias.
 // All title/lead/subject, sequel/edition, collision and comparison guards remain.
 const blocked=/\b(?:film|dizi|yazilim|donanim)\b/u.test(normalize(article.category));
 const candidates=result.candidates.map(c=>owners.size===1&&owners.has(c.gameId)&&!blocked?{...c,contextSupported:true,eligible:!c.collision&&!c.identityBlocked&&c.title&&c.subject&&c.lead}:c);
 return {...result,candidates,queries:[cached.candidates[0].name,...result.queries.filter(q=>normalize(q)!==name)].slice(0,4)};
}};}
export async function runAI(job,{queue,now=Date.now(),client}={}){
 const db=queue.db,api=client||(provider??=createOpenAI());if(!api.configured)return false;
 const state=nextAI(db,now);if(!state)return false;
 const article=loadArticle(db,state.post_id);if(!article)return false;
 const fingerprint=aiFingerprint(article),cached=cachedAI(db,article),reserve=reservationMicros(article);
 let reservation=0,claimed=false;
 queue.commit(job,{},()=>{
 const fresh=loadArticle(db,state.post_id),s=db.prepare('SELECT * FROM game_match_state WHERE post_id=?').get(state.post_id);
 if(!fresh||fresh.version!==article.version||s.mode!=='auto'||s.control_version!==state.control_version||s.generation!==state.generation||!available(db,now))return;
 const budget=aiStats(db);if(!cached&&((budget.pilot_limit_micros>0&&budget.total_micros+reserve>budget.pilot_limit_micros)||budget.month_micros+reserve>budget.monthly_limit_micros)){db.prepare('UPDATE game_ai_runtime SET next_at=? WHERE id=1').run(now+3600000);return;}
 const inserted=db.prepare("INSERT OR IGNORE INTO game_ai_runs(post_id,content_version,fingerprint,provider,status,created_at) VALUES(?,?,?,?,?,?)").run(article.id,article.version,fingerprint,AI_VERSION,cached?'completed':'reserved',now);if(!inserted.changes)return;
 claimed=true;
 if(!cached)reservation=Number(db.prepare('INSERT INTO game_ai_spend(month,created_at,reserved_micros) VALUES(?,?,?)').run(new Date(now).toISOString().slice(0,7),now,reserve).lastInsertRowid);
 db.prepare('UPDATE game_ai_runtime SET next_at=? WHERE id=1').run(now+15000);
 });
 if(!claimed)return false;
 let response,error='';try{response=cached?{result:cached,error:'',cost:0,inputTokens:0,outputTokens:0}:await api.extract(article);}catch(e){error=['openai-auth','openai-limited','openai-http','openai-missing-usage'].includes(e.message)?e.message:'openai-uncertain-request';}
 queue.commit(job,{done:true,phase:'AI oyun adayı incelendi',processed:1},()=>{
 // Unknown delivery/crash keeps full reservation; never automatically resubmit this version.
 if(reservation&&response)db.prepare("UPDATE game_ai_spend SET status='settled',charged_micros=?,input_tokens=?,output_tokens=? WHERE id=?").run(response.cost,response.inputTokens,response.outputTokens,reservation);
 if(error){db.prepare('UPDATE game_ai_runtime SET next_at=?,error=? WHERE id=1').run(now+3600000,error==='openai-auth'?error:'');}
 db.prepare('UPDATE game_ai_runs SET status=?,result=?,error=? WHERE post_id=? AND content_version=? AND provider=?').run(response?'completed':'error',JSON.stringify(response?.result||{}),error||response?.error||'',article.id,article.version,AI_VERSION);
 const fresh=loadArticle(db,article.id),s=db.prepare('SELECT * FROM game_match_state WHERE post_id=?').get(article.id);
 if(!fresh||fresh.version!==article.version||s.mode!=='auto'||s.control_version!==state.control_version||s.generation!==state.generation)return;
 if(response?.result?.candidates?.length){
 db.prepare("UPDATE game_match_state SET generation=generation+1,status='pending',priority=1 WHERE post_id=?").run(article.id);
 // New evidence may reopen an existing rejected query once, without clearing other failures.
 for(const c of response.result.candidates)db.prepare("UPDATE game_candidates SET next_at=0 WHERE normalized=? AND status<>'resolved'").run(normalize(c.name));
 }
 });
 return true;
}

export {available as aiAvailable};
