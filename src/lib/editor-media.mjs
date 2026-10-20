// Shared, browser-safe serialization. Only supported provider URLs become embeds.
export const escapeMedia = value => String(value ?? '').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
export function parseMediaUrl(value){
 let url;try{url=new URL(String(value).trim());}catch{return null;}
 if(url.protocol!=='https:'||url.username||url.password||url.port)return null;
 const host=url.hostname.toLowerCase(),parts=url.pathname.split('/').filter(Boolean);
 let provider='',id='',hash='';
 if(['youtube.com','www.youtube.com','m.youtube.com','youtube-nocookie.com','www.youtube-nocookie.com'].includes(host)){
  id=parts[0]==='watch'?url.searchParams.get('v')||'':['shorts','embed','live'].includes(parts[0])?parts[1]||'':'';provider='youtube';
 }else if(host==='youtu.be'){id=parts[0]||'';provider='youtube';}
 else if(['vimeo.com','www.vimeo.com','player.vimeo.com'].includes(host)){
  id=host==='player.vimeo.com'&&parts[0]==='video'?parts[1]:parts[0];provider='vimeo';hash=url.searchParams.get('h')||(host!=='player.vimeo.com'&&parts.length===2?parts[1]:'')||'';
 }else if(['x.com','www.x.com','twitter.com','www.twitter.com','mobile.twitter.com'].includes(host)){
  id=parts[1]==='status'?parts[2]:parts[0]==='i'&&parts[1]==='web'&&parts[2]==='status'?parts[3]:'';provider='x';
 }
 if(provider==='youtube'&&!/^[\w-]{11}$/.test(id))return null;
 if(provider==='vimeo'&&(!/^\d{1,12}$/.test(id||'')||(hash&&!/^[a-f0-9]{6,64}$/i.test(hash))))return null;
 if(provider==='x'&&!/^\d{1,25}$/.test(id||''))return null;
 if(!provider)return null;
 const href=provider==='youtube'?`https://www.youtube.com/watch?v=${id}`:provider==='vimeo'?`https://vimeo.com/${id}${hash?'/'+hash:''}`:`https://x.com/i/web/status/${id}`;
 const src=provider==='youtube'?`https://www.youtube-nocookie.com/embed/${id}`:provider==='vimeo'?`https://player.vimeo.com/video/${id}${hash?'?h='+hash:''}`:null;
 return {provider,id,href,src};
}
export function mediaEmbedHtml(value){
 const media=parseMediaUrl(value);if(!media)return '';
 const label=media.provider==='x'?'X paylaşımı':media.provider==='vimeo'?'Vimeo videosu':'YouTube videosu';
 return `<figure class="arena-embed" data-media-url="${escapeMedia(media.href)}"><a href="${escapeMedia(media.href)}" target="_blank" rel="noopener noreferrer">${label}</a></figure>`;
}
export function mediaGalleryHtml(items){
 const valid=items.filter(item=>{try{const u=new URL(item.url,'https://arenaturka.com');return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}});
 if(!valid.length)return '';
 return '<div class="arena-gallery">'+valid.map(item=>`<figure><img src="${escapeMedia(item.url)}" alt="${escapeMedia(item.alt)}" loading="lazy" decoding="async">${item.caption?`<figcaption>${escapeMedia(item.caption)}</figcaption>`:''}</figure>`).join('')+'</div>';
}
