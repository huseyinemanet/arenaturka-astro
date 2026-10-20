import {writeDatabase} from '../db-write.mjs';
import {retryDatabaseWrite} from '../database-admission.mjs';
import type {MediaRow} from '../db-types';
import {mediaHistory} from '../media-history.mjs';
import {saveMediaMetadata,rollbackMediaPropagation} from '../media-metadata.mjs';
import {uploadLimitMB} from '../site-settings.mjs';
import {uploadImage} from '../media.mjs';
import {mediaUrl,isCloudinaryUrl} from '../asset-identity.mjs';
import {mediaSelection} from '../media-view.mjs';
import {one,run,DATA_DIR} from '../db.mjs';
import {digest,imageType} from '../core.mjs';
import {writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import type {ManagementActionInput} from './types';

export async function mediaAction({request,redirect,form,action,now,admin}:ManagementActionInput):Promise<Response | undefined>{
 if(['save-media','restore-media-revision','rollback-media-propagation'].includes(action)){
  if(action!=='save-media'&&form.get('confirm')!=='yes')return new Response('Geri alma işlemini onaylayın.',{status:400});
  let values=Object.fromEntries(form);
  if(action==='restore-media-revision'){
   const revision=mediaHistory(Number(form.get('id'))).find(row=>row.version===Number(form.get('target_version')));
   if(!revision)return new Response('Bu görsel sürümü bulunamadı.',{status:404});
   values={...values,...revision.snapshot};
  }
  const result=action==='rollback-media-propagation'?await retryDatabaseWrite(()=>rollbackMediaPropagation(values)):await retryDatabaseWrite(()=>saveMediaMetadata(values,{actor:admin?.username,operation:action==='save-media'?'save':'restore'}));
  if(result.error)return Response.json({...result,message:result.error,ok:false},{status:result.status});
  const location='/admin/medya/'+result.id+'?kaydedildi=1';
  const message=action==='rollback-media-propagation'?'Yayılımı güvenle geri alma işlemi sıraya alındı. Sonucu arka plan işlemlerinden izleyin.':action==='restore-media-revision'?'Görselin geçmiş sürümü kaydedildi. Haber güncellemeleri sıraya alındı.':'Görsel bilgileri kaydedildi. Haber güncellemeleri sıraya alındı.';
  if(request.headers.get('accept')?.includes('application/json'))return Response.json({ok:true,saved:true,job:result.job,location,message},{status:202});
  return redirect(location,303);
 }
 if(action==='upload-media'){
  const json=request.headers.get('accept')?.includes('application/json');
  const fail=(error:string,status:number)=>json?Response.json({error},{status}):new Response(error,{status});
  const file=form.get('file');if(!file||typeof file==='string'||file.size>uploadLimitMB()*1024*1024||!file.size)return fail('En fazla '+uploadLimitMB()+' MB görsel yükleyin',400);
  const bytes=Buffer.from(await file.arrayBuffer()),ext=imageType(bytes);if(!ext)return fail('PNG, JPG, GIF, WebP veya AVIF yükleyin',400);
  const hash=digest(bytes),existing=one<MediaRow>('SELECT * FROM media WHERE sha256=? ORDER BY id LIMIT 1',hash);
  const filename=existing?.filename||hash.slice(0,24)+'.'+ext;
  let cloudUrl=existing?mediaUrl(existing):null;
  if(!isCloudinaryUrl(cloudUrl)){try{cloudUrl=await uploadImage(bytes,{hash,mime:'image/'+(ext==='jpg'?'jpeg':ext)});}catch{return fail('Görsel Cloudinary’ye yüklenemedi. Lütfen tekrar deneyin.',502);}}
  // Retain a local recovery copy alongside the Cloudinary asset.
  await mkdir(join(DATA_DIR,'media'),{recursive:true});await writeFile(join(DATA_DIR,'media',filename),bytes);
 await writeDatabase(()=>{
  run('INSERT OR IGNORE INTO media(filename,sha256,mime,size,created_at,alt) VALUES(?,?,?,?,?,?)',filename,hash,'image/'+(ext==='jpg'?'jpeg':ext),file.size,now,String(form.get('alt')||file.name).slice(0,300));
  run('UPDATE media SET cloudinary_url=? WHERE filename=?',cloudUrl,filename);
 });
  if(json)return Response.json({item:mediaSelection(one<MediaRow>('SELECT * FROM media WHERE filename=?',filename))},{status:existing?200:201,headers:{'Cache-Control':'private, no-store'}});
  return redirect('/admin/medya?yuklendi=1',303);
 }
}
