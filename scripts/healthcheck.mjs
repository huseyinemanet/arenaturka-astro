import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import http from 'node:http';
const db=new DatabaseSync(resolve(process.env.DATA_DIR||'./data','arena.sqlite'),{readOnly:true});
const seo = process.env.ARENA_ROLE === 'seo';
try {
 if (seo || process.env.ARENA_LAYOUT !== 'seo') {
  const reporting = db.prepare('SELECT worker_at FROM seo_opportunity_snapshot WHERE id=1').get();
  if (!reporting || Date.now() - reporting.worker_at > 180000) throw new Error('Reporting worker heartbeat is stale');
  if (seo) {
   const local = JSON.parse(readFileSync('/tmp/seo-health.json', 'utf8'));
   if (!Number.isSafeInteger(local.pid) || local.pid < 1 || !(Date.now() - local.at < 180000) ||
       reporting.worker_at < local.at) throw new Error('No fresh local SEO heartbeat');
   process.kill(local.pid, 0);
  }
 }
 if (!seo) {
 const worker=db.prepare('SELECT pid,heartbeat FROM background_worker_state WHERE id=1').get();
 if(!worker||Date.now()-worker.heartbeat>20000)throw new Error('Worker heartbeat is stale');
 process.kill(Number(worker.pid),0);
 const mail=db.prepare('SELECT pid,heartbeat FROM member_mail_worker_state WHERE id=1').get();
 if(!mail||Date.now()-mail.heartbeat>20000)throw new Error('Mail worker heartbeat is stale');
 process.kill(Number(mail.pid),0);
 }
}finally{db.close();}
if (seo) {
 console.log('PASS SEO worker health');
 process.exit(0);
}
const payment=JSON.parse(readFileSync(resolve(process.env.DATA_DIR||'./data','.iyzico-worker-health.json'),'utf8'));
if(Date.now()-payment.heartbeat>20000)throw new Error('Payment worker heartbeat is stale');process.kill(payment.pid,0);
const password=JSON.parse(readFileSync(resolve(process.env.DATA_DIR||'./data','.password-worker-health.json'),'utf8'));
if(!password.ready||Date.now()-password.heartbeat>20000||!password.pid||password.active>1||password.waiting>8)throw new Error('Password worker is unavailable or over capacity');
process.kill(password.pid,0);process.kill(password.webPid,0);
await new Promise((resolve,reject)=>{
 const request=http.get({host:'127.0.0.1',port:Number(process.env.PORT||4321),path:'/robots.txt',headers:{Host:'arenaturka.com','X-Forwarded-Proto':'https'}},response=>{response.resume();response.statusCode===200?resolve():reject(new Error('Web health check failed'));});
 request.setTimeout(5000,()=>request.destroy(new Error('Web health check timed out')));request.on('error',reject);
});
console.log('PASS web and worker health');
