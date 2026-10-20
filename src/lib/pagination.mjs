import {producerAttributes} from './producer-attributes';
import {icon} from './icons.mjs';
import {pagePath} from './urls.mjs';
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));
export function paginationPages(page,pages){
 if(pages<=7)return Array.from({length:pages},(_,i)=>i+1);
 const start=page<=4?2:page>=pages-3?pages-4:page-1;
 const end=page<=4?5:page>=pages-3?pages-1:page+1;
 const selected=[1,...Array.from({length:end-start+1},(_,i)=>start+i),pages];
 return selected.flatMap((n,i)=>i&&n-selected[i-1]>1?['gap',n]:[n]);
}
const anchorAttributes=classes=>Object.entries(producerAttributes('a',{class:classes})).map(([key,value])=>key+'="'+escape(value)+'"').join(' ');
export function pagination(route,total,limit,hrefForPage=p=>pagePath(route.base,p),label='Sayfalar'){
 const pages=Math.max(1,Math.ceil(total/limit)),page=route.page;
 if(pages<=1)return '';
 const arrow=(direction,label,target)=>{
  const content=icon(direction==='prev'?'chevron-left':'chevron',{size:16})+'<span class="pagination-direction-label">'+label+'</span>';
  return target>=1&&target<=pages?'<a '+anchorAttributes('page-numbers pagination-direction '+direction)+' rel="'+direction+'" aria-label="'+label+' sayfa" href="'+escape(hrefForPage(target))+'">'+content+'</a>':'<span class="page-numbers pagination-direction '+direction+' disabled" aria-disabled="true" aria-label="'+label+' sayfa">'+content+'</span>';
 };
 return '<nav class="navigation pagination native-pagination" aria-label="'+escape(label)+'">'+arrow('prev','Önceki',page-1)+'<ul class="pagination-pages">'+paginationPages(page,pages).map(n=>'<li>'+(n==='gap'?'<span class="pagination-gap" aria-hidden="true">…</span>':n===page?'<span class="page-numbers current" aria-current="page" aria-label="'+n+'. sayfa, geçerli sayfa">'+n+'</span>':'<a '+anchorAttributes('page-numbers')+' aria-label="'+n+'. sayfa" href="'+escape(hrefForPage(n))+'">'+n+'</a>')+'</li>').join('')+'</ul>'+arrow('next','Sonraki',page+1)+'</nav>';
}
