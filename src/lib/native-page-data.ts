import {renderAlbums} from './albums.mjs';
import {richFragment} from './rich-fragment';
import {decodeHTML} from 'entities';
import {postData,gameData,avatarURL,memberBadge,optimizePublicImages} from './theme.mjs';
import {all,postSelect} from './db.mjs';
import {publishedPages} from './pages.mjs';
import {siteSetting} from './site-settings.mjs';
import {SITE} from './core.mjs';
import type {PostTemplateSource,NativeChromeData} from './render-models';

// The legacy escaped projection remains the differential reference. Astro receives
// raw text/attribute values and performs its own escaping exactly once.
export function postValues(post:PostTemplateSource):Record<string,string>{return Object.fromEntries(Object.entries(postData(post)).map(([key,value])=>[key,decodeHTML(value)]));}
export function nativeGames(detail=false):Record<string,string>[]{return gameData(detail).map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,decodeHTML(String(value))])));}
export function nativeCheats(){return all<PostTemplateSource>(postSelect+" WHERE p.status='published' AND p.search_text LIKE '%hile%' ORDER BY p.created_at DESC,p.id DESC LIMIT 8");}
export function loadChrome():NativeChromeData{
 const latest=all<{slug:string;title:string}>("SELECT slug,title FROM posts WHERE status='published' ORDER BY created_at DESC,id DESC LIMIT 5");
 const pages=publishedPages().filter(p=>p.footer_visible).map(p=>({slug:String(p.slug),title:String(p.title)}));
 const values:Record<string,string>={asset_base:'/tema/assets/',home_url:SITE+'/',news_url:SITE+'/haberler',games_url:SITE+'/oyunlar',reviews_url:SITE+'/incelemeler',cheats_url:SITE+'/hileler',copyright:'© '+new Date().getFullYear()+' '+siteSetting('copyright_name'),footer_note:siteSetting('footer_note')};
 for(const p of ['PC','PlayStation','Xbox','Nintendo','Mobil'])values['platform_'+p.toLowerCase()]=SITE+'/platform/'+p.toLowerCase();
 return {latest,pages,values};
}
export {avatarURL,memberBadge};

// Rich stored HTML keeps the existing bounded image transformation.
export const nativeRichImages=(html:string,priority=false)=>richFragment(optimizePublicImages(renderAlbums(html),'desktop',priority));
