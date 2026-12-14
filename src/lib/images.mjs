import {decodeHTML} from 'entities';
import {isR2MediaUrl} from './asset-identity.mjs';
export const EMPTY_IMAGE='data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
const hiddenMedia={desktop:'(max-width: 1399.98px)',tablet:'(max-width: 809.98px), (min-width: 1400px)',mobile:'(min-width: 810px)'};
const encode=value=>String(value).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
const read=(tag,name)=>{const m=tag.match(new RegExp('(?:\\s)'+name+'\\s*=\\s*(["\\\'])(.*?)\\1','i'));return m?decodeHTML(m[2]):null;};
const remove=(tag,name)=>tag.replace(new RegExp('\\s'+name+'\\s*=\\s*(["\\\']).*?\\1','gi'),'');
export function cloudinaryVariantUrl(source,width){
 let url;try{url=new URL(source);}catch{return null;}
 if(![96,160,320,480,640,960,1280,1600].includes(width))return null;
 if(isR2MediaUrl(url.href))return 'https://media.arenaturka.com/cdn-cgi/image/width='+width+',format=auto,quality=82,onerror=redirect'+url.pathname;
 if(url.protocol!=='https:'||url.hostname!=='res.cloudinary.com'||!url.pathname.startsWith('/dr0lghkx2/image/upload/'))return null;
 const start='/dr0lghkx2/image/upload/',tail=url.pathname.slice(start.length),version=tail.match(/(?:^|\/)v\d+\//);
 const split=version?version.index+(tail[version.index]==='/'?1:0):0;
 url.pathname=start+tail.slice(0,split)+'c_limit,w_'+width+',f_webp,q_auto:good/'+tail.slice(split);url.search='';url.hash='';return url.href;
}
export function optimizeImages(html,{variant='tablet',lookup=()=>null,priority=false}={}){
 let imageIndex=0;
 return html.replace(/<img\b[^>]*>/gi,tag=>{
  if(/data-optimized-image=/.test(tag))return tag;
  const src=read(tag,'src');if(!src)return tag;
  const original=lookup(src)||src,cloud=cloudinaryVariantUrl(original,640);
  const fallback=src==='/tema/assets/6bdcba94dbe4f7df.png';
  if(!cloud&&!fallback)return tag;
  const role=read(tag,'data-image-role')||'content';
  const widths=role==='sidebar'?[96,160]:[320,480,640,960,1280];
  const url=w=>fallback?'/tema/images/fallback-'+w+'.webp':cloudinaryVariantUrl(original,w);
  const sizes=role==='sidebar'?'64px':role==='card'?'(max-width: 809.98px) calc(100vw - 40px), 300px':role==='feature-small'?'(max-width: 809.98px) calc(100vw - 40px), (max-width:1399.98px) calc((100vw - 224px)/3), 400px':role==='feature'?'(max-width: 809.98px) calc(100vw - 40px), (max-width:1399.98px) calc((100vw - 192px)/2), 620px':'(max-width:809.98px) calc(100vw - 40px), (max-width:1399.98px) calc((100vw - 160px)*.68), 840px';
  const high=priority&&['feature','hero','card'].includes(role)&&imageIndex===0;imageIndex++;
  for(const attr of ['src','srcset','sizes','decoding','loading','fetchpriority'])tag=remove(tag,attr);
  tag=tag.replace(/\s*\/?\s*>$/,' src="'+encode(url(role==='sidebar'?160:640))+'" srcset="'+widths.map(w=>encode(url(w))+' '+w+'w').join(', ')+'" sizes="'+encode(sizes)+'" decoding="async" loading="'+(high?'eager':'lazy')+'" fetchpriority="'+(high?'high':'low')+'" data-optimized-image="1">');
  // A hidden layout variant selects a tiny inline image instead of another network image.
  if(variant==='shared')return tag;
  return '<picture class="optimized-picture"><source media="'+hiddenMedia[variant]+'" srcset="'+EMPTY_IMAGE+'">'+tag+'</picture>';
 });
}
