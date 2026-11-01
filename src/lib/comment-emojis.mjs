import {parseDocument} from 'htmlparser2';
import {getOuterHTML} from 'domutils';
import {publicEmojis} from './emoji-settings.mjs';
const escape=text=>text.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[char]));
const build=()=>{const emojis=publicEmojis().flatMap(e=>[e,...e.aliases.map(code=>({...e,code}))]);const byCode=new Map(emojis.map(emoji=>[emoji.code,emoji]));
const pattern=new RegExp('(^|\\s)('+emojis.map(emoji=>emoji.code).sort((a,b)=>b.length-a.length).map(code=>code.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')+')(?=\\s|$)','g');return {byCode,pattern};};
// Transform only comment text; URLs, existing images and code remain intact.
export function renderCommentEmojis(html){
 const {byCode,pattern}=build();
 const doc=parseDocument(String(html));
 const renderText=text=>{let output='',last=0;for(const match of text.matchAll(pattern)){const emoji=byCode.get(match[2]);if(!emoji)continue;const start=match.index+match[1].length;output+=escape(text.slice(last,start))+'<img class="comment-emoji" src="'+escape(emoji.src)+'" alt="'+escape(emoji.code)+'" title="'+escape(emoji.tooltip||emoji.label)+'" width="18" height="18" loading="lazy" style="display:inline-block;width:1.2em;height:1.2em;vertical-align:-.2em;margin:0 .2em"/>';last=start+match[2].length;}return output+escape(text.slice(last));};
 const render=node=>{
  if(node.type==='text')return renderText(node.data);
  if(!node.children?.length||['a','code','pre','script','style'].includes(node.name))return getOuterHTML(node,{encodeEntities:'utf8'});
  const raw=getOuterHTML(node,{encodeEntities:'utf8'}),open=raw.slice(0,raw.indexOf('>')+1);
  return open+node.children.map(render).join('')+'</'+node.name+'>';
 };
 return doc.children.map(render).join('');
}
