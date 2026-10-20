import type {TagRow} from '../db-types';
import {all,one} from '../db.mjs';
import {adminPage} from '../admin-pagination.mjs';

export function loadEtiketler(params:URLSearchParams){
const q=(params.get('q')||'').trim().slice(0,150);
const sort=['name','count','unused'].includes(params.get('sirala'))?params.get('sirala'):'name';
const filter=q?' WHERE (t.name LIKE ? ESCAPE \'\\\' OR t.normalized LIKE ? ESCAPE \'\\\' OR t.description LIKE ? ESCAPE \'\\\')':'';
const like='%'+q.replace(/[\\%_]/g,'\\$&')+'%',args=q?[like,like,like]:[];
const where=filter+(sort==='unused'?(q?' AND ':' WHERE ')+'NOT EXISTS(SELECT 1 FROM post_tags pt WHERE pt.tag_id=t.id)':'');
const total=one<{n:number}>('SELECT COUNT(*) n FROM tags t'+where,...args).n,limit=20,page=adminPage(params.get('sayfa'),total,limit);
const rows=all<TagRow & {count:number,published:number}>("SELECT t.*,(SELECT COUNT(*) FROM post_tags pt WHERE pt.tag_id=t.id) count,(SELECT COUNT(*) FROM post_tags pt JOIN posts p ON p.id=pt.post_id WHERE pt.tag_id=t.id AND p.status='published') published FROM tags t"+where+' ORDER BY '+(sort==='count'?'count DESC,':'')+'t.normalized,t.id LIMIT ? OFFSET ?',...args,limit,(page-1)*limit);
const editId=Number(params.get('duzenle'))||0,tag=editId?one<TagRow>('SELECT * FROM tags WHERE id=?',editId):null;
return {redirect:undefined,q,sort,total,limit,page,rows,tag,editId};
}
