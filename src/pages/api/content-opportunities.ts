import type {APIRoute} from 'astro';
import {adminUnauthorized} from '../../lib/admin-authorization.mjs';
import {opportunitySnapshot,requestOpportunityRefresh,reviewOpportunity} from '../../lib/opportunity-store.mjs';
import {searchConsoleService,SearchConsoleError} from '../../lib/search-console.mjs';
import {canonicalPost} from '../../lib/content-opportunities.mjs';
import {one} from '../../lib/db.mjs';
const headers={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'};
export const GET:APIRoute=async({locals,url})=>{
 if(!locals.admin)return adminUnauthorized();
 const raw=url.searchParams.get('post');
 if(raw!==null){
  if(!/^[1-9]\d{0,9}$/.test(raw))return Response.json({code:'request'},{status:400,headers});
  const post=one<{slug:string}>("SELECT slug FROM posts WHERE id=? AND status='published'",Number(raw));
  if(!post)return Response.json({code:'missing'},{status:404,headers});
  try{return Response.json(await (await searchConsoleService()).article(canonicalPost(post.slug)),{headers});}
  catch(e){const error=e instanceof SearchConsoleError?e:new SearchConsoleError('unavailable');return Response.json({code:error.code},{status:error.status,headers});}
 }
 return Response.json(opportunitySnapshot(),{headers});
};
export const POST:APIRoute=async({locals,request,url})=>{
 if(!locals.admin)return adminUnauthorized();
 if(request.headers.get('origin')!==url.origin)return Response.json({code:'origin'},{status:403,headers});
 if(request.headers.get('x-csrf-token')!==locals.admin.csrf)return Response.json({code:'csrf'},{status:403,headers});
 // Stream-cap the small JSON mutation body independently of Content-Length.
 const reader=request.body?.getReader();let body='',bytes=0;
 if(reader){const decoder=new TextDecoder();for(;;){const {value,done}=await reader.read();if(done)break;bytes+=value.length;if(bytes>2048){await reader.cancel();return Response.json({code:'request'},{status:413,headers});}body+=decoder.decode(value,{stream:true});}body+=decoder.decode();}
 let input;try{input=JSON.parse(body);}catch{return Response.json({code:'request'},{status:400,headers});}
 if(input?.action==='refresh')return Response.json({ok:true,queued:await requestOpportunityRefresh()},{headers});
 if(!/^[a-f0-9]{64}$/.test(input?.key||'')||!['open','reviewed','ignored','planned'].includes(input?.state)||!Number.isSafeInteger(input?.version)||input.version<0)return Response.json({code:'request'},{status:400,headers});
 const result=await reviewOpportunity(input.key,input.state,input.version,locals.admin.username);
 return Response.json(result,{status:result.status||200,headers});
};
