import test from 'node:test';
import assert from 'node:assert/strict';
import {createHtmlCache,htmlCacheConfig} from '../src/lib/html-cache.mjs';
const request=(path='/article',options={})=>new Request('https://arenaturka.com'+path,options);
const html=(body='Public HTML',headers={})=>new Response(body,{headers:{'Content-Type':'text/html',...headers}});
function fixture(overrides={}){let generation=1,time=1000;const token=()=>({epoch:'a'.repeat(32),generation});const invalidation={begin:()=>token(),current:t=>t.generation===generation};const config={...htmlCacheConfig({ARENA_HTML_CACHE:'1'}),...overrides};const cache=createHtmlCache({config,invalidation,eligible:()=>true,resolve:()=>({expires:time+50000}),now:()=>time});return {cache,change:()=>generation++,advance:ms=>time+=ms,options:{verified:()=>true},invalidation};}
test('flag defaults off, bounded configuration rejects invalid values',()=>{
 assert.equal(htmlCacheConfig({}).enabled,false);assert.equal(htmlCacheConfig({}).ttlMs,120000);assert.equal(htmlCacheConfig({}).maxBytes,8388608);assert.equal(htmlCacheConfig({}).maxEntries,100);
 for(const value of ['0','-1','NaN','999999999'])assert.throws(()=>htmlCacheConfig({ARENA_HTML_CACHE_ENTRIES:value}));
});
test('warm hits, exact expiry, LRU and byte/entry budgets have aggregate counters',async()=>{
 const f=fixture({ttlMs:100,maxEntries:2,maxBytes:1000});let renders=0;const render=async()=>{renders++;return html();};
 await f.cache.serve(request(),render,f.options);assert.equal(await (await f.cache.serve(request(),render,f.options)).text(),'Public HTML');assert.equal(renders,1);
 f.advance(100);await f.cache.serve(request(),render,f.options);assert.equal(renders,2);assert.equal(f.cache.snapshot().EXPIRED,1);
 await f.cache.serve(request('/two'),render,f.options);await f.cache.serve(request('/three'),render,f.options);assert.equal(f.cache.snapshot().entries,2);assert.equal(f.cache.snapshot().EVICTED,1);assert(f.cache.snapshot().storedBytes<=1000);
 assert(!JSON.stringify(f.cache.snapshot()).includes('/article'));
});
test('personal requests and private/error/redirect/non-HTML responses are never shared or stored',async()=>{
 for(const init of [{headers:{Cookie:''}},{headers:{Cookie:'arena_member=invalid'}},{headers:{Authorization:''}},{method:'HEAD'},{method:'POST'}]){const f=fixture();await f.cache.serve(request('/article',init),async allowed=>{assert(!allowed);return html();},f.options);assert.equal(f.cache.snapshot().entries,0);}
 for(const path of ['/article?preview','/article?token=secret','/api/polls/1']){const f=fixture();await f.cache.serve(request(path),async()=>html(),f.options);assert.equal(f.cache.snapshot().entries,0);}
 for(const response of [html('',{'Cache-Control':'private'}),html('',{'Cache-Control':'no-store'}),html('',{'Set-Cookie':'token=secret'}),html('',{Vary:'Cookie'}),new Response('error',{status:500}),new Response(null,{status:302,headers:{Location:'/'}}),Response.json({private:true})]){const f=fixture();await f.cache.serve(request(),async()=>response,f.options);assert.equal(f.cache.snapshot().entries,0);}
 const f=fixture();await f.cache.serve(request(),async()=>html(),{verified:()=>false});assert.equal(f.cache.snapshot().entries,0);
});
test('single-flight coalesces safe responses but never forwards a private leader response',async()=>{
 const f=fixture();let release,renders=0;const barrier=new Promise(r=>release=r);const render=async()=>{renders++;await barrier;return html();};
 const promises=Array.from({length:10},()=>f.cache.serve(request(),render,f.options));release();const responses=await Promise.all(promises);for(const response of responses)assert.equal(await response.text(),'Public HTML');assert.equal(renders,1);assert.equal(f.cache.snapshot().waiters,0);assert.equal(f.cache.snapshot().HIT,9);
 const privateFixture=fixture();let unlock,count=0;const wait=new Promise(r=>unlock=r);const privateRender=async()=>{count++;await wait;return html('private '+count,{'Cache-Control':'private, no-store'});};const pair=[privateFixture.cache.serve(request(),privateRender,privateFixture.options),privateFixture.cache.serve(request(),privateRender,privateFixture.options)];unlock();await Promise.all(pair);assert.equal(count,2);assert.equal(privateFixture.cache.snapshot().entries,0);
});
test('generation changes during render and before a hit cannot resurrect old HTML',async()=>{
 const f=fixture();await f.cache.serve(request(),async()=>html('old'),f.options);f.change();assert.equal(await (await f.cache.serve(request(),async()=>html('new'),f.options)).text(),'new');
 const race=fixture();await race.cache.serve(request(),async()=>{race.change();return html('old during SSR');},race.options);assert.equal(race.cache.snapshot().entries,0);
 race.invalidation.current=()=>{throw new Error('busy');};await race.cache.serve(request(),async()=>html('SSR'),race.options);assert.equal(race.cache.snapshot().entries,0);assert(race.cache.snapshot().readError);
});
test('two local caches fence the same persistent generation independently',async()=>{
 let g=1;const inv={begin:()=>({epoch:'a'.repeat(32),generation:g}),current:t=>t.generation===g};const build=()=>createHtmlCache({config:htmlCacheConfig({ARENA_HTML_CACHE:'1'}),invalidation:inv,eligible:()=>true,resolve:()=>({})});const a=build(),b=build();
 for(const cache of [a,b])await cache.serve(request(),async()=>html('old'),{verified:()=>true});g++;
 for(const cache of [a,b]){const r=await cache.serve(request(),async()=>new Response('Gone',{status:404}),{verified:()=>false});assert.equal(r.status,404);assert.equal(cache.snapshot().entries,0);}
});
test('oversized body remains intact, waiters/timeouts/flights stay bounded and slow fills are not stored',async()=>{
 const f=fixture({maxEntryBytes:8});const body='a'.repeat(100);assert.equal(await (await f.cache.serve(request(),async()=>html(body),f.options)).text(),body);assert.equal(f.cache.snapshot().entries,0);assert.equal(f.cache.snapshot().oversized,1);
 const small=fixture({maxFlights:1,maxWaiters:1,waitMs:10});let finish;const gate=new Promise(r=>finish=r);const first=small.cache.serve(request(),async()=>{await gate;return html();},small.options);
 const second=small.cache.serve(request(),async()=>html('timeout fallback'),small.options);const third=small.cache.serve(request(),async allowed=>{assert.equal(allowed,false);return html('saturated');},small.options);
 assert.equal(await (await third).text(),'saturated');assert.equal(await (await second).text(),'timeout fallback');small.advance(20);finish();await first;assert.equal(small.cache.snapshot().flights,0);assert.equal(small.cache.snapshot().waiters,0);assert.equal(small.cache.snapshot().entries,0);
});
test('aborted followers detach; failed leaders release flights; deadline and body-read races fail closed',async()=>{
 const f=fixture();let release;const gate=new Promise(r=>release=r);const leader=f.cache.serve(request(),async()=>{await gate;throw Error('fixture failure');},f.options);leader.catch(()=>{});
 const controller=new AbortController();const follower=f.cache.serve(request('/article',{signal:controller.signal}),async()=>html('uncached fallback'),f.options);controller.abort();await follower;assert.equal(f.cache.snapshot().waiters,0);release();await assert.rejects(leader);assert.equal(f.cache.snapshot().flights,0);
 const race=fixture();const stream=new ReadableStream({pull(c){c.enqueue(new TextEncoder().encode('old'));race.change();c.close();}},{highWaterMark:0});await race.cache.serve(request(),async()=>new Response(stream,{headers:{'Content-Type':'text/html'}}),race.options);assert.equal(race.cache.snapshot().entries,0);
 let clock=1000;const inv={begin:()=>({epoch:'fixed',generation:1}),current:()=>true};const cache=createHtmlCache({config:htmlCacheConfig({ARENA_HTML_CACHE:'1'}),invalidation:inv,eligible:()=>true,resolve:()=>({expires:1001}),now:()=>clock});await cache.serve(request(),async()=>html(),{verified:()=>true});clock=1001;await cache.serve(request(),async()=>html(),{verified:()=>true});assert.equal(cache.snapshot().EXPIRED,1);assert.equal(cache.snapshot().entries,0);
});
test('stored bodies are compressed, served byte-identical and accounted by stored size',async()=>{
 const body='<p>'+'Haber metni '.repeat(20000)+'</p>';
 const f=fixture({maxBytes:1024*1024,maxEntryBytes:1024*1024});let renders=0;const render=async()=>{renders++;return html(body);};
 await f.cache.serve(request(),render,f.options);
 const snap=f.cache.snapshot();assert(snap.storedRawBytes>=body.length);assert(snap.storedBodyBytes<snap.storedRawBytes/5,'compressed');assert(snap.storedBytes<snap.storedRawBytes/5);
 const hit=await f.cache.serve(request(),render,f.options);assert.equal(renders,1);assert.equal(await hit.text(),body);assert.equal(hit.headers.get('content-encoding'),null);
 f.advance(60000);f.advance(60000);await f.cache.serve(request(),render,f.options);
 assert.equal(f.cache.snapshot().storedRawBytes,body.length);
});
test('incompressible or tiny bodies are stored uncompressed and still match',async()=>{
 const f=fixture();const render=async()=>html('x');
 await f.cache.serve(request(),render,f.options);assert.equal(await (await f.cache.serve(request(),render,f.options)).text(),'x');assert.equal(f.cache.snapshot().storedBodyBytes,1);
});
function switched({fail=false}={}){let on=true,time=1000,generation=1,broken=false;
 const token=()=>{if(broken)throw new Error('read');return {epoch:'a'.repeat(32),generation};};
 const cache=createHtmlCache({config:{...htmlCacheConfig({ARENA_HTML_CACHE:'1'})},invalidation:{begin:()=>token(),current:t=>{if(broken)throw new Error('read');return t.generation===generation;}},eligible:()=>true,resolve:()=>({expires:time+50000}),active:()=>{if(fail)throw new Error('switch read');return on;},now:()=>time});
 const options={verified:()=>true,setCookie:()=>false};
 return {cache,options,set:v=>{on=v;},advance:ms=>{time+=ms;},break:v=>{broken=v;}};}
