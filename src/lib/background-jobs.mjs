import {randomUUID} from 'node:crypto';
import {db} from './db.mjs';

export function createJobQueue(database){

 const now=()=>Date.now();
 const transaction=fn=>{database.exec('BEGIN IMMEDIATE');try{const result=fn();database.exec('COMMIT');return result;}catch(error){database.exec('ROLLBACK');throw error;}};
 const get=id=>database.prepare('SELECT * FROM background_jobs WHERE id=?').get(id);
 const view=row=>row?{id:row.id,kind:row.kind,operation:row.operation,resourceId:row.resource_id,status:row.status,phase:row.phase,processed:row.processed,total:row.total,result:JSON.parse(row.result),errorCode:row.error_code,createdAt:row.created_at,updatedAt:row.updated_at}:null;
 function enqueue(kind,operation,payload={},resourceId=null){
  if(database.prepare("SELECT COUNT(*) n FROM background_jobs WHERE status IN ('queued','running')").get().n>=100)throw Object.assign(new Error('İş kuyruğu dolu. Biraz sonra tekrar deneyin.'),{code:'QUEUE_FULL'});
  const at=now();const result=database.prepare('INSERT INTO background_jobs(kind,operation,resource_id,payload,created_at,updated_at) VALUES(?,?,?,?,?,?)').run(kind,operation,resourceId,JSON.stringify(payload),at,at);
  return view(get(Number(result.lastInsertRowid)));
 }
 function claim(owner,at=now()){
  return transaction(()=>{
   const running=database.prepare("SELECT * FROM background_jobs WHERE status='running' LIMIT 1").get();
   if(running&&running.owner!==owner&&running.lease_until>at)return null;
   const row=running||database.prepare("SELECT * FROM background_jobs WHERE status='queued' ORDER BY id LIMIT 1").get();
   if(!row)return null;
   if(row.owner!==owner&&row.attempts>=5){database.prepare("UPDATE background_jobs SET status='failed',phase='İşlem kesintiye uğradı; yeniden deneyin.',error_code='worker-interrupted',updated_at=? WHERE id=?").run(at,row.id);return null;}
   database.prepare("UPDATE background_jobs SET status='running',owner=?,lease_until=?,updated_at=?,attempts=attempts+? WHERE id=?").run(owner,at+15000,at,row.owner===owner?0:1,row.id);
   const claimed=get(row.id);return {...claimed,payload:JSON.parse(claimed.payload),checkpoint:JSON.parse(claimed.checkpoint),result:JSON.parse(claimed.result)};
  });
 }
 function commit(job,changes,write=()=>{}){
  return transaction(()=>{
   const current=get(job.id);
   if(!current||current.status!=='running'||current.owner!==job.owner||current.lease_until<now())return false;
   // Content changes and the checkpoint always commit together.
   write();
   const done=!!changes.done;
   database.prepare('UPDATE background_jobs SET status=?,phase=?,processed=?,total=?,checkpoint=?,result=?,updated_at=?,lease_until=?,error_code=\'\' WHERE id=?').run(done?'succeeded':'running',changes.phase||job.phase,changes.processed??job.processed,changes.total??job.total,JSON.stringify(changes.checkpoint??job.checkpoint),JSON.stringify(changes.result??job.result),now(),done?0:now()+15000,job.id);
   return true;
  });
 }
 function fail(job,code='job-failed'){
  database.prepare("UPDATE background_jobs SET status='failed',phase='İşlem tamamlanamadı. Yeniden deneyebilirsiniz.',error_code=?,updated_at=?,lease_until=0 WHERE id=? AND owner=? AND status='running'").run(code,now(),job.id,job.owner);
 }
 function retry(id){return transaction(()=>{
  const row=get(id);if(!row||row.status!=='failed')return false;
  database.prepare("UPDATE background_jobs SET status='queued',phase='Yeniden denenecek',owner='',lease_until=0,attempts=0,error_code='',updated_at=? WHERE id=?").run(now(),id);return true;
 });}
 return {db:database,transaction,enqueue,claim,commit,fail,retry,view,get,
  list:(kind,resourceId=null)=>database.prepare('SELECT * FROM background_jobs WHERE kind=? AND (? IS NULL OR resource_id=?) ORDER BY id DESC LIMIT 10').all(kind,resourceId,resourceId).map(view),
  release:owner=>database.prepare("UPDATE background_jobs SET lease_until=0 WHERE owner=? AND status='running'").run(owner),
  heartbeat:()=>database.prepare('INSERT INTO background_worker_state VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET pid=excluded.pid,heartbeat=excluded.heartbeat').run(process.pid,now()),
  health:()=>{const row=database.prepare('SELECT * FROM background_worker_state WHERE id=1').get();return {healthy:!!row&&now()-row.heartbeat<20000,pid:row?.pid||null,heartbeat:row?.heartbeat||null};},
  newOwner:()=>randomUUID(),
 };
}
export const jobs=createJobQueue(db);
