import {writeDatabase} from '../db-write.mjs';
import {retryDatabaseWrite} from '../database-admission.mjs';
import {reorderCategories,ensureCategoryOrder} from '../category-order.mjs';
import {saveTag,deleteTags} from '../tags.mjs';
import {db,one,run} from '../db.mjs';
import {categoryCoverSuggestions,categoryCoverUrl} from '../category-cover-suggestions';
import {fetchRemoteImage,RemoteImageError} from '../remote-image.mjs';
import {uploadLimitMB} from '../site-settings.mjs';
import {MediaStoreError,storeImage} from '../media-store.mjs';
import {slugify} from '../core.mjs';
import type {ManagementActionInput} from './types';

export async function taxonomyAction({redirect,form,action,now}:ManagementActionInput):Promise<Response | undefined>{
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
  const file=form.get('cover_file');
  const localOnly=process.env.ARENA_LOCAL_PREVIEW==='1'&&process.env.SITE_ENV==='staging';
  let coverId:number|null|undefined=form.get('remove_cover')==='1'?null:undefined;
  if(file&&typeof file!=='string'&&file.size){
   if(file.size>uploadLimitMB()*1024*1024)return new Response('Kapak görseli en fazla '+uploadLimitMB()+' MB olabilir.',{status:400});
   try{coverId=(await storeImage(Buffer.from(await file.arrayBuffer()),{alt:name,now,localOnly})).item.id;}
   catch(error){if(error instanceof MediaStoreError)return new Response(error.message,{status:error.status});throw error;}
  }
  else if(form.get('cover_suggestion')){
   const suggestion=String(form.get('cover_suggestion'));
   const existingCategory=id?one<{name:string}>('SELECT name FROM categories WHERE id=?',id):null;
   if(!existingCategory||!categoryCoverSuggestions(existingCategory.name).includes(suggestion))return new Response('Kapak önerisi artık kullanılamıyor.',{status:409});
   try{
    const image=await fetchRemoteImage(categoryCoverUrl(suggestion),{maxBytes:uploadLimitMB()*1024*1024,maxRedirects:0});
    coverId=(await storeImage(image.bytes,{alt:name,now,localOnly})).item.id;
   }catch(error){
    if(error instanceof MediaStoreError||error instanceof RemoteImageError)return new Response(error.message,{status:error.status});
    throw error;
   }
  }
  const result=await retryDatabaseWrite(()=>{
   db.exec('BEGIN IMMEDIATE');
   try{
    let categoryId=id;
    const slug=slugify(name);
    if(id&&!one('SELECT id FROM categories WHERE id=?',id)){db.exec('ROLLBACK');return new Response('Kategori bulunamadı',{status:404});}
    if(!id&&one('SELECT id FROM categories WHERE slug=?',slug)){db.exec('ROLLBACK');return new Response('Bu kategori zaten var',{status:409});}
    if(id)run('UPDATE categories SET name=?,description=? WHERE id=?',name,description,id);
    else{
     categoryId=Number(run('INSERT INTO categories(name,description,slug) VALUES(?,?,?)',name,description,slug).lastInsertRowid);
     ensureCategoryOrder({transaction:false});
    }
    if(coverId===null)run('DELETE FROM category_covers WHERE category_id=?',categoryId);
    else if(coverId!==undefined)run('INSERT INTO category_covers(category_id,media_id) VALUES(?,?) ON CONFLICT(category_id) DO UPDATE SET media_id=excluded.media_id WHERE media_id<>excluded.media_id',categoryId,coverId);
    db.exec('COMMIT');
   }catch(error){db.exec('ROLLBACK');throw error;}
  });if(result)return result;
  return redirect('/admin/kategoriler?kaydedildi=1',303);
 }
}