test('administrator switch: off serves nothing and empties memory at once, on resumes without restart',async()=>{
 const f=switched();let renders=0;const render=async()=>{renders++;return html('Page '+renders);};
 await f.cache.serve(request(),render,f.options);assert.equal(f.cache.snapshot().entries,1);
 assert.equal(await (await f.cache.serve(request(),render,f.options)).text(),'Page 1');
 f.set(false);const off=await f.cache.serve(request(),render,f.options);assert.equal(await off.text(),'Page 2');assert.equal(f.cache.snapshot().entries,0);
 await f.cache.serve(request(),render,f.options);assert.equal(renders,3);assert.equal(f.cache.snapshot().entries,0);
 f.set(true);await f.cache.serve(request(),render,f.options);assert.equal(f.cache.snapshot().entries,1);assert.equal(await (await f.cache.serve(request(),render,f.options)).text(),'Page 4');
});
test('an unreadable switch counts as off',async()=>{
 const f=switched({fail:true});await f.cache.serve(request(),async()=>html(),f.options);assert.equal(f.cache.snapshot().entries,0);
});
test('repeated read errors pause the cache by itself, then it recovers after the cooldown',async()=>{
 const f=switched();let renders=0;const render=async()=>{renders++;return html('x');};
 await f.cache.serve(request(),render,f.options);assert.equal(f.cache.snapshot().entries,1);
 f.break(true);for(let i=0;i<3;i++)await f.cache.serve(request(),render,f.options);
 let snap=f.cache.snapshot();assert.equal(snap.paused,true);assert.equal(snap.tripped,1);assert.equal(snap.entries,0);
 f.break(false);await f.cache.serve(request(),render,f.options);assert.equal(f.cache.snapshot().entries,0,'still paused');
 f.advance(300000);await f.cache.serve(request(),render,f.options);assert.equal(f.cache.snapshot().entries,1);assert.equal(f.cache.snapshot().paused,false);
});
test('isolated read errors outside the window do not pause the cache',async()=>{
 const f=switched();const render=async()=>html('x');
 for(let i=0;i<3;i++){f.break(true);await f.cache.serve(request(),render,f.options);f.break(false);f.advance(61000);}
 assert.equal(f.cache.snapshot().paused,false);await f.cache.serve(request(),render,f.options);assert.equal(f.cache.snapshot().entries,1);
});
