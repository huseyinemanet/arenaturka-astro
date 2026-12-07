import {parseDocument} from 'htmlparser2';
import {findAll,textContent} from 'domutils';
import {metaDescription} from './meta-description.mjs';

export function infoPageDescription(item){
 const doc=parseDocument(item.content||'');
 const paragraphs=findAll(node=>node.name==='p'&&!String(node.attribs?.class||'').split(/\s+/).includes('policy-date'),doc.children);
 const intro=paragraphs.map(node=>textContent(node).replace(/\s+/g,' ').trim()).find(text=>text.length>=40);
 return metaDescription(intro||`${item.title}: ArenaTurka hakkında bilgiler ve açıklamalar.`);
}

export function archivePageMetadata(route,title){
 // A section combines categories; the category archive is a narrower destination.
 const section=route.base==='/bolum/otomobil';
 const heading=section?'Otomobil ve Elektrikli Araç Haberleri':title;
 const page=route.page>1?` · Sayfa ${route.page}`:'';
 const description=section?'Otomobil dünyasından gelişmeler, yeni modeller ve elektrikli araç haberleri. ArenaTurka otomobil bölümündeki tüm kategorileri keşfet.':`${title} içerikleri ve ArenaTurka topluluk arşivi.`;
 return {title:heading+page+' · ArenaTurka',description:metaDescription(description+(route.page>1?` Sayfa ${route.page}.`:''))};
}

export function withColumnHeaderScopes(html){
 const doc=parseDocument(html,{withStartIndices:true});
 const headers=findAll(node=>node.name==='th'&&!('scope' in node.attribs)&&node.parent?.name==='tr'&&node.parent.parent?.name==='thead',doc.children);
 // Insert attributes only: preserve stored markup, explicit scopes and body row headers.
 for(const node of headers.sort((a,b)=>b.startIndex-a.startIndex)){
  const at=node.startIndex+3;
  html=html.slice(0,at)+' scope="col"'+html.slice(at);
 }
 return html;
}
