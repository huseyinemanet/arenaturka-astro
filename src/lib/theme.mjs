import {cardSummary} from './card-summary.mjs';
import {publicEmojis} from './emoji-settings.mjs';
import {renderArticleTags} from '../components/ArticleTags.tsx';
import {customMemberAvatar} from './member-avatar.mjs';
import {categoryOrderClause} from './category-order.mjs';
import {mediaMetadataForUrl} from './media-propagation.mjs';
import {publicFooterPages} from './pages.mjs';
import {renderEmptyState} from '../components/SharedEmpty.tsx';
import {renderCommentEmojis} from './comment-emojis.mjs';
import {siteSetting,commentAvailability} from './site-settings.mjs';
import {originalMedia} from './media-cache.mjs';
import {memberLevels} from './member-groups.mjs';
import {icon} from './icons.mjs';
import {relativeTime,absoluteTime} from './relative-time.mjs';
import {cloudflareTurnstileSiteKey} from './cloudflare-services.mjs';
import {semanticTemplate,singleContentPage} from './markup.mjs';
import {normalizeContent} from './content.mjs';
import {optimizeImages} from './images.mjs';
import rawTemplates from './theme-templates.json' with {type:'json'};
import {all,one,number,postSelect,setting} from './db.mjs';
import avatarFiles from '../../public/tema/avatars/manifest.json' with {type:'json'};
import {categoryPath,pagePath,postPath,authorPath,navKey,subNavActive} from './urls.mjs';
import {plain,SITE} from './core.mjs';
const footerLinks=()=>publicFooterPages().map(p=>'<a class="at-text at-styles-preset-gl1jkw" href="'+escape(SITE)+'/'+escape(p.slug)+'">'+escape(p.title)+'</a>').join(' · ');
const templates=Object.fromEntries(Object.entries(rawTemplates).map(([page,variants])=>[page,Object.fromEntries(Object.entries(variants).map(([variant,parts])=>[variant,Object.fromEntries(Object.entries(parts).map(([key,html])=>[key,semanticTemplate(html,{card:/^(row|feature\d|related\d|cheat|game)$/.test(key),heading:key==='row'?'h2':'h3'})]))]))]));
export const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));
export const fill=(template,values)=>template.replace(/\{\{([a-z0-9_-]+)\}\}/g,(_,key)=>String(values[key]??''));
const fallback='/tema/assets/6bdcba94dbe4f7df.png';
/** @param {number | import('./render-models').PostTemplateSource} p
 * @returns {import('./render-models').PostTemplateValues} */
