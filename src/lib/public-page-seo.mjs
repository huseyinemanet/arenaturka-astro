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
 let description=section?'Otomobil dünyasından gelişmeler, yeni modeller ve elektrikli araç haberleri. ArenaTurka otomobil bölümündeki tüm kategorileri keşfet.':`${title} içerikleri ve ArenaTurka topluluk arşivi.`;
 if(!section){
  const stored=route.category?.description||route.tag?.description;
  const plain=stored?textContent(parseDocument(stored)).replace(/\s+/g,' ').trim():'';
  if(plain.length>=60)description=plain;
  else if(route.kind==='author')description=`${route.author.display_name} tarafından ArenaTurka'da ${route.tab==='comments'?'yapılan yorumları ve katıldığı tartışmaları':'yayımlanan yazıları ve haberleri'} incele. Yazarın topluluk profilini keşfet.`;
  else if(route.kind==='tag')description=`${title} etiketli haberleri ve yazıları bir arada bul. ArenaTurka arşivinde bu konuyla ilgili içerikleri tarih sırasıyla incele.`;
  else if(route.kind==='tag-directory')description='ArenaTurka haber etiketlerini keşfet. Konulara göz at, etiketler arasında ara ve ilgilendiğin başlıklardaki haberleri bir arada bul.';
  else if(route.q&&route.base?.includes('/arama'))description=`${title} için ArenaTurka arama sonuçları. İlgili haber ve yazıları incele; arşivdeki sonuçları kategori seçerek daralt.`;
  else description=`${title}: ArenaTurka arşivindeki ilgili haber ve yazıları keşfet. İçerikleri tarih sırasıyla incele ve arama alanıyla aradığın konuya ulaş.`;
 }
 // Keep the page suffix even when a long editorial description is shortened.
 const suffix=route.page>1?` Sayfa ${route.page}.`:'';
 return {title:heading+page+' · ArenaTurka',description:metaDescription(description,155-suffix.length)+suffix};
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
