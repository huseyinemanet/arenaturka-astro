import {albumId} from './album-identity.mjs';
import {parseMediaUrl} from './editor-media.mjs';
import sanitizeHtml from 'sanitize-html';
import {decodeHTML} from 'entities';
import {Parser} from 'htmlparser2';

export const cleanHtml = value => sanitizeHtml(String(value || ''), {
  allowedTags: [...sanitizeHtml.defaults.allowedTags,'img','figure','figcaption','h1','h2','h3','h4','h5','h6','details','summary','video','source'],
  allowedAttributes: { ...sanitizeHtml.defaults.allowedAttributes, '*':['class','id','style'], a:['href','name','target','rel','aria-label'], figure:['class','data-media-url'], td:['colspan','rowspan'], th:['colspan','rowspan','scope'], img:['src','alt','width','height','loading','title'], video:['src','controls','poster'], source:['src','type'] },
  allowedSchemes: ['http','https','mailto'], allowedSchemesByTag: {a:['http','https','mailto','tel']}, allowProtocolRelative: false,
  allowedStyles: { '*': { 'text-align':[/^(left|right|center|justify)$/], 'font-weight':[/^(bold|normal|[1-9]00)$/], 'color':[/^#[\da-f]{3,8}$/i], 'width':[/^\d+(?:px|%)$/], 'max-width':[/^\d+(?:px|%)$/], 'height':[/^\d+(?:px|%)$/] } },
  transformTags: { strike:'s', div: (tag,attrs) => {const classes=String(attrs.class||'').split(/\s+/);if(!classes.includes('arena-album')&&!classes.some(c=>c.startsWith('arena-album-ref-')))return {tagName:tag,attribs:attrs};const id=albumId(attrs.class);return {tagName:tag,attribs:{class:id?'arena-album arena-album-ref-'+id:'arena-album'}};}, figure: (tag, attrs) => { const media=parseMediaUrl(attrs['data-media-url']); return {tagName:tag,attribs:media?{class:'arena-embed'+(media.provider==='youtube'&&String(attrs.class||'').split(/\s+/).includes('article-cover-video')?' article-cover-video':''),'data-media-url':media.href}:{class:attrs.class||''}}; }, a: sanitizeHtml.simpleTransform('a',{rel:'noopener noreferrer'}) },
});
export const plain = value => decodeHTML(sanitizeHtml(String(value || ''),{allowedTags:[],allowedAttributes:{}})).replace(/\s+/g,' ').trim();

const textSeparators=new Set(['br','p','div','h1','h2','h3','h4','h5','h6','li','blockquote','pre','tr','td','th','figure','figcaption']);
const hiddenTextTags=new Set(['script','style','template','noscript']);

export function contentText(html){
 const parts=[];
 let hiddenDepth=0;
 const parser=new Parser({
  onopentag(tag){
   if(hiddenTextTags.has(tag))hiddenDepth++;
   if(!hiddenDepth&&textSeparators.has(tag))parts.push(' ');
  },
  onclosetag(tag){
   if(hiddenTextTags.has(tag))hiddenDepth--;
   if(!hiddenDepth&&textSeparators.has(tag))parts.push(' ');
  },
  ontext(text){
   if(!hiddenDepth)parts.push(text);
  },
 });
 parser.end(html);
 return parts.join('').replace(/\s+/g,' ').trim();
}
