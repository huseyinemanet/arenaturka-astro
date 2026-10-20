import {parseDocument} from 'htmlparser2';
import {findOne,getOuterHTML} from 'domutils';
import {nativeVariants} from './theme.mjs';
import {singleContentPage} from './markup.mjs';

const marker='ARENA_MANAGEMENT_CONTENT_SLOT_20261018';
// Reuse the public semantic shell, responsive fragments and unique SVG/ARIA IDs.
// Only the article content differs between public pages and management pages.
/** @returns {import('./render-models').ManagementFrame} */
export function managementFrame(){
 const html=singleContentPage(nativeVariants('about',[],{content:'<article class="static-page"><div class="static-content management-native-content">'+marker+'</div></article>'}),{page:'about'});
 const doc=parseDocument(html);
 const frame=findOne(n=>n.attribs?.class?.split(/\s+/).includes('arena-single-page'),doc.children,true);
 if(!frame)throw new Error('Management site frame is missing');
 frame.attribs.class+=' management-native-frame';
 const output=doc.children.map(n=>getOuterHTML(n,{encodeEntities:'utf8'})).join('');
 const [before,after]=output.split(marker);
 if(after===undefined)throw new Error('Management content slot is missing');
 return {before,after};
}
