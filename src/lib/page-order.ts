import {initSortableOrder} from './sortable-order';
export function initPageOrder(){
 initSortableOrder(result=>{
  if(!Array.isArray(result.links))return;
  document.querySelectorAll('[data-footer-pages]').forEach(container=>{
   const nodes:Node[]=[];result.links!.forEach((link,index)=>{if(index)nodes.push(document.createTextNode(' · '));const a=document.createElement('a');a.className='at-text at-styles-preset-gl1jkw';a.href='/'+encodeURIComponent(link.slug);a.textContent=link.title;nodes.push(a);});container.replaceChildren(...nodes);
  });
 });
}
