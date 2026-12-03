import {parseDocument} from 'htmlparser2';
import {textContent,removeElement} from 'domutils';
export const ENGINE_VERSION='rules-5';
export function normalize(value){return String(value||'').normalize('NFKC').replace(/[İIı]/g,'i').toLowerCase().replace(/[’']/g,"'").replace(/[^\p{L}\p{N}']/gu,' ').replace(/\s+/g,' ').trim();}
export function articleText(html){const doc=parseDocument(String(html||''));const walk=node=>{for(const child of [...(node.children||[])]){if(['script','style','iframe','aside','nav','figcaption','blockquote'].includes(child.name))removeElement(child);else walk(child);}};walk(doc);return textContent(doc).replace(/\s+/g,' ').trim();}
export function mentions(text,alias){return normalizedMentions(normalize(text),alias);}
function normalizedMentions(text,alias){const escaped=alias.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');return [...text.matchAll(new RegExp(`(?:^| )${escaped}(?=$| |'[a-zçğıöşü]+(?: |$))`,'gu'))].length;}
const generic=new Set(['oyun haberleri','genel','oyun','oyunlar','off topic','yazilim','donanim','tanisma','yönetim duyurulari','oyun hileleri']);
// Operation phrases may delimit an editorial title, never a provider identity.
const operationTail=/^(?:hileleri(?: |$)|nasil (?:yapilir|oynanir|kurulur)(?: |$)|sistem gereksinimleri(?: |$)|helikopter kullanma rehberi(?: |$)|ses ve görüntü ayarlari(?: |$))/u;
function operationStart(text){return operationTail.test(normalize(text));}
function editorialName(text){
 const words=String(text||'').trim().split(/\s+/);
 for(let i=1;i<words.length;i++)if(operationStart(words.slice(i).join(' ')))return words.slice(0,i).join(' ').replace(/:\s*$/,'');
 return words.join(' ');
}
function comparisonHeading(text){
 const words=String(text||'').trim().split(/\s+/);
 for(let i=1;i<words.length;i++){
  const operation=normalize(words.slice(i).join(' ')).match(operationTail)?.[0];
  if(operation)return [...words.slice(0,i),...words.slice(i+operation.trim().split(' ').length)].join(' ');
 }
 return String(text||'');
}
function properNames(text){
 const leading=editorialName(String(text||'').split(/\s[–—]\s/)[0].replace(/[’'][a-zçğıöşü]+\b/gi,''));
 const proper=leading.match(/^(?:[A-ZÇĞİÖŞÜ0-9][\p{L}\p{N}.:'’+\-]*)(?:\s+(?:[A-ZÇĞİÖŞÜ0-9][\p{L}\p{N}.:'’+\-]*|of|the|and)){0,7}/u)?.[0];
 if(!proper)return [];
 const words=proper.split(' ');return Array.from({length:Math.min(3,words.length)},(_,trim)=>words.slice(0,words.length-trim).join(' ').replace(/:$/,''));
}
export function discoveryQueries(article){
 const title=String(article.title||''),intro=articleText(String(article.content||'').replace(/<br\s*\/?\s*>|<\/(?:p|h[1-6]|div|li)>/gi,' ')).slice(0,600);
 const quoted=[...title.matchAll(/[“"]([^”"]{3,100})[”"]/g)].map(m=>m[1]);
 const titleNames=properNames(title);
 // Leading prose is only a query hint; it cannot publish a card or bypass validation.
 const leadNames=[...intro.matchAll(/(?:[A-ZÇĞİÖŞÜ0-9][\p{L}\p{N}:'’+\-]*)(?:\s+(?:[A-ZÇĞİÖŞÜ0-9][\p{L}\p{N}:'’+\-]*|of|the|and)){0,7}/gu)].slice(0,12).flatMap(m=>properNames(m[0])).filter(n=>mentions(title,normalize(n)));
 const tags=(article.tags||[]).map(t=>String(t).replace(/^#/,'').replace(/([a-zçğıöşü])([A-ZÇĞİÖŞÜ])/g,'$1 $2').replace(/([A-ZÇĞİÖŞÜ])([A-ZÇĞİÖŞÜ][a-zçğıöşü])/g,'$1 $2').replace(/([\p{L}])([0-9])/gu,'$1 $2'));
 const supportedTags=tags.filter(t=>mentions(title,normalize(t))||mentions(intro,normalize(t)));
 const corroborated=leadNames.filter(n=>n.includes(' ')&&(normalize(title).startsWith(normalize(n)+' ')||normalize(title).startsWith(normalize(n)+"'")));
 const delimited=titleNames.filter(n=>n.includes(' ')&&new RegExp('(?:^|\\s)'+n.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+"(?=[,’',:])",'iu').test(intro));
 const names=[...delimited,...corroborated,...quoted,...titleNames.slice(0,1),...leadNames,...titleNames.slice(1),...supportedTags,article.category];
 return [...new Map(names.filter(Boolean).map(name=>[normalize(name),String(name).trim()])).entries()].filter(([n])=>n.length>=3&&!generic.has(n)).slice(0,4).map(([,name])=>name);
}
// A proper-name suffix may identify an unknown sequel/edition, not the base game.
function titleExtension(text,alias){
 const raw=String(text||'').trim();
 for(let i=1;i<=Math.min(raw.length,180);i++){
  if(/[\p{L}\p{N}]/u.test(raw[i]||'')||normalize(raw.slice(0,i))!==alias)continue;
  const tail=raw.slice(i).replace(/^[\s:]+/,'');
  if(operationStart(tail))return '';
  const word=tail.match(/^([A-ZÇĞİÖŞÜ][\p{L}\p{N}]+)/u)?.[1];
  if(!word)return '';
  const n=normalize(word);return /^(?:pc|ps[1-9]|xbox|switch|steam|android|ios)$/.test(n)?'':n;
 }
 return '';
}
// Relationships are evidence even when the related game has not entered the local catalog.
function specificLeadIdentity(intro,alias){
 if((alias.relatedIdentities||[]).some(r=>normalize(r.name)!==alias.normalized&&mentions(intro,normalize(r.name))))return true;
 // Unknown colon-qualified identities also fail closed without provider relationship metadata.
 const escaped=alias.normalized.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 const pattern=new RegExp(escaped.replace(/ /g,'\\s+')+'\\s*:\\s*','giu');
 for(const match of intro.matchAll(pattern))if(!operationStart(intro.slice(match.index+match[0].length))&&/^[A-ZÇĞİÖŞÜ][\p{L}\p{N}]+/u.test(intro.slice(match.index+match[0].length)))return true;
 return false;
}
// Providers emit evidence only. Acceptance is owned by validateDetection.
export const ruleDetector={version:ENGINE_VERSION,detect(article,aliases){
 const body=articleText(article.content),intro=body.slice(0,600),candidates=new Map();
 const normalizedTitle=normalize(article.title),normalizedIntro=normalize(intro),normalizedBody=normalize(body),normalizedExcerpt=normalize(article.excerpt);
 // Explicit child titles can use verified parent context, but never parent aliases as their identity.
 const families=new Map(aliases.map(a=>[a.game_id,a]));
 const explicitChildren=[...families.values()].filter(a=>a.parentId&&['Update','DLC','DLC / Add-on','Expansion'].includes(a.type)&&normalizedMentions(normalizedTitle,a.canonical)&&normalizedMentions(normalizedIntro,a.canonical));
 aliases=aliases.filter(a=>!explicitChildren.some(child=>a.igdb_id===child.parentId));
 const contextBlocked=/\b(?:film|dizi|yazilim|donanim)\b/u.test(normalize(article.category));
 const owners=new Map();for(const a of aliases){if(!owners.has(a.normalized))owners.set(a.normalized,new Set());owners.get(a.normalized).add(a.game_id);}
 const compactOwners=new Map();for(const a of aliases){const key=a.normalized.replace(/ /g,'');if(!compactOwners.has(key))compactOwners.set(key,new Set());compactOwners.get(key).add(a.game_id);}
 const supported=new Set();for(const value of [article.category,...(article.tags||[])]){const n=normalize(value);let ids=owners.get(n);
 if(String(value).startsWith('#')){const compact=n.replace(/ /g,'');const eligible=aliases.some(a=>a.normalized.includes(' ')&&(/\d$/.test(a.normalized)||compact.length>=8)&&a.normalized.replace(/ /g,'')===compact);if(eligible)ids=compactOwners.get(compact);}
 if(String(value).startsWith('#')&&['control','inside','stray','rust'].includes(n))continue;
 if(ids?.size===1)supported.add([...ids][0]);}
 for(const child of explicitChildren)if([article.category,...(article.tags||[])].some(v=>(child.parentAliases||[]).some(p=>normalize(p)===normalize(v))))supported.add(child.game_id);
 // Aliases and texts are both normalized (NFKC, lower case), so a literal substring miss proves a regex miss. Skip regex work for the vast majority of aliases.
 const quickMentions=(text,n)=>text.includes(n)?normalizedMentions(text,n):0;
 const normalizedCategory=normalize(article.category),normalizedTags=(article.tags||[]).map(normalize);
 for(const alias of aliases){const n=alias.normalized;const title=quickMentions(normalizedTitle,n),lead=quickMentions(normalizedIntro,n),count=quickMentions(normalizedBody,n),excerpt=quickMentions(normalizedExcerpt,n),category=normalizedCategory===n,tags=normalizedTags.includes(n);
 if(!title&&!lead&&!count&&!excerpt)continue;
 const collision=owners.get(n).size>1;
 const starts=text=>text===n||text.startsWith(n+' ')||text.startsWith(n+"'");
 const subject=starts(normalizedTitle);
 const contextSupported=!contextBlocked&&supported.has(alias.game_id);
 // Unrecognised editions/sequels must not inherit a base-game card.
 const suffix=normalizedTitle.slice(normalizedTitle.indexOf(n)+n.length).trim();
 const editionNumber=/^(?:[0-9]+|i|ii|iii|iv|v|vi|vii|viii|ix|x|remake|remastered|remaster|enhanced|definitive edition|complete edition|ultimate edition|dlc|dungeons|legends|black budget|ded net|mobile|avatar legends)(?: |'|$)/.test(suffix);
 const dated=/^(?:[1-9]|[12][0-9]|3[01]) (?:ocak|şubat|mart|nisan|mayis|haziran|temmuz|ağustos|eylül|ekim|kasim|aralik)(?: |'|$)/.test(suffix)||/^(?:19|20)[0-9]{2}(?:'[a-zçğıöşü]+)? (?:ertelen|ertelendi|çik|gel|yili)/.test(suffix);
 const dotted=normalize(String(article.title||'').replace(/(?<=\d)\.(?=\d)/g,'decimalpoint')).replace(/decimalpoint/g,'.');
 const tail=dotted.slice(dotted.indexOf(n)+n.length).trim();
 const patchContext=/güncelle|sürüm|yama|patch/.test(normalizedTitle+' '+normalizedIntro)&&!/devam oyunu|sequel/.test(normalizedTitle+' '+normalizedIntro);
 const patch=patchContext&&(/^[0-9]+\.[0-9]+(?:\.[0-9]+)*(?: |'|$)/.test(tail)||/^[0-9]+ (?:numarali )?(?:güncelle|sürüm|yama|patch)/.test(suffix));
 const extension=titleExtension(article.title,n);
 const knownLongerTitle=aliases.some(other=>other.game_id===alias.game_id&&other.normalized.startsWith(n+' ')&&normalizedMentions(normalizedTitle,other.normalized));
 const unknownExtension=!!extension&&!knownLongerTitle;
 const otherEdition=['mobile','remastered','remaster','enhanced','definitive edition'].some(suffix=>normalizedMentions(normalizedIntro,n+' '+suffix));
 const namedExpansion=alias.type==='Main Game'&&/\bdlc\b|genişleme|ek paket/i.test(intro.split(/[.!?](?:\s|$)/)[0]);
 const canonical=alias.canonical||aliases.find(other=>other.game_id===alias.game_id&&other.normalized.includes(' '))?.normalized||n;
 const shortIdentity=canonical.length<=3&&!canonical.includes(' ');
 const longIdentityEvidence=aliases.some(other=>other.game_id===alias.game_id&&other.normalized.includes(' ')&&other.normalized.length>=8&&(normalizedMentions(normalizedTitle,other.normalized)||normalizedMentions(normalizedIntro,other.normalized)));
 const edition=(shortIdentity&&!longIdentityEvidence)||(editionNumber&&!dated&&!patch&&!knownLongerTitle)||unknownExtension||namedExpansion||otherEdition||specificLeadIdentity(intro,alias);
 const evidence={gameId:alias.game_id,alias:n,title:!!title,lead:!!lead,count,category,tags,subject,collision,contextSupported,identityBlocked:edition,eligible:!collision&&!edition&&contextSupported&&title&&subject&&!!lead};
 const prior=candidates.get(alias.game_id);
 // Union evidence across provider/local-verified aliases of one identity, never across games.
 const merged=prior?{...prior,aliases:[...prior.aliases,n],title:prior.title||!!title,lead:prior.lead||!!lead,subject:prior.subject||subject,tags:prior.tags||tags,contextSupported:prior.contextSupported||contextSupported,collision:prior.collision||collision,identityBlocked:prior.identityBlocked||(!!title&&edition)||specificLeadIdentity(intro,alias)}:{...evidence,aliases:[n],identityBlocked:(!!title&&edition)||specificLeadIdentity(intro,alias)};
 merged.eligible=!merged.collision&&!merged.identityBlocked&&merged.contextSupported&&merged.title&&merged.subject&&merged.lead;
 candidates.set(alias.game_id,merged);
 }
 const comparisonTitle=comparisonHeading(article.title);
 const comparison=/\bvs\b|\band\b|collection|koleksiyon|bir arada|versus|karşılaştır|oyun listesi|satış listesi|[0-9]+ oyun|sekiz oyun|dokuz oyun/i.test(comparisonTitle)||/\s(?:ve|ile)\s+[A-ZÇĞİÖŞÜ][\p{L}\p{N}]+/u.test(comparisonTitle);
 return {engine:this.version,candidates:[...candidates.values()],queries:discoveryQueries(article),comparison};
}};
export function validateDetection(result){
 const candidates=result.candidates;
 if(result.comparison)return {status:'ambiguous',reason:'Karşılaştırma veya çok konulu başlık',gameId:null};
 if(candidates.some(c=>c.title&&c.identityBlocked))return {status:'ambiguous',reason:'Devam oyunu, sürüm veya ek içerik kimliği doğrulanamadı',gameId:null};
 const strong=candidates.filter(c=>c.eligible),titled=candidates.filter(c=>c.title);
 if(strong.length!==1||titled.some(c=>c.gameId!==strong[0]?.gameId)||candidates.some(c=>c.collision&&(c.title||c.lead)))return {status:candidates.length?'ambiguous':'unmatched',reason:candidates.length?'Ana oyun icin baslik, giris ve kategori/etiket destegi yetersiz veya celiskili':'Doğrulanmış oyun adı bulunamadı',gameId:null};
 const chosen=strong[0];return {status:'matched',reason:chosen.title?'Başlıkta doğrulanmış oyun adı':'Giriş, metin ve kategori/etiket desteği',gameId:chosen.gameId};
}
