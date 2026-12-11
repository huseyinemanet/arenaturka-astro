import {parseDocument} from 'htmlparser2';
import {findAll,textContent} from 'domutils';
import {parseMediaUrl} from './editor-media.mjs';
// Only an explicitly marked, valid YouTube embed replaces the cover. Stored
// content and the image used for social cards remain unchanged by rendering.
export function articleCoverVideo(content:string){
 const doc=parseDocument(content,{withStartIndices:true,withEndIndices:true});
 const figures=findAll(n=>n.name==='figure'&&(n.attribs.class||'').split(/\s+/).includes('article-cover-video'),doc.children);
 for(const figure of figures){
  const media=parseMediaUrl(figure.attribs['data-media-url']);
  if(media?.provider!=='youtube'||figure.startIndex===null||figure.endIndex===null)continue;
  return {video:{...media,title:textContent(figure).trim()||'YouTube videosu'},body:content.slice(0,figure.startIndex)+content.slice(figure.endIndex+1)};
 }
 return {video:null,body:content};
}
