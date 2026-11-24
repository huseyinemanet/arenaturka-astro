import {performance} from 'node:perf_hooks';
import {promisify} from 'node:util';
import {gzip,gunzip} from 'node:zlib';
const gzipAsync=promisify(gzip),gunzipAsync=promisify(gunzip);
import {htmlRequestPolicy,htmlResponsePolicy} from './html-cache-safety.mjs';
export function htmlCacheConfig(env=process.env){
 const number=(key,fallback,max)=>{if(env[key]===undefined)return fallback;const value=Number(env[key]);if(!Number.isSafeInteger(value)||value<1||value>max)throw new Error('Invalid HTML cache limit: '+key);return value;};
 return {enabled:env.ARENA_HTML_CACHE==='1',ttlMs:1000*number('ARENA_HTML_CACHE_TTL_SECONDS',120,3600),maxBytes:number('ARENA_HTML_CACHE_BYTES',8*1024*1024,32*1024*1024),maxEntries:number('ARENA_HTML_CACHE_ENTRIES',100,1000),maxEntryBytes:number('ARENA_HTML_CACHE_ENTRY_BYTES',512*1024,1024*1024),maxFlights:number('ARENA_HTML_CACHE_FLIGHTS',8,32),maxWaiters:number('ARENA_HTML_CACHE_WAITERS',128,512),waitMs:number('ARENA_HTML_CACHE_WAIT_MS',1500,10000),
  // Self-protection: this many read errors inside the window pause the cache for the cooldown.
  maxReadErrors:3,errorWindowMs:60000,cooldownMs:300000};
}
// No key/URL/identity is exposed by snapshot. Payloads and queues are bounded.
// `active` is the live administrator switch; it is consulted on every request so turning the cache off needs no release.
export function createHtmlCache({config,invalidation,eligible,resolve,active=()=>true,now=Date.now}){
 const entries=new Map(),flights=new Map();let bytes=0,bodyBytes=0,rawBytes=0,waiters=0,lastGeneration='';
 const errors=[];let trippedUntil=0;
 const counts={tripped:0,HIT:0,MISS:0,BYPASS:0,EXPIRED:0,EVICTED:0,generationMismatch:0,waitCount:0,waitMs:0,waitMaxMs:0,waitTimeout:0,saturated:0,oversized:0,readError:0};
 const remove=(key,reason)=>{const entry=entries.get(key);if(!entry)return;bytes-=entry.bytes;bodyBytes-=entry.body.length;rawBytes-=entry.rawLength;entries.delete(key);if(reason)counts[reason]++;};
 const clear=()=>{for(const key of entries.keys())remove(key);};
 const noteError=()=>{counts.readError++;const t=now();errors.push(t);while(errors.length&&t-errors[0]>config.errorWindowMs)errors.shift();if(errors.length>=config.maxReadErrors){trippedUntil=t+config.cooldownMs;errors.length=0;counts.tripped++;}clear();};
 const switchedOn=()=>{try{return Boolean(active());}catch{return false;}};
 const fresh=token=>{try{if(invalidation.current(token))return true;counts.generationMismatch++;clear();return false;}catch{noteError();return false;}};
 // Entries may be stored gzip-compressed; inflate off the event loop for a HIT.
 const response=async entry=>new Response(entry.gz?await gunzipAsync(entry.body):entry.body,{status:200,headers:JSON.parse(entry.headers.toString('utf8'))});
 const get=(key,token)=>{const entry=entries.get(key);if(!entry)return null;if(now()>=entry.expires){remove(key,'EXPIRED');return null;}if(!fresh(token))return null;entries.delete(key);entries.set(key,entry);return entry;};
 const bypass=render=>{counts.BYPASS++;return render(false);};
 async function wait(flight,signal){
  if(waiters>=config.maxWaiters){counts.saturated++;return false;}
  waiters++;counts.waitCount++;const started=performance.now();let timer,abort;
  let complete;
  try{return await new Promise(resolve=>{complete=resolve;flight.listeners.add(complete);timer=setTimeout(()=>{counts.waitTimeout++;resolve(false);},config.waitMs);abort=()=>resolve(false);if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});});}
  finally{flight.listeners.delete(complete);clearTimeout(timer);signal?.removeEventListener('abort',abort);waiters--;const ms=performance.now()-started;counts.waitMs+=ms;counts.waitMaxMs=Math.max(counts.waitMaxMs,ms);}
 }
 return {
  clear,
  snapshot:()=>({...counts,paused:now()<trippedUntil,entries:entries.size,storedBytes:bytes,storedBodyBytes:bodyBytes,storedRawBytes:rawBytes,flights:flights.size,waiters,limits:{...config}}),
  async serve(request,render,{verified=()=>false,setCookie=()=>false,resolved=()=>{}}={}){
   if(!config.enabled)return bypass(render);
   // Switched off by the administrator, or paused after repeated read errors: serve nothing from memory and drop what is stored.
   if(!switchedOn()||now()<trippedUntil){if(entries.size)clear();return bypass(render);}
   if(request.method!=='GET'||!htmlRequestPolicy(request).candidate||!eligible(request))return bypass(render);
   // This fence precedes route resolution and all content reads.
   let token;try{token=invalidation.begin(request);}catch{noteError();return bypass(render);}if(!token)return bypass(render);
   const generation=token.epoch+':'+token.generation;
   if(lastGeneration&&lastGeneration!==generation){counts.generationMismatch++;clear();}lastGeneration=generation;
   const route=resolve(request);if(!route||!fresh(token))return bypass(render);resolved(route);
   const key=generation+':'+request.url,hit=get(key,token);if(hit){counts.HIT++;return await response(hit);}
   if(flights.has(key)){
    const completed=await wait(flights.get(key),request.signal);
    if(completed){const shared=get(key,token);if(shared){counts.HIT++;return await response(shared);}}
    return bypass(render); // Never share a private, failed, oversized or stale leader response.
   }
   if(flights.size>=config.maxFlights){counts.saturated++;return bypass(render);}
   counts.MISS++;const flight={listeners:new Set()};flights.set(key,flight);
   const start=now();let stored=false;
   try{
    if(!fresh(token))return bypass(render);
    const result=await render(true);
    const options={publicRouteVerified:verified(),setCookie:setCookie()};
    if(request.signal.aborted||!htmlResponsePolicy(request,result,options).eligible||!fresh(token)||now()-start>=config.waitMs)return result;
    const reader=result.body?.getReader();if(!reader)return result;
    const chunks=[];let length=0;
    for(;;){const chunk=await reader.read();if(chunk.done)break;chunks.push(chunk.value);length+=chunk.value.byteLength;
     if(length>config.maxEntryBytes){counts.oversized++;
      // Preserve the complete response without cloning/teeing an unbounded body.
      const stream=new ReadableStream({start(controller){for(const part of chunks)controller.enqueue(part);},async pull(controller){try{const part=await reader.read();if(part.done)controller.close();else controller.enqueue(part.value);}catch(error){controller.error(error);}},cancel:reason=>reader.cancel(reason)});
      return new Response(stream,{status:result.status,headers:result.headers});
     }
    }
    const raw=Buffer.concat(chunks,length),packed=await gzipAsync(raw,{level:6}),gz=packed.length<raw.length,body=gz?packed:raw,headers=Buffer.from(JSON.stringify([...result.headers].filter(([name])=>!['x-request-id','server-timing','date','content-length','connection','transfer-encoding'].includes(name))));
    const size=body.length+headers.length+key.length*2;
    const expires=Math.min(start+config.ttlMs,route.expires??Infinity);
    if(size<=config.maxBytes&&now()<expires&&now()-start<config.waitMs&&!request.signal.aborted&&verified()&&!setCookie()&&fresh(token)){
     for(const [old,item]of entries)if(now()>=item.expires)remove(old,'EXPIRED');
     while(entries.size>=config.maxEntries||bytes+size>config.maxBytes)remove(entries.keys().next().value,'EVICTED');
     entries.set(key,{body,gz,rawLength:raw.length,headers,bytes:size,expires});bytes+=size;bodyBytes+=body.length;rawBytes+=raw.length;stored=true;
    }
    return new Response(raw,{status:result.status,headers:result.headers});
   }finally{flights.delete(key);for(const complete of flight.listeners)complete(stored);flight.listeners.clear();}
  },
 };
}
