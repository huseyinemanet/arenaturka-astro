import {writeDatabase} from '../db-write.mjs';
import {saveAlbum,deleteAlbum} from '../albums.mjs';
import {contentErrorResponse} from '../content-history.mjs';
import type {ManagementActionInput} from './types';
export async function albumsAction({request,redirect,form,action,now}:ManagementActionInput){
 let mediaIds;try{mediaIds=JSON.parse(String(form.get('media_ids')||'[]'));}catch{return new Response('Geçersiz görsel listesi.',{status:400});}
 if(action==='delete-album'&&form.get('confirm')!=='yes')return new Response('Silme işlemini onaylayın.',{status:400});
 const result=await writeDatabase(()=>action==='delete-album'?deleteAlbum(String(form.get('id')||''),form.get('version')):saveAlbum({id:String(form.get('id')||''),name:form.get('name'),mediaIds,version:Number(form.get('version')),now}),{signal:request.signal});
 if(result.error)return contentErrorResponse(result);
 return redirect(action==='delete-album'?'/admin/medya/albumler':'/admin/medya/albumler/'+result.id+'?kaydedildi=1',303);
}
