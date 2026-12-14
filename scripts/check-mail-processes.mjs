import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
const db=new DatabaseSync(resolve(process.env.DATA_DIR||'./data','arena.sqlite'),{readOnly:true});
try{
 const mail=db.prepare('SELECT * FROM member_mail_worker_state WHERE id=1').get(),worker=db.prepare('SELECT * FROM background_worker_state WHERE id=1').get();
 assert(mail&&worker&&Date.now()-mail.heartbeat<20000&&Date.now()-worker.heartbeat<20000);
 const web=readdirSync('/proc').filter(name=>/^\d+$/.test(name)).find(pid=>{try{return readFileSync('/proc/'+pid+'/cmdline','utf8').split('\0').some(arg=>arg==='dist/server/entry.mjs');}catch{return false;}});
 const reporting=readdirSync('/proc').filter(name=>/^\d+$/.test(name)).find(pid=>{try{return readFileSync('/proc/'+pid+'/cmdline','utf8').split('\0').includes('scripts/opportunity-worker.mjs');}catch{return false;}});
 assert(reporting);
 assert(web);assert.equal(new Set([Number(web),Number(reporting),mail.pid,worker.pid]).size,4);
 const keys=pid=>readFileSync('/proc/'+pid+'/environ','utf8').split('\0').filter(Boolean).map(item=>item.split('=',1)[0]);
 assert(!keys(reporting).some(key=>key.startsWith('SMTP_')||key.startsWith('GOOGLE_')||key.startsWith('CLOUDINARY_')||key.startsWith('R2_')||key.startsWith('MEDIA_')||key==='MEMBER_MAIL_QUEUE_KEY'));
 const report=db.prepare('SELECT worker_at FROM seo_opportunity_snapshot WHERE id=1').get();assert(report&&Date.now()-report.worker_at<180000);
 const webKeys=keys(web),workerKeys=keys(worker.pid),mailKeys=keys(mail.pid);
 assert(!webKeys.some(key=>key.startsWith('SMTP_')));assert(!workerKeys.some(key=>key.startsWith('SMTP_')||key==='MEMBER_MAIL_QUEUE_KEY'));
 assert(!mailKeys.some(key=>key.startsWith('GOOGLE_')||key.startsWith('CLOUDINARY_')||key.startsWith('R2_')||key.startsWith('MEDIA_')));
 if(mail.configured)for(const key of ['SMTP_HOST','SMTP_USER','SMTP_PASSWORD','SMTP_FROM','MEMBER_MAIL_QUEUE_KEY'])assert(mailKeys.includes(key));
 console.log('PASS four separate processes, reporting heartbeat and isolated credentials');
}finally{db.close();}
