import {mediaUrl} from './asset-identity.mjs';
import {cloudinaryVariantUrl} from './images.mjs';

// Pure, public API/picker projection; upload credentials and database fields stay out.
/** @param {Pick<import('./db-types').MediaRow,'id'|'filename'|'alt'> & Partial<Pick<import('./db-types').MediaRow,'title'|'caption'|'original_url'|'cloudinary_url'>>} m
 * @returns {import('./render-models').MediaItem} */
export function mediaSelection(m){return {id:m.id,name:m.filename,alt:m.alt,title:m.title||'',caption:m.caption||'',url:mediaUrl(m),thumbnail:cloudinaryVariantUrl(mediaUrl(m),320)||mediaUrl(m)};}
