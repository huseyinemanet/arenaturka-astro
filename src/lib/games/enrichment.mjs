import {createOpenAI,translationHash,translationReservation,validateTranslation} from './openai.mjs';
import {aiStats,aiAvailable} from './ai-worker.mjs';
// Bounded worker phases for public game profiles: Turkish translation of the provider description
// (same budget ledger and switch as the game AI) and the Steam TRY price. Results live in `settings`
// as small JSON records, so no schema change is needed and previous images ignore them.
const DAY=86400000,HOUR=3600000;
let provider;
export const trKey=id=>'game_tr:'+Number(id);
export const timeToBeatKey=id=>'game_time_to_beat:'+Number(id);
export const priceKey=id=>'game_price:'+Number(id);
const NEXT_PRICE='game_price_next_at';
const parse=value=>{try{const x=JSON.parse(value||'{}');return x&&typeof x==='object'?x:{};}catch{return {};}};
export const readRecord=(db,key)=>parse(db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value);
// Idle worker ticks used to rescan every game and per-game record each cycle (hundreds of ms of CPU at ~4000
// games). The scans are now memoised per database handle for SCAN_TTL; this process's own record writes update
// the cached record maps in place, so scheduling stays exact for work it performs itself. Changes made by other
// processes (new or edited games) are picked up within the TTL, and every commit still revalidates its candidate.
const SCAN_TTL=60000;
const scans=new WeakMap();
const scanned=(db,name,build)=>{
 let slot=scans.get(db);if(!slot){slot=new Map();scans.set(db,slot);}
 const hit=slot.get(name);if(hit&&Date.now()-hit.at<SCAN_TTL)return hit.value;
 const value=build();slot.set(name,{at:Date.now(),value});return value;
};
/** Drops memoised scans; for tests and code that edits games or records outside writeRecord. */
export const resetGameScans=db=>{scans.delete(db);};
export const writeRecord=(db,key,value)=>{
 const text=JSON.stringify(value);
 db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,text);
 const slot=scans.get(db);
 for(const prefix of ['game_tr:','game_price:']){const hit=slot?.get('records:'+prefix);if(hit&&key.startsWith(prefix))hit.value.set(key,text);}
};
// The worker polls these scans on every tick, so SQLite extracts only the needed JSON fields and all
// per-game records come from one prefix query instead of parsing every game's full metadata in JavaScript.
const records=(db,prefix)=>scanned(db,'records:'+prefix,()=>new Map(db.prepare('SELECT key,value FROM settings WHERE key LIKE ?').all(prefix+'%').map(row=>[row.key,row.value])));
const list=value=>{try{const x=JSON.parse(value||'[]');return Array.isArray(x)?x:[];}catch{return [];}};
const recordOf=(map,key)=>parse(map.get(key));

// ---- Turkish translation -------------------------------------------------
// Off unless an administrator sets settings.game_translation_enabled='1'; the OpenAI key and the game AI
// switch alone never start paid translation or show stored translations.
export const translationEnabled=db=>db.prepare("SELECT value FROM settings WHERE key='game_translation_enabled'").get()?.value==='1';
export function nextTranslation(db,now=Date.now()){
 const stored=records(db,'game_tr:');
 const candidates=scanned(db,'translation-games',()=>{
  const out=[];
  for(const row of db.prepare("SELECT id,name,json_extract(metadata,'$.summary') summary,json_extract(metadata,'$.storyline') storyline FROM games WHERE igdb_id>0 AND json_valid(metadata) ORDER BY id").all()){
   const game={name:row.name,summary:row.summary,storyline:row.storyline};
   if(!game.summary&&!game.storyline)continue;
   out.push({id:row.id,game,hash:translationHash(game)});
  }
  return out;
 });
 for(const candidate of candidates){
  const rec=recordOf(stored,trKey(candidate.id));
  if(rec.hash===candidate.hash&&rec.done)continue;
  if(Number(rec.retryAt)>now)continue;
  return candidate;
 }
 return null;
}
export async function runTranslate(job,{queue,now=Date.now(),client}={}){
 const db=queue.db;if(!translationEnabled(db))return false;
 const api=client||(provider??=createOpenAI());if(!api.configured)return false;
 if(!aiAvailable(db,now))return false;
 const next=nextTranslation(db,now);if(!next)return false;
 const reserve=translationReservation(next.game);
 let reservation=0,claimed=false;
 queue.commit(job,{},()=>{
  const fresh=db.prepare('SELECT name,metadata FROM games WHERE id=?').get(next.id);
  if(!fresh||!aiAvailable(db,now))return;
  const meta=parse(fresh.metadata);if(translationHash({name:fresh.name,summary:meta.summary,storyline:meta.storyline})!==next.hash)return;
  const budget=aiStats(db);
  if((budget.pilot_limit_micros>0&&budget.total_micros+reserve>budget.pilot_limit_micros)||budget.month_micros+reserve>budget.monthly_limit_micros){db.prepare('UPDATE game_ai_runtime SET next_at=? WHERE id=1').run(now+HOUR);return;}
  reservation=Number(db.prepare('INSERT INTO game_ai_spend(month,created_at,reserved_micros) VALUES(?,?,?)').run(new Date(now).toISOString().slice(0,7),now,reserve).lastInsertRowid);
  // A crash after this point never resubmits the same text immediately; the full reservation stays charged.
  writeRecord(db,trKey(next.id),{...readRecord(db,trKey(next.id)),hash:next.hash,done:false,retryAt:now+6*HOUR,error:'pending'});
  db.prepare('UPDATE game_ai_runtime SET next_at=? WHERE id=1').run(now+15000);
  claimed=true;
 });
 if(!claimed)return false;
 let response,error='';
 try{response=await api.translate(next.game);}catch(e){error=['openai-auth','openai-limited','openai-http','openai-missing-usage'].includes(e.message)?e.message:'openai-uncertain-request';}
 queue.commit(job,{done:true,phase:'Oyun metni Türkçeye çevrildi',processed:1},()=>{
  if(reservation&&response)db.prepare("UPDATE game_ai_spend SET status='settled',charged_micros=?,input_tokens=?,output_tokens=? WHERE id=?").run(response.cost,response.inputTokens,response.outputTokens,reservation);
  if(error)db.prepare('UPDATE game_ai_runtime SET next_at=?,error=? WHERE id=1').run(now+HOUR,error==='openai-auth'?error:'');
  const fresh=db.prepare('SELECT name,metadata FROM games WHERE id=?').get(next.id),meta=fresh?parse(fresh.metadata):{};
  if(!fresh||translationHash({name:fresh.name,summary:meta.summary,storyline:meta.storyline})!==next.hash)return;
  if(error||!response?.result)writeRecord(db,trKey(next.id),{hash:next.hash,done:false,retryAt:now+(error==='openai-limited'?HOUR:24*HOUR),error:error||response?.error||'openai-invalid-output'});
  else{const clean=validateTranslation(response.result);writeRecord(db,trKey(next.id),{hash:next.hash,done:true,summary:clean.summary,storyline:clean.storyline,at:now});}
 });
 return true;
}

