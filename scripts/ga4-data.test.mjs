import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyticsConfig,createAnalyticsService,articleRanking,PERIODS} from '../src/lib/analytics.mjs';
const result={rows:[{dimensionValues:[{value:'20261030'}],metricValues:[{value:'12'},{value:'3'},{value:'24'}]}],metadata:{timeZone:'Europe/Istanbul'}};
function fixture(overrides={}){let time=100000,count=0;const requests=[];const client={runReport:async(req,opts)=>{count++;requests.push({req,opts});return [result];},runRealtimeReport:async(req,opts)=>{count++;requests.push({req,opts});return [result];},...overrides};const service=createAnalyticsService({client,property:'properties/123',now:()=>time,sleep:async()=>{}});return {service,requests,count:()=>count,advance:n=>time+=n};}
test('configuration is server-side, validates service account, ignores untrusted auth endpoints',()=>{
 assert.equal(analyticsConfig({}),null);assert.throws(()=>analyticsConfig({GA4_PROPERTY_ID:'G-123',GA4_SERVICE_ACCOUNT_JSON:'secret'}),/setup/);
 const c=analyticsConfig({GA4_PROPERTY_ID:'123',GA4_SERVICE_ACCOUNT_JSON:JSON.stringify({type:'service_account',client_email:'test@project.iam.gserviceaccount.com',private_key:'-----BEGIN PRIVATE KEY-----',token_uri:'https://evil.test'})});
 assert.deepEqual(Object.keys(c.credentials),['client_email','private_key']);
});
test('realtime is single flight, cached for 45 seconds, explicitly covers 30 minutes',async()=>{
 const f=fixture();const values=await Promise.all(Array.from({length:20},()=>f.service.realtime()));assert.equal(f.count(),1);assert.equal(values[0].activeUsers,12);
 assert.deepEqual(f.requests[0].req.minuteRanges,[{startMinutesAgo:29,endMinutesAgo:0}]);assert.equal(f.requests[0].opts.timeout,5000);assert.equal(f.requests[0].opts.retry,null);
 f.advance(44999);await f.service.realtime();assert.equal(f.count(),1);f.advance(1);await f.service.realtime();assert.equal(f.count(),2);
});
test('historical uses property-relative inclusive dates and period totals, not sums',async()=>{
 const f=fixture();const [a,b]=await Promise.all([f.service.historical('7d'),f.service.historical('7d')]);assert.deepEqual(a,b);assert.equal(a.summary['7d'],12);assert.equal(a.timeZone,'Europe/Istanbul');assert.equal(f.count(),13);
 assert.deepEqual(PERIODS['7d'],['6daysAgo','today']);assert.deepEqual(PERIODS['30d'],['29daysAgo','today']);
 const source=f.requests.find(x=>x.req.dimensions.some(d=>d.name==='sessionSource'));assert.deepEqual(source.req.metrics,[{name:'sessions'}]);
 await f.service.historical('7d');assert.equal(f.count(),13);f.advance(600000);await f.service.historical('7d');assert.equal(f.count(),26);
 assert.throws(()=>f.service.historical('__proto__'),/period/);
});
test('quota errors are redacted, cached and block more upstream calls',async()=>{
 let calls=0;const f=fixture({runRealtimeReport:async()=>{calls++;throw Object.assign(new Error('PRIVATE KEY secret'),{code:8});}});
 await assert.rejects(f.service.realtime(),e=>e.code==='quota'&&!e.message.includes('secret'));await assert.rejects(f.service.realtime(),/quota/);assert.equal(calls,1);
 f.advance(45000);await assert.rejects(f.service.realtime(),/quota/);assert.equal(calls,1);
});
test('transient failure retries once, permission failure does not retry',async()=>{
 let calls=0;const f=fixture({runRealtimeReport:async()=>{if(++calls===1)throw {code:14};return [result];}});await f.service.realtime();assert.equal(calls,2);
 let denied=0;const d=fixture({runReport:async()=>{denied++;throw {code:7,message:'credential'};}});await assert.rejects(d.service.historical('today'),/access/);assert.equal(denied,1);
});
test('quota metadata opens circuit and empty reports return zeros',async()=>{
 const f=fixture({runRealtimeReport:async()=>[{propertyQuota:{tokensPerHour:{remaining:0}}}]});assert.equal((await f.service.realtime()).activeUsers,0);f.advance(45000);await assert.rejects(f.service.realtime(),/quota/);
});
test('news ranking excludes non-articles and only returns known local paths',()=>{
 const rows=[{dimensions:['/hesabim'],values:[100]},{dimensions:['https://evil.test'],values:[90]},{dimensions:['/news'],values:[20]}];assert.deepEqual(articleRanking(rows,[{slug:'news',title:'News'}]),[{title:'News',url:'/news',views:20}]);
});
test('outer timeout bounds hung auth initialization without freeing upstream capacity',async()=>{
 let calls=0;const service=createAnalyticsService({client:{runReport:()=>{calls++;return new Promise(()=>{});},runRealtimeReport:()=>{calls++;return new Promise(()=>{});}},property:'properties/123',deadlineMs:10});
 await assert.rejects(service.realtime(),/unavailable/);await assert.rejects(service.historical('today'),/unavailable/);assert.equal(calls,2);
 await assert.rejects(service.historical('yesterday'));assert.equal(calls,2);
});

test('engagement uses active users as denominator and returning users are measured independently',async()=>{
 const requests=[];
 const service=createAnalyticsService({property:'properties/123',client:{runReport:async(req)=>{
  requests.push(req);let values=['10'];
  if(req.metrics.some(m=>m.name==='engagementRate'))values=['10','8','30','0.6','125','3','1.5'];
  if(req.dimensions.some(d=>d.name==='newVsReturning'))values=['7'];
  return [{rows:[{metricValues:values.map(value=>({value}))}]}];
 }}});
 const d=await service.historical('today');assert.deepEqual(d.totals,[10,8,30]);assert.deepEqual(d.engagement,{rate:0.6,averageSeconds:12.5});assert.equal(d.returningUsers,7);assert.deepEqual(d.readingDepth,{perUser:3,perSession:1.5});
 assert.equal(requests.find(r=>r.dimensionFilter)?.dimensionFilter.filter.stringFilter.value,'returning');
});
test('empty engagement has no average and no invalid numeric values',async()=>{
 const f=fixture({runReport:async()=>[{}]});const d=await f.service.historical('today');assert.deepEqual(d.engagement,{rate:0,averageSeconds:null});assert.equal(d.returningUsers,0);
});

test('article source reporting filters known paths, shares cache and preserves view attribution',async()=>{
 const f=fixture();await Promise.all([f.service.articleSources('7d',['/one','/two']),f.service.articleSources('7d',['/two','/one'])]);assert.equal(f.count(),1);
 const req=f.requests[0].req;assert.deepEqual(req.dimensions,[{name:'pagePath'},{name:'sessionDefaultChannelGroup'}]);assert.deepEqual(req.metrics,[{name:'screenPageViews'}]);assert.deepEqual(req.dimensionFilter.filter.inListFilter.values,['/one','/two']);
 assert.deepEqual(await f.service.articleSources('7d',[]),{rows:[],limited:false});assert.equal(f.count(),1);
 f.advance(600000);await f.service.articleSources('7d',['/one','/two']);assert.equal(f.count(),2);
});
