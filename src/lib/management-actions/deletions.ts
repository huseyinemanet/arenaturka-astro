import {writeDatabase} from '../db-write.mjs';
import {retryDatabaseWrite} from '../database-admission.mjs';
import {withMemberWrite} from '../member-identity.mjs';
import {withContentWrite,contentErrorResponse} from '../content-history.mjs';
import {deletePost,deleteMember,deleteComment,deleteCategory} from '../delete-content.mjs';
import {deleteMedia} from '../delete-media.mjs';
import {deleteErrors} from '../error-log.mjs';
import type {ManagementActionInput} from './types';

export async function deletionsAction({redirect,form,action,admin}:ManagementActionInput):Promise<Response | undefined>{
 if(['delete-category' ,'delete-media'].includes(action)){
  if(form.get('confirm')!=='yes')return new Response('Silme işlemini onaylayın.',{status:400});
  const result=action==='delete-category'?await retryDatabaseWrite(()=>deleteCategory(Number(form.get('id')),Number(form.get('transfer_category_id')||0))):await retryDatabaseWrite(()=>deleteMedia(Number(form.get('id'))));
  if(result.error)return contentErrorResponse(result);
  return redirect(action==='delete-category'?'/admin/kategoriler':'/admin/medya',303);
 }
 if(action==='delete-comment'){
  if(form.get('confirm')!=='yes')return new Response('Silme işlemini onaylayın.',{status:400});
  const result=await writeDatabase(()=>deleteComment(Number(form.get('id')),String(form.get('origin')||'')));
  if(result.error)return contentErrorResponse(result);
  return redirect('/admin/yorumlar',303);
 }
 if(['delete-post','delete-member'].includes(action)){
  if(form.get('confirm')!=='yes')return new Response('Silme işlemini onaylayın.',{status:400});
  const result=action==='delete-post'?await retryDatabaseWrite(()=>withContentWrite('post',Number(form.get('id')),form.get('version'),admin?.username,'delete',()=>deletePost(Number(form.get('id')),{transaction:false}))):await retryDatabaseWrite(()=>withMemberWrite(Number(form.get('id')),form.get('version'),'admin:'+admin.username,'admin-delete',()=>deleteMember(Number(form.get('id')),Number(form.get('transfer_to')||0),{transaction:false})));
  if(result.error)return contentErrorResponse(result);
  return redirect(action==='delete-post'?'/admin/haberler':'/admin/uyeler',303);
 }
 if(action==='delete-errors'){
  if(form.get('confirm')!=='yes')return new Response('Silme işlemini onaylayın.',{status:400});
  if(form.get('confirm')!=='yes')return new Response('Silme işlemini onaylayın.',{status:400});
  const scope=String(form.get('scope')||'selected');
  if(!['selected','all'].includes(scope))return new Response('Geçersiz kapsam',{status:400});
  const through=Number(form.get('through'));
  if(scope==='all'&&(!Number.isSafeInteger(through)||through<1))return new Response('Geçersiz kayıt sınırı',{status:400});
  const count=await writeDatabase(()=>deleteErrors(scope==='selected'?form.getAll('ids'):[],scope==='all'?through:0));
  return redirect('/admin/hata-kaydi?silindi='+count,303);
 }
}