export function postData(p){if(typeof p==='number')p=one(postSelect+' WHERE p.id=?',p);const media=mediaMetadataForUrl(p.cover);const summary=p.card_summary?JSON.parse(p.card_summary):cardSummary(p.content,p.excerpt),words=summary.words,excerpt=summary.excerpt;return Object.fromEntries(Object.entries({url:SITE+'/'+p.slug,title:p.title,cover:p.cover||fallback,cover_alt:media?.alt||'',cover_caption:media?.caption||'',category:p.category,excerpt,author:p.author,author_url:authorPath({login:p.author_login}),avatar:avatarURL(p.author_id),initials:p.author.slice(0,2).toLocaleUpperCase('tr'),role:'Yazar',date:relativeTime(p.created_at),date_title:absoluteTime(p.created_at),date_iso:new Date(p.created_at*1000).toISOString(),reading_time:Math.max(1,Math.ceil(words/200))+' dakika ·',word_count:number(words)+' kelime'}).map(([k,v])=>[k,escape(v)]));}
/** @param {import('./render-models').PostTemplateSource[]} posts */
export function nativeRows(posts,variant='desktop',heading='h2'){const html=posts.map(p=>fill(templates.home[variant].row,postData(p))).join('');return heading==='h3'?html.replace(/<(\/?)h2\b/g,'<$1h3'):html;}
export function gameData(detail=false){
 const categories=all("SELECT c.*,(SELECT COUNT(*) FROM posts p WHERE p.category_id=c.id AND p.status='published') count,(SELECT cover FROM posts p WHERE p.category_id=c.id AND p.status='published' AND p.cover IS NOT NULL ORDER BY created_at DESC,id DESC LIMIT 1) cover FROM categories c ORDER BY "+categoryOrderClause+" LIMIT ?",detail?6:8);
 return categories.map(c=>Object.fromEntries(Object.entries({url:SITE+categoryPath(c),title:c.name,cover_alt:'',description:number(c.count)+' haber',cover:c.cover||fallback}).map(([k,v])=>[k,escape(v)])));
}
function latestNews(){const posts=all("SELECT slug,title FROM posts WHERE status='published' ORDER BY created_at DESC,id DESC LIMIT 5");return '<nav class="latest-news" aria-label="Son içerikler"><span class="latest-news-prefix">Son Haberler:</span><span class="latest-news-items">'+posts.map((p,i)=>'<a class="latest-news-link" href="'+escape(SITE+postPath(p))+'"'+(i?' hidden':'')+'>'+escape(p.title)+'</a>').join('')+'</span></nav>';}
function base(){const values={latest_news:latestNews(),asset_base:'/tema/assets/',home_url:SITE+'/',news_url:SITE+'/haberler',games_url:SITE+'/oyunlar',reviews_url:SITE+'/incelemeler',tech_url:SITE+'/bolum/teknoloji',auto_url:SITE+'/bolum/otomobil',cheats_url:SITE+'/hileler',copyright:'© '+new Date().getFullYear()+' '+siteSetting('copyright_name'),performance:'Astro ile hazırlandı. İçerikler forum arşivinden aktarıldı.'};for(const p of ['PC','PlayStation','Xbox','Nintendo','Mobil'])values['platform_'+p.toLowerCase()]=SITE+'/platform/'+p.toLowerCase();for(const i of ['hakkimizda','cerez-politikasi','kullanim-kosullari','gizlilik','iletisim','reklam','dmca','site-haritasi'])values['info_'+i]=SITE+'/'+i;return Object.fromEntries(Object.entries(values).map(([k,v])=>[k,k==='latest_news'?v:escape(v)]));}
export function nativeComments(post,comments,page=1,member=null){const levels=memberLevels(comments.map(c=>c.author_id));return '<section class="native-comments">'+(post.comment_count?'<h2>'+number(post.comment_count)+' yorum</h2>':renderEmptyState({className:'comment-empty',icon:'chat',title:'İlk yorum senden gelsin',description:'Henüz yorum yok. Görüşünü paylaş, sohbeti başlat.'}))+(comments.length?'<ol class="comment-list">'+comments.map(c=>'<li id="yorum-'+c.id+'">'+(c.origin==='source'?'<span id="msg'+c.id+'" aria-hidden="true"></span>':'')+'<article class="comment-body"><div class="comment-author"><img class="member-avatar comment-avatar" src="'+(c.author_id?avatarURL(c.author_id):'/tema/avatars/fallback.svg')+'" alt="" width="36" height="36" loading="lazy"/><div class="comment-author-details"><strong>'+escape(c.author_name)+(c.origin==='guest'&&!c.author_id?'<span class="guest-label"> · Ziyaretçi</span>':'')+'</strong>'+memberBadge(levels.get(c.author_id))+'<time class="comment-metadata" datetime="'+new Date(c.created_at*1000).toISOString()+'" title="'+escape(absoluteTime(c.created_at))+'" data-relative-time>'+escape(relativeTime(c.created_at))+'</time></div></div><div class="comment-content">'+renderCommentEmojis(c.content)+'</div>'+commentReportForm(c,member)+'</article></li>').join('')+'</ol>':'')+((page>1?'<a class="page-numbers" href="'+commentPageURL(post,page-1)+'#yorumlar">Önceki</a>':'')+(post.comment_count>page*30?'<a class="page-numbers" href="'+commentPageURL(post,page+1)+'#yorumlar">Sonraki</a>':''))+commentForm(post,member)+'</section>';}
/** @param {'home'|'detail'|'about'} page
 * @param {import('./render-models').PostTemplateSource[]} [posts]
 * @param {import('./render-models').NativeRenderOptions} [options] */
