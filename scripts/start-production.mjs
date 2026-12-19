import {readFileSync,existsSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {spawn,spawnSync} from 'node:child_process';
import {localWorkers, workers} from './runtime-roles.mjs';
const local = localWorkers(process.env.ARENA_LAYOUT);
const migration=spawnSync(process.execPath,['scripts/migrate.mjs'],{stdio:'inherit',env:process.env});
if(migration.error||migration.status!==0)process.exit(migration.status||1);
process.env.ARENA_SCHEMA_PREPARED='1';
// Keep web and worker lifetimes together so the existing image rollback remains
// atomic. Separate Node processes have separate event loops and memory heaps.
const workerEnv=Object.fromEntries(['ARENA_SCHEMA_PREPARED','PATH','DATA_DIR','SITE_ENV','PUBLIC_SITE_URL','SERVER_BACKUPS','NODE_ENV','ASTRO_TELEMETRY_DISABLED','INDEXNOW_ENABLED','INDEXNOW_KEY'].filter(key=>process.env[key]!==undefined).map(key=>[key,process.env[key]]));
const smtpKeys=['SMTP_HOST','SMTP_PORT','SMTP_USER','SMTP_PASSWORD','SMTP_FROM'];
const mailEnv=Object.fromEntries([...Object.keys(workerEnv),...smtpKeys,'MEMBER_MAIL_QUEUE_KEY'].filter(key=>process.env[key]!==undefined).map(key=>[key,process.env[key]]));
const transport = local.includes('mail')
  ? ['SMTP_HOST','SMTP_USER','SMTP_PASSWORD','SMTP_FROM'].every(key=>!!mailEnv[key])
  : process.env.MEMBER_MAIL_AVAILABLE === '1';
const configured=transport&&/^[a-f0-9]{64}$/.test(mailEnv.MEMBER_MAIL_QUEUE_KEY||'');
const webEnv={...Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('SMTP_')&&!key.startsWith('IGDB_')&&!key.startsWith('OPENAI_'))),CF_TURNSTILE_SITE_KEY:process.env.CF_TURNSTILE_SITE_KEY||'',CF_TURNSTILE_SECRET_KEY:process.env.CF_TURNSTILE_SECRET_KEY||'',ARENA_IGDB_AVAILABLE:(process.env.ARENA_IGDB_AVAILABLE==='1'||(process.env.IGDB_CLIENT_ID&&process.env.IGDB_CLIENT_SECRET))?'1':'0',MEMBER_MAIL_AVAILABLE:configured?'1':'0',ARENA_PASSWORD_MANAGED:'1',ARENA_GAME_READS:'1'};
const reportingEnv={...workerEnv,...Object.fromEntries(["GA4_SERVICE_ACCOUNT_JSON"].filter(key=>process.env[key]!==undefined).map(key=>[key,process.env[key]]))};
const openAIKey=!local.includes("background")?"":process.env.OPENAI_API_KEY||(existsSync('/run/secrets/openai_api_key')?parseEnv(readFileSync('/run/secrets/openai_api_key','utf8')).OPENAI_API_KEY:'');
const gameWorkerEnv={...workerEnv,...(openAIKey?{OPENAI_API_KEY:openAIKey}:{}),...Object.fromEntries(['IGDB_CLIENT_ID','IGDB_CLIENT_SECRET'].filter(key=>process.env[key]!==undefined).map(key=>[key,process.env[key]]))};
const paymentEnv={...workerEnv,...Object.fromEntries(['IYZICO_API_KEY','IYZICO_SECRET_KEY','IYZICO_ENVIRONMENT','MEMBER_MAIL_QUEUE_KEY'].filter(k=>process.env[k]!==undefined).map(k=>[k,process.env[k]]))};
const environments = {payment:paymentEnv, background:gameWorkerEnv, mail:mailEnv, seo:reportingEnv};
const children = local.map(role => {
  const flags = role === 'background' ? ['--max-old-space-size=384'] : [];
  return spawn(process.execPath, [...flags, workers[role]], {stdio:'inherit', env:environments[role]});
});
children.push(spawn(process.execPath, ['dist/server/entry.mjs'], {stdio:'inherit', env:webEnv}));
let stopping=false,exitCode=0,timer;
function stop(code=0){if(stopping)return;stopping=true;exitCode=code;for(const child of children)child.kill('SIGTERM');timer=setTimeout(()=>{for(const child of children)child.kill('SIGKILL');},8000);timer.unref();}
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>stop());
for(const child of children){child.on('error',()=>stop(1));child.on('exit',(code)=>{if(!stopping)stop(code||1);if(children.every(item=>item.exitCode!==null||item.signalCode!==null)){clearTimeout(timer);process.exit(exitCode);}});}
