import {one,run} from '../db.mjs';
import {retryDatabaseWrite} from '../database-admission.mjs';
import {withContentWrite,contentErrorResponse} from '../content-history.mjs';
import {savePage,changePageState,reorderPages,publishedPages} from '../pages.mjs';
import type {ManagementActionInput} from './types';

export async function pagesAction({request,redirect,form,action,admin}:ManagementActionInput):Promise<Response | undefined>{
 if(action==='reorder-pages'){
  let order:unknown,previous:unknown;try{order=JSON.parse(String(form.get('order')));previous=JSON.parse(String(form.get('previous')));}catch{return new Response('Geçersiz sayfa sıralaması.',{status:400});}
  const result=await retryDatabaseWrite(()=>reorderPages(order,previous));if(result.error)return contentErrorResponse(result);
  return Response.json({ok:true,message:'Sayfa sırası kaydedildi. Footer güncellendi.',links:publishedPages().filter(p=>p.footer_visible).map(p=>({slug:p.slug,title:p.title}))});
 }
 if(action==='set-page-footer'){
  const id=Number(form.get('id')),visible=form.get('footer_visible');
  if(!Number.isSafeInteger(id)||id<=0||!['0','1'].includes(String(visible)))return new Response('Geçersiz footer görünürlüğü.',{status:400});
  const result=await retryDatabaseWrite(()=>withContentWrite('page',id,form.get('version'),admin?.username,action,()=>{
   const page=one('SELECT status FROM pages WHERE id=?',id);
   if(!page)return {error:'Sayfa bulunamadı.',status:404};
   if(page.status==='trash')return {error:'Çöpteki sayfanın footer görünürlüğü değiştirilemez.',status:409};
   run('UPDATE pages SET footer_visible=?,updated_at=? WHERE id=?',Number(visible),Math.floor(Date.now()/1000),id);
   return {id};
  }));
  if(result.error)return contentErrorResponse(result);
  const target=String(form.get('return_to')||'');
  return redirect(/^\/admin\/sayfalar(?:\?[^\r\n#]*)?$/.test(target)?target:'/admin/sayfalar',303);
 }
 if(action==='save-page'){
  const result=await retryDatabaseWrite(()=>savePage(Object.fromEntries(form),{actor:admin?.username}));if(result.error)return contentErrorResponse(result);
  const location='/admin/sayfalar/'+result.id+'?kaydedildi=1';
  return request.headers.get('accept')?.includes('application/json')?Response.json({ok:true,saved:true,location,version:result.version,message:'Sayfa kaydedildi.'}):redirect(location,303);
 }
 if(['trash-page','restore-page','delete-page'].includes(action)){
  if(action==='delete-page'&&form.get('confirm')!=='yes')return new Response('Silme işlemini onaylayın.',{status:400});
  const result=await retryDatabaseWrite(()=>withContentWrite('page',Number(form.get('id')),form.get('version'),admin?.username,action,()=>changePageState(Number(form.get('id')),action)));if(result.error)return contentErrorResponse(result);
  return redirect('/admin/sayfalar'+(action==='restore-page'?'?durum=draft':action==='delete-page'?'?durum=trash':''),303);
 }
}
