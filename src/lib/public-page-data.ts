import {siteSetting} from './site-settings.mjs';
import type {PostWithAuthor,PostCard} from './db-types';
import type {CommentEntry,PublicRoute} from './render-models';
import {one,all,postSelect,cardSelect} from './db.mjs';
import {SECTIONS,sectionCategoryIds,sectionPath} from './sections.mjs';

export function loadHomePosts(){
 return all<PostCard>(cardSelect+" WHERE p.status='published' ORDER BY p.created_at DESC,p.id DESC LIMIT 15");
}

export function loadLegacyArticle(id:number){
 return one<{slug:string}>("SELECT slug FROM posts WHERE id=? AND status='published'",id);
}

export function loadArticlePost(slug:string){
 return one<PostWithAuthor>(postSelect.replace('SELECT p.*,',"SELECT p.*,(SELECT modified_at FROM discovery_modified WHERE post_id=p.id) seo_modified,")+' WHERE p.slug=?',slug);
}

export function loadArticleDiscussion(post:PostWithAuthor,page:number,{includeTalking=true}={}){
 const comments=all<CommentEntry>("SELECT * FROM comment_entries WHERE post_id=? AND status='approved' ORDER BY created_at,id LIMIT 30 OFFSET ?",post.id,(page-1)*30);
 const related=loadArticleRecommendations(post);
 const since=Math.floor(Date.now()/1000)-30*86400;
 const talking=includeTalking?all<PostCard & {recent_comments:number}>(cardSelect.replace(" FROM posts p",",(SELECT COUNT(*) FROM comment_entries rc WHERE rc.post_id=p.id AND rc.status='approved' AND rc.created_at>=?) recent_comments FROM posts p")+" WHERE p.status='published' AND p.id!=? AND EXISTS(SELECT 1 FROM comment_entries rc WHERE rc.post_id=p.id AND rc.status='approved' AND rc.created_at>=?) ORDER BY recent_comments DESC,(SELECT MAX(created_at) FROM comment_entries rc WHERE rc.post_id=p.id AND rc.status='approved') DESC,p.id DESC LIMIT 5",since,post.id,since):[];
 const next=all<PostCard>(cardSelect+" WHERE p.status='published' AND (p.created_at<? OR (p.created_at=? AND p.id<?)) ORDER BY p.created_at DESC,p.id DESC LIMIT 1",post.created_at,post.created_at,post.id)[0];
 return {comments,related,talking,next};
}

// Bound the recent candidate pool, then shuffle within relevance tiers on every render.
export function loadArticleRecommendations(post:PostWithAuthor,random:()=>number=Math.random){
 if(siteSetting('related_enabled')!=='1')return [];
 const limit=Number(siteSetting('related_count'));
 const candidates=all<{id:number;category_id:number;shared_tags:number}>(`
  SELECT p.id,p.category_id,
   (SELECT COUNT(*) FROM post_tags candidate JOIN post_tags current ON current.tag_id=candidate.tag_id WHERE candidate.post_id=p.id AND current.post_id=?) shared_tags
  FROM posts p WHERE p.status='published' AND p.id!=?
  ORDER BY (shared_tags>0) DESC,shared_tags DESC,(p.category_id=?) DESC,p.created_at DESC,p.id DESC LIMIT 30`,post.id,post.id,post.category_id);
 for(let i=candidates.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[candidates[i],candidates[j]]=[candidates[j],candidates[i]];}
 const selected=candidates.sort((a,b)=>b.shared_tags-a.shared_tags||Number(b.category_id===post.category_id)-Number(a.category_id===post.category_id)).slice(0,limit);
 if(!selected.length)return [];
 // Only derive card metadata for the configured selection.
 const posts=all<PostCard>(cardSelect+` WHERE p.status='published' AND p.id IN (${selected.map(()=>'?').join(',')})`,...selected.map(p=>p.id));
 return selected.flatMap(candidate=>{
  const item=posts.find(p=>p.id===candidate.id);
  return item?[{...item,recommendation_reason:candidate.shared_tags?'Ortak etiket':candidate.category_id===post.category_id?'Aynı kategori':'Son haberler'}]:[];
 });
}

// Retain the catch-all's early visibility check, including comment pagination.
export function publicRouteVisible(route:PublicRoute,preview:boolean){
 if(route.kind==='info'){
  const item=one<{status:string}>("SELECT status FROM pages WHERE slug=?",route.slug);
  return !!item&&(item.status==='published'||preview);
 }
 if(route.kind==='post'){
  const post=one<{status:string,comments:number}>("SELECT status,(SELECT COUNT(*) FROM comment_entries c WHERE c.post_id=p.id AND c.status='approved') comments FROM posts p WHERE slug=?",route.slug);
  return !!post&&(preview||post.status==='published')&&!(route.page>1&&(route.page-1)*30>=post.comments);
 }
 return true;
}

// Latest posts per site section for the home page blocks; sections without posts are skipped.
export function loadHomeSections(perSection=4){
 const categories=all<{id:number;name:string}>('SELECT id,name FROM categories');
 return Object.entries(SECTIONS as Record<string,{short:string;categories:string[]}>).flatMap(([key,section])=>{
  const ids=sectionCategoryIds(key,categories);
  if(!ids.length)return [];
  const posts=all<PostCard>(cardSelect+" WHERE p.status='published' AND p.category_id IN ("+ids.map(()=>'?').join(',')+") ORDER BY p.created_at DESC,p.id DESC LIMIT ?",...ids,perSection);
  return posts.length?[{key,title:section.short,href:sectionPath(key),posts}]:[];
 });
}

// Home carousel groups: exactly five posts each, so every slide fills the bento grid.
// Latest news first, then games, then each site section. Groups with fewer than five posts are skipped.
export function loadHomeFeatureGroups(latest:PostCard[]){
 if(latest.length<5)return [];
 const groups:{key:string;title:string;posts:PostCard[]}[]=[{key:'son',title:'Son Haberler',posts:latest.slice(0,5)}];
 const games=loadGamePosts(5);
 if(games.length===5)groups.push({key:'oyunlar',title:'Oyun',posts:games});
 for(const section of loadHomeSections(5))if(section.posts.length===5)groups.push({key:section.key,title:section.title,posts:section.posts});
 return groups;
}

// Latest published posts attached to a game, for the Oyunlar page featured grid.
export function loadGamePosts(limit=5){
 return all<PostCard>(cardSelect+" WHERE p.status='published' AND p.id IN (SELECT post_id FROM post_games) ORDER BY p.created_at DESC,p.id DESC LIMIT ?",limit);
}
