import {parseDocument} from 'htmlparser2';
import {findOne,textContent} from 'domutils';

const escapeText=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
export function typewriterEyebrowHTML(text){
 return `<span class="typewriter-eyebrow"><span class="typewriter-eyebrow-background" aria-hidden="true"></span><span data-typewriter-eyebrow>${escapeText(text)}</span></span>`;
}
const pageLabels=Object.freeze({
 'hakkimizda':'OYUN · TEKNOLOJİ · KÜLTÜR',
 'cerez-politikasi':'ÇEREZLER VE TERCİHLER',
 'gizlilik':'KİŞİSEL VERİLERİNİZ',
 'iletisim':'BİZE ULAŞIN',
 'kullanim-kosullari':'KULLANIM ESASLARI',
 'dmca':'TELİF HAKLARI',
});
export const staticPageEyebrow=(slug,title)=>pageLabels[slug]||String(title).toLocaleUpperCase('tr-TR');

/** Decorate the rendered introduction without changing the stored CMS content. */
export function withIntroTypewriterEyebrow(html,label){
 const document=parseDocument(html,{withStartIndices:true,withEndIndices:true});
 const intro=findOne(node=>node.name==='header'&&(node.attribs?.class||'').split(/\s+/).some(name=>['about-intro','static-intro'].includes(name)),document.children,true);
 if(!intro)return html;
 if(findOne(node=>(node.attribs?.class||'').split(/\s+/).includes('typewriter-eyebrow'),intro.children,true))return html;
 const eyebrow=intro.children.find(node=>node.type==='tag'&&node.name==='small');
 if(eyebrow&&eyebrow.startIndex!=null&&eyebrow.endIndex!=null){
  const text=textContent(eyebrow).trim()||label;
  return html.slice(0,eyebrow.startIndex)+typewriterEyebrowHTML(text)+html.slice(eyebrow.endIndex+1);
 }
 const start=html.indexOf('>',intro.startIndex)+1;
 return html.slice(0,start)+typewriterEyebrowHTML(label)+html.slice(start);
}
export const withAboutTypewriterEyebrow=html=>withIntroTypewriterEyebrow(html,pageLabels.hakkimizda);
