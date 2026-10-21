import {parseDocument} from 'htmlparser2';
import {findAll,getOuterHTML} from 'domutils';
import {escapeMedia} from './editor-media.mjs';
import {ALBUM_ID,albumId} from './album-identity.mjs';
export {ALBUM_ID,albumId} from './album-identity.mjs';
export function albumNodes(doc){return findAll(n=>n.type==='tag'&&String(n.attribs?.class||'').split(/\s+/).includes('arena-album'),doc.children);}
export function albumReferences(html){return [...new Set(albumNodes(parseDocument(String(html))).map(n=>albumId(n.attribs.class)).filter(Boolean))];}
export function mapAlbumBlocks(html,render){
 if(!String(html).includes('arena-album'))return String(html);
 const doc=parseDocument(String(html));
 // Replace inner blocks first so malformed nesting cannot escape canonicalization.
 for(const node of albumNodes(doc).reverse()){
  const replacement=parseDocument(render(albumId(node.attribs.class),node)).children;
  const siblings=node.parent?.children;if(!siblings)continue;
  const index=siblings.indexOf(node);siblings.splice(index,1,...replacement);for(const child of replacement)child.parent=node.parent;
 }
 return doc.children.map(n=>getOuterHTML(n,{encodeEntities:'utf8'})).join('');
}
export function albumHtml(album,{runtime=false}={}){
 const items=album.items||[],count=items.length;if(!count||!ALBUM_ID.test(album.id))return '';
 const e=escapeMedia;
 const grid=items.slice(0,6).map((item,index)=>`<figure><a href="${e(item.url)}"${runtime?` data-album-index="${count>6&&index===5?6:index}"`:''} aria-label="${e(item.alt||album.name)} · Büyüt"><img src="${e(item.thumbnail||item.url)}" alt="${e(item.alt)}" width="480" height="300" loading="lazy" decoding="async" data-optimized-image="1">${index===5&&count>6?`<span class="arena-album-more">+${count-6} fotoğraf</span>`:''}</a></figure>`).join('');
 const payload=runtime?`<template class="arena-album-data">${e(JSON.stringify(items.map(({url,thumbnail,alt,caption})=>({url,thumbnail,alt,caption}))))}</template>`:'';
 return `<div class="arena-album arena-album-ref-${album.id}"><p class="arena-album-heading">${e(album.name)} <span>· ${count} fotoğraf</span></p><div class="arena-gallery arena-album-grid arena-album-count-${Math.min(count,3)}">${grid}</div>${payload}</div>`;
}
