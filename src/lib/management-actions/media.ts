import {retryDatabaseWrite} from '../database-admission.mjs';
import {mediaHistory} from '../media-history.mjs';
import {saveMediaMetadata,rollbackMediaPropagation} from '../media-metadata.mjs';
import {uploadLimitMB} from '../site-settings.mjs';
import {storeImage,MediaStoreError} from '../media-store.mjs';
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
  const bytes=Buffer.from(await file.arrayBuffer());
  let stored;
  try{stored=await storeImage(bytes,{alt:String(form.get('alt')||file.name),now});}
  catch(error){if(error instanceof MediaStoreError)return fail(error.message,error.status);throw error;}
  if(json)return Response.json({item:stored.item},{status:stored.existing?200:201,headers:{'Cache-Control':'private, no-store'}});
  return redirect('/admin/medya?yuklendi=1',303);
 }
}
