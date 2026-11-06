import {AsyncLocalStorage} from 'node:async_hooks';
import {performance,monitorEventLoopDelay} from 'node:perf_hooks';
const context=new AsyncLocalStorage();
const samples=new Map(),totals=new Map();
let cacheSnapshot=()=>({enabled:false});
export const setPerformanceCacheSnapshot=fn=>{cacheSnapshot=fn;};
const enabled=process.env.ARENA_PERFORMANCE==='1';
const delay=enabled?monitorEventLoopDelay({resolution:20}):null;
delay?.enable();
export function routeClass(path){
 if(path==='/')return 'home';
 if(/^\/kategori\//.test(path))return 'category';
 if(/^\/(haberler|platform|incelemeler|hileler)(\/|$)/.test(path))return 'archive';
 if(/^\/(admin|api|auth|hesabim)(\/|$)/.test(path))return 'private';
 if(/^\/[^/]+(?:\/yorumlar\/sayfa\/[1-9]\d*)?$/.test(path))return 'detail-or-page';
 return 'other';
}
export function requestMemo(key,load){const s=context.getStore();if(!s)return load();if(!s.memo.has(key))s.memo.set(key,load());return s.memo.get(key);}
export function invalidateRequestMemo(){context.getStore()?.memo.clear();}
export async function measureAsync(kind,fn){const s=context.getStore();if(!s||!enabled)return fn();const start=performance.now();try{return await fn();}finally{s[kind+'Ms']+=performance.now()-start;}}
export function measureSync(kind,fn){const s=context.getStore();if(!s||!enabled)return fn();const start=performance.now();try{return fn();}catch(error){if(kind==='sql'&&(error?.errcode===5||error?.code==='SQLITE_BUSY'||error?.errcode===517))s.busy++;throw error;}finally{const ms=performance.now()-start;s[kind+'Ms']+=ms;if(kind==='generation')s.generationCount++;if(kind==='sql'){s.sqlCount++;s.sqlMaxMs=Math.max(s.sqlMaxMs,ms);}}}
export function instrumentDatabase(db){
 const prepare=db.prepare.bind(db),exec=db.exec.bind(db);
 db.prepare=(...args)=>{const statement=measureSync('sqlPrepare',()=>prepare(...args));for(const name of ['get','all','run']){const original=statement[name].bind(statement);statement[name]=(...values)=>{if(name==='run'||!/^\s*SELECT\b/i.test(String(args[0])))invalidateRequestMemo();return measureSync('sql',()=>original(...values));};}return statement;};
 db.exec=(...args)=>{invalidateRequestMemo();return measureSync('sql',()=>exec(...args));};
 return db;
}
export async function withRequestPerformance(path,fn){
 const s={memo:new Map(),sqlMs:0,sqlPrepareMs:0,sqlCount:0,sqlMaxMs:0,htmlMs:0,ssrMs:0,busy:0,generationMs:0,generationCount:0};
 return context.run(s,async()=>{const start=performance.now(),cpu=enabled?process.cpuUsage():null;try{return await fn();}finally{if(enabled){const route=routeClass(path),list=samples.get(route)||[];const used=process.cpuUsage(cpu);const total=totals.get(route)||{requests:0,sqlCount:0,sqlMs:0,generationMs:0,generationCount:0};total.requests++;total.sqlCount+=s.sqlCount;total.sqlMs+=s.sqlMs;total.generationMs+=s.generationMs;total.generationCount+=s.generationCount;totals.set(route,total);list.push({totalMs:performance.now()-start,sqlMs:s.sqlMs,sqlPrepareMs:s.sqlPrepareMs,sqlCount:s.sqlCount,sqlMaxMs:s.sqlMaxMs,generationMs:s.generationMs,generationCount:s.generationCount,htmlMs:s.htmlMs,ssrMs:s.ssrMs,busy:s.busy,processCpuMsDuringRequest:(used.user+used.system)/1000,rss:process.memoryUsage().rss});if(list.length>128)list.shift();samples.set(route,list);}s.memo.clear();}});
}
// Private operational consumers only. Never contains SQL, bind values, URLs or identities.
export function performanceSnapshot(){return {enabled,htmlCache:cacheSnapshot(),process:{...process.memoryUsage(),cpu:process.cpuUsage()},totals:Object.fromEntries(totals),eventLoop:delay?{p50Ms:delay.percentile(50)/1e6,p95Ms:delay.percentile(95)/1e6,maxMs:delay.max/1e6}:null,routes:Object.fromEntries([...samples].map(([k,v])=>[k,v.map(x=>({...x}))]))};}
