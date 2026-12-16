import {renderAlbums} from './albums.mjs';
import {richFragment} from './rich-fragment';
import {decodeHTML} from 'entities';
import {postData,gameData,avatarURL,memberBadge,optimizePublicImages} from './theme.mjs';
import {all,cardSelect} from './db.mjs';
import {publicFooterPages} from './pages.mjs';
import {siteSetting} from './site-settings.mjs';
import {SITE,slugify} from './core.mjs';
import {SECTIONS,MIXED_SUBMENU,sectionOf,sectionPath} from './sections.mjs';
import type {articleNavigation} from './urls.mjs';
import type {PostTemplateSource,NativeChromeData} from './render-models';

// The legacy escaped projection remains the differential reference. Astro receives
// raw text/attribute values and performs its own escaping exactly once.
export function postValues(post:PostTemplateSource):Record<string,string>{return Object.fromEntries(Object.entries(postData(post)).map(([key,value])=>[key,decodeHTML(value)]));}
export function nativeGames(detail=false):Record<string,string>[]{return gameData(detail).map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,decodeHTML(String(value))])));}
export function nativeCheats(){return all<PostTemplateSource>(cardSelect+" WHERE p.status='published' AND p.search_text LIKE '%hile%' ORDER BY p.created_at DESC,p.id DESC LIMIT 8");}
export function categoryNameForPath(pathname:string){const slug=/^\/kategori\/([^/]+)/.exec(pathname)?.[1];return slug?all<{name:string}>('SELECT name FROM categories').find(c=>slugify(c.name)===slug)?.name||'':'';}
export type SubmenuItem={key:string;label:string;href:string;cls:string};
const SUBMENU_CLASSES=['at-1hh989g','at-1t5xfka','at-meeqpu','at-16ap30a','at-1r5mp86'];
const withClasses=(items:Omit<SubmenuItem,'cls'>[]):SubmenuItem[]=>items.map((item,i)=>({...item,cls:SUBMENU_CLASSES[i%SUBMENU_CLASSES.length]+'-container'}));
// One shared sub menu: platforms for game pages, the section's existing categories elsewhere.
export function submenuFor(pathname?:string,categoryName='',navigation?:ReturnType<typeof articleNavigation>):SubmenuItem[]{
 const key=navigation?.section??sectionOf(pathname,categoryName),section=(SECTIONS as Record<string,{title:string;categories:string[]}>)[key];

 if(key==='genel'){
  const names=new Set(all<{name:string}>('SELECT name FROM categories').map(c=>c.name));
  return withClasses(MIXED_SUBMENU.filter(n=>names.has(n)).map(n=>({key:'sub-'+slugify(n),label:n,href:SITE+'/kategori/'+slugify(n)})));
 }
 if(!section){
  const items=['PC','PlayStation','Xbox','Nintendo','Mobil'].map(p=>({key:'platform-'+p.toLowerCase(),label:p,href:SITE+'/platform/'+p.toLowerCase()}));
  items.unshift({key:'sub-advisor',label:'Ne Oynasam?',href:SITE+'/ne-oynasam'});
  if(all<{visible:number}>('SELECT visible FROM game_release_sync')[0]?.visible)items.unshift({key:'sub-calendar',label:'Çıkış Takvimi',href:SITE+'/oyun-cikis-takvimi'});
  if(navigation?.category)items.unshift({key:'sub-'+slugify(navigation.category.name),label:navigation.category.name,href:SITE+navigation.category.path});
  return withClasses(items);
 }
 const existing=new Set(all<{name:string}>('SELECT name FROM categories').map(c=>c.name));
 return withClasses([{key:'sub-'+key,label:'Tümü',href:SITE+sectionPath(key)},...section.categories.filter(n=>existing.has(n)).map(n=>({key:'sub-'+slugify(n),label:n,href:SITE+'/kategori/'+slugify(n)}))]);
}
export function loadChrome(pathname?:string,categoryName='',navigation?:ReturnType<typeof articleNavigation>):NativeChromeData{
 const latest=all<{slug:string;title:string}>("SELECT slug,title FROM posts WHERE status='published' ORDER BY created_at DESC,id DESC LIMIT 5");
 const pages=publicFooterPages();
 const values:Record<string,string>={asset_base:'/tema/assets/',home_url:SITE+'/',news_url:SITE+'/haberler',games_url:SITE+'/oyunlar',reviews_url:SITE+'/incelemeler',tech_url:SITE+'/bolum/teknoloji',auto_url:SITE+'/bolum/otomobil',cheats_url:SITE+'/hileler',copyright:'© '+new Date().getFullYear()+' '+siteSetting('copyright_name'),footer_note:siteSetting('footer_note')};
 for(const p of ['PC','PlayStation','Xbox','Nintendo','Mobil'])values['platform_'+p.toLowerCase()]=SITE+'/platform/'+p.toLowerCase();
 return {latest,pages,values,submenu:submenuFor(pathname,categoryName,navigation)};
}
export {avatarURL,memberBadge};

// Rich stored HTML keeps the existing bounded image transformation.
export const nativeRichImages=(html:string,priority=false)=>richFragment(optimizePublicImages(renderAlbums(html),'desktop',priority));
