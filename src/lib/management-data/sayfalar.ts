import type {PageRow} from '../db-types';
import {all,one} from '../db.mjs';
import {adminPage,adminListUrl} from '../admin-pagination.mjs';
import '../pages.mjs';

export function loadSayfalar(params:URLSearchParams){
const q=(params.get('q')||'').trim().slice(0,150);
const status=['published','draft','trash'].includes(params.get('durum'))?params.get('durum'):'';
const sort=['title','date'].includes(params.get('sirala'))?params.get('sirala'):'order';
const like='%'+q.replace(/[\\%_]/g,'\\$&')+'%';
const where=" WHERE "+(status?'status=?':"status!='trash'")+" AND (title LIKE ? ESCAPE '\\' OR slug LIKE ? ESCAPE '\\')",args=[...(status?[status]:[]),like,like];
const canReorder=!q&&!status&&sort==='order';
const total=one<{n:number}>('SELECT COUNT(*) n FROM pages'+where,...args).n,limit=canReorder?Math.max(1,total):20,page=adminPage(params.get('sayfa'),total,limit);
if(params.has('sayfa')&&params.get('sayfa')!==String(page))return {redirect:adminListUrl('/admin/sayfalar',params,page)};
const rows=all<PageRow & {version:number}>("SELECT *,(SELECT version FROM content_versions WHERE kind='page' AND entity_id=pages.id) version FROM pages"+where+' ORDER BY '+({title:'title COLLATE NOCASE,id',date:'updated_at DESC,id',order:'menu_order,title,id'}[sort])+' LIMIT ? OFFSET ?',...args,limit,(page-1)*limit);
const counts=Object.fromEntries(all('SELECT status,COUNT(*) n FROM pages GROUP BY status').map(r=>[r.status,r.n]));
return {redirect:undefined,q,status,sort,canReorder,total,limit,page,rows,counts};
}
