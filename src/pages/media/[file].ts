import type {MediaRow} from '../../lib/db-types';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {DATA_DIR,one} from '../../lib/db.mjs';
import {mediaUrl,isManagedMediaUrl} from '../../lib/asset-identity.mjs';
export const GET=async({params,redirect})=>{
 const name=params.file;if(!/^[a-f0-9]{24}\.(png|jpg|gif|webp|avif)$/.test(name))return new Response(null,{status:404});
 const media=one<MediaRow>('SELECT * FROM media WHERE filename=?',name);
 if(media&&isManagedMediaUrl(mediaUrl(media)))return redirect(mediaUrl(media),302);
 try{const body=await readFile(join(DATA_DIR,'media',name));const ext=name.split('.').pop();return new Response(body,{headers:{'Content-Type':'image/'+(ext==='jpg'?'jpeg':ext),'Cache-Control':'public, max-age=31536000, immutable'}});}catch{return new Response(null,{status:404});}
};
