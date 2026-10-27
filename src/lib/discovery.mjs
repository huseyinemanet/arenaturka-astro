import {createHash} from 'node:crypto';
import {all} from './db.mjs';
import {plain,SITE} from './core.mjs';
import {categoryPath,postPath,isPostSlug} from './urls.mjs';
import {writingText} from './writing-style.mjs';
export const xml=value=>String(value??'').toWellFormed().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]));
export function discoveryResponse(body,type,request){
 const etag='"'+createHash('sha256').update(body).digest('hex')+'"';
 const headers={'Content-Type':type+'; charset=utf-8','Cache-Control':'public, max-age=300','ETag':etag,'X-Content-Type-Options':'nosniff'};
 const tags=request?.headers.get('if-none-match')?.split(',').map(t=>t.trim().replace(/^W\//,''));
 return new Response(tags?.some(t=>t===etag||t==='*')?null:body,{status:tags?.some(t=>t===etag||t==='*')?304:200,headers});
}
export function rssBody(){
 const posts=all("SELECT p.id,p.slug,p.title,p.excerpt,p.created_at,m.display_name author FROM posts p JOIN members m ON m.id=p.author_id WHERE p.status='published' ORDER BY p.created_at DESC,p.id DESC LIMIT 50").filter(p=>isPostSlug(p.slug));
 return '<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>ArenaTurka</title><link>'+xml(SITE+'/')+'</link><description>Oyun ve teknoloji içerikleri</description><language>tr</language>'+posts.map(p=>'<item><title>'+xml(writingText(p.title))+'</title><link>'+xml(SITE+postPath(p))+'</link><guid isPermaLink="false">'+xml(SITE+'/#post-'+p.id+'-'+p.created_at)+'</guid><pubDate>'+new Date(p.created_at*1000).toUTCString()+'</pubDate><dc:creator>'+xml(writingText(p.author))+'</dc:creator><description>'+xml(writingText(plain(p.excerpt)))+'</description></item>').join('')+'</channel></rss>';
}
export function llmsBody(){
 const categories=all("SELECT c.name FROM categories c WHERE EXISTS(SELECT 1 FROM posts p WHERE p.category_id=c.id AND p.status='published') ORDER BY c.id LIMIT 100");
 const label=s=>writingText(s).replace(/[\r\n\[\]\\]/g,' ').trim();
 return '# ArenaTurka\n\n> Türkçe oyun ve teknoloji haberleri, rehberler ve topluluk arşivi.\n\nBu dosya deneysel bir keşif yardımcısıdır; sıralama veya atıf garantisi değildir. Kullanım hakları robots.txt ve yayıncı politikasıyla belirlenir.\n\n## Temel kaynaklar\n\n'+[['Anasayfa','/'],['Haberler ve rehberler','/haberler'],['Oyunlar','/oyunlar'],['İncelemeler','/incelemeler'],['RSS','/rss.xml'],['Sitemap','/sitemap.xml'],['Hakkımızda','/hakkimizda']].map(([name,path])=>'- ['+name+']('+SITE+path+')').join('\n')+'\n\n## İçerik merkezleri\n\n'+categories.map(c=>'- ['+label(c.name)+']('+SITE+categoryPath(c)+')').join('\n')+'\n';
}
