// Server-only. Credentials never leave the server; no durable reporting writes.
export const SEARCH_PERIODS=[7,28,90];
export class SearchConsoleError extends Error {constructor(code,status=503){super(code);this.code=code;this.status=status;}}
export function searchDates(days,now=new Date()){
 if(!SEARCH_PERIODS.includes(days))throw new SearchConsoleError('period',400);
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const date=new Date(today+'T12:00:00Z');date.setUTCDate(date.getUTCDate()-3);
 const shift=n=>new Date(date.getTime()+n*86400000).toISOString().slice(0,10);
 return {current:{startDate:shift(1-days),endDate:shift(0)},previous:{startDate:shift(1-2*days),endDate:shift(-days)}};
}
export const searchRows=data=>(data.rows||[]).map(r=>({keys:(r.keys||[]).map(String),clicks:Number(r.clicks)||0,impressions:Number(r.impressions)||0,ctr:Number(r.ctr)||0,position:Number(r.position)||0}));
export function createSearchConsoleService({client,now=Date.now}){
 const cache=new Map(),pending=new Map();let active=0,calls=0,window=0;
 async function cached(key,loader){
  const hit=cache.get(key);if(hit&&hit.until>now()){if(hit.error)throw hit.error;return hit.value;}
  if(pending.has(key))return pending.get(key);
  if(pending.size>=4)throw new SearchConsoleError('busy',429);
  const task=(async()=>{try{const value=await loader();cache.set(key,{value,until:now()+900000});return value;}catch(e){const error=e instanceof SearchConsoleError?e:new SearchConsoleError('unavailable');cache.set(key,{error,until:now()+60000});throw error;}finally{pending.delete(key);while(cache.size>128)cache.delete(cache.keys().next().value);}})();pending.set(key,task);return task;
 }
 async function query(body){
  if(now()-window>=60000){window=now();calls=0;}
  if(active>=2||calls>=60)throw new SearchConsoleError('busy',429);
  active++;calls++;
  let timer;
  const upstream=Promise.resolve().then(()=>client.request({url:'https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Aarenaturka.com/searchAnalytics/query',method:'POST',data:{...body,type:'web',dataState:'final'},timeout:8000,retry:false}));
  upstream.then(()=>active--,()=>active--);
  try{const r=await Promise.race([upstream,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new SearchConsoleError('unavailable')),12000);})]);return searchRows(r.data);}
  catch(e){const status=e.response?.status;throw new SearchConsoleError(status===429?'quota':[401,403].includes(status)?'access':'unavailable',status===429?429:503);}
  finally{clearTimeout(timer);}
 }
 return {
  opportunityReport(){const ranges=searchDates(28,new Date(now()));return cached('opportunities:'+JSON.stringify(ranges),async()=>{
   const result={...ranges,updatedAt:new Date(now()).toISOString(),limit:5000};
   for(const period of ['current','previous'])for(const dimension of ['page','query'])result[period+'_'+dimension]=await query({...ranges[period],dimensions:[dimension],rowLimit:5000});
   return result;
  });},
  article(url){if(!url.startsWith('https://arenaturka.com/'))throw new SearchConsoleError('pages',400);const ranges=searchDates(28,new Date(now()));return cached('article:'+JSON.stringify([ranges,url]),async()=>{
   const filter={dimensionFilterGroups:[{filters:[{dimension:'page',operator:'equals',expression:url}]}]};
   const current=(await query({...ranges.current,...filter,rowLimit:1}))[0]||null;
   const previous=(await query({...ranges.previous,...filter,rowLimit:1}))[0]||null;
   const queries=await query({...ranges.current,...filter,dimensions:['query'],rowLimit:100});
   return {...ranges,total:current,previousTotal:previous,queries:queries.sort((a,b)=>b.impressions-a.impressions).slice(0,5),queryLimit:100};
  });},
  report(days){const ranges=searchDates(days,new Date(now()));return cached('report:'+JSON.stringify(ranges),async()=>{
   const result={days,...ranges,updatedAt:new Date(now()).toISOString()};
   result.total=(await query({...ranges.current,rowLimit:1}))[0]||null;
   result.previousTotal=(await query({...ranges.previous,rowLimit:1}))[0]||null;
   for(const dimension of ['date','page','query','device','country'])result[dimension]=await query({...ranges.current,dimensions:[dimension],rowLimit:dimension==='date'?90:50});
   return result;
  });},
  pages(paths){const ranges=searchDates(28,new Date(now()));const urls=[...new Set(paths)].sort();if(urls.length>100||urls.some(p=>!p.startsWith('https://arenaturka.com/')))throw new SearchConsoleError('pages',400);
   if(!urls.length)return Promise.resolve({rows:[],...ranges.current});
   return cached('pages:'+JSON.stringify([ranges.current,urls]),async()=>{
    const groups=[];let group=[];let length=0;
    for(const url of urls){const escaped=url.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');if(escaped.length>3500)throw new SearchConsoleError('pages',400);if(length+escaped.length>3500){groups.push(group);group=[];length=0;}group.push(escaped);length+=escaped.length+1;}if(group.length)groups.push(group);
    const rows=[];for(const group of groups)rows.push(...await query({...ranges.current,dimensions:['page'],rowLimit:250,dimensionFilterGroups:[{filters:[{dimension:'page',operator:'includingRegex',expression:'^('+group.join('|')+')$'}]}]}));return {rows,...ranges.current};
   });
  }
 };
}
let singleton;
export async function searchConsoleService(){
 if(singleton)return singleton;
 let c;try{c=JSON.parse(process.env.GA4_SERVICE_ACCOUNT_JSON||'');if(c.type!=='service_account'||!c.client_email?.endsWith('.gserviceaccount.com')||!c.private_key?.includes('BEGIN PRIVATE KEY'))throw 0;}catch{throw new SearchConsoleError('setup');}
 singleton=import('google-auth-library').then(({JWT})=>createSearchConsoleService({client:new JWT({email:c.client_email,key:c.private_key,scopes:['https://www.googleapis.com/auth/webmasters.readonly']})})).catch(()=>{singleton=undefined;throw new SearchConsoleError('unavailable');});return singleton;
}
