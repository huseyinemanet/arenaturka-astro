import {pollVisitor,publicPoll} from '../../../../lib/polls.mjs';
export function GET({params,cookies,url}){
 const id=Number(params.id);
 if(!Number.isSafeInteger(id)||id<1)return Response.json({error:'Anket bulunamadı.'},{status:404,headers:{'Cache-Control':'private, no-store'}});
 const poll=publicPoll(id,pollVisitor(cookies,url));
 return Response.json(poll?{poll}:{error:'Anket bulunamadı.'},{status:poll?200:404,headers:{'Cache-Control':'private, no-store'}});
}
