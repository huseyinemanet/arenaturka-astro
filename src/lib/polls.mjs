import {randomBytes,createHash} from 'node:crypto';
import {db,one,all,run} from './db.mjs';

// Additive schema. Votes reference both the poll and its own option.
db.exec(`CREATE TABLE IF NOT EXISTS polls(
 id INTEGER PRIMARY KEY, question TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','trash')),
 duration_seconds INTEGER, published_at INTEGER, ends_at INTEGER, closed_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS poll_options(id INTEGER PRIMARY KEY,poll_id INTEGER NOT NULL REFERENCES polls(id) ON DELETE CASCADE,label TEXT NOT NULL,position INTEGER NOT NULL,UNIQUE(poll_id,id));
CREATE TABLE IF NOT EXISTS poll_votes(poll_id INTEGER NOT NULL REFERENCES polls(id) ON DELETE CASCADE,option_id INTEGER NOT NULL,visitor_hash TEXT NOT NULL,created_at INTEGER NOT NULL,
 PRIMARY KEY(poll_id,visitor_hash),FOREIGN KEY(poll_id,option_id) REFERENCES poll_options(poll_id,id) ON DELETE CASCADE);
CREATE INDEX IF NOT EXISTS polls_public ON polls(status,published_at);
CREATE INDEX IF NOT EXISTS poll_votes_option ON poll_votes(poll_id,option_id);
CREATE TABLE IF NOT EXISTS poll_limits(fingerprint TEXT PRIMARY KEY,window_start INTEGER NOT NULL,count INTEGER NOT NULL);`);
const nowSeconds=()=>Math.floor(Date.now()/1000);
export const hashVisitor=value=>createHash('sha256').update(String(value)).digest('hex');
export const pollOpen=(poll,now=nowSeconds())=>!!poll&&poll.status==='published'&&!poll.closed_at&&(poll.ends_at===null||poll.ends_at>now);
export const pollState=(poll,now=nowSeconds())=>poll.status==='published'?(pollOpen(poll,now)?'published':'ended'):poll.status;
/** @returns {import('./db-types').PollWithOptions | null} */
export function getPoll(id){
 const poll=one('SELECT p.*,(SELECT COUNT(*) FROM poll_votes v WHERE v.poll_id=p.id) total FROM polls p WHERE p.id=?',id);
 return poll?{...poll,options:all('SELECT o.*,(SELECT COUNT(*) FROM poll_votes v WHERE v.poll_id=o.poll_id AND v.option_id=o.id) votes FROM poll_options o WHERE poll_id=? ORDER BY position,id',id)}:null;
}
export function activePolls(now=nowSeconds()){
 return all("SELECT id FROM polls WHERE status='published' AND closed_at IS NULL AND (ends_at IS NULL OR ends_at>?) ORDER BY published_at DESC,id DESC",now).map(p=>getPoll(p.id));
}
const fail=(error,status=400)=>({error,status});
export function savePoll(input,now=nowSeconds()){
 const id=Number(input.id||0),status=String(input.status||'draft'),question=String(input.question||'').trim();
 if(!Number.isSafeInteger(id)||id<0||!['draft','published'].includes(status)||question.length>300)return fail('Soru en fazla 300 karakter olmalı; anket ve durum geçerli olmalı.');
 let options;try{options=JSON.parse(String(input.options||'[]'));}catch{return fail('Seçenekler okunamadı.');}
 if(!Array.isArray(options)||options.length>10||options.some(v=>typeof v!=='string'||v.trim().length>150))return fail('En fazla 10 seçenek ekleyebilirsin. Her seçenek en fazla 150 karakter olabilir.');
 options=options.map(v=>v.trim());
 if(status==='published'&&(!question||options.length<2||options.some(v=>!v)||new Set(options.map(v=>v.toLocaleLowerCase('tr'))).size!==options.length))return fail('Yayınlamak için bir soru ve birbirinden farklı, dolu 2–10 seçenek ekle.');
 const duration=input.unlimited==='1'?null:Number(input.duration_seconds);
 if(duration!==null&&(!Number.isSafeInteger(duration)||duration<60||duration>315360000))return fail('Süre 1 dakika ile 3650 gün arasında olmalı.');
 db.exec('BEGIN IMMEDIATE');
 try{
  const existing=id?getPoll(id):null;
  if(id&&(!existing||existing.status==='trash')){db.exec('ROLLBACK');return fail('Anket bulunamadı.',404);}
  if(existing?.total&&(question!==existing.question||JSON.stringify(options)!==JSON.stringify(existing.options.map(o=>o.label)))){db.exec('ROLLBACK');return fail('Oy kullanılan anketin sorusu ve seçenekleri değiştirilemez. Kopyalayarak yeni anket oluştur.',409);}
  const publishedAt=existing?.published_at??(status==='published'?now:null);
  let endsAt=duration===null?null:publishedAt===null?null:publishedAt+duration;
  if(existing?.published_at&&duration!==null){
   endsAt=Number(input.ends_at);
   if(!Number.isSafeInteger(endsAt)||endsAt<=now&&endsAt!==existing.ends_at){db.exec('ROLLBACK');return fail('Bitiş zamanı gelecekte olmalı.');}
  }
  // A manually ended poll remains ended. Reusing it requires a fresh copy.
  let target=id;
  if(existing)run('UPDATE polls SET question=?,status=?,duration_seconds=?,published_at=?,ends_at=?,updated_at=? WHERE id=?',question,status,duration,publishedAt,endsAt,now,id);
  else target=Number(run('INSERT INTO polls(question,status,duration_seconds,published_at,ends_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',question,status,duration,publishedAt,endsAt,now,now).lastInsertRowid);
  if(!existing?.total){
   run('DELETE FROM poll_options WHERE poll_id=?',target);
   options.forEach((label,index)=>run('INSERT INTO poll_options(poll_id,label,position) VALUES(?,?,?)',target,label,index));
  }
  db.exec('COMMIT');return {id:target};
 }catch(error){db.exec('ROLLBACK');throw error;}
}
export function changePoll(id,action,now=nowSeconds()){
 if(!Number.isSafeInteger(id)||id<1)return fail('Geçersiz anket.');
 db.exec('BEGIN IMMEDIATE');
 try{
  const poll=getPoll(id);let result={id};
  if(!poll)result=fail('Anket bulunamadı.',404);
  else if(action==='copy-poll'){
   const copy=Number(run("INSERT INTO polls(question,status,duration_seconds,created_at,updated_at) VALUES(?,'draft',?,?,?)",poll.question,poll.duration_seconds,now,now).lastInsertRowid);
   poll.options.forEach(o=>run('INSERT INTO poll_options(poll_id,label,position) VALUES(?,?,?)',copy,o.label,o.position));result={id:copy};
  }else if(action==='close-poll'&&pollOpen(poll,now))run('UPDATE polls SET closed_at=?,updated_at=? WHERE id=?',now,now,id);
  else if(action==='trash-poll'&&poll.status!=='trash')run("UPDATE polls SET status='trash',updated_at=? WHERE id=?",now,id);
  else if(action==='restore-poll'&&poll.status==='trash')run("UPDATE polls SET status='draft',updated_at=? WHERE id=?",now,id);
  else if(action==='delete-poll'&&poll.status==='trash')run('DELETE FROM polls WHERE id=?',id);
  else result=fail('Bu işlem anketin mevcut durumunda kullanılamaz.',409);
  db.exec('COMMIT');return result;
 }catch(error){db.exec('ROLLBACK');throw error;}
}
const pollVersion=poll=>hashVisitor(JSON.stringify([poll.question,poll.options.map(o=>[o.id,o.label])]));
export function publicPoll(id,visitorHash,now=nowSeconds()){
 const poll=getPoll(id);if(!poll||poll.status!=='published')return null;
 const selected=visitorHash?one('SELECT option_id FROM poll_votes WHERE poll_id=? AND visitor_hash=?',id,visitorHash)?.option_id:null;
 return {id:poll.id,version:pollVersion(poll),question:poll.question,open:pollOpen(poll,now),endsAt:poll.ends_at,total:poll.total,selected:selected??null,options:poll.options.map(o=>({id:o.id,label:o.label,votes:o.votes,percent:poll.total?Math.round(o.votes/poll.total*100):0}))};
}
export function votePoll(id,optionId,visitorHash,rateKey,now=nowSeconds(),version=null){
 if(!Number.isSafeInteger(id)||id<1||!Number.isSafeInteger(optionId)||!visitorHash)return fail('Geçersiz oy.');
 db.exec('BEGIN IMMEDIATE');
 try{
  let result;
  const poll=getPoll(id),prior=one('SELECT option_id FROM poll_votes WHERE poll_id=? AND visitor_hash=?',id,visitorHash);
  if(!pollOpen(poll,now))result=fail('Bu anket sona erdi veya yayında değil.',409);
  else if(version!==null&&version!==pollVersion(poll))result=fail('Anket değişti. Sayfayı yenileyip tekrar seç.',409);
  else if(prior)result=fail('Bu ankette zaten oy kullandın.',409);
  else if(!poll.options.some(o=>o.id===optionId))result=fail('Geçerli bir seçenek seç.');
  else{
   const key=hashVisitor('poll-rate:'+rateKey),limit=one('SELECT * FROM poll_limits WHERE fingerprint=?',key);
   if(limit&&limit.window_start>now-60&&limit.count>=60)result=fail('Çok fazla istek gönderildi. Bir dakika sonra tekrar dene.',429);
   else{
    run('DELETE FROM poll_limits WHERE window_start<=?',now-3600);
    run('INSERT INTO poll_limits VALUES(?,?,1) ON CONFLICT(fingerprint) DO UPDATE SET window_start=excluded.window_start,count=?',key,limit&&limit.window_start>now-60?limit.window_start:now,limit&&limit.window_start>now-60?limit.count+1:1);
    run('INSERT INTO poll_votes VALUES(?,?,?,?)',id,optionId,visitorHash,now);result={ok:true};
   }
  }
  db.exec('COMMIT');return result;
 }catch(error){db.exec('ROLLBACK');throw error;}
}
export function pollVisitor(cookies,url,{create=true}={}){
 let value=cookies.get('arena_poll_visitor')?.value;
 if(!/^[a-f0-9]{64}$/.test(value||'')){
  if(!create)return null;
  value=randomBytes(32).toString('hex');
  cookies.set('arena_poll_visitor',value,{path:'/',httpOnly:true,secure:url.protocol==='https:',sameSite:'lax',maxAge:365*86400});
 }
 return hashVisitor(value);
}
