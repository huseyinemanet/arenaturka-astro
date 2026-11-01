import {mediaPreview} from '../../lib/media-preview.mjs';
import {all} from '../../lib/db.mjs';
import {searchable,SITE} from '../../lib/core.mjs';
export const GET=({url})=>{const q=searchable(String(url.searchParams.get('q')||'').slice(0,150));if(q.length<2)return Response.json([]);const rows=all("SELECT title,slug,cover FROM posts WHERE status='published' AND search_text LIKE ? ESCAPE '\\' ORDER BY created_at DESC LIMIT 8",'%'+q.replace(/[\\%_]/g,'\\$&')+'%');return Response.json(rows.map(p=>({title:p.title,url:SITE+'/'+p.slug,path:'/'+p.slug,thumbnail:mediaPreview(p.cover,160)||null})));};
