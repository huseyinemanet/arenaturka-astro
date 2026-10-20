import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
const db=new DatabaseSync(resolve(process.env.DATA_DIR||'./data','arena.sqlite'),{readOnly:true});
try{
 const mail=db.prepare('SELECT * FROM member_mail_worker_state WHERE id=1').get(),worker=db.prepare('SELECT * FROM background_worker_state WHERE id=1').get();
 assert(mail&&worker&&Date.now()-mail.heartbeat<20000&&Date.now()-worker.heartbeat<20000);
 const web=readdirSync('/proc').filter(name=>/^\d+$/.test(name)).find(pid=>{try{return readFileSync('/proc/'+pid+'/cmdline','utf8').split('\0').some(arg=>arg==='dist/server/entry.mjs');}catch{return false;}});
 assert(web);assert.equal(new Set([Number(web),mail.pid,worker.pid]).size,3);
 const keys=pid=>readFileSync('/proc/'+pid+'/environ','utf8').split('\0').filter(Boolean).map(item=>item.split('=',1)[0]);
 const webKeys=keys(web),workerKeys=keys(worker.pid),mailKeys=keys(mail.pid);
 assert(!webKeys.some(key=>key.startsWith('SMTP_')));assert(!workerKeys.some(key=>key.startsWith('SMTP_')||key==='MEMBER_MAIL_QUEUE_KEY'));
 assert(!mailKeys.some(key=>key.startsWith('GOOGLE_')||key.startsWith('CLOUDINARY_')));
 if(mail.configured)for(const key of ['SMTP_HOST','SMTP_USER','SMTP_PASSWORD','SMTP_FROM','MEMBER_MAIL_QUEUE_KEY'])assert(mailKeys.includes(key));
 console.log('PASS three separate processes and isolated SMTP credentials');
}finally{db.close();}
