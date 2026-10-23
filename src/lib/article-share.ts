import {canonicalURL} from './urls.mjs';

export function articleShareLinks(title:string,url:string){
 // Strip request-only state: share the article's canonical path, including from comment/preview views.
 const canonical=canonicalURL(new URL(url).pathname.replace(/\/yorumlar(?:\/sayfa\/[1-9]\d*)?\/?$/,''));
 const heading=title.replace(/[\r\n]+/g,' ').trim();
 const encodedURL=encodeURIComponent(canonical),encodedTitle=encodeURIComponent(heading);
 return [
  {icon:'twitter',label:'X’te paylaş',href:`https://x.com/intent/tweet?url=${encodedURL}&text=${encodedTitle}`,external:true},
  {icon:'facebook',label:'Facebook’ta paylaş',href:`https://www.facebook.com/sharer/sharer.php?u=${encodedURL}`,external:true},
  {icon:'whatsapp',label:'WhatsApp’ta paylaş',href:`https://wa.me/?text=${encodeURIComponent(heading+'\n'+canonical)}`,external:true},
  {icon:'telegram',label:'Telegram’da paylaş',href:`https://t.me/share/url?url=${encodedURL}&text=${encodedTitle}`,external:true},
  {icon:'mail',label:'E-posta ile paylaş',href:`mailto:?subject=${encodedTitle}&body=${encodeURIComponent(heading+'\n\n'+canonical)}`,external:false},
 ];
}
