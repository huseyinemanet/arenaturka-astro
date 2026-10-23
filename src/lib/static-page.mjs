export function staticPageParts(item){
 const date=item.content.match(/<p class="policy-date">[\s\S]*?<\/p>/)?.[0]||'';
 const body=item.content.replace(date,''),parts=body.split(/(<h2>[\s\S]*?<\/h2>)/),intro=parts.shift();
 const sections=[];for(let i=0;i<parts.length;i+=2)sections.push('<section class="static-section">'+parts[i]+(parts[i+1]||'')+'</section>');
 return {intro,sections:sections.join('<hr/>'),date};
}
export function staticPageContent(item,slug){
 const {intro,sections,date}=staticPageParts(item);
 return '<article class="static-page"><div class="static-content"><header class="static-intro"><h1>'+String(item.title).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))+'</h1>'+intro+'</header>'+(slug==='gizlilik'?'<hr/>':'')+sections+date+'</div></article>';
}
