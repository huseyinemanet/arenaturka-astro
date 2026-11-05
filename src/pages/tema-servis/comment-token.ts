import {one} from '../../lib/db.mjs';
import type {PostRow} from '../../lib/db-types';
import {commentFormToken} from '../../lib/guest-comments.mjs';
import {commentAvailability} from '../../lib/site-settings.mjs';
export function GET({url,locals}){
 const headers={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'};
 const raw=url.searchParams.get('post_id')||'';
 if(!/^[1-9]\d*$/.test(raw)||!Number.isSafeInteger(Number(raw)))return Response.json({error:'Haber bulunamadı'},{status:404,headers});
 const post=one<PostRow>("SELECT id,created_at FROM posts WHERE id=? AND status='published'",Number(raw));
 if(!post)return Response.json({error:'Haber bulunamadı'},{status:404,headers});
 if(!commentAvailability(post,locals.member).open)return Response.json({error:'Yorum gönderimi kapalı'},{status:403,headers});
 return Response.json({token:commentFormToken(post.id)},{headers});
}
