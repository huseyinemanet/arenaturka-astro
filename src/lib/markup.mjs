import {parseDocument} from 'htmlparser2';
import {findAll,findOne,getOuterHTML,textContent,removeElement,replaceElement,prependChild} from 'domutils';
const cls=(node,name)=>node.attribs?.class?.split(/\s+/).includes(name);
const serialize=node=>getOuterHTML(node,{encodeEntities:'utf8'});
const element=html=>parseDocument(html).children[0];

// Normalize the imported presentation templates without changing the archived content.
export function semanticTemplate(html,{card=false,heading='h3'}={}){
 const doc=parseDocument(html);
 for(const node of findAll(n=>n.type==='tag',doc.children)){
  if(node.name==='figure')delete node.attribs.as;
  if(cls(node,'arena-load-more')){
   node.name='button';node.attribs.type='button';delete node.attribs.role;delete node.attribs.tabindex;
   for(const child of findAll(n=>['div','p'].includes(n.name),node.children))child.name='span';
  }
  if(node.attribs.id?.startsWith('undefined-'))delete node.attribs.id;
  if(node.attribs['data-social-label']&&node.attribs.href==='{{home_url}}'){removeElement(node.parent);continue;}
  if(textContent(node)==='{{date}}'&&node.children?.length===1&&node.children[0].type==='text'){
   node.name='time';node.attribs.datetime='{{date_iso}}';node.attribs.title='{{date_title}}';node.attribs['data-relative-time']='';
  }
  if(card&&textContent(node)==='{{title}}'&&node.children?.length===1){
   if(node.name==='p')node.name=heading;
   else if(node.name==='a'&&node.parent?.name==='p')node.parent.name=heading;
  }
  if(card&&cls(node,'at-4jt25d'))node.attribs['aria-hidden']='true';
  if(textContent(node)==='{{author}}'&&node.children?.length===1&&node.children[0].type==='text'){
   node.children=[];prependChild(node,element('<a class="author-link" rel="author" href="{{author_url}}">{{author}}</a>'));
  }
  if(node.name==='img'&&node.attribs.src==='{{cover}}')node.attribs.alt='{{cover_alt}}';
 }
 if(card){const root=doc.children.find(n=>n.type==='tag');if(root.name==='div')root.name='article';else replaceElement(root,element('<article class="native-card">'+serialize(root)+'</article>'));}
 return doc.children.map(serialize).join('');
}

// The content tree is shared by all viewports. Only the structurally different
// header/navigation/footer retain their small responsive presentation fragments.
export function singleContentPage(html,{page,featured=false}={}){
 const doc=parseDocument(html),variants=findAll(n=>cls(n,'arena-native-variant'),doc.children),base=variants[0];
 if(!base)return html;
 const detail=page==='detail';
 const targets=detail?['at-1aqflyb-container','at-324kvk-container','at-muduj0-container','at-3q8s3l-container','at-dh7nas-container']:['at-wl0yia-container','at-nxa1mf-container','at-1e4bcd6-container','at-353i4b-container','at-1c5d1tg-container'];
 for(const name of targets){
  // Variant container names differ on detail pages. Use their shared component.
  const shared={'at-1aqflyb-container':'at-VE8Ya','at-324kvk-container':'at-qkOSn','at-muduj0-container':'at-O4x1O','at-3q8s3l-container':'at-7sDjF','at-dh7nas-container':'at-IEZD9'}[name];
  const locate=v=>findOne(n=>shared?cls(n,shared):cls(n,name),v.children,true);
  const nodes=variants.map(locate),target=nodes[0];if(!target)continue;
  const fragments=nodes.map(n=>n?serialize(n):'');
  replaceElement(target,element('<div class="native-responsive-chrome">'+['desktop','tablet','mobile'].map((v,i)=>'<div class="native-chrome-variant" data-chrome-variant="'+v+'">'+fragments[i]+'</div>').join('')+'</div>'));
 }
 base.attribs.class='arena-single-page'+(!detail&&!featured?' arena-list-page':'');delete base.attribs['data-native-variant'];
 const main=findOne(n=>cls(n,detail?'at-18du8ga':'at-14t4mw9'),base.children,true);
 if(!main)throw new Error('Public main content frame is missing');
 main.name='main';main.attribs.id='arena-content';main.attribs.tabindex='-1';
 if(!detail&&featured){
  const news=findOne(n=>cls(n,'arena-native-news'),main.children,true);
  if(news)for(const n of findAll(n=>n.name==='h2',news.children))n.name='h3';
  prependChild(main,element('<h1 class="seo-only">ArenaTurka: Oyun ve Teknoloji</h1>'));
  const first=findOne(n=>n.name==='h1',main.children.filter(n=>!cls(n,'seo-only')),true);if(first)first.name='h2';
  const features=findOne(n=>cls(n,'at-16a59l7'),main.children,true);
  if(features){features.attribs['aria-label']='Öne çıkan haberler';prependChild(features,element('<h2 class="seo-only">Öne çıkan haberler</h2>'));}
 }
 if(detail){const article=findOne(n=>cls(n,'at-capo4e'),main.children,true);if(article)article.name='article';const related=findOne(n=>cls(n,'at-18g74zb'),main.children,true);if(related){related.name='section';related.attribs['aria-label']='İlgili haberler';prependChild(related,element('<h2 class="seo-only">İlgili haberler</h2>'));}}
 for(const n of findAll(n=>cls(n,'at-O4x1O'),base.children)){n.name='nav';n.attribs['aria-label']='Ana menü';}
 for(const n of findAll(n=>cls(n,'at-qkOSn'),base.children))n.name='header';
 const footer=findOne(n=>cls(n,'native-responsive-chrome')&&findOne(c=>cls(c,'at-IEZD9'),n.children,true),base.children,true);if(footer)footer.name='footer';
 // Keep chrome IDs and their references unique across the remaining small fragments.
 const chrome=findAll(n=>cls(n,'native-chrome-variant'),base.children);
 for(const [i,v] of chrome.entries()){
  const ids=new Map();for(const n of findAll(n=>!!n.attribs?.id,v.children)){const old=n.attribs.id,id=old+'-chrome-'+i;ids.set(old,id);n.attribs.id=id;}
  for(const n of findAll(n=>!!n.attribs,v.children))for(const [a,value]of Object.entries(n.attribs)){
   if(['aria-controls','aria-labelledby','aria-describedby','for'].includes(a))n.attribs[a]=value.split(' ').map(id=>ids.get(id)||id).join(' ');
   else for(const [old,id]of ids){if(value==='#'+old)n.attribs[a]='#'+id;else if(value.includes('url(#'+old+')'))n.attribs[a]=value.replaceAll('url(#'+old+')','url(#'+id+')');}
  }
 }
 // All referenced SVG definitions are retained; actual content exists only in base.
 const definitions=variants.slice(1).flatMap(v=>v.children.filter(n=>n.attribs?.id?.includes('svg-templates')).map(serialize)).join('');
 return serialize(base)+definitions;
}
