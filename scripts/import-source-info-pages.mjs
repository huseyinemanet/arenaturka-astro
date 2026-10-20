// Import the three public SMF info pages without changing their wording.
import {readFileSync,writeFileSync} from 'node:fs';
import {parseDocument} from 'htmlparser2';
import {findOne,getInnerHTML} from 'domutils';
import {cleanHtml,plain} from '../src/lib/core.mjs';
import {normalizeContent} from '../src/lib/content.mjs';
const source=JSON.parse(readFileSync('../artifacts/static-pages-20261019/source-pages.json','utf8')),pages={},checks=[];
for(const row of source){
 const doc=parseDocument(readFileSync('../artifacts/static-pages-20261019/astro-static-'+row.slug+'.html','utf8'));
 const node=findOne(n=>n.attribs?.class?.split(/\s+/).includes('static-page__content'),doc.children,true);
 if(!node)throw Error('Source content not found: '+row.slug);
 const original=getInnerHTML(node,{encodeEntities:'utf8'});
 let content=normalizeContent(cleanHtml(original));
 content=content.replace(/<p>\s*<(?:strong|b)>([^<]+)<\/(?:strong|b)>\s*<\/p>/g,'<h2>$1</h2>');
 if(plain(original)!==plain(content))throw Error('Source wording changed: '+row.slug);
 const date=new Intl.DateTimeFormat('tr-TR',{day:'numeric',month:'long',year:'numeric',timeZone:'Europe/Istanbul'}).format(new Date(Number(row.updated)*1000));
 pages[row.slug]={title:row.title,content:'<p class="policy-date">Son güncelleme: '+date+'</p>'+content,sourceUpdatedAt:Number(row.updated)};
 checks.push({slug:row.slug,source_text_preserved:true,source_updated_at:Number(row.updated),bytes:content.length});
}
writeFileSync('src/lib/source-info-pages.json',JSON.stringify(pages,null,2)+'\n');
writeFileSync('../artifacts/static-pages-20261019/content-import-verification.json',JSON.stringify(checks,null,2));console.log(checks);
