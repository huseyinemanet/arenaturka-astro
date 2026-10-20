import {one} from './db.mjs';
import {mediaUrl} from './asset-identity.mjs';
import {cloudinaryVariantUrl} from './images.mjs';

// Resolve legacy local references without changing stored covers or original links.
export function mediaPreview(source,width=160){
 const filename=String(source||'').match(/^\/media\/([a-f0-9]{24}\.(?:png|jpg|gif|webp|avif))$/)?.[1];
 const media=filename?one('SELECT * FROM media WHERE filename=?',filename):null;
 return cloudinaryVariantUrl(media?mediaUrl(media):source,width)||source;
}