// ---- Steam price (TRY) -----------------------------------------------------
const STEAM=/^https:\/\/store\.steampowered\.com\/app\/(\d{1,9})(?:[/?#]|$)/;
export function steamAppId(meta){for(const url of meta?.websites||[]){const m=STEAM.exec(String(url));if(m)return Number(m[1]);}return 0;}
export function nextPrice(db,now=Date.now()){
 if(Number(readRecord(db,NEXT_PRICE).at||0)>now)return null;
 let best=null;
 const stored=records(db,'game_price:');
 const games=scanned(db,'price-games',()=>{
  const out=[];
  for(const row of db.prepare("SELECT id,json_extract(metadata,'$.websites') websites FROM games WHERE metadata LIKE '%store.steampowered.com/app/%' AND json_valid(metadata) ORDER BY id").all()){
   const appId=steamAppId({websites:list(row.websites)});if(appId)out.push({id:row.id,appId});
  }
  return out;
 });
 for(const {id,appId} of games){
  const rec=recordOf(stored,priceKey(id));
  if(Number(rec.retryAt)>now||(rec.at&&rec.at>now-DAY&&rec.appId===appId))continue;
  if(!best||Number(rec.at||0)<best.age)best={id,appId,age:Number(rec.at||0)};
 }
 return best;
}
export function parsePrice(payload,appId){
 const entry=payload?.[String(appId)];
 if(!entry||entry.success!==true)throw new Error('steam-unavailable');
 const data=entry.data;
 if(Array.isArray(data)||!data||!data.price_overview)return {free:true};
 const p=data.price_overview;
 if(p.currency!=='TRY'||!Number.isSafeInteger(p.final)||!Number.isSafeInteger(p.initial)||p.final<0||p.initial<p.final)throw new Error('steam-invalid');
 return {free:false,currency:'TRY',initial:p.initial,final:p.final,discount:Number.isSafeInteger(p.discount_percent)&&p.discount_percent>=0&&p.discount_percent<=100?p.discount_percent:0};
}
export async function runPrice(job,{queue,now=Date.now(),fetcher=fetch}={}){
 const db=queue.db,next=nextPrice(db,now);if(!next)return false;
 let claimed=false;
 queue.commit(job,{},()=>{
  if(Number(readRecord(db,NEXT_PRICE).at||0)>now)return;
  writeRecord(db,NEXT_PRICE,{at:now+3000});
  writeRecord(db,priceKey(next.id),{...readRecord(db,priceKey(next.id)),appId:next.appId,retryAt:now+HOUR});
  claimed=true;
 });
 if(!claimed)return false;
 let price=null,error='';
 try{
  const response=await fetcher(`https://store.steampowered.com/api/appdetails?appids=${next.appId}&cc=tr&l=turkish&filters=price_overview`,{redirect:'error',signal:AbortSignal.timeout(8000),headers:{Accept:'application/json'}});
  if(!response.ok)throw new Error('steam-http');
  price=parsePrice(await response.json(),next.appId);
 }catch(e){error=['steam-http','steam-unavailable','steam-invalid'].includes(e.message)?e.message:'steam-temporary';}
 queue.commit(job,{done:true,phase:'Steam fiyatı güncellendi',processed:1},()=>{
  if(!db.prepare('SELECT 1 FROM games WHERE id=?').get(next.id))return;
  const previous=readRecord(db,priceKey(next.id));
  if(error)writeRecord(db,priceKey(next.id),{...previous,appId:next.appId,retryAt:now+(error==='steam-temporary'?HOUR:6*HOUR),error});
  else writeRecord(db,priceKey(next.id),{...price,appId:next.appId,at:now});
 });
 return true;
}
