import {runMailWorker} from '../src/lib/mail-worker.mjs';
const controller=new AbortController();
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>controller.abort());
await runMailWorker({signal:controller.signal});
