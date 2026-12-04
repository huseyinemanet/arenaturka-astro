import {writeFileSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {DATA_DIR} from '../src/lib/db.mjs';
import {iyzicoReady} from '../src/lib/iyzico-client.mjs';
import {duePayments,reconcilePayment} from '../src/lib/iyzico-payments.mjs';
let stopping=false;for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{stopping=true;});
const heartbeat=()=>{const path=join(DATA_DIR,'.iyzico-worker-health.json');writeFileSync(path+'.tmp',JSON.stringify({pid:process.pid,heartbeat:Date.now(),configured:iyzicoReady()}),{mode:0o600});renameSync(path+'.tmp',path);};
const timer=setInterval(heartbeat,5000);heartbeat();
try{while(!stopping){if(iyzicoReady())for(const a of duePayments()){if(stopping)break;try{await reconcilePayment(a.id);}catch{/* Retry without logging payment data. */}}await pause(1000);}}finally{clearInterval(timer);}
