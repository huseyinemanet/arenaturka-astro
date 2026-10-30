// Server-only aggregate reporting. Never import this module from browser scripts.
export const PERIODS={today:['today','today'],yesterday:['yesterday','yesterday'],'7d':['6daysAgo','today'],'30d':['29daysAgo','today']};
export class AnalyticsError extends Error {constructor(code,status=503){super(code);this.code=code;this.status=status;}}
export function analyticsConfig(env=process.env){
 if(!env.GA4_PROPERTY_ID||!env.GA4_SERVICE_ACCOUNT_JSON)return null;
 try{
  const c=JSON.parse(env.GA4_SERVICE_ACCOUNT_JSON);
  if(!/^\d+$/.test(env.GA4_PROPERTY_ID)||c.type!=='service_account'||!c.client_email?.endsWith('.gserviceaccount.com')||!c.private_key?.includes('BEGIN PRIVATE KEY'))throw 0;
  // Explicit allowlist prevents credential JSON from selecting arbitrary auth endpoints.
  return {property:`properties/${env.GA4_PROPERTY_ID}`,credentials:{client_email:c.client_email,private_key:c.private_key}};
 }catch{throw new AnalyticsError('setup',503);}
}
const names=items=>items.map(name=>({name}));
const numeric=v=>Math.max(0,Number(v)||0);
export const reportRows=r=>(r.rows||[]).map(row=>({dimensions:(row.dimensionValues||[]).map(v=>String(v.value||'').slice(0,500)),values:(row.metricValues||[]).map(v=>numeric(v.value))}));
export function createAnalyticsService({client,property,now=Date.now,deadlineMs=8000,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
 const cache=new Map(),pending=new Map();
 let active=0,windowStart=0,calls=0;
 const blocked={core:0,realtime:0};
 async function call(method,request){
  const kind=method==='runRealtimeReport'?'realtime':'core';
  for(let attempt=0;attempt<2;attempt++){
   if(now()<blocked[kind])throw new AnalyticsError('quota',429);
   if(now()-windowStart>=60000){windowStart=now();calls=0;}
   if(active>=2||calls>=60)throw new AnalyticsError('busy',429);
   calls++;active++;
   try{
    // The outer deadline also bounds credential initialization. Keep the capacity
    // permit until the SDK promise settles, even if the caller has timed out.
    let timer;
    const upstream=Promise.resolve().then(()=>client[method]({...request,property,returnPropertyQuota:true},{timeout:5000,retry:null}));
    upstream.then(()=>active--,()=>active--);
    const [result]=await Promise.race([upstream,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new AnalyticsError('unavailable')),deadlineMs);})]).finally(()=>clearTimeout(timer));
    const quota=result.propertyQuota;
    if(quota&&['tokensPerDay','tokensPerHour','tokensPerProjectPerHour','serverErrorsPerProjectPerHour'].some(k=>quota[k]?.remaining===0))blocked[kind]=now()+60000;
    return result;
   }catch(error){
    const code=Number(error.code);
    if([8,429].includes(code)){blocked[kind]=now()+60000;throw new AnalyticsError('quota',429);}
    if([7,16,401,403].includes(code))throw new AnalyticsError('access',503);
    if(attempt===0&&[4,13,14,500,502,503,504].includes(code)){await sleep(200+Math.random()*300);continue;}
    throw new AnalyticsError('unavailable');
   }
  }
 }
 async function cached(key,ttl,loader){
  const existing=cache.get(key);
  if(existing&&now()<existing.until){if(existing.error)throw existing.error;return existing.value;}
  if(pending.has(key))return pending.get(key);
  const task=(async()=>{
   try{const value=await loader();cache.set(key,{value,until:now()+ttl});return value;}
   catch(error){const safe=error instanceof AnalyticsError?error:new AnalyticsError('unavailable');cache.set(key,{error:safe,until:now()+45000});throw safe;}
   finally{pending.delete(key);}
  })();pending.set(key,task);return task;
 }
 const report=(period,dimensions,metrics,extra={})=>call('runReport',{dateRanges:[{startDate:PERIODS[period][0],endDate:PERIODS[period][1]}],dimensions:names(dimensions),metrics:names(metrics),...extra});
 return {
  articleSources:(period,paths)=>{
   if(!Object.hasOwn(PERIODS,period))throw new AnalyticsError('period',400);
   const values=[...new Set(paths)].filter(p=>typeof p==='string'&&p.startsWith('/')&&!p.startsWith('//')).slice(0,5).sort();
   if(!values.length)return Promise.resolve({rows:[],limited:false});
   return cached('article-sources:'+period+JSON.stringify(values),600000,async()=>{
    const r=await report(period,['pagePath','sessionDefaultChannelGroup'],['screenPageViews'],{dimensionFilter:{filter:{fieldName:'pagePath',inListFilter:{values,caseSensitive:true}}},limit:200,orderBys:[{metric:{metricName:'screenPageViews'},desc:true}]});
    return {rows:reportRows(r),limited:Number(r.rowCount||0)>200||!!r.metadata?.subjectToThresholding||!!r.metadata?.dataLossFromOtherRow};
   });
  },
  realtime:()=>cached('realtime',45000,async()=>{const r=await call('runRealtimeReport',{metrics:names(['activeUsers']),minuteRanges:[{startMinutesAgo:29,endMinutesAgo:0}]});return {activeUsers:reportRows(r)[0]?.values[0]||0,updatedAt:new Date(now()).toISOString()};}),
  historical:period=>{
   if(!Object.hasOwn(PERIODS,period))throw new AnalyticsError('period',400);
   return cached(period,600000,async()=>{
    const summaries=await cached('summaries',600000,async()=>{
     const values={};let timeZone='';
     for(const key of Object.keys(PERIODS)){const r=await report(key,[],['activeUsers']);values[key]=reportRows(r)[0]?.values[0]||0;timeZone=r.metadata?.timeZone||timeZone;}
     return {values,timeZone};
    });
    const totals=await report(period,[],['activeUsers','newUsers','screenPageViews','engagementRate','userEngagementDuration','screenPageViewsPerUser','screenPageViewsPerSession']);
    const returning=await report(period,['newVsReturning'],['totalUsers'],{dimensionFilter:{filter:{fieldName:'newVsReturning',stringFilter:{matchType:'EXACT',value:'returning'}}}});
    const totalValues=reportRows(totals)[0]?.values||[0,0,0,0,0];
    const engagement={rate:totalValues[3]||0,averageSeconds:totalValues[0]>0?(totalValues[4]||0)/totalValues[0]:null};
    const returningUsers=reportRows(returning).reduce((sum,row)=>sum+row.values[0],0);
    const trend=await report(period,['date'],['activeUsers','screenPageViews'],{orderBys:[{dimension:{dimensionName:'date'}}],keepEmptyRows:true});
    const groups={};let thresholded=false;
    for(const [key,dimensions,metrics,limit] of [
     ['channels',['sessionDefaultChannelGroup'],['sessions'],30],['sources',['sessionSource','sessionMedium'],['sessions'],20],
     ['countries',['country'],['activeUsers'],20],['cities',['city'],['activeUsers'],20],['devices',['deviceCategory'],['activeUsers'],10],
     ['pages',['pagePath'],['screenPageViews'],10000],
    ]){
     const r=await report(period,dimensions,metrics,{limit,orderBys:[{metric:{metricName:metrics[0]},desc:true}]});
     groups[key]=reportRows(r);thresholded ||= !!r.metadata?.subjectToThresholding||!!r.metadata?.dataLossFromOtherRow;
     if(key==='pages')groups.pagesTruncated=Number(r.rowCount||0)>limit;
    }
    return {period,timeZone:totals.metadata?.timeZone||summaries.timeZone,summary:summaries.values,totals:totalValues.slice(0,3),engagement,returningUsers,readingDepth:{perUser:totalValues[5]||0,perSession:totalValues[6]||0},trend:reportRows(trend),...groups,thresholded,updatedAt:new Date(now()).toISOString()};
   });
  }
 };
}
let servicePromise;
export async function analyticsService(){
 const config=analyticsConfig();if(!config)throw new AnalyticsError('setup',503);
 if(!servicePromise)servicePromise=Promise.all([import('@google-analytics/data'),import('google-auth-library')]).then(([{BetaAnalyticsDataClient},{GoogleAuth,JWT}])=>createAnalyticsService({client:new BetaAnalyticsDataClient({auth:new GoogleAuth({authClient:new JWT({email:config.credentials.client_email,key:config.credentials.private_key,scopes:['https://www.googleapis.com/auth/analytics.readonly']})})}),property:config.property})).catch(()=>{servicePromise=undefined;throw new AnalyticsError('unavailable');});
 return servicePromise;
}
export function articleRanking(rows,articles){
 const known=new Map(articles.map(p=>['/'+p.slug,p]));
 return rows.flatMap(row=>{const path=row.dimensions[0],post=known.get(path);return post?[{title:post.title,url:path,views:row.values[0]}]:[];}).sort((a,b)=>b.views-a.views).slice(0,5);
}
