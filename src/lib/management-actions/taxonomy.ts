import {writeDatabase} from '../db-write.mjs';
import {retryDatabaseWrite} from '../database-admission.mjs';
import {reorderCategories,ensureCategoryOrder} from '../category-order.mjs';
import {saveTag,deleteTags} from '../tags.mjs';
import {one,run} from '../db.mjs';
import {slugify} from '../core.mjs';
import type {ManagementActionInput} from './types';

export async function taxonomyAction({redirect,form,action}:ManagementActionInput):Promise<Response | undefined>{
 if(action==='reorder-categories'){
  let order:unknown,previous:unknown;try{order=JSON.parse(String(form.get('order')));previous=JSON.parse(String(form.get('previous')));}catch{return new Response('Geçersiz kategori sıralaması.',{status:400});}
  const result=await retryDatabaseWrite(()=>reorderCategories(order,previous));if(result.error)return new Response(result.error,{status:result.status});
  return Response.json({ok:true,message:'Kategori sırası kaydedildi.'});
 }
 if(action==='save-tag'){
  const result=await writeDatabase(()=>saveTag(Object.fromEntries(form)));if(result.error)return new Response(result.error,{status:result.status});
  return redirect('/admin/etiketler?kaydedildi=1',303);
 }
 if(action==='delete-tag'||action==='delete-tags'){
  if(form.get('confirm')!=='yes')return new Response('Silme işlemini onaylayın.',{status:400});
  const result=await retryDatabaseWrite(()=>deleteTags(action==='delete-tag'?[form.get('id')]:form.getAll('ids')));
  if(result.error)return new Response(result.error,{status:result.status});
  return redirect('/admin/etiketler?silindi='+result.deleted,303);
 }
 if(action==='save-category'){
  const id=Number(form.get('id'))||0,name=String(form.get('name')||'').trim().slice(0,120),description=String(form.get('description')||'').slice(0,600);
  if(!name)return new Response('Kategori adı gerekli',{status:400});
  if(id&&!one('SELECT id FROM categories WHERE id=?',id))return new Response('Kategori bulunamadı',{status:404});
  const result=await writeDatabase(()=>{
  if(id)run('UPDATE categories SET name=?,description=? WHERE id=?',name,description,id);
  else{let slug=slugify(name);if(one('SELECT id FROM categories WHERE slug=?',slug))return new Response('Bu kategori zaten var',{status:409});run('INSERT INTO categories(name,description,slug) VALUES(?,?,?)',name,description,slug);ensureCategoryOrder({transaction:false});}
  });if(result)return result;
  return redirect('/admin/kategoriler?kaydedildi=1',303);
 }
}
