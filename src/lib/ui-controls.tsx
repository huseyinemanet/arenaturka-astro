import React from 'react';
import {annotateAdminFields} from './admin-field-markup.mjs';
import {renderToStaticMarkup} from 'react-dom/server';
import {parseDocument} from 'htmlparser2';
import {getOuterHTML,findOne,findAll} from 'domutils';
import {Button} from '../components/ui/button';
import {Input} from '../components/ui/input';
import {Textarea} from '../components/ui/textarea';
import {NativeSelect} from '../components/ui/native-select';
import {internalHref} from './urls.mjs';
import {cn} from './utils';
import {Label} from '../components/ui/label';

// Compatibility adapter for the imported HTML templates and native server forms.
// Classes and select structure come from the real registry components, not a CSS replica.
// Keep existing attributes, children, values, CSRF fields and JS hooks intact.
type Element=NonNullable<ReturnType<typeof findOne>>;
const parentClasses=(node:Element)=>node.parent&&'attribs' in node.parent?node.parent.attribs.class||'':'';
const skeleton=(Component,props={})=>parseDocument(renderToStaticMarkup(React.createElement(Component,props)));
const attrs=(doc,tag)=>({...findOne(n=>n.name===tag,doc.children,true).attribs});
const buttons=new Map();
const locationLayout='h-auto p-0 text-inherit text-[length:inherit] leading-[inherit] font-[inherit] tracking-[inherit] font-normal bg-transparent';
const inputAttrs=new Map();
function inputAttributes(type='text'){if(!inputAttrs.has(type))inputAttrs.set(type,attrs(skeleton(Input,{type}),'input'));return inputAttrs.get(type);}
const componentAttrs={textarea:attrs(skeleton(Textarea),'textarea'),label:attrs(skeleton(Label),'label')};
function buttonAttrs(variant,size){const key=variant+size;if(!buttons.has(key))buttons.set(key,attrs(skeleton(Button,{variant,size}),'button'));return buttons.get(key);}
function inManagementSurface(node:Element){
 for(let parent=node.parent;parent;parent=parent.parent)if('attribs' in parent&&/(?:^|\s)admin-surface(?:\s|$)/.test(parent.attribs.class||''))return true;
 return false;
}
function merge(node,attributes,layout=''){
 const old=node.attribs||{};
 node.attribs={...attributes,...old,'data-slot':attributes['data-slot'],class:cn(old.class,attributes.class,layout)};
 // The component's official utility classes own appearance; source inline control styles do not.
 delete node.attribs.style;
}
export function enhanceControls(html){
 const doc=parseDocument(html);
 // Mark images without adding wrappers that could change imported flex/grid layouts.
 // SVG logos/icons and deferred header slides retain their existing presentation.
 for(const image of findAll(n=>n.name==='img',doc.children)){
  const source=image.attribs.src||'';
  if(source&&!/\.svg(?:[?#]|$)|^data:|\/tema\/assets\//i.test(source)&&!('data-no-skeleton' in image.attribs))image.attribs['data-image-loading']='';
 }
 const management=!!findOne(n=>n.name==='body'&&/(?:^|\s)arena-management(?:\s|$)/.test(n.attribs?.class||''),doc.children,true);
 for(const a of findAll(n=>n.name==='a'&&!!n.attribs.href,doc.children))a.attribs.href=internalHref(a.attribs.href);
 const nodes=findAll(n=>['input','textarea','select','button','label','a'].includes(n.name)||(n.name==='div'&&n.attribs?.role==='button'),doc.children);
 for(const node of nodes){
  const managed=management&&inManagementSurface(node);
  if(node.name==='input'&&['checkbox','radio'].includes(node.attribs?.type))continue;
  if(node.attribs?.['data-slot']||node.attribs?.type==='hidden'||'hidden' in (node.attribs||{}))continue;
  const classes=node.attribs?.class||'';
  if(node.name==='a'&&!/(?:^|\s)(?:button|icon-button|arena-load-more|page-numbers)(?:\s|$)/.test(classes))continue;
  if(node.name==='button'||node.name==='a'||node.attribs.role==='button'){
   if(/arena-load-more/.test(classes)){const svg=findOne(n=>n.name==='svg',node.children,true);if(svg)svg.attribs.class=cn(svg.attribs.class,'size-5');}
   const icon=/icon-button/.test(classes)||/(?:^|\s)inline-search(?:\s|$)/.test(parentClasses(node));
   const outline=(node.name==='a'&&!/(?:^|\s)(?:primary|dark)(?:\s|$)/.test(classes))||/secondary|editor-toolbar/.test(classes+' '+parentClasses(node));
   merge(node,buttonAttrs(node.attribs['data-ui-variant']||(/arena-load-more/.test(classes)?'loadMore':icon?'ghost':outline?'outline':'default'),node.attribs['data-ui-size']||(/arena-load-more/.test(classes)?'loadMore':icon?'icon':/(?:^|\s)small-button(?:\s|$)/.test(classes)?'sm':'default')),('data-location-request' in node.attribs?locationLayout:node.attribs['data-ui-class']||(/(?:^|\s)page-numbers(?:\s|$)/.test(classes)?'min-w-9 px-[9px] max-[700px]:min-w-7 max-[700px]:h-8 '+(/pagination-direction/.test(classes)?'max-[700px]:min-w-8 max-[700px]:w-8 max-[700px]:px-0':'max-[700px]:w-7 max-[700px]:px-0'):'')));
  }else if(node.name==='select'){
   const shell=skeleton(NativeSelect),wrapper=findOne(n=>n.name==='div',shell.children,true)!,select=findOne(n=>n.name==='select',wrapper.children,true);
   merge(node,select.attribs,'text-foreground');
   if(managed)wrapper.attribs.class=cn(wrapper.attribs.class,'w-full min-w-0 max-w-full');
   const siblings=node.parent.children,index=siblings.indexOf(node);wrapper.parent=node.parent;siblings[index]=wrapper;
   wrapper.children[wrapper.children.indexOf(select)]=node;node.parent=wrapper;
  }else if(node.name==='label')merge(node,componentAttrs.label,findOne(n=>n.name==='input'&&['checkbox','radio'].includes(n.attribs?.type),node.children,true)?'items-center flex-row':'items-start flex-col');
  else merge(node,node.name==='input'?inputAttributes(node.attribs.type):componentAttrs[node.name],managed&&node.name==='input'&&/(?:^|\s)search-field(?:\s|$)/.test(parentClasses(node))?'pl-9':'');
 }
 if(management)annotateAdminFields(doc);
 return doc.children.map(n=>getOuterHTML(n,{encodeEntities:'utf8'})).join('');
}
