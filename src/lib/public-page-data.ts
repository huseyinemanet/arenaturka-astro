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
 let related=all<PostWithAuthor>(postSelect+" WHERE p.status='published' AND p.category_id=? AND p.id!=? ORDER BY p.created_at DESC LIMIT 3",post.category_id,post.id);
 if(related.length<3)related=all<PostWithAuthor>(postSelect+" WHERE p.status='published' AND p.id!=? ORDER BY p.created_at DESC LIMIT 3",post.id);
 return {comments,related};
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
