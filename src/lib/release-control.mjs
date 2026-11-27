import {randomBytes} from 'node:crypto';
import {link, open, readFile, unlink} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join} from 'node:path';

// The web process cannot run a release. It reads the host runner's status file and
// may only leave one strictly shaped request file for it (docs/RELEASE_BUTTON.md).
export const STATUS_FILE='release-status.json',REQUEST_FILE='release-request.json';
const STALE_MS=30*60*1000,COMMIT=/^[0-9a-f]{40}$/;
const text=(value,max)=>typeof value==='string'?value.slice(0,max):'';
const commitOrEmpty=value=>typeof value==='string'&&COMMIT.test(value)?value:'';

export function parseReleaseStatus(raw,now=Date.now()){
 let data;
 try{data=JSON.parse(raw);}catch{return null;}
 if(!data||data.schema!==1||typeof data.checkedAt!=='string')return null;
 const checked=Date.parse(data.checkedAt);
 if(!Number.isFinite(checked))return null;
 const run=data.run&&typeof data.run==='object'?{
  id:text(data.run.id,32),commit:commitOrEmpty(data.run.commit),actor:text(data.run.actor,64),
  startedAt:text(data.run.startedAt,32),finishedAt:text(data.run.finishedAt,32),
  result:['succeeded','failed'].includes(data.run.result)?data.run.result:null,
  stage:text(data.run.stage,60)||null,message:text(data.run.message,400)
 }:null;
 const running=data.state==='running'&&run&&!run.result;
 return {
  state:running?'running':'idle',checkedAt:data.checkedAt,stale:now-checked>STALE_MS||checked-now>60000,
  current:commitOrEmpty(data.current),available:commitOrEmpty(data.available),dirty:Boolean(data.dirty),
  branch:text(data.branch,60),
  pending:(Array.isArray(data.pending)?data.pending:[]).slice(0,20).map(item=>({commit:commitOrEmpty(item?.commit),subject:text(item?.subject,160)})).filter(item=>item.commit),
  run
 };
}

export async function readReleaseStatus(dataDir,now=Date.now()){
 try{
  const handle=await open(join(dataDir,STATUS_FILE),constants.O_RDONLY|constants.O_NOFOLLOW);
  try{return parseReleaseStatus(await handle.readFile('utf8'),now);}finally{await handle.close();}
 }catch{return null;}
}

// A release can be requested only for the exact commit the admin saw, and only when the
// host runner reports a fresh, clean, idle checkout that is behind origin/main.
export function releaseBlock(status,commit){
 if(!status)return 'Sunucu durumu okunamıyor. Birkaç dakika sonra tekrar deneyin.';
 if(status.stale)return 'Sunucu durumu eski. Yenileme bekleniyor.';
 if(status.state==='running')return 'Bir güncelleme zaten çalışıyor.';
 if(status.dirty||status.branch!=='main')return 'Sunucudaki kaynak temiz değil; önce Git üzerinden düzeltilmeli.';
 if(!status.available||status.available===status.current)return 'Yayınlanacak yeni sürüm yok.';
 if(commit!==status.available)return 'Yeni bir sürüm geldi; sayfayı yenileyip tekrar kontrol edin.';
 return null;
}

export async function createReleaseRequest(dataDir,{commit,actor,status,now=Date.now()}){
 const reason=releaseBlock(status,commit);
 if(reason)return {ok:false,status:409,error:reason};
 if(!COMMIT.test(commit)||!/^[A-Za-z0-9:_.@-]{1,64}$/.test(actor))return {ok:false,status:400,error:'Geçersiz istek.'};
 const body=JSON.stringify({id:randomBytes(16).toString('hex'),commit,actor,requested_at:new Date(now).toISOString().replace(/\.\d{3}Z$/,'Z')});
 const temporary=join(dataDir,'.'+REQUEST_FILE+'.'+randomBytes(6).toString('hex')+'.tmp');
 const handle=await open(temporary,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
 try{
  await handle.writeFile(body);await handle.sync();await handle.close();
  // link() fails if a request is already waiting, so two admins cannot queue two releases.
  await link(temporary,join(dataDir,REQUEST_FILE));
  return {ok:true,status:202};
 }catch(error){
  if(error?.code==='EEXIST')return {ok:false,status:409,error:'Bir güncelleme isteği zaten bekliyor.'};
  throw error;
 }finally{await handle.close().catch(()=>{});await unlink(temporary).catch(()=>{});}
}
