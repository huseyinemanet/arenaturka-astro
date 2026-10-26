import type {APIRoute} from 'astro';
import {authorizeTransfer,readLimited,createTransfer,changeTransfer,transferList} from '../../../lib/content-transfers.mjs';
import {jobs} from '../../../lib/background-jobs.mjs';
export const GET:APIRoute=({locals})=>locals.admin?Response.json({transfers:transferList(),worker:jobs.health()},{headers:{'Cache-Control':'private, no-store'}}):new Response('Yetkisiz',{status:403});
export const POST:APIRoute=async({locals,request})=>{
 try{authorizeTransfer(locals,request);const body=JSON.parse((await readLimited(request,16384)).toString());if(!body||typeof body!=='object'||Array.isArray(body)||!['upload','export','finish','import','cancel','retry'].includes(body.action))throw new Error('Geçersiz aktarım işlemi.');
  const transfer=['export','upload'].includes(body.action)?await createTransfer(body,locals.admin):await changeTransfer(body);
  return Response.json({ok:true,transfer},{headers:{'Cache-Control':'private, no-store'}});
 }catch(error){return Response.json({ok:false,message:error instanceof SyntaxError?'İstek biçimi geçersiz.':error.status===403?'Oturum doğrulaması başarısız.':error.code?'İşlem başlatılamadı. Disk alanını ve iş kuyruğunu kontrol edin.':error.message||'İşlem tamamlanamadı.'},{status:error.status||400});}
};
