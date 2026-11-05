import {retryDatabaseWrite} from '../../../../lib/database-admission.mjs';
import {pollVisitor,publicPoll,votePoll} from '../../../../lib/polls.mjs';
export async function POST({params,request,cookies,url,clientAddress}){
 if(request.headers.get('origin')!==url.origin)return Response.json({error:'Geçersiz istek kaynağı.'},{status:403,headers:{'Cache-Control':'private, no-store'}});
 if(Number(request.headers.get('content-length')||0)>2048)return Response.json({error:'İstek çok büyük.'},{status:413,headers:{'Cache-Control':'private, no-store'}});
 let input;try{const body=await request.text();if(body.length>2048)return Response.json({error:'İstek çok büyük.'},{status:413,headers:{'Cache-Control':'private, no-store'}});input=JSON.parse(body);}catch{return Response.json({error:'Geçersiz oy.'},{status:400,headers:{'Cache-Control':'private, no-store'}});}
 if(typeof input?.version!=='string'||input.version.length!==64)return Response.json({error:'Anketi yenileyip tekrar seç.'},{status:400,headers:{'Cache-Control':'private, no-store'}});
 const id=Number(params.id),visitor=pollVisitor(cookies,url,{create:false});
 if(!visitor)return Response.json({error:'Oy vermek için çerezlere izin verip anketi yenile.'},{status:400,headers:{'Cache-Control':'private, no-store'}});
 const result=await retryDatabaseWrite(()=>votePoll(id,Number(input?.optionId),visitor,clientAddress||visitor,undefined,input.version),{signal:request.signal});
 return Response.json('error' in result?{error:result.error,poll:publicPoll(id,visitor)}:{ok:true,poll:publicPoll(id,visitor)},{status:('status' in result?result.status:200)||200,headers:{'Cache-Control':'private, no-store'}});
}
