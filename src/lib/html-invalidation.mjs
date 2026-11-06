import {measureSync} from './request-performance.mjs';
import {htmlRequestPolicy,htmlResponsePolicy} from './html-cache-safety.mjs';

// No HTML storage, provider, timer or request hook. Inject the existing database.
// Do not memoize these reads: each fence must see a fresh committed WAL snapshot.
export function createHtmlInvalidation(database){
 const select=database.prepare('SELECT * FROM html_invalidation WHERE id=1');
 const tokenValid=token=>token&&/^[a-f0-9]{32}$/.test(token.epoch)&&Number.isSafeInteger(token.generation)&&token.generation>=0;
 const read=()=>measureSync('generation',()=>{
  if(database.isTransaction)throw new Error('Invalidation requires an autocommit read');
  const row=select.get();
  if(!tokenValid(row)||!Number.isSafeInteger(row.acknowledged)||row.acknowledged<0||row.acknowledged>row.generation)throw new Error('Invalid invalidation state');
  return row;
 });
 const token=()=>{const row=read();return {epoch:row.epoch,generation:row.generation};};
 const current=expected=>{
  if(!tokenValid(expected))return false;
  const actual=token();return actual.epoch===expected.epoch&&actual.generation===expected.generation;
 };
 return {
  token,current,
  // Capture BEFORE route resolution or any content SQL. This is only a fence,
  // never permission to look up/store HTML; route authorization comes later.
  begin(request){
   return htmlRequestPolicy(request).candidate?token():null;
  },
  // Gate the actual response too; today's private headers intentionally fail.
  canStore(request,response,expected,options={}){
   return htmlResponsePolicy(request,response,options).eligible&&current(expected);
  },
  status(now=Math.floor(Date.now()/1000)){
   const row=read();return {...row,pending:row.generation>row.acknowledged,pendingAgeSeconds:row.generation>row.acknowledged?Math.max(0,now-row.pending_since):0};
  },
  // Coalesced outbox: read token -> purge through token -> acknowledge that token.
  // A mutation during purge remains pending. Replays never increase generation.
  acknowledge(expected,now=Math.floor(Date.now()/1000)){
   read();if(!tokenValid(expected))return false;
   return database.prepare(`UPDATE html_invalidation SET acknowledged=?,
    pending_since=CASE WHEN generation=? THEN 0 ELSE pending_since END,
    attempts=attempts+1,last_attempt_at=?,last_error=''
    WHERE id=1 AND epoch=? AND acknowledged<? AND generation>=?`).run(expected.generation,expected.generation,now,expected.epoch,expected.generation,expected.generation).changes===1;
  },
  failed(expected,code,now=Math.floor(Date.now()/1000)){
   read();if(!tokenValid(expected)||!['busy','timeout','unavailable','rejected'].includes(code))return false;
   return database.prepare(`UPDATE html_invalidation SET attempts=attempts+1,failures=failures+1,last_attempt_at=?,last_error=?
    WHERE id=1 AND epoch=? AND acknowledged<? AND generation>=?`).run(now,code,expected.epoch,expected.generation,expected.generation).changes===1;
  },
 };
}