export function nativeVariants(page,posts=[],options={}){
 const single=page==='detail',defaults=base(),data=single?postData(options.post):{};
 const games=gameData(single),featured=options.featured||[];
 const cheats=all(postSelect+" WHERE p.status='published' AND p.search_text LIKE '%hile%' ORDER BY p.created_at DESC,p.id DESC LIMIT 8");
 const articleBody=single?normalizeContent(options.post.content,all('SELECT t.name FROM tags t JOIN post_tags pt ON pt.tag_id=t.id WHERE pt.post_id=?',options.post.id).map(t=>t.name))+nativeTags(options.post.id):'';
 return ['desktop','tablet','mobile'].map(variant=>{
  const t=templates[page][variant],content=variant==='desktop'||!options.contentOnlyOnce;
  const v={...defaults,...data,header_search:headerSearch(variant),about_body:content?options.content||'':''};
  if(content){
   v.games=games.map(c=>fill(t.game,c)).join('');
   if(single){
    v.body=articleBody;v.comments=nativeComments(options.post,options.comments,options.page,options.member);
    for(const [i,p] of options.related.entries())v['related'+i]=fill(t['related'+i],postData(p));
   }else{
    v.list_title=escape(options.title||'Son Haberler');
    v.rows=(options.prefix||'')+(options.content??(posts.length?nativeRows(posts,variant):featured.length?'':renderEmptyState({icon:'file',title:'Henüz haber yok',description:'Haberler yayımlandığında burada görünecek.'})));
    v.cheats=cheats.map(p=>fill(t.cheat,postData(p))).join('');
    featured.forEach((p,i)=>v['feature'+i]=fill(t['feature'+i],postData(p)));
    v.more=options.more&&posts.length?t.more+'<nav class="home-news-pagination" aria-label="Haber arşivi"><a href="/haberler/sayfa/2" rel="next">Sonraki haberler</a></nav>':options.pagination||'';
   }
  }
  let html=fill(t.page.replace(/(<p\b[^>]*>)(?:(?!<\/p>)[\s\S])*?\{\{info_hakkimizda\}\}(?:(?!<\/p>)[\s\S])*?<\/p>/g,(_,open)=>open.replace('>',' data-footer-pages>')+footerLinks()+'</p>').replaceAll('Tüm hakları saklıdır.', '{{footer_note}}'),{...v,footer_note:escape(siteSetting('footer_note'))});
  if(single&&data.cover_caption)html=html.replace(/<figure\b[^>]*class="[^"]*native-article-cover[^"]*"[^>]*>[\s\S]*?<\/figure>/,figure=>figure.replace('<figure','<figure aria-describedby="article-cover-caption"')+'<p id="article-cover-caption" class="native-cover-caption" style="font-size:13px;line-height:1.5;color:#525252;margin:8px 0 20px">'+data.cover_caption+'</p>');
  if(!single&&page!=='about')html=html.replace(/<h2([^>]*)>/,'<h1$1>').replace('</h2>','</h1>');
  return '<div class="arena-native-variant '+(!single&&!featured.length?'arena-list-page':'')+'" data-native-variant="'+variant+'">'+optimizePublicImages(html,variant,true)+'</div>';
 }).join('');
}

/** @param {'home'|'detail'|'about'} page
 * @param {import('./render-models').PostTemplateSource[]} [posts]
 * @param {import('./render-models').NativeRenderOptions} [options] */
export function nativePage(page,posts=[],options={}){
 return singleContentPage(nativeVariants(page,posts,{...options,contentOnlyOnce:true}),{page,featured:!!options.featured?.length});
}

export function nativeTags(postId){return renderArticleTags(all('SELECT t.* FROM tags t JOIN post_tags pt ON pt.tag_id=t.id WHERE pt.post_id=? ORDER BY t.normalized',postId));}

