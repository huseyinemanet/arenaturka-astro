import {parseDocument} from 'htmlparser2';
import {textContent,removeElement} from 'domutils';
export const ENGINE_VERSION='rules-1';
export function normalize(value){return String(value||'').normalize('NFKC').replace(/[İIı]/g,'i').toLowerCase().replace(/[’']/g,"'").replace(/[^\p{L}\p{N}']/gu,' ').replace(/\s+/g,' ').trim();}
export function articleText(html){const doc=parseDocument(String(html||''));const walk=node=>{for(const child of [...(node.children||[])]){if(['script','style','iframe','aside','nav','figcaption','blockquote'].includes(child.name))removeElement(child);else walk(child);}};walk(doc);return textContent(doc).replace(/\s+/g,' ').trim();}
export function mentions(text,alias){return normalizedMentions(normalize(text),alias);}
function normalizedMentions(text,alias){const escaped=alias.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');return [...text.matchAll(new RegExp(`(?:^| )${escaped}(?=$| |'[a-zçğıöşü]+(?: |$))`,'gu'))].length;}
const generic=new Set(['oyun','oyunlar','off topic','yazilim','donanim','tanisma','yönetim duyurulari','oyun hileleri']);
export function discoveryQueries(article){
 const title=String(article.title||'');
 const quoted=[...title.matchAll(/[“"]([^”"]{3,100})[”"]/g)].map(m=>m[1]);
 const leading=title.split(/\s[–—]\s/)[0].replace(/[’'][a-zçğıöşü]+\b/gi,'');
 const names=[...(article.tags||[]),article.category,...quoted];
 // Search bounded prefixes of a proper-name span, preserving subtitle punctuation.
 const proper=leading.match(/^(?:[A-ZÇĞİÖŞÜ0-9][\p{L}\p{N}.:'’+\-]*)(?:\s+(?:[A-ZÇĞİÖŞÜ0-9][\p{L}\p{N}.:'’+\-]*|of|the|and)){0,7}/u)?.[0];
 if(proper){const words=proper.split(' ');for(let trim=0;trim<3&&trim<words.length;trim++)names.push(words.slice(0,words.length-trim).join(' ').replace(/:$/,''));}

 return [...new Map(names.filter(Boolean).map(name=>[normalize(name),String(name).trim()])).entries()].filter(([n])=>n.length>=3&&!generic.has(n)).slice(0,4).map(([,name])=>name);
}
// Providers emit evidence only. Acceptance is owned by validateDetection.
export const ruleDetector={version:ENGINE_VERSION,detect(article,aliases){
 const body=articleText(article.content),intro=body.slice(0,600),candidates=new Map();
 const normalizedTitle=normalize(article.title),normalizedIntro=normalize(intro),normalizedBody=normalize(body),normalizedExcerpt=normalize(article.excerpt),firstSentence=normalize(intro.split(/[.!?]/)[0]);
 const owners=new Map();for(const a of aliases){if(!owners.has(a.normalized))owners.set(a.normalized,new Set());owners.get(a.normalized).add(a.game_id);}
 for(const alias of aliases){const n=alias.normalized;const title=normalizedMentions(normalizedTitle,n),lead=normalizedMentions(normalizedIntro,n),count=normalizedMentions(normalizedBody,n),excerpt=normalizedMentions(normalizedExcerpt,n),category=normalize(article.category)===n,tags=(article.tags||[]).some(t=>normalize(t)===n);
 if(!title&&!lead&&!count&&!excerpt)continue;
 const collision=owners.get(n).size>1;
 const starts=text=>text===n||text.startsWith(n+' ')||text.startsWith(n+"'");
 const subject=starts(normalizedTitle)||starts(normalizedIntro);
 // Unrecognised editions/sequels must not inherit a base-game card.
 const suffix=normalizedTitle.slice(normalizedTitle.indexOf(n)+n.length).trim();
 const edition=/^(?:[0-9]+|i|ii|iii|iv|v|vi|vii|viii|ix|x|remake|remastered|remaster|dlc|dungeons|legends|black budget|ded net|mobile|avatar legends)(?: |$)/.test(suffix);
 const short=n.replace(/\s/g,'').length<=3||new Set(['control','inside','stray','rust','prey','bully']).has(n);
 const evidence={gameId:alias.game_id,alias:n,title:!!title,lead:!!lead,count,category,tags,collision,eligible:!collision&&!edition&&((title&&subject&&(!short||((lead||excerpt)&&(category||tags))))||(!short&&normalizedMentions(firstSentence,n)&&lead&&count>=2&&(category||tags)))};
 const prior=candidates.get(alias.game_id);if(!prior||Number(evidence.eligible)>Number(prior.eligible)||title&&!prior.title)candidates.set(alias.game_id,evidence);
 }
 const comparison=/\bvs\b|versus|karşılaştır|oyun listesi|satış listesi|[0-9]+ oyun|sekiz oyun|dokuz oyun/i.test(String(article.title||''))||/\s(?:ve|ile)\s+[A-ZÇĞİÖŞÜ][\p{L}\p{N}]+/u.test(String(article.title||''));
 return {engine:this.version,candidates:[...candidates.values()],queries:discoveryQueries(article),comparison};
}};
export function validateDetection(result){
 const candidates=result.candidates;
 if(result.comparison)return {status:'ambiguous',reason:'Karşılaştırma veya çok konulu başlık',gameId:null};
 const strong=candidates.filter(c=>c.eligible),titled=candidates.filter(c=>c.title);
 if(strong.length!==1||titled.some(c=>c.gameId!==strong[0]?.gameId)||candidates.some(c=>c.collision&&(c.title||c.lead)))return {status:candidates.length?'ambiguous':'unmatched',reason:candidates.length?'Birden fazla veya yetersiz oyun kanıtı':'Doğrulanmış oyun adı bulunamadı',gameId:null};
 const chosen=strong[0];return {status:'matched',reason:chosen.title?'Başlıkta doğrulanmış oyun adı':'Giriş, metin ve kategori/etiket desteği',gameId:chosen.gameId};
}
