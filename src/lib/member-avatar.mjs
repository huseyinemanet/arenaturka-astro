import {avatarPreset,selectedAvatarPreset} from './avatar-presets.mjs';
import {writeDatabase} from './db-write.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {one,run,DATA_DIR} from './db.mjs';
import {digest,imageType} from './core.mjs';
import {uploadImage} from './media.mjs';
import {mediaUrl,isManagedMediaUrl,isR2MediaUrl} from './asset-identity.mjs';
import {cloudinaryVariantUrl} from './images.mjs';

export const MEMBER_AVATAR_MAX_BYTES=2*1024*1024;
export function customMemberAvatar(id,thumbnail=false){
 const preset=avatarPreset(selectedAvatarPreset(id));
 if(preset)return thumbnail?preset.thumbnail:preset.src;
 const media=one('SELECT media.* FROM member_avatars a JOIN media ON media.id=a.media_id WHERE a.member_id=?',id);
 if(!media)return null;
 const url=mediaUrl(media);
 return cloudinaryVariantUrl(url,thumbnail?96:320)||url;
}
export async function storeMemberAvatar(file,{upload=uploadImage,now=Math.floor(Date.now()/1000)}={}){
 if(!file||typeof file==='string'||!file.size||file.size>MEMBER_AVATAR_MAX_BYTES)return {error:'En fazla 2 MB boyutunda bir görsel seç.',status:400};
 const bytes=Buffer.from(await file.arrayBuffer()),ext=imageType(bytes);
 if(!ext)return {error:'PNG, JPG, WebP, GIF veya AVIF biçiminde bir görsel seç.',status:400};
 const hash=digest(bytes),existing=one('SELECT * FROM media WHERE sha256=? ORDER BY id LIMIT 1',hash);
 const filename=existing?.filename||hash.slice(0,24)+'.'+ext;
 let url=existing?mediaUrl(existing):null;
 const wantsR2=process.env.MEDIA_STORAGE_PROVIDER==='r2';
 if(!isManagedMediaUrl(url)||(wantsR2&&!isR2MediaUrl(url))){
  try{url=await upload(bytes,{hash,mime:'image/'+(ext==='jpg'?'jpeg':ext)});}catch{return {error:'Avatar yüklenemedi. Lütfen tekrar dene.',status:502};}
 }
 if(!isManagedMediaUrl(url))return {error:'Avatar yüklenemedi. Lütfen tekrar dene.',status:502};
 await mkdir(join(DATA_DIR,'media'),{recursive:true});await writeFile(join(DATA_DIR,'media',filename),bytes);
 await writeDatabase(()=>{
 run('INSERT OR IGNORE INTO media(filename,sha256,mime,size,created_at,alt) VALUES(?,?,?,?,?,?)',filename,hash,'image/'+(ext==='jpg'?'jpeg':ext),file.size,now,'Üye avatarı');
 run('UPDATE media SET cloudinary_url=? WHERE filename=?',url,filename);
 });
 return {id:one('SELECT id FROM media WHERE filename=?',filename).id};
}
