import type {MediaRow} from '../db-types';
import {all,one} from '../db.mjs';
import {mediaReferenceKey,referencedMedia} from '../asset-identity.mjs';

export function loadMediaUsage(media:MediaRow){
const keys=new Set(['/media/'+media.filename,media.original_url,media.cloudinary_url].filter(Boolean).map(mediaReferenceKey));
const usedIn=all('SELECT id,title,cover,content FROM posts').filter(post=>referencedMedia(post.cover,keys)||referencedMedia(post.content,keys));
return usedIn;
}

export function loadMediaItem(id:number){return Number.isSafeInteger(id)&&id>0?one<MediaRow>('SELECT * FROM media WHERE id=?',id):null;}

