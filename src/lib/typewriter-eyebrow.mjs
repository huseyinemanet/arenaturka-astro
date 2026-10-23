import {parseDocument} from 'htmlparser2';
import {findOne,textContent} from 'domutils';

const escapeText=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
export function typewriterEyebrowHTML(text){
 return `<span class="typewriter-eyebrow"><span class="typewriter-eyebrow-background" aria-hidden="true"></span><span data-typewriter-eyebrow>${escapeText(text)}</span></span>`;
}
/** Adapt only the about introduction at render time; keep the stored CMS content intact. */
export function withAboutTypewriterEyebrow(html){
 const document=parseDocument(html,{withStartIndices:true,withEndIndices:true});
 const intro=findOne(node=>node.name==='header'&&(node.attribs?.class||'').split(/\s+/).includes('about-intro'),document.children,true);
 if(!intro)return html;
 const eyebrow=intro.children.find(node=>node.type==='tag'&&node.name==='small');
 if(eyebrow&&eyebrow.startIndex!=null&&eyebrow.endIndex!=null){
  const text=textContent(eyebrow).trim();
  return html.slice(0,eyebrow.startIndex)+typewriterEyebrowHTML(text)+html.slice(eyebrow.endIndex+1);
 }
 const start=html.indexOf('>',intro.startIndex)+1;
 return html.slice(0,start)+typewriterEyebrowHTML('OYUN · TEKNOLOJİ · KÜLTÜR')+html.slice(start);
}
