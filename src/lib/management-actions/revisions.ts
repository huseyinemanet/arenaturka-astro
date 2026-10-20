import {retryDatabaseWrite} from '../database-admission.mjs';
import {contentErrorResponse} from '../content-history.mjs';
import {one} from '../db.mjs';
import {savePage} from '../pages.mjs';
import {contentAction} from './content';
import type {ManagementActionInput} from './types';
export async function revisionsAction(input:ManagementActionInput):Promise<Response | undefined>{
 if(input.action!=='restore-content-revision')return;
 const {form,admin,request,redirect}=input,kind=String(form.get('kind')),id=Number(form.get('id')),target=Number(form.get('target_version'));
 if(form.get('confirm')!=='yes')return new Response('Geri alma işlemini onaylayın.',{status:400});
 if(!['post','page'].includes(kind)||!Number.isSafeInteger(id)||id<1||!Number.isSafeInteger(target)||target<1)return new Response('Geçersiz içerik sürümü.',{status:400});
 const row=one<{snapshot:string}>('SELECT snapshot FROM content_revisions WHERE kind=? AND entity_id=? AND version=?',kind,id,target);
 if(!row)return new Response('Bu içerik sürümü bulunamadı.',{status:404});
 const snapshot=JSON.parse(row.snapshot);
 const restored=new FormData();for(const [key,value] of Object.entries(snapshot))if(key!=='tags')restored.set(key,String(value??''));
 restored.set('id',String(id));restored.set('version',String(form.get('version')||''));restored.set('status','draft');
 if(kind==='post'){
  restored.set('action','save-post');restored.set('tag_picker','1');for(const tag of snapshot.tags||[])restored.append('tag_ids',String(tag));
  return contentAction({...input,action:'save-post',form:restored},{restoring:true});
 }
 const result=await retryDatabaseWrite(()=>savePage(Object.fromEntries(restored),{restoring:true,actor:admin?.username}));
 if(result.error)return contentErrorResponse(result);
 const location='/admin/sayfalar/'+id+'?kaydedildi=1';
 return request.headers.get('accept')?.includes('application/json')?Response.json({ok:true,saved:true,location,version:result.version,message:'Önceki sürüm yeni taslak olarak geri yüklendi.'}):redirect(location,303);
}
