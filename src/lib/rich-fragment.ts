import {parseDocument} from 'htmlparser2';
import {findAll,getOuterHTML} from 'domutils';
import {producerAttributes} from './producer-attributes';
// Stored rich content and generated legacy fragments remain bounded HTML inputs.
// This is not a sanitizer. Callers retain their existing sanitization boundary.
export function richFragment(html:string){
 if(!/<(?:a|img|input|textarea|select|button|label)\b/i.test(html))return html;
 const doc=parseDocument(html);
 for(const node of findAll(n=>n.name==='a'||n.name==='img',doc.children))node.attribs=producerAttributes(node.name,node.attribs);
 return doc.children.map(n=>getOuterHTML(n,{encodeEntities:'utf8'})).join('');
}
