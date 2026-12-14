import {decodeHTML} from 'entities';

// Pure delivery/reference rules: importing this module performs no database or upload work.
// Compare asset identity across local aliases and managed delivery variants.
/** @param {unknown} value */
export function mediaReferenceKey(value){
 try{
  const url=new URL(decodeHTML(String(value)),'https://arenaturka.com');
  let path=decodeURIComponent(url.pathname);
  if(url.hostname==='res.cloudinary.com'&&path.includes('/image/upload/')){
   const [cloud,delivery]=path.split('/image/upload/');
   let parts=delivery.split('/');
   while(parts.length>1&&(/^(?:[a-z]{1,3}_|\$)/.test(parts[0])||/^v\d+$/.test(parts[0])))parts.shift();
   path=parts.join('/').replace(/\.(?:png|jpe?g|webp|gif|avif)$/i,'');
   return 'cloud:'+cloud+':'+path;
  }
  if(url.hostname==='media.arenaturka.com'&&/^\/media\/[a-f0-9]{24}\.(?:png|jpe?g|webp|gif|avif)$/i.test(path))return 'local:'+path;
  if(path.startsWith('/media/')&&['arenaturka.com','www.arenaturka.com','localhost','127.0.0.1'].includes(url.hostname))return 'local:'+path;
  return url.origin+path;
 }catch{return '';}
}
/** @param {unknown} text
 * @param {Set<string>} keys */
export function referencedMedia(text,keys){
 const source=decodeHTML(String(text||'')).replace(/\\\//g,'/');
 return [...source.matchAll(/(?:https?:)?\/\/[^\s"'<>\\]+|\/media\/[^\s"'<>\\,]+/g)].some(match=>keys.has(mediaReferenceKey(match[0].replace(/[,);]+$/,''))));
}
/** @param {unknown} value */
export function isCloudinaryUrl(value){
 try{const u=new URL(value);return u.protocol==='https:'&&u.hostname==='res.cloudinary.com'&&u.pathname.startsWith('/dr0lghkx2/image/upload/')&&!u.username&&!u.password;}catch{return false;}
}
/** @param {unknown} value */
export function isR2MediaUrl(value){
 try{const u=new URL(value);return u.protocol==='https:'&&u.hostname==='media.arenaturka.com'&&/^\/media\/[a-f0-9]{24}\.(?:png|jpe?g|webp|gif|avif)$/i.test(u.pathname)&&!u.username&&!u.password&&!u.search&&!u.hash;}catch{return false;}
}
/** @param {unknown} value */
export const isManagedMediaUrl=value=>isCloudinaryUrl(value)||isR2MediaUrl(value);
/** @param {{filename:string,original_url?:string|null,cloudinary_url?:string|null}} media */
export const mediaUrl=media=>isManagedMediaUrl(media.cloudinary_url)?media.cloudinary_url:isManagedMediaUrl(media.original_url)?media.original_url:'/media/'+media.filename;
/** @param {unknown} value */
export function validCover(value){return /^\/media\/[a-f0-9]{24}\.(png|jpg|gif|webp|avif)$/.test(value)||isManagedMediaUrl(value);}
