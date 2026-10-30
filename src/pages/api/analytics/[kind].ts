import type {APIRoute} from 'astro';
import {analyticsService,AnalyticsError,articleRanking,PERIODS} from '../../../lib/analytics.mjs';
import {adminUnauthorized} from '../../../lib/admin-authorization.mjs';
import {mediaPreview} from '../../../lib/media-preview.mjs';
import {all} from '../../../lib/db.mjs';
export const GET:APIRoute=async({locals,params,url})=>{
 if(!locals.admin)return adminUnauthorized();
 const headers={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'};
 const period=url.searchParams.get('period')||'7d';
 if(!['historical','realtime'].includes(params.kind||'')||!Object.hasOwn(PERIODS,period))return Response.json({state:'error',code:'period'},{status:400,headers});
 try{
  const service=await analyticsService();
  if(params.kind==='realtime')return Response.json({state:'ready',...await service.realtime()},{headers});
  const data=await service.historical(period);
  const {pages,...publicData}=data;
  const posts=all("SELECT slug,title,cover FROM posts WHERE status='published'");
  const covers=new Map(posts.map(p=>['/'+p.slug,p.cover]));
  const articles=articleRanking(pages,posts).map(article=>({...article,thumbnail:mediaPreview(covers.get(article.url),160)||null}));
  const articleSources=await service.articleSources(period,articles.map(a=>a.url));
  return Response.json({state:'ready',...publicData,articles:articles.map(a=>({...a,sources:articleSources.rows.filter(r=>r.dimensions[0]===a.url)})),articleSourcesLimited:articleSources.limited},{headers});
 }catch(error){
  const safe=error instanceof AnalyticsError?error:new AnalyticsError('unavailable');
  return Response.json({state:safe.code==='setup'?'setup':'error',code:safe.code},{status:safe.status,headers:{...headers,'Retry-After':'60'}});
 }
};
