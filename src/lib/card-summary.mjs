import sanitizeHtml from 'sanitize-html';
import {decodeHTML} from 'entities';
export function cardSummary(content,excerpt){
 const text=decodeHTML(sanitizeHtml(String(content||''),{allowedTags:[],allowedAttributes:{}})).replace(/\s+/g,' ').trim();
 return {words:text.split(/\s+/).filter(Boolean).length,excerpt:excerpt&&excerpt!==text.slice(0,230)?excerpt:text.split(/\s+/).slice(0,20).join(' ')+'…'};
}
