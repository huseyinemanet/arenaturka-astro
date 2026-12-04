import {AdminAuthorizationError,adminUnauthorized} from './admin-authorization.mjs';
import {randomUUID} from 'node:crypto';
import {db,all,one,run} from './db.mjs';
import {createDatabaseAdmission,databaseFailure} from './database-admission.mjs';
const errorWrites=createDatabaseAdmission({capacity:128,timeoutMs:1000,maxAttempts:12}),pending=new Set();
let ignoredNotFound=0,ignoredRateLimited=0,lastFailure=null;
export const errorLogStatus=()=>({...errorWrites.status(),ignoredNotFound,ignoredRateLimited,lastFailure:lastFailure?{...lastFailure}:null});
function recordWriteFailure(error){
 const reason=error?.code==='DATABASE_BUSY'?'capacity':error?.code==='DATABASE_TIMEOUT'?'timeout':error?.code==='DATABASE_ABORTED'?'cancelled':'write';
 // Numeric SQLite primary codes only: never retain SQL, messages or payloads.
 const numeric=Number(error?.errcode);
 const sqliteCode=Number.isInteger(numeric)&&numeric>0?numeric&255:null;
 lastFailure={at:Math.floor(Date.now()/1000),reason,sqliteCode};
}
export const flushErrorLogs=async()=>{await Promise.all([...pending]);};

// Never persist query values, request bodies, cookies, or session tokens.
export function safeErrorText(value,limit=2000){
 return String(value||'').replace(/https?:\/\/[^\s<>"']+/g,value=>safeRequestUrl(value))
  .replace(/\b(password|passwd|token|secret|authorization|cookie|csrf|code|api[_-]?key)\b\s*[:=]\s*[^\s,;]+/gi,'$1=[gizlendi]').slice(0,limit);
}
export function safeRequestUrl(value){
 try{const url=new URL(value);return url.pathname.replace(/^(\/is-birligi\/(?:teklif|odeme)\/)[^/]+/,'$1[gizlendi]').slice(0,500)+(url.search?'?[gizlendi]':'');}catch{return '[adres okunamadı]';}
}
/** @param {{request:Request,admin?:{username:string}|null,member?:{display_name?:string,id?:number}|null,status?:number,message:string,stack?:string,ip?:string,requestId?:string}} entry */
export function recordError({request,admin,member,status=500,message,stack='',ip='',requestId=randomUUID()}){
 const now=Math.floor(Date.now()/1000);
 const actor=admin?'Yönetici: '+admin.username:member?'Üye: '+(member.display_name||member.id):'Ziyaretçi';
 // Capture redacted primitives only; do not retain Request, locals or secrets.
 const values=[now,status,request.method.slice(0,10),safeRequestUrl(request.url),actor.slice(0,150),ip.slice(0,64),safeErrorText(message),safeErrorText(stack,6000),requestId];
 const saved=errorWrites.run(()=>{
  db.exec('BEGIN IMMEDIATE');
  try{
   run('INSERT INTO error_logs(created_at,status,method,url,actor,ip,message,stack,request_id) VALUES(?,?,?,?,?,?,?,?,?)',...values);
   run('DELETE FROM error_logs WHERE created_at<? OR id NOT IN (SELECT id FROM error_logs ORDER BY id DESC LIMIT 5000)',now-30*86400);
   db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
 },{signal:null,authorize:null}).catch(recordWriteFailure);
 pending.add(saved);void saved.finally(()=>pending.delete(saved));
 return requestId;
}
export const errorStatusMessage=status=>({400:'Geçersiz istek.',401:'Kimlik doğrulaması başarısız.',403:'Bu işlem için erişim veya oturum doğrulaması başarısız.',404:'İstenen sayfa veya kayıt bulunamadı.',409:'İşlem mevcut bir kayıtla çakışıyor.',413:'İstek izin verilen boyutu aşıyor.',429:'Çok fazla istek gönderildi.'}[status]||(status>=500?'Sunucu isteği tamamlayamadı.':'İstek tamamlanamadı.'));
/** @returns {{rows:import('./db-types').ErrorLogRow[],total:number,page:number,pages:number}} */
export function listErrors({q='',status=0,page=1,limit=20}={}){
 const term=String(q).trim().slice(0,150),code=[400,401,403,404,409,413,429,500,502,503].includes(Number(status))?Number(status):0;
 const where=' WHERE status<>404 AND (?=0 OR status=?) AND (?=\'\' OR message LIKE ? OR url LIKE ? OR actor LIKE ? OR ip LIKE ? OR request_id LIKE ?)';
 const args=[code,code,term,...Array(5).fill('%'+term+'%')];
 const total=one('SELECT COUNT(*) n FROM error_logs'+where,...args).n,pages=Math.max(1,Math.ceil(total/limit));
 page=Math.min(pages,Math.max(1,Math.floor(Number(page)||1)));
 return {rows:all('SELECT * FROM error_logs'+where+' ORDER BY id DESC LIMIT ? OFFSET ?',...args,limit,(page-1)*limit),total,page,pages};
}
export function deleteErrors(ids,allThrough=0){
 if(Number.isSafeInteger(allThrough)&&allThrough>0)return run('DELETE FROM error_logs WHERE status<>404 AND id<=?',allThrough).changes;
 const selected=[...new Set(ids.map(Number).filter(id=>Number.isSafeInteger(id)&&id>0))].slice(0,100);
 if(!selected.length)return 0;
 return run('DELETE FROM error_logs WHERE status<>404 AND id IN ('+selected.map(()=>'?').join(',')+')',...selected).changes;
}

export async function withErrorLogging(context,operation){
 const requestId=randomUUID();
 let response;
 try{response=await operation();}catch(error){
  if(error instanceof AdminAuthorizationError)return adminUnauthorized();
  const failure=databaseFailure(error);
  if(failure)return new Response(failure.error,{status:failure.status,headers:{'Cache-Control':'private, no-store','Retry-After':'1','X-Request-ID':requestId,'X-Robots-Tag':'noindex, nofollow'}});
  recordError({request:context.request,admin:context.locals.admin,member:context.locals.member,status:500,message:error instanceof Error?error.message:'Beklenmeyen sunucu hatası',stack:error instanceof Error?error.stack:'',ip:context.request.headers.get('x-real-ip')||'',requestId});
  response=new Response('Beklenmeyen bir hata oluştu. Kayıt kimliği: '+requestId,{status:500,headers:{'Content-Type':'text/plain; charset=utf-8'}});
  response.headers.set('Cache-Control','private, no-store');
  response.headers.set('X-Robots-Tag','noindex, nofollow');
  response.headers.set('X-Content-Type-Options','nosniff');
  response.headers.set('X-Request-ID',requestId);
  return response;
 }
 // Expected missing pages already appear in proxy access logs. Do not let
 // crawlers consume the diagnostic queue reserved for actionable failures.
 // Rate-limit rejections (bot probing) are counted only in RAM for the same
 // reason; proxy access logs keep the per-request evidence.
 if(response.status===404)ignoredNotFound++;
 else if(response.status===429)ignoredRateLimited++;
 else if(response.status>=400)recordError({request:context.request,admin:context.locals.admin,member:context.locals.member,status:response.status,message:errorStatusMessage(response.status),ip:context.request.headers.get('x-real-ip')||'',requestId});
 response.headers.set('X-Request-ID',requestId);
 return response;
}
