import {deliverNotice} from './games/notices.mjs';
import {sendSystemEmail} from './member-mail.mjs';
import {db,run} from './db.mjs';
import {drainMemberMail} from './member-mail-queue.mjs';
import {drainContactMail} from './contact-mail.mjs';
import {mailTransportConfigured} from './member-mail.mjs';
import {setTimeout as pause} from 'node:timers/promises';
export async function runMailWorker({signal,deliver,configured=mailTransportConfigured()}={}){
 db.exec('PRAGMA busy_timeout=100');
 const heartbeat=()=>{try{run('INSERT INTO member_mail_worker_state VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET pid=excluded.pid,heartbeat=excluded.heartbeat,configured=excluded.configured',process.pid,Date.now(),configured?1:0);}catch{}};
 heartbeat();const interval=setInterval(heartbeat,2000);interval.unref();
 try{while(!signal?.aborted){
  try{let worked=configured?await drainMemberMail({deliver,signal}):false;if(!worked)worked=await drainContactMail({signal});if(configured&&!worked)worked=await deliverNotice(db,sendSystemEmail,signal);await pause(worked?25:500,undefined,{signal}).catch(()=>{});}
  catch{console.error('E-posta işleyicisi geçici olarak kullanılamıyor.');await pause(1000,undefined,{signal}).catch(()=>{});}
 }}finally{clearInterval(interval);db.close();}
}
