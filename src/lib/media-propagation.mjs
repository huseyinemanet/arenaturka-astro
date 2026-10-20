import {parseDocument} from 'htmlparser2';
import {findAll} from 'domutils';
import {all,one} from './db.mjs';
import {mediaReferenceKey} from './asset-identity.mjs';
const escape=value=>String(value).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const urls=m=>['/media/'+m.filename,m.original_url,m.cloudinary_url].filter(Boolean);
export function mediaAliases(media,library=all('SELECT * FROM media')){
 const keys=new Set(urls(media).map(mediaReferenceKey));
 // Include local aliases for duplicate library rows referring to the same asset.
 let changed=true;while(changed){changed=false;for(const row of library)if(urls(row).some(url=>keys.has(mediaReferenceKey(url))))for(const url of urls(row)){const key=mediaReferenceKey(url);if(!keys.has(key)){keys.add(key);changed=true;}}}
 return keys;
}
export function mediaMetadataForUrl(url){
 if(!url)return null;
 let filename='';try{const u=new URL(url,'https://arenaturka.com');if(u.pathname.startsWith('/media/')&&['arenaturka.com','www.arenaturka.com','localhost','127.0.0.1'].includes(u.hostname))filename=u.pathname.slice(7);}catch{}
 const direct=one('SELECT * FROM media WHERE filename=? OR cloudinary_url=? OR original_url=? ORDER BY id DESC LIMIT 1',filename,url,url);
 if(direct)return direct;
 const key=mediaReferenceKey(url);return all('SELECT * FROM media').find(m=>urls(m).some(value=>mediaReferenceKey(value)===key))||null;
}
// Apply offset patches, preserving all unrelated HTML byte for byte.
export function propagateMediaHtml(html,keys,{alt,caption}){
 const doc=parseDocument(html,{withStartIndices:true,withEndIndices:true});
 const patches=[],figures=new Set();
 for(const img of findAll(n=>n.name==='img',doc.children)){
  if(!keys.has(mediaReferenceKey(img.attribs.src||'')))continue;
  const raw=html.slice(img.startIndex,img.endIndex+1);
  const next=raw.replace(/\s+alt(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?(?=\s|\/?>)/gi,'').replace(/\s*\/?>$/,' alt="'+escape(alt)+'">');
  patches.push([img.startIndex,img.endIndex+1,next]);
  let figure=img.parent;while(figure&&figure.name!=='figure')figure=figure.parent;
  if(figure&&findAll(n=>n.name==='img',figure.children).length===1){
   if(figures.has(figure))continue;figures.add(figure);
   const captions=(figure.children||[]).filter(n=>n.name==='figcaption');
   for(const [index,node] of captions.entries())patches.push([node.startIndex,node.endIndex+1,index===0&&caption?'<figcaption>'+escape(caption)+'</figcaption>':'']);
   if(!captions.length&&caption){const end=html.lastIndexOf('</',figure.endIndex);patches.push([end,end,'<figcaption>'+escape(caption)+'</figcaption>']);}
  }else if(caption){
   // Include an image's link or picture wrapper so its click target stays intact.
   let target=img;while(['a','picture'].includes(target.parent?.name))target=target.parent;
   // Replace an enclosing image-only paragraph rather than nesting a block inside it.
   if(target.parent?.name==='p'&&target.parent.children.every(n=>n===target||n.type==='text'&&!n.data.trim())){
    const parent=target.parent,openEnd=html.indexOf('>',parent.startIndex)+1,closeStart=html.lastIndexOf('</',parent.endIndex);
    patches.push([parent.startIndex,openEnd,'<figure>'],[closeStart,parent.endIndex+1,'<figcaption>'+escape(caption)+'</figcaption></figure>']);
   }else if(target.parent?.name==='p'){
    patches.push([target.startIndex,target.startIndex,'</p><figure>'],[target.endIndex+1,target.endIndex+1,'<figcaption>'+escape(caption)+'</figcaption></figure><p>']);
   }else patches.push([target.startIndex,target.startIndex,'<figure>'],[target.endIndex+1,target.endIndex+1,'<figcaption>'+escape(caption)+'</figcaption></figure>']);
  }
 }
 patches.sort((a,b)=>b[0]-a[0]||b[1]-a[1]||Number(b[2].endsWith('<figure>'))-Number(a[2].endsWith('<figure>')));for(const [start,end,text] of patches)html=html.slice(0,start)+text+html.slice(end);
 return html;
}
