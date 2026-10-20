import {parseDocument} from 'htmlparser2';
import {findAll,findOne,appendChild,replaceElement,removeElement} from 'domutils';
const has=(n,c)=>n.attribs?.class?.split(/\s+/).includes(c);
const ancestor=(n,p)=>{for(let a=n.parent;a;a=a.parent)if(p(a))return a;};
const escape=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const node=s=>parseDocument(s).children[0];
export function annotateAdminFields(doc){
 const used=new Set(findAll(n=>!!n.attribs?.id,doc.children).map(n=>n.attribs.id));let sequence=0;
 const id=()=>{let value;do{value='admin-field-'+ ++sequence;}while(used.has(value));used.add(value);return value;};
 for(const control of findAll(n=>['input','select','textarea'].includes(n.name)&&n.attribs.type!=='hidden',doc.children)){
  if(!ancestor(control,n=>has(n,'admin-surface'))||control.attribs['data-admin-field']!==undefined)continue;
  control.attribs['data-admin-field']='';control.attribs.id ||= id();
  const label=findOne(n=>n.name==='label'&&n.attribs.for===control.attribs.id,doc.children,true)||ancestor(control,n=>n.name==='label');
  if(label){
   label.attribs.for=control.attribs.id;
   const help=findAll(n=>has(n,'admin-field-help'),label.children);
   for(const h of help){h.attribs.id ||= id();control.attribs['aria-describedby']=[...new Set((control.attribs['aria-describedby']||'').split(/\s+/).filter(Boolean).concat(h.attribs.id))].join(' ');}
   {
    const texts=label.children.filter(n=>n.type==='text'&&n.data.trim());
    const marker='required' in control.attribs?'<span class="admin-required" aria-hidden="true" title="Zorunlu alan">*</span>':'';
    if(texts.length&&!has(label,'sr-only')){const caption=node('<span class="admin-field-label">'+escape(texts.map(n=>n.data.trim()).join(' '))+' '+marker+'</span>');caption.attribs.id=id();if(!control.attribs['aria-label']&&!control.attribs['aria-labelledby'])control.attribs['aria-labelledby']=caption.attribs.id;replaceElement(texts[0],caption);for(const t of texts.slice(1))removeElement(t);}
    else if('required' in control.attribs){const details=ancestor(control,n=>n.name==='details'),summary=details?.children.find(n=>n.name==='summary');if(summary&&!findOne(n=>has(n,'admin-required'),summary.children,true)){const arrow=summary.children.find(n=>has(n,'admin-disclosure-chevron'));if(arrow){const replacement=node('<span class="admin-required" aria-hidden="true" title="Zorunlu alan">*</span>');const index=summary.children.indexOf(arrow);summary.children.splice(index,0,replacement);replacement.parent=summary;replacement.prev=arrow.prev;replacement.next=arrow;if(arrow.prev)arrow.prev.next=replacement;arrow.prev=replacement;}else appendChild(summary,node(marker));}}
   }
  }
 }
}
