import {writingText} from './writing-style.mjs';
import {pageBySlug} from './pages.mjs';
import {one,setting} from './db.mjs';
import {SITE,plain} from './core.mjs';
import {articleRoute,authorPath,articleBreadcrumbs,articleNavigation,postPath} from './urls.mjs';
// Category labels are explicit editorial evidence; historical forum imports remain generic.
export function articleSchemaType(post){
 if(post.source_message_id)return 'BlogPosting';
 const category=String(post.category||'').toLocaleLowerCase('tr-TR');
 if(['haberler','oyun haberleri','teknoloji haberleri'].includes(category))return 'NewsArticle';
 if(['rehberler','oyun rehberleri','teknik rehberler'].includes(category))return 'Article';
 return 'BlogPosting';
}
export function structuredData(path,title,description,context={}){
 const url=SITE+path,match=articleRoute(path),post=Object.hasOwn(context,'post')?context.post:match?one("SELECT p.*,m.display_name author,m.login author_login,c.name category FROM posts p JOIN members m ON m.id=p.author_id JOIN categories c ON c.id=p.category_id WHERE p.slug=? AND p.status='published'",match.slug):null;
 const crumbs=post?articleBreadcrumbs(path,post.title,articleNavigation(post.category)):[
  {name:'Anasayfa',path:'/'},{name:title.replace(/ · ArenaTurka$/,''),path}
 ];
 const result=path==='/'?[]:[{'@context':'https://schema.org','@type':'BreadcrumbList',itemListElement:crumbs.map((c,i)=>({'@type':'ListItem',position:i+1,name:writingText(c.name),item:SITE+c.path}))}];
 result.push({'@context':'https://schema.org','@type':'Organization','@id':SITE+'/#organization',name:'ArenaTurka',url:SITE,contactPoint:{'@type':'ContactPoint',contactType:'customer support',url:SITE+'/iletisim',availableLanguage:'tr'},logo:SITE+'/tema/assets/logo-symbol.svg'});
 if(post)result.push({'@context':'https://schema.org','@type':articleSchemaType(post),'@id':SITE+postPath(post),headline:writingText(post.title),description:writingText(plain(description)),mainEntityOfPage:SITE+postPath(post),url:SITE+postPath(post),inLanguage:'tr-TR',datePublished:new Date(post.created_at*1000).toISOString(),dateModified:new Date(Math.max(post.updated_at,post.created_at)*1000).toISOString(),author:{'@type':'Person','@id':SITE+authorPath({login:post.author_login})+'#person',name:writingText(post.author),url:SITE+authorPath({login:post.author_login})},publisher:{'@id':SITE+'/#organization'},...(post.cover?{image:[new URL(post.cover,SITE).href]}:{})});
 else if(/^\/profil\/[^/]+(?:\/yorumlar)?(?:\/sayfa\/[1-9]\d*)?$/.test(path)){
  let login;try{login=decodeURIComponent(path.split('/')[2]);}catch{login='';}
  const author=one('SELECT id,login,display_name FROM members WHERE login=? COLLATE NOCASE',login);
  if(author)result.push({'@context':'https://schema.org','@type':'ProfilePage','@id':url,name:writingText(title),description:writingText(plain(description)),url,inLanguage:'tr-TR',mainEntity:{'@type':'Person','@id':SITE+authorPath(author)+'#person',name:writingText(author.display_name),url:SITE+authorPath(author)}});
 }
 else result.push({'@context':'https://schema.org','@type':path==='/'?'WebSite':pageBySlug(path.slice(1))?'WebPage':'CollectionPage','@id':url,publisher:{'@id':SITE+'/#organization'},name:writingText(title),description:writingText(plain(description)),url,inLanguage:'tr-TR'});
 return result;
}

export function sharingImage(path,context={}){
 const route=articleRoute(path);
 const cover=Object.hasOwn(context,'post')?context.post?.cover:route?one("SELECT cover FROM posts WHERE slug=? AND status='published'",route.slug)?.cover:null;
 // The shared image is a local 1280px asset; article pages use their actual cover.
 return new URL(cover||setting('site_social_image','')||'/tema/images/fallback-1280.webp',SITE).href;
}

// Safari's metadata reader expects @context on the top-level object.
// A graph preserves every schema node while avoiding its top-level array bug.
export function structuredDataDocument(path,title,description,context={}){
 return {'@context':'https://schema.org','@graph':structuredData(path,title,description,context)};
}
