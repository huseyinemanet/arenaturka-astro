import {principalRole,permissionDenied} from '../../lib/roles.mjs';
import type {APIRoute} from 'astro';
import {jobs} from '../../lib/background-jobs.mjs';
export const GET:APIRoute=({locals,url})=>{
 if(!locals.admin)return new Response('Yetkisiz',{status:403});
 const kind=url.searchParams.get('kind');
 if(principalRole(locals.admin)==='editor'&&kind!=='media')return permissionDenied();
 if(!['maintenance','media'].includes(kind))return new Response('Geçersiz işlem türü',{status:400});
 const raw=url.searchParams.get('resource'),resource=raw===null?null:Number(raw);
 if(resource!==null&&(!Number.isSafeInteger(resource)||resource<1))return new Response('Geçersiz kayıt',{status:400});
 return Response.json({jobs:jobs.list(kind,resource),worker:jobs.health()},{headers:{'Cache-Control':'private, no-store'}});
};
