import {db} from '../db.mjs';
import {writeDatabase} from '../db-write.mjs';
import {emojiState,saveEmojiState,validateEmoji,emojiUpload} from '../emoji-settings.mjs';
import type {ManagementActionInput} from './types';
export async function emojisAction({form,action,redirect,request}:ManagementActionInput):Promise<Response>{
 let upload;try{if(action==='save-emoji')upload=await emojiUpload(form.get('image'));}catch(error){return new Response(error.message,{status:400});}
 const result=await writeDatabase(()=>{
  const state=emojiState();
  if(action==='reorder-emojis'){
   let order,previous;try{order=JSON.parse(String(form.get('order')));previous=JSON.parse(String(form.get('previous')));}catch{return {error:'Geçersiz sıra.',status:400};}
   const ids=state.items.map(e=>e.id);
   if(JSON.stringify(ids)!==JSON.stringify(previous))return {error:'Liste değişti. Sayfayı yenileyin.',status:409};
   if(!Array.isArray(order)||order.length!==ids.length||new Set(order).size!==ids.length||order.some(id=>!ids.includes(id)))return {error:'Geçersiz sıra.',status:400};
   state.items=order.map(id=>state.items.find(e=>e.id===id));
  }else{
   if(Number(form.get('revision'))!==state.revision)return {error:'Liste değişti. Sayfayı yenileyin.',status:409};
   const id=Number(form.get('id')),existing=state.items.find(e=>e.id===id);
   if(id&&!existing)return {error:'Emoji bulunamadı.',status:404};
   if(action==='delete-emoji'){
    if(!existing||form.get('confirm')!=='yes')return {error:'Silme işlemini onaylayın.',status:400};
    state.items=state.items.filter(e=>e.id!==id);
   }else{
    let fields;try{fields=validateEmoji(form,state.items);}catch(error){return {error:error.message,status:400};}
    if(!existing&&!upload)return {error:'Bir görsel seçin.',status:400};
    if(!existing&&state.items.length>=100)return {error:'En fazla 100 emoji eklenebilir.',status:400};
    const target=id||Math.max(0,...state.items.map(e=>e.id))+1;
    if(upload){db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING').run('emoji-image:'+upload.src,JSON.stringify({image:upload.image,ext:upload.ext}));}
    const asset=upload?{src:upload.src,ext:upload.ext}:{};
    const item={...existing,...fields,...asset,id:target,file:existing?.file||'custom-'+target,emoji:existing?.emoji||''};
    state.items=existing?state.items.map(e=>e.id===id?item:e):[...state.items,item];
   }
  }
  const active=new Set(state.items.map(e=>e.src));
  for(const row of db.prepare("SELECT key FROM settings WHERE key LIKE 'emoji-image:%'").all())if(!active.has(String(row.key).slice(12)))db.prepare('DELETE FROM settings WHERE key=?').run(row.key);
  saveEmojiState(state);return {ok:true};
 },{signal:request.signal});
 if(result.error)return new Response(result.error,{status:result.status});
 if(action==='reorder-emojis')return Response.json({ok:true,message:'Emoji sırası kaydedildi.'});
 return redirect('/admin/ayarlar/emojiler?kaydedildi=1',303);
}
