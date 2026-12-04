import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
export const INITIALIZE='/payment/iyzipos/checkoutform/initialize/auth/ecom';
export const RETRIEVE='/payment/iyzipos/checkoutform/auth/ecom/detail';
export function iyzicoConfig(){
 const environment=process.env.IYZICO_ENVIRONMENT||'live';
 return {environment,apiKey:process.env.IYZICO_API_KEY||'',secretKey:process.env.IYZICO_SECRET_KEY||'',base:environment==='sandbox'?'https://sandbox-api.iyzipay.com':'https://api.iyzipay.com'};
}
export const iyzicoReady=()=>{const c=iyzicoConfig();return ['live','sandbox'].includes(c.environment)&&(process.env.SITE_ENV!=='production'||c.environment==='live')&&!!c.apiKey&&!!c.secretKey;};
export function authorization(path,body,config,nonce=randomBytes(24).toString('hex')){
 const signature=createHmac('sha256',config.secretKey).update(nonce+path+JSON.stringify(body)).digest('hex');
 return 'IYZWSv2 '+Buffer.from(`apiKey:${config.apiKey}&randomKey:${nonce}&signature:${signature}`).toString('base64');
}
export function verifySignature(result,keys,secret){
 if(!/^[a-f0-9]{64}$/.test(result.signature||''))return false;
 const values=keys.map(k=>['price','paidPrice'].includes(k)?String(Number(result[k])):String(result[k]??''));
 if(keys.some(k=>result[k]===undefined||result[k]===null))return false;
 const expected=createHmac('sha256',secret).update(values.join(':')).digest();
 return timingSafeEqual(expected,Buffer.from(result.signature,'hex'));
}
export function paymentPageURL(value,environment){
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.hostname===(environment==='sandbox'?'sandbox-cpp.iyzipay.com':'cpp.iyzipay.com')?u.href:'';}catch{return '';}
}
let inflight=0;
export async function iyzicoRequest(path,body,{config=iyzicoConfig(),transport=fetch}={}){
 if(!config.apiKey||!config.secretKey||inflight>=4)throw new Error('iyzico_unavailable');
 inflight++;
 try{
 const response=await transport(config.base+path,{method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),headers:{'Content-Type':'application/json',Authorization:authorization(path,body,config)},body:JSON.stringify(body)});
 if(!response.ok)throw new Error('iyzico_http');
 const reader=response.body.getReader();let size=0;const chunks=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>524288){await reader.cancel();throw new Error('iyzico_size');}chunks.push(value);}}finally{reader.releaseLock();}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
 }catch{throw new Error('iyzico_unavailable');}finally{inflight--;}
}
