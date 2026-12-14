import {writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {one,run,DATA_DIR} from './db.mjs';
import {writeDatabase} from './db-write.mjs';
import {digest,imageType} from './core.mjs';
import {uploadImage} from './media.mjs';
import {mediaUrl,isManagedMediaUrl,isR2MediaUrl} from './asset-identity.mjs';
import {mediaSelection} from './media-view.mjs';

export class MediaStoreError extends Error{
 /** @param {string} message @param {number} status @param {string} code */
 constructor(message,status,code){super(message);this.name='MediaStoreError';this.status=status;this.code=code;}
}

/**
 * Shared library write for uploaded and imported images. The bytes are
 * content-addressed: an identical file reuses its media row and managed asset.
 * The network upload happens before, never inside, the database write.
 * @param {Uint8Array} bytes
 * @param {{alt:string,now:number,upload?:typeof uploadImage,localOnly?:boolean}} options
 */
export async function storeImage(bytes,{alt,now,upload=uploadImage,localOnly=false}){
 const ext=imageType(bytes);
 if(!ext)throw new MediaStoreError('PNG, JPG, GIF, WebP veya AVIF yükleyin',400,'not_image');
 const hash=digest(bytes),existing=one('SELECT * FROM media WHERE sha256=? ORDER BY id LIMIT 1',hash);
 const filename=existing?.filename||hash.slice(0,24)+'.'+ext,mime='image/'+(ext==='jpg'?'jpeg':ext);
 let cloudUrl=existing?mediaUrl(existing):null;
 const wantsR2=process.env.MEDIA_STORAGE_PROVIDER==='r2';
 if(!localOnly&&(!isManagedMediaUrl(cloudUrl)||(wantsR2&&!isR2MediaUrl(cloudUrl)))){
  try{cloudUrl=await upload(bytes,{hash,mime});}
  catch{throw new MediaStoreError('Görsel medya deposuna yüklenemedi. Lütfen tekrar deneyin.',502,'upload_failed');}
 }
 // Retain a local recovery copy alongside the managed CDN asset.
 await mkdir(join(DATA_DIR,'media'),{recursive:true});await writeFile(join(DATA_DIR,'media',filename),bytes);
 await writeDatabase(()=>{
  run('INSERT OR IGNORE INTO media(filename,sha256,mime,size,created_at,alt) VALUES(?,?,?,?,?,?)',filename,hash,mime,bytes.length,now,String(alt).slice(0,300));
  if(!localOnly)run('UPDATE media SET cloudinary_url=? WHERE filename=?',cloudUrl,filename);
 });
 return {existing:!!existing,item:mediaSelection(one('SELECT * FROM media WHERE filename=?',filename))};
}
