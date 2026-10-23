import {icon} from './icons.mjs';
import {parseDocument} from 'htmlparser2';
import {findOne,prependChild,getOuterHTML} from 'domutils';
import {activePolls,publicPoll} from './polls.mjs';
const has=(node,name)=>node.attribs?.class?.split(/\s+/).includes(name);
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function pollSidebarData(html,polls=activePolls()){if(!polls.length)return null;
 // The canonical content tree contains one sidebar, shared across all viewports.
 const doc=parseDocument(html),target=findOne(n=>has(n,'at-1llg1bl')||has(n,'at-htyw'),doc.children,true);
 if(!target)return null;
 return {doc,target,ids:polls.map(p=>p.id)};
}
export function attachPollSidebar(slot,visitorHash){
 const polls=slot.ids.map(id=>publicPoll(id,visitorHash)).filter(Boolean),first=polls[0];if(!first)return slot.doc.children.map(n=>getOuterHTML(n,{encodeEntities:'utf8'})).join('');
 const data=JSON.stringify(polls).replace(/</g,'\\u003c');
 const html=`<section class="arena-polls" aria-label="Topluluk anketleri" data-poll-sidebar>
 <div class="arena-polls-heading"><h2>Anketler</h2><div class="arena-polls-navigation" ${polls.length<2?'hidden':''}><button type="button" data-poll-prev data-ui-variant="outline" data-ui-size="icon" aria-label="Önceki anket">${icon('chevron-left',{size:12})}</button><span data-poll-position>1 / ${polls.length}</span><button type="button" data-poll-next data-ui-variant="outline" data-ui-size="icon" aria-label="Sonraki anket">${icon('chevron',{size:12})}</button></div></div>
 <div class="arena-poll-stage" data-poll-stage><h3>${escape(first.question)}</h3><p>Oy vermek ve sonuçları görmek için JavaScript’i etkinleştir.</p></div>
 <p class="arena-poll-notice" data-poll-notice role="status" aria-live="polite"></p>
 <script type="application/json" data-poll-data>${data}</script></section>`;
 prependChild(slot.target,parseDocument(html).children[0]);
 return slot.doc.children.map(n=>getOuterHTML(n,{encodeEntities:'utf8'})).join('');
}
