import {all} from '../../lib/db.mjs';
import {searchable} from '../../lib/core.mjs';
const key=value=>searchable(String(value).replace(/^#+/,''));
export const GET=({url,locals})=>{
 if(!locals.admin)return Response.json({error:'Oturum gerekli'},{status:401});
 const query=key((url.searchParams.get('q')||'').trim().slice(0,120));
 const tags=all('SELECT t.id,t.name,t.normalized,COUNT(pt.post_id) count FROM tags t LEFT JOIN post_tags pt ON pt.tag_id=t.id GROUP BY t.id ORDER BY count DESC,t.normalized');
 const matches=query?tags.filter(t=>key(t.name).includes(query)||key(t.normalized).includes(query)):tags;
 const exact=query?matches.find(t=>key(t.name)===query||key(t.normalized)===query):null;
 const item=t=>({id:t.id,name:t.name,normalized:t.normalized});
 return Response.json({items:matches.slice(0,20).map(item),exact:exact?item(exact):null,total:matches.length},{headers:{'Cache-Control':'private, no-store'}});
};
