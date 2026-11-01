import {searchPageEditUrl} from '../../../lib/search-console-links.mjs';
import type {APIRoute} from 'astro';
import {searchConsoleService,SearchConsoleError,SEARCH_PERIODS} from '../../../lib/search-console.mjs';
import {adminUnauthorized} from '../../../lib/admin-authorization.mjs';
import {all} from '../../../lib/db.mjs';
export const GET:APIRoute=async({locals,params,url})=>{
 if(!locals.admin)return adminUnauthorized();
 const headers={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'};
 try{
  if(!['report','pages'].includes(params.kind||''))throw new SearchConsoleError('request',400);
  const days=Number(url.searchParams.get('days')||28);
  if(!SEARCH_PERIODS.includes(days))throw new SearchConsoleError('period',400);
  const ids=(url.searchParams.get('ids')||'').split(',').filter(Boolean);
  if(params.kind==='pages'&&(!ids.length||ids.length>100||ids.some(id=>!/^\d{1,10}$/.test(id))))throw new SearchConsoleError('pages',400);
  const service=await searchConsoleService();
  const data=params.kind==='report'?await service.report(days):await service.pages(all<{slug:string}>(`SELECT slug FROM posts WHERE status='published' AND id IN (${ids.map(()=>'?').join(',')})`,...ids.map(Number)).map(p=>'https://arenaturka.com/'+encodeURIComponent(p.slug)));
  return Response.json(params.kind==='report'?{...data,page:data.page.map(row=>({...row,editUrl:searchPageEditUrl(row.keys[0])}))}:data,{headers});
 }catch(e){const error=e instanceof SearchConsoleError?e:new SearchConsoleError('unavailable');return Response.json({code:error.code},{status:error.status,headers});}
};
