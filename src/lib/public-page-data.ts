import type {PostWithAuthor} from './db-types';
import type {CommentEntry,PublicRoute} from './render-models';
import {one,all,postSelect} from './db.mjs';

export function loadHomePosts(){
 return all<PostWithAuthor>(postSelect+" WHERE p.status='published' ORDER BY p.created_at DESC,p.id DESC LIMIT 15");
}

export function loadLegacyArticle(id:number){
 return one<{slug:string}>("SELECT slug FROM posts WHERE id=? AND status='published'",id);
}

export function loadArticlePost(slug:string){
 return one<PostWithAuthor>(postSelect+' WHERE p.slug=?',slug);
}

export function loadArticleDiscussion(post:PostWithAuthor,page:number){
 const comments=all<CommentEntry>("SELECT * FROM comment_entries WHERE post_id=? AND status='approved' ORDER BY created_at,id LIMIT 30 OFFSET ?",post.id,(page-1)*30);
 const related=loadArticleRecommendations(post);
 const since=Math.floor(Date.now()/1000)-30*86400;
 const talking=all<PostWithAuthor & {recent_comments:number}>(postSelect.replace(" FROM posts p",",(SELECT COUNT(*) FROM comment_entries rc WHERE rc.post_id=p.id AND rc.status='approved' AND rc.created_at>=?) recent_comments FROM posts p")+" WHERE p.status='published' AND p.id!=? AND EXISTS(SELECT 1 FROM comment_entries rc WHERE rc.post_id=p.id AND rc.status='approved' AND rc.created_at>=?) ORDER BY recent_comments DESC,(SELECT MAX(created_at) FROM comment_entries rc WHERE rc.post_id=p.id AND rc.status='approved') DESC,p.id DESC LIMIT 5",since,post.id,since);
 const next=all<PostWithAuthor>(postSelect+" WHERE p.status='published' AND (p.created_at<? OR (p.created_at=? AND p.id<?)) ORDER BY p.created_at DESC,p.id DESC LIMIT 1",post.created_at,post.created_at,post.id)[0];
 return {comments,related,talking,next};
}

// Shared tags first, then category, then newest. The fallback fills rather than replaces matches.
export function loadArticleRecommendations(post:PostWithAuthor){
 return all<PostWithAuthor & {recommendation_reason:string}>(postSelect.replace(" FROM posts p",`,
  (SELECT COUNT(*) FROM post_tags candidate JOIN post_tags current ON current.tag_id=candidate.tag_id WHERE candidate.post_id=p.id AND current.post_id=?) shared_tags,
  CASE WHEN EXISTS(SELECT 1 FROM post_tags candidate JOIN post_tags current ON current.tag_id=candidate.tag_id WHERE candidate.post_id=p.id AND current.post_id=?) THEN 'Ortak etiket' WHEN p.category_id=? THEN 'Aynı kategori' ELSE 'Son haberler' END recommendation_reason FROM posts p`)+`
  WHERE p.status='published' AND p.id!=?
  ORDER BY (shared_tags>0) DESC,shared_tags DESC,(p.category_id=?) DESC,p.created_at DESC,p.id DESC LIMIT 3`,post.id,post.id,post.category_id,post.id,post.category_id);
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
