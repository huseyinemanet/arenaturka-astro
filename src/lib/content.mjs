import {parseDocument} from 'htmlparser2';
import {getOuterHTML,removeElement,textContent} from 'domutils';
const serialize=node=>getOuterHTML(node,{encodeEntities:'utf8'});
const blocks=new Set(['address','article','aside','blockquote','div','dl','fieldset','figure','footer','form','h1','h2','h3','h4','h5','h6','header','hr','main','nav','ol','p','pre','section','table','ul']);
const containers=new Set(['div','article','section','blockquote']);
const normalizeTag=s=>s.replace(/^#+/,'').normalize('NFC').toLocaleLowerCase('tr');
export function normalizeContent(html,tags=[]){
 const doc=parseDocument(String(html)),known=new Set(tags.map(normalizeTag));
 const tagOnly=node=>{if(node.type!=='text'&&!['p','div','span','strong','b','em','i'].includes(node.name))return false;if(node.children?.some(n=>['a','img','ul','ol','pre','code','table'].includes(n.name)))return false;const text=textContent(node).trim(),tokens=text.split(/\s+/);return text&&tokens.every(t=>/^#[\p{L}\p{N}_-]+$/u.test(t)&&known.has(normalizeTag(t)));};
 // Only remove a trailing hashtag-only block whose tags exist in this post's taxonomy.
 if(known.size){
  let nodes=doc.children;
  while(nodes.length){const last=nodes.at(-1);
   if(last.type==='text'&&!last.data.trim()||last.name==='br'){nodes.pop();continue;}
   if(tagOnly(last)){nodes.pop();continue;}
   if(containers.has(last.name)||last.name==='p'){nodes=last.children;continue;}
   break;
  }
 }
 const headings=[];
 const prepareBlocks=nodes=>{
  for(const node of nodes){
   if(/^h[1-6]$/.test(node.name||''))headings.push(node);
   if(node.name==='pre'||node.name==='code'||!node.children)continue;
   if(node.name==='ul'||node.name==='ol'){
    // The article theme preserves newlines, so HTML indentation between items
    // would render as empty lines. Keep whitespace authored inside each item.
    for(const child of [...node.children]){
     if(child.type==='text'&&/^[\t\n\f\r ]*$/.test(child.data))removeElement(child);
    }
   }
   prepareBlocks(node.children);
  }
 };
 prepareBlocks(doc.children);
 // Legacy movie cards start at h3; move the whole outline beneath the article h1.
 if(headings.length){
  const shift=Math.max(0,Math.min(...headings.map(n=>Number(n.name[1])))-2);
  let previous=1;
  for(const node of headings){const original=Number(node.name[1]),level=Math.max(2,Math.min(original-shift,previous+1));
   if(level!==original){node.name='h'+level;node.attribs.class=((node.attribs.class||'')+' content-heading-original-'+original).trim();}
   previous=level;
  }
 }
 const render=nodes=>{
  let out='',inline=[],breaks=0;
  const flush=()=>{const value=inline.map(serialize).join('').trim();if(value)out+='<p>'+value+'</p>';inline=[];breaks=0;};
  for(const node of nodes){
   if(node.type==='comment')continue;
   if(node.name==='br'){breaks++;continue;}
   if(node.type==='text'&&!node.data.trim()&&breaks)continue;
   if(breaks>=2)flush();else if(breaks===1){inline.push({type:'text',data:' '});breaks=0;}
   if(blocks.has(node.name)){
    flush();
    if(node.name==='p')out+=render(node.children);
    else if(containers.has(node.name)){const raw=serialize(node),open=raw.slice(0,raw.indexOf('>')+1);out+=open+render(node.children)+'</'+node.name+'>';}
    else out+=serialize(node);
   }else if(node.type==='text'&&/\n\s*\n/.test(node.data)){
    const chunks=node.data.split(/\n\s*\n/);chunks.forEach((chunk,i)=>{if(i)flush();inline.push({type:'text',data:chunk});});
   }else inline.push(node);
  }
  flush();return out;
 };
 return render(doc.children);
}
