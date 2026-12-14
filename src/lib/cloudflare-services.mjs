const TURNSTILE_VERIFY_URL='https://challenges.cloudflare.com/turnstile/v0/siteverify';
export const cloudflareTurnstileConfigured=(env=process.env)=>Boolean(env.CF_TURNSTILE_SITE_KEY&&env.CF_TURNSTILE_SECRET_KEY);
export const cloudflareTurnstileSiteKey=(env=process.env)=>cloudflareTurnstileConfigured(env)?env.CF_TURNSTILE_SITE_KEY:'';

/** @param {unknown} token @param {{secret?:string,remoteIp?:string,signal?:AbortSignal}} [options] */
export async function verifyTurnstile(token,{secret=process.env.CF_TURNSTILE_SECRET_KEY,remoteIp='',signal}={}){
 if(!secret||typeof token!=='string'||token.length<1||token.length>2048)return false;
 const body=new URLSearchParams({secret,response:token});if(remoteIp)body.set('remoteip',remoteIp);
 try{
  const response=await fetch(TURNSTILE_VERIFY_URL,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body,signal:signal||AbortSignal.timeout(5000)});
  if(!response.ok)return false;
  const result=await response.json();
  return result.success===true&&result.hostname==='arenaturka.com'&&result.action==='comment';
 }catch{return false;}
}
