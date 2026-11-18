import {albumId} from './album-identity.mjs';
import {parseMediaUrl} from './editor-media.mjs';
import {runPassword} from './password-pool.mjs';
import sanitizeHtml from 'sanitize-html';
import { decodeHTML } from 'entities';
import { timingSafeEqual, randomBytes, createHash } from 'node:crypto';
import {SEO} from './site-config.mjs';
export const SITE = SEO.origin;
export const cleanHtml = value => sanitizeHtml(String(value || ''), {
  allowedTags: [...sanitizeHtml.defaults.allowedTags,'img','figure','figcaption','h1','h2','h3','h4','h5','h6','details','summary','video','source'],
  allowedAttributes: { ...sanitizeHtml.defaults.allowedAttributes, '*':['class','id','style'], a:['href','name','target','rel','aria-label'], figure:['class','data-media-url'], td:['colspan','rowspan'], th:['colspan','rowspan','scope'], img:['src','alt','width','height','loading','title'], video:['src','controls','poster'], source:['src','type'] },
  allowedSchemes: ['http','https','mailto'], allowProtocolRelative: false,
  allowedStyles: { '*': { 'text-align':[/^(left|right|center|justify)$/], 'font-weight':[/^(bold|normal|[1-9]00)$/], 'color':[/^#[\da-f]{3,8}$/i], 'width':[/^\d+(?:px|%)$/], 'max-width':[/^\d+(?:px|%)$/], 'height':[/^\d+(?:px|%)$/] } },
  transformTags: { div: (tag,attrs) => {const classes=String(attrs.class||'').split(/\s+/);if(!classes.includes('arena-album')&&!classes.some(c=>c.startsWith('arena-album-ref-')))return {tagName:tag,attribs:attrs};const id=albumId(attrs.class);return {tagName:tag,attribs:{class:id?'arena-album arena-album-ref-'+id:'arena-album'}};}, figure: (tag, attrs) => { const media=parseMediaUrl(attrs['data-media-url']); return {tagName:tag,attribs:media?{class:'arena-embed','data-media-url':media.href}:{class:attrs.class||''}}; }, a: sanitizeHtml.simpleTransform('a',{rel:'noopener noreferrer'}) },
});
export const plain = value => decodeHTML(sanitizeHtml(String(value || ''),{allowedTags:[],allowedAttributes:{}})).replace(/\s+/g,' ').trim();
export const searchable = value => plain(value).toLocaleLowerCase('tr').normalize('NFKD').replace(/[\u0300-\u036f]/g,'');
export const slugify = value => String(value).toLocaleLowerCase('tr').replace(/ı/g,'i').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,100) || 'yeni-yazi';
export const token = () => randomBytes(32).toString('hex');
export const digest = value => createHash('sha256').update(value).digest('hex');
export const hashPassword=(password,salt,options)=>runPassword('hash-legacy',{password,salt},options);
export const checkPassword=(password,stored,options)=>runPassword('verify-legacy',{password,stored},options);
export function safeEqual(a,b) { if(typeof a!=='string'||typeof b!=='string')return false;const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y); }
export function imageType(bytes) {
  const b=Buffer.from(bytes);
  if(b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'png';
  if(b[0]===255&&b[1]===216&&b[2]===255) return 'jpg';
  if(['GIF87a','GIF89a'].includes(b.subarray(0,6).toString())) return 'gif';
  if(b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP') return 'webp';
  if(['ftypavif','ftypavis'].includes(b.subarray(4,12).toString())) return 'avif';
  return null;
}

export function restoreYouTubeEmbeds(value){return String(value).replace(/<div\b[^>]*class=["'][^"']*\byt-embed\b[^"']*["'][^>]*data-youtube-id=["']([A-Za-z0-9_-]{11})["'][^>]*>([\s\S]*?)<\/div>/gi,(full,id,body)=>{const image=body.match(/<img\b[^>]*>/i);return image?'<figure class="arena-video"><a href="https://www.youtube.com/watch?v='+id+'" target="_blank" rel="noopener noreferrer" aria-label="Videoyu oynat">'+image[0]+'</a></figure>':full;});}