export function avatarURL(id,thumbnail=false){if(one('SELECT source_active FROM members WHERE id=?',id)?.source_active===0)return '/tema/avatars/fallback.svg';const custom=customMemberAvatar(id,thumbnail);if(custom)return custom;const file=avatarFiles[String(id)]||'fallback.svg';return '/tema/avatars/'+(thumbnail&&!file.endsWith('.svg')?'thumbs/'+file+'.webp':file);}
const commentPageURL=(post,page)=>page>1?postPath(post)+'/yorumlar/sayfa/'+page:postPath(post);
export function decorateNavigation(html,path){const active=navKey(path);return html.replace(/<a\b([^>]*data-nav="([^"]+)"[^>]*)>/g,(full,attrs,key)=>'<a'+attrs+(key===active||subNavActive(key,path)||(active==='platform'&&key==='platform-'+path.split('/')[2])?' aria-current="page"':'')+'>');}


export function optimizePublicImages(html,variant,priority=false){return optimizeImages(html,{variant:'shared',priority,lookup:src=>{const m=src.match(/^\/media\/([a-f0-9]{24}\.(?:png|jpg|gif|webp|avif))$/);if(!m)return null;if(!originalMedia.has(m[1]))originalMedia.set(m[1],one('SELECT COALESCE(cloudinary_url,original_url) original_url FROM media WHERE filename=?',m[1])?.original_url||null);return originalMedia.get(m[1]);}});}

function headerSearch(variant){const id='header-search-'+variant;return '<form class="inline-search dark" action="/arama" method="get" data-clean-search role="search"><input class="md:text-[15px]!" id="'+id+'" name="q" type="search" role="combobox" aria-label="Sitede ara" aria-autocomplete="list" aria-expanded="false" aria-controls="'+id+'-results" autocomplete="off" placeholder="Arama yap…" maxlength="150"/><button type="submit" data-ui-class="hover:bg-transparent hover:text-foreground dark:hover:bg-transparent" aria-label="Ara">'+icon('search',{size:18})+'</button><template class="inline-search-empty">'+renderEmptyState({className:'site-empty--compact',titleAs:'p',title:'Sonuç bulunamadı',description:'Bu aramayla eşleşen içerik bulunamadı.'})+'</template><div data-slot="combobox-popup" class="inline-search-panel" hidden><div class="inline-search-status" role="status"></div><ul id="'+id+'-results" role="listbox" aria-label="Arama önerileri"></ul><a class="inline-search-all" href="/haberler">Tüm sonuçları gör</a></div></form>';}

function commentForm(post,member=null){const availability=commentAvailability(post,member);if(!availability.open)return '<p class="comment-account">'+(availability.login?'Yorum yapmak için <a href="/giris?sonraki='+encodeURIComponent(postPath(post)+'#yorumlar')+'">giriş yapın</a>.':escape(availability.reason))+'</p>';const turnstileSiteKey=cloudflareTurnstileSiteKey();return '<form class="public-comment-form" action="/yorum-gonder" method="post"'+(turnstileSiteKey?' data-turnstile-sitekey="'+escape(turnstileSiteKey)+'"':'')+'><header class="comment-form-heading"><h3>Yorumunu paylaş</h3><p>Yorumun moderasyon kurallarına göre yayımlanır veya incelemeye alınır. E-posta adresin yayımlanmaz.</p></header><input type="hidden" name="post_id" value="'+post.id+'"/><input type="hidden" name="token" value=""/>'+(member?'<p class="comment-account">'+escape(member.display_name)+' olarak yorum yapıyorsun. <a href="/giris">Hesabın</a></p>':'<p class="comment-account comment-guest-entry"><a class="button comment-google" data-ui-variant="secondary" data-ui-class="h-11" href="/giris?sonraki='+encodeURIComponent(postPath(post)+'#yorumlar')+'">'+icon('google',{size:20})+'Google ile giriş yap</a><span>veya ziyaretçi olarak devam et.</span></p>')+(member?'':'<label>Görünen adın<input name="name" placeholder="Yorumlarda görünecek adın" autocomplete="nickname" minlength="2" maxlength="60" required/></label><label>E-posta adresin<input name="email" type="email" placeholder="ornek@eposta.com" autocomplete="email" maxlength="254" required/></label>')+'<div class="comment-composer"><label for="public-comment">Yorumun</label><div data-comment-emojis data-emoji-catalog="'+escape(JSON.stringify(publicEmojis()))+'"></div><textarea id="public-comment" name="comment" placeholder="Bu haber hakkında ne düşünüyorsun?" rows="5" minlength="5" maxlength="'+siteSetting('comment_max_length')+'" required></textarea></div><label class="comment-honeypot" aria-hidden="true">Web sitesi<input name="website" tabindex="-1" autocomplete="off"/></label>'+ (turnstileSiteKey?'<div class="comment-turnstile" data-turnstile></div>':'') +'<p class="comment-privacy">Gönderdiğin ad ve onaylanan yorumun herkese açık olarak gösterilir. <a href="/gizlilik">Gizlilik Politikası</a>, <a href="/kullanim-kosullari">Kullanım Koşulları</a> ve <a class="whitespace-nowrap" href="/yorum-kurallari" data-comment-rules aria-haspopup="dialog" aria-expanded="false" aria-controls="comment-rules-dialog">Yorum Kuralları</a>.</p><button type="submit" disabled>Yorumu gönder</button><p data-comment-fallback><a href="'+postPath(post)+'?comment_form=1#yorumlar">JavaScript kullanmadan yorum formunu aç</a></p><p class="comment-feedback" role="status" tabindex="-1"></p></form>';}

export function memberBadge(level){const g=level?.group;return g?'<span class="member-rank" style="--rank-color:'+g.color+'" title="'+escape(g.description||g.name)+'">'+escape(g.name)+'</span>':'';}

export function commentReportForm(comment,member){return member?'<details class="comment-report"><summary>Yorumu bildir</summary><form action="/yorum-bildir" method="post"><input type="hidden" name="id" value="'+comment.id+'"/><input type="hidden" name="csrf" value="'+escape(member.csrf)+'"/><label>Bildirim nedeni<textarea name="reason" minlength="5" maxlength="500" required></textarea></label><button type="submit">Bildir</button></form></details>':'';}
