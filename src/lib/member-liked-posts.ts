import {one,all,cardSelect} from './db.mjs';
import type {PostCard} from './db-types';
export function memberLikedPosts(memberId:number,requestedPage=1){
 const limit=10,total=Number(one<{count:number}>("SELECT COUNT(*) count FROM post_likes l JOIN posts p ON p.id=l.post_id WHERE l.member_id=? AND p.status='published'",memberId)?.count||0);
 const pages=Math.max(1,Math.ceil(total/limit)),page=Math.min(pages,Math.max(1,Number.isSafeInteger(requestedPage)?requestedPage:1));
 const posts=all<PostCard>(cardSelect+" JOIN post_likes l ON l.post_id=p.id WHERE l.member_id=? AND p.status='published' ORDER BY l.created_at DESC,p.id DESC LIMIT ? OFFSET ?",memberId,limit,(page-1)*limit);
 return {posts,total,page,pages};
}
