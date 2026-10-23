import {randomBytes} from 'node:crypto';
import {safeEqual} from './core.mjs';
import {contactDigest} from './contact-mail.mjs';
import {writeDatabase} from './db-write.mjs';
import {partnershipReady,validateApplication,receiveApplication,acceptQuote} from './partnerships.mjs';
const opts={path:'/is-birligi',httpOnly:true,secure:true,sameSite:'lax',maxAge:3600};
export function partnershipToken(browser,purpose='application',now=Math.floor(Date.now()/1000)){
 const body=now+'.'+randomBytes(16).toString('hex');return body+'.'+contactDigest('partnership-form:'+browser+':'+purpose+':'+body);
}
export function validPartnershipToken(raw,browser,purpose='application',now=Math.floor(Date.now()/1000)){
 if(!partnershipReady()||!/^[a-f0-9]{64}$/.test(browser||'')||!/^\d{1,12}\.[a-f0-9]{32}\.[a-f0-9]{64}$/.test(raw||''))return false;
 const [time,nonce,signature]=raw.split('.'),age=now-Number(time);return age>=3&&age<=3600&&safeEqual(signature,contactDigest('partnership-form:'+browser+':'+purpose+':'+time+'.'+nonce));
}
export function partnershipPageState(cookies,purpose='application'){
 if(!partnershipReady())return {ready:false,token:'',received:false};let browser=cookies.get('arena_partnership')?.value;
 if(!/^[a-f0-9]{64}$/.test(browser||'')){browser=randomBytes(32).toString('hex');cookies.set('arena_partnership',browser,opts);}
 const notice=cookies.get('arena_partnership_notice')?.value||'',now=Math.floor(Date.now()/1000),[time,sig]=notice.split('.');
 const received=/^\d{1,12}\.[a-f0-9]{64}$/.test(notice)&&now-Number(time)>=0&&now-Number(time)<=300&&safeEqual(sig,contactDigest('partnership-notice:'+browser+':'+time));
 if(notice)cookies.delete('arena_partnership_notice',{path:opts.path});
 return {ready:true,token:partnershipToken(browser,purpose),received};
}
export async function readPartnershipForm(request,allowed,limit=65536){
 if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/x-www-form-urlencoded')return {error:'Form biçimi desteklenmiyor.',status:415};
 if(Number(request.headers.get('content-length')||0)>limit)return {error:'Form çok büyük.',status:413};
 const reader=request.body?.getReader();if(!reader)return {error:'Form okunamadı.',status:400};let size=0;const chunks=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();return {error:'Form çok büyük.',status:413};}chunks.push(value);}
 const form=new URLSearchParams(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
 for(const k of form.keys())if(!allowed.includes(k)||form.getAll(k).length!==1)return {error:'Form alanları okunamadı.',status:400};return {form};
 }catch{return {error:'Form okunamadı.',status:400};}finally{reader.releaseLock();}
}
export async function submitPartnership({request,url,cookies},quote){
 if(request.method!=='POST')return {error:'İşlem desteklenmiyor.',status:405};
 if(request.headers.get('origin')!==url.origin||request.headers.get('sec-fetch-site')==='cross-site')return {error:'İstek kaynağı doğrulanamadı.',status:403};
 const allowed=quote?['csrf','quote_id','accept']:['csrf','company_website','service','brand','website','date','flexible','brief','material_url','name','email','budget'];
 const parsed=await readPartnershipForm(request,allowed);if(parsed.error)return parsed;const input=Object.fromEntries(parsed.form),purpose=quote?'quote:'+quote.id:'application',browser=cookies.get('arena_partnership')?.value;
 const checked=quote?{values:{},errors:{}}:validateApplication(input),values=checked.values;
 if(!validPartnershipToken(input.csrf,browser,purpose))return {error:'Formun süresi doldu veya gönderim doğrulanamadı. Sayfayı yenileyip tekrar deneyin.',status:403,values};
 if(input.company_website)return {error:'Gönderim doğrulanamadı.',status:422,values};
 if(Object.keys(checked.errors).length)return {error:'İşaretli alanları kontrol edin.',errors:checked.errors,values,status:422};
 if(quote&&input.accept!=='1')return {error:'Teklif kapsamını ve koşullarını kabul ettiğinizi işaretleyin.',status:422};
 try{
 const result=await writeDatabase(()=>{
  if(request.signal.aborted||!validPartnershipToken(input.csrf,browser,purpose))return {error:'Gönderim doğrulanamadı.',status:403};
  return quote?acceptQuote(quote.token,input.quote_id):receiveApplication(values,input.csrf,(request.headers.get('x-real-ip')||'unknown').slice(0,128));
 },{signal:request.signal});
 if(result.error)return {...result,values};
 if(!quote){const time=String(Math.floor(Date.now()/1000));cookies.set('arena_partnership_notice',time+'.'+contactDigest('partnership-notice:'+browser+':'+time),{...opts,maxAge:300});}
 return {accepted:true,status:303};
 }catch{return {error:'İşlem kaydedilemedi. Lütfen daha sonra tekrar deneyin.',status:503,values};}
}
