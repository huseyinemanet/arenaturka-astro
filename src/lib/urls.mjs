import {SECTIONS,sectionOf,sectionPath} from './sections.mjs';
import {slugify,SITE} from './core.mjs';
export const pagePath=(base,page=1)=>page>1?base+'/sayfa/'+page:base;
export const searchSegment=q=>encodeURIComponent(String(q).normalize('NFC').trim().replace(/\s+/g,'-'));
export const searchPath=(q,base='')=>q?(base||'')+'/arama/'+searchSegment(q):(base||'/haberler');
export const categoryPath=c=>'/kategori/'+slugify(c.name);
export const authorPath=author=>'/profil/'+encodeURIComponent(author.login);
export const tagPath=t=>'/konu-etiketleri/'+encodeURIComponent(t.normalized);
export const INFO_SLUGS=['hakkimizda','cerez-politikasi','kullanim-kosullari','gizlilik','yorum-kurallari','iletisim','reklam','dmca'];
const INFO_ALIASES={'kullanim-sartlari':'kullanim-kosullari','gizlilik-politikasi':'gizlilik'};
export const RESERVED_SLUGS=new Set([...INFO_SLUGS,'is-birligi','site-haritasi','haberler','oyunlar','ne-oynasam','oyun-cikis-takvimi','oyun','hileler','incelemeler','konu-etiketleri','kategori','yazar','profil','platform','arama','arsiv','admin','api','auth','giris','kayit','parolami-unuttum','parola-sifirla','eposta-dogrula','hesabim','tema','tema-servis','_theme','media','avatar','yazi','bilgi','yorum-gonder','yorum-bildir','sitemap.xml','sitemap-static.xml','sitemap-boards.xml','sitemap-topics.xml','sitemap-tags.xml','robots.txt','rss.xml','llms.txt','indexnow-key.txt','favicon.svg','404']);
export const isPostSlug=slug=>!!slug&&!RESERVED_SLUGS.has(slug)&&!/[\\/?#]/.test(slug);
export const postPath=p=>'/'+encodeURIComponent(p.slug);
export const infoPath=slug=>slug==='site-haritasi'?'/sitemap.xml':'/'+slug;
export function legacyInfoPath(path){
 const match=path.replace(/\/+$/,'').match(/^\/(?:sayfa|bilgi)\/([^/]+)$/);if(!match)return null;
 const slug=INFO_ALIASES[match[1]]||match[1];
 return [...INFO_SLUGS,'site-haritasi'].includes(slug)?infoPath(slug):null;
}
export function articleRoute(path){
 const match=path.match(/^\/([^/]+)(?:\/yorumlar(?:\/sayfa\/([1-9]\d*))?)?$/);if(!match)return null;
 let slug;try{slug=decodeURIComponent(match[1]);}catch{return null;}
 const page=Number(match[2]||1);return isPostSlug(slug)&&page<=10000?{slug,page}:null;
}
// Rebase stored links at render time, keeping the immutable source archive intact.
export function internalHref(value){
 if(!value||!(/^(?:https?:\/\/|\/)/i.test(value)))return value;
 let url;try{url=new URL(value,SITE);}catch{return value;}
 const origin=new URL(SITE).origin;
 if(url.origin!==origin&&!['https://arenaturka.com','https://www.arenaturka.com'].includes(url.origin))return value;
 const post=url.pathname.match(/^\/yazi\/([^/]+)(\/yorumlar(?:\/sayfa\/[1-9]\d*)?)?\/?$/);
 let path=post?'/'+post[1]+(post[2]||''):legacyInfoPath(url.pathname);
 if(!path&&/^\/yazar\/[^/]+(?:\/yorumlar)?(?:\/sayfa\/[1-9]\d*)?\/?$/.test(url.pathname))path=url.pathname.replace(/^\/yazar\//,'/profil/');
 if(!path)return value;
 return (/^https?:\/\//i.test(value)?origin:'')+path+url.search+url.hash;
}
export const tagDirectoryPath=(q='',letter='')=>'/konu-etiketleri'+(q?'/arama/'+searchSegment(q):letter?'/harf/'+encodeURIComponent(letter):'');
export function archivePath(q='',category=null){const base=category?categoryPath(category):q==='hile'?'/hileler':q==='inceleme'?'/incelemeler':null;return category?searchPath(q,base):base||searchPath(q);}
const SECTION_NAV={teknoloji:'tech',otomobil:'auto'};
export function articleNavigation(categoryName){
 const section=sectionOf('',categoryName);
 const primary=SECTION_NAV[section]||'news';
 const category=categoryName?{name:categoryName,path:categoryPath({name:categoryName})}:null;
 return {section,primary,category};
}
export function articleBreadcrumbs(path,title,{section,primary,category}){
 const crumbs=[{name:'ArenaTurka',path:'/'}];
 if(primary==='news'&&category?.name!=='Haberler')crumbs.push({name:'Haberler',path:'/haberler'});
 const sectionInfo=SECTIONS[section];
 if(sectionInfo)crumbs.push({name:sectionInfo.short,path:sectionPath(section)});
 if(category)crumbs.push(category);
 return [...crumbs,{name:title,path}];
}
function sectionNavKey(path){
 const m=/^\/(bolum|kategori)\/([^/]+)/.exec(path);if(!m)return '';
 if(m[1]==='bolum')return SECTION_NAV[m[2]]||'';
 for(const [key,section] of Object.entries(SECTIONS))if(section.categories.some(n=>slugify(n)===m[2]))return SECTION_NAV[key]||'';
 return '';
}
// Sub menu items carry data-nav="sub-<slug>"; both /bolum/<section> and /kategori/<slug> paths activate theirs.
export const subNavActive=(key,path)=>key==="sub-advisor"?path==="/ne-oynasam":key==="sub-calendar"?/^\/oyun-cikis-takvimi(?:\/|$)/.test(path):/^\/(?:bolum|kategori)\//.test(path)&&key==='sub-'+path.split('/')[2];
export function navKey(path){if(path==='/')return 'home';const section=sectionNavKey(path);if(section)return section;if(/^\/hileler(?:\/|$)/.test(path))return 'cheats';if(/^\/incelemeler(?:\/|$)/.test(path))return 'reviews';if(/^\/(?:oyunlar|ne-oynasam|oyun-cikis-takvimi|oyun|kategori)(?:\/|$)/.test(path))return 'games';if(/^\/platform\//.test(path))return 'platform';if(/^\/(?:haberler|yazi|arama)(?:\/|$)/.test(path))return 'news';if(articleRoute(path))return 'news';return '';}
export const canonicalURL=path=>new URL(path,SITE).href;
