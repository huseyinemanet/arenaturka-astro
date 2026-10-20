import {spawn,spawnSync} from 'node:child_process';
const migration=spawnSync(process.execPath,['scripts/migrate.mjs'],{stdio:'inherit',env:process.env});
if(migration.error||migration.status!==0)process.exit(migration.status||1);
process.env.ARENA_SCHEMA_PREPARED='1';
// Keep web and worker lifetimes together so the existing image rollback remains
// atomic. Separate Node processes have separate event loops and memory heaps.
const workerEnv=Object.fromEntries(['ARENA_SCHEMA_PREPARED','PATH','DATA_DIR','SITE_ENV','PUBLIC_SITE_URL','SERVER_BACKUPS','NODE_ENV','ASTRO_TELEMETRY_DISABLED'].filter(key=>process.env[key]!==undefined).map(key=>[key,process.env[key]]));
const children=[spawn(process.execPath,['scripts/background-worker.mjs'],{stdio:'inherit',env:workerEnv}),spawn(process.execPath,['dist/server/entry.mjs'],{stdio:'inherit',env:process.env})];
let stopping=false,exitCode=0,timer;
function stop(code=0){if(stopping)return;stopping=true;exitCode=code;for(const child of children)child.kill('SIGTERM');timer=setTimeout(()=>{for(const child of children)child.kill('SIGKILL');},8000);timer.unref();}
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>stop());
for(const child of children){child.on('error',()=>stop(1));child.on('exit',(code)=>{if(!stopping)stop(code||1);if(children.every(item=>item.exitCode!==null||item.signalCode!==null)){clearTimeout(timer);process.exit(exitCode);}});}
