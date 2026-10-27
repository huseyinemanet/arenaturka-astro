import {randomUUID} from 'node:crypto';
import {SEO,robotsForPage} from './site-config.mjs';
// IndexNow keys are public ownership proofs, not authentication credentials.
export const indexNowKey=(env=process.env)=>/^[a-zA-Z0-9-]{8,128}$/.test(env.INDEXNOW_KEY||'')?env.INDEXNOW_KEY:'';
export async function indexNowTick(db,{env=process.env,config=SEO,fetcher=fetch,now=Math.floor(Date.now()/1000)}={}){
 const key=indexNowKey(env);
 if(!config.indexable||env.INDEXNOW_ENABLED!=='1'||!key||db.prepare("SELECT value FROM settings WHERE key='indexnow_enabled'").get()?.value!=='1')return false;
 const owner=randomUUID();
 // One lease and shared throttle survive restarts and competing worker processes.
 if(!db.prepare("UPDATE indexnow_worker SET owner=?,lease_until=?,next_at=? WHERE id=1 AND lease_until<=? AND next_at<=?").run(owner,now+15,now+60,now,now).changes)return false;
 db.prepare("DELETE FROM indexnow_outbox WHERE path IN (SELECT path FROM indexnow_outbox WHERE status IN ('done','failed') AND updated_at<? LIMIT 100)").run(now-7*86400);
 const rows=db.prepare("SELECT path,generation,attempts FROM indexnow_outbox WHERE status='pending' AND next_at<=? ORDER BY next_at,path LIMIT 100").all(now);
 if(!rows.length){db.prepare("UPDATE indexnow_worker SET owner='',lease_until=0 WHERE owner=?").run(owner);return false;}
 const safe=row=>/^\/[^/?#\\\s]+$/.test(row.path)&&new URL(row.path,config.origin).origin===config.origin&&!robotsForPage(row.path,200,false,{indexable:true,robots:'index,follow'}).includes('noindex');
 const eligible=rows.filter(safe);
 let status=0,retry=0;
 try{
  if(eligible.length){
   const response=await fetcher('https://api.indexnow.org/indexnow',{method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),headers:{'Content-Type':'application/json'},body:JSON.stringify({host:new URL(config.origin).hostname,key,keyLocation:config.origin+'/indexnow-key.txt',urlList:eligible.map(row=>new URL(row.path,config.origin).href)})});
   status=response.status;
   const header=response.headers.get('retry-after');retry=/^\d+$/.test(header||'')?Number(header):header?Math.ceil((Date.parse(header)-now*1000)/1000):0;
   await response.body?.cancel();
  }
 }catch{status=0;}
 const done=status===200||status===202;
 db.exec('BEGIN IMMEDIATE');
 try{
  const lease=db.prepare('SELECT owner,lease_until FROM indexnow_worker WHERE id=1').get();
  if(lease.owner!==owner||lease.lease_until<Math.floor(Date.now()/1000)){db.exec('ROLLBACK');return false;}
  for(const row of rows){
   const valid=safe(row),attempts=row.attempts+1,failed=!valid||attempts>=8||[400,403,422].includes(status);
   db.prepare('UPDATE indexnow_outbox SET status=?,attempts=?,next_at=?,code=?,updated_at=? WHERE path=? AND generation=?').run(valid&&done?'done':failed?'failed':'pending',attempts,now+Math.min(86400,Math.max(Number.isFinite(retry)?retry:0,60*2**Math.min(attempts,10))),!valid?'invalid-path':done?'accepted':status?'http-'+status:'network',now,row.path,row.generation);
  }
  db.prepare("DELETE FROM indexnow_outbox WHERE path IN (SELECT path FROM indexnow_outbox WHERE status IN ('done','failed') AND updated_at<? LIMIT 100)").run(now-7*86400);
  db.prepare("UPDATE indexnow_worker SET owner='',lease_until=0,next_at=? WHERE owner=?").run(now+Math.min(86400,Math.max(60,Number.isFinite(retry)?retry:0)),owner);
  db.exec('COMMIT');return true;
 }catch(error){db.exec('ROLLBACK');throw error;}
}
