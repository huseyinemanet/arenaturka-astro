import {randomBytes,timingSafeEqual} from 'node:crypto';
import {writeDatabase} from './db-write.mjs';
import {contactDigest,contactKeyReady,validateContact,enqueueContact} from './contact-mail.mjs';
import {memberMailConfigured} from './member-mail.mjs';

export const CONTACT_BODY_LIMIT=65536;
const cookieOptions={path:'/iletisim',httpOnly:true,secure:true,sameSite:'lax',maxAge:3600};
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function contactToken(browser,now=Math.floor(Date.now()/1000)){
 const body=now+'.'+randomBytes(16).toString('hex');return body+'.'+contactDigest('form:'+browser+':'+body);
}
export function validContactToken(raw,browser,now=Math.floor(Date.now()/1000)){
 if(!contactKeyReady()||!/^[a-f0-9]{64}$/.test(browser||'')||!/^\d{1,12}\.[a-f0-9]{32}\.[a-f0-9]{64}$/.test(raw||''))return false;
 const [time,nonce,signature]=raw.split('.'),age=now-Number(time);
 return age>=3&&age<=3600&&equal(signature,contactDigest('form:'+browser+':'+time+'.'+nonce));
}
export function contactPageState(cookies){
 const ready=memberMailConfigured();
 if(!contactKeyReady())return {ready:false,token:'',received:false};
 let browser=cookies.get('arena_contact')?.value;
 if(!/^[a-f0-9]{64}$/.test(browser||'')){browser=randomBytes(32).toString('hex');cookies.set('arena_contact',browser,cookieOptions);}
 const notice=cookies.get('arena_contact_notice')?.value||'',now=Math.floor(Date.now()/1000),[time,signature]=notice.split('.');
 const received=/^\d{1,12}\.[a-f0-9]{64}$/.test(notice)&&now-Number(time)>=0&&now-Number(time)<=300&&equal(signature,contactDigest('notice:'+browser+':'+time));
 if(notice)cookies.delete('arena_contact_notice',{path:'/iletisim'});
 return {ready,token:contactToken(browser),received};
}
async function boundedForm(request){
 if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/x-www-form-urlencoded')return {status:415,error:'Form biçimi desteklenmiyor.'};
 if(Number(request.headers.get('content-length')||0)>CONTACT_BODY_LIMIT)return {status:413,error:'Mesaj çok büyük.'};
 const reader=request.body?.getReader();if(!reader)return {status:400,error:'Form okunamadı.'};
 let size=0;const chunks=[];
 try{
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>CONTACT_BODY_LIMIT){await reader.cancel();return {status:413,error:'Mesaj çok büyük.'};}chunks.push(value);}
  const data=Buffer.concat(chunks),body=new TextDecoder('utf-8',{fatal:true}).decode(data),form=new URLSearchParams(body);
  const allowed=['topic','name','email','message','csrf','company_website'];
  for(const name of form.keys())if(!allowed.includes(name)||form.getAll(name).length!==1)return {status:400,error:'Form bilgileri okunamadı.'};
  return {form};
 }catch{return {status:400,error:'Form okunamadı.'};}finally{reader.releaseLock();}
}
export async function submitContact({request,url,cookies}){
 if(request.method!=='POST')return {status:405,error:'Bu işlem desteklenmiyor.'};
 if(request.headers.get('origin')!==url.origin||request.headers.get('sec-fetch-site')==='cross-site')return {status:403,error:'İstek doğrulanamadı. Sayfayı yenileyin.'};
 const parsed=await boundedForm(request);if(!parsed.form)return parsed;
 const form=parsed.form,browser=cookies.get('arena_contact')?.value,raw=form.get('csrf')||'';
 const checked=validateContact(Object.fromEntries(form)),values={topic:checked.values.topic.slice(0,30),name:checked.values.name.slice(0,80),email:checked.values.email.slice(0,254),message:checked.values.message.slice(0,5000)},errors=checked.errors;
 if(!validContactToken(raw,browser))return {status:403,error:'Formun süresi dolmuş veya gönderim doğrulanamadı. Birkaç saniye bekleyip yeniden deneyin.',values};
 if(form.get('company_website'))return {status:422,error:'Gönderim doğrulanamadı. E-posta adresimizden bize ulaşabilirsiniz.'};
 if(Object.keys(errors).length)return {status:422,error:'Lütfen işaretli alanları kontrol edin.',errors,values,token:raw};
 try{
  const result=await writeDatabase(()=>{
   if(request.signal.aborted||!validContactToken(raw,browser))return {status:403,error:'Gönderim doğrulanamadı. Sayfayı yenileyin.'};
   return enqueueContact(values,raw,(request.headers.get('x-real-ip')||'unknown').slice(0,128));
  },{signal:request.signal});
  if(result.error)return {...result,values,token:raw};
  const time=String(Math.floor(Date.now()/1000));
  cookies.set('arena_contact_notice',time+'.'+contactDigest('notice:'+browser+':'+time),{...cookieOptions,maxAge:300});
  return {status:303,accepted:true};
 }catch{return {status:503,error:'Mesajınız kaydedilemedi. Lütfen yeniden deneyin veya e-posta kullanın.',values};}
}
