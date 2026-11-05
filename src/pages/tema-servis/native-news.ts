import {preloadMediaMetadata} from '../../lib/media-lookup.mjs';
import type {PostCard} from '../../lib/db-types';
import {all,one,cardSelect} from '../../lib/db.mjs';
import {nativeRows,optimizePublicImages} from '../../lib/theme.mjs';
export const GET=({url})=>{const raw=url.searchParams.get('variant'),variant=['desktop','tablet','mobile'].includes(raw)?raw:'tablet',page=Math.max(1,Math.min(500,Math.floor(Number(url.searchParams.get('page'))||1)));const posts=all<PostCard>(cardSelect+" WHERE p.status='published' ORDER BY p.created_at DESC,p.id DESC LIMIT 10 OFFSET ?",5+(page-1)*10);preloadMediaMetadata(posts.map(post=>post.cover));return Response.json({html:optimizePublicImages(nativeRows(posts,'desktop','h3'),variant),more:5+page*10<one<{n:number}>("SELECT COUNT(*) n FROM posts WHERE status='published'").n});};
