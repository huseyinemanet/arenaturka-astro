import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import http from 'node:http';
const db=new DatabaseSync(resolve(process.env.DATA_DIR||'./data','arena.sqlite'),{readOnly:true});
import {localWorkers, workers} from './runtime-roles.mjs';
const role = process.env.ARENA_ROLE || 'web';
const local = localWorkers(process.env.ARENA_LAYOUT, role);
function checkWorker(name, state, maxAge = 20000) {
 const pid = state?.pid;
 if (!Number.isSafeInteger(pid) || pid < 1 || !Number.isFinite(state.heartbeat) ||
     Date.now() - state.heartbeat > maxAge) throw new Error(name + ' heartbeat is stale');
 process.kill(pid, 0);
 if (process.platform === 'linux' &&
     !readFileSync('/proc/' + pid + '/cmdline', 'utf8').split('\0').includes(workers[name])) {
   throw new Error(name + ' PID belongs to a different process');
 }
}
try {
 if (local.includes('seo')) {
  const reporting = db.prepare('SELECT worker_at FROM seo_opportunity_snapshot WHERE id=1').get();
  if (!reporting || Date.now() - reporting.worker_at > 180000) throw new Error('Reporting worker heartbeat is stale');
  if (role === 'seo') {
   const marker = JSON.parse(readFileSync('/tmp/seo-health.json', 'utf8'));
   if (reporting.worker_at < marker.at) throw new Error('SEO heartbeat mismatch');
   checkWorker('seo', {pid:marker.pid, heartbeat:marker.at}, 180000);
  }
 }
 if (local.includes('background')) checkWorker('background',
   db.prepare('SELECT pid,heartbeat FROM background_worker_state WHERE id=1').get());
 if (local.includes('mail')) checkWorker('mail',
   db.prepare('SELECT pid,heartbeat FROM member_mail_worker_state WHERE id=1').get());
 if (local.includes('payment')) checkWorker('payment',
   JSON.parse(readFileSync(resolve(process.env.DATA_DIR||'./data','.iyzico-worker-health.json'),'utf8')));
} finally { db.close(); }
if (role !== 'web') {
 console.log('PASS ' + role + ' worker health');
 process.exit(0);
}
const password=JSON.parse(readFileSync(resolve(process.env.ARENA_PASSWORD_HEALTH_DIR||process.env.DATA_DIR||'./data','.password-worker-health.json'),'utf8'));
if(!password.ready||Date.now()-password.heartbeat>20000||!password.pid||password.active>1||password.waiting>8)throw new Error('Password worker is unavailable or over capacity');
process.kill(password.pid,0);process.kill(password.webPid,0);
await new Promise((resolve,reject)=>{
 const request=http.get({host:'127.0.0.1',port:Number(process.env.PORT||4321),path:'/robots.txt',headers:{Host:'arenaturka.com','X-Forwarded-Proto':'https'}},response=>{response.resume();response.statusCode===200?resolve():reject(new Error('Web health check failed'));});
 request.setTimeout(5000,()=>request.destroy(new Error('Web health check timed out')));request.on('error',reject);
});
console.log('PASS web and worker health');
