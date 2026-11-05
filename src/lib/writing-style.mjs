import {measureSync} from './request-performance.mjs';
import {Parser} from 'htmlparser2';
import {decodeHTML,escapeAttribute,escapeText} from 'entities';

// ArenaTurka house style: remove circumflex accents, retain all other accents.
export const writingText=value=>String(value).normalize('NFD').replace(/([a-zA-Z])\u0302/g,'$1').normalize('NFC');
const visibleAttributes=new Set(['alt','title','aria-label','placeholder','data-placeholder']);
export function writingMarkup(value){
 const decoded=decodeHTML(String(value));if(writingText(decoded)===decoded)return String(value);
 const html=String(value),edits=[];let hidden=0,meta=false,textStart=-1,textEnd=0;
 const flush=()=>{if(textStart<0)return;const text=decodeHTML(html.slice(textStart,textEnd)),next=writingText(text);if(next!==text)edits.push([textStart,textEnd,escapeText(next)]);textStart=-1;};
 const parser=new Parser({
  onopentag(name){
   flush();
   meta=name==='meta';
   if(['script','style'].includes(name))hidden++;
   const start=parser.startIndex,end=parser.endIndex+1,raw=html.slice(start,end);
   const changed=raw.replace(/([^\s=<>]+)(\s*=\s*)("[^"]*"|'[^']*'|[^\s>]+)/g,(match,key,equals,quoted)=>{
    const attributeText=/^["']/.test(quoted)?quoted.slice(1,-1):quoted;
    if(!visibleAttributes.has(key.toLowerCase())&&!(meta&&key.toLowerCase()==='content'&&!/^(?:https?:|\/)/.test(decodeHTML(attributeText))))return match;
    const text=decodeHTML(attributeText),next=writingText(text);
    return next===text?match:key+equals+'"'+escapeAttribute(next)+'"';
   });
   if(changed!==raw)edits.push([start,end,changed]);
  },
  onclosetag(name){flush();if(['script','style'].includes(name))hidden=Math.max(0,hidden-1);},
  oncomment(){flush();},
  ontext(){if(hidden)return;if(textStart<0)textStart=parser.startIndex;textEnd=parser.endIndex+1;}
 },{decodeEntities:true});
 parser.end(html);flush();
 for(const [start,end,text]of edits.sort((a,b)=>b[0]-a[0]))value=String(value).slice(0,start)+text+String(value).slice(end);
 return String(value);
}
export async function writingResponse(response){
 if(!response.body||!response.headers.get('content-type')?.includes('text/html'))return response;
 const html=await response.text(),next=measureSync('html',()=>writingMarkup(html)),headers=new Headers(response.headers);
 if(next!==html){headers.delete('content-length');headers.delete('etag');}
 return new Response(next,{status:response.status,statusText:response.statusText,headers});
}
