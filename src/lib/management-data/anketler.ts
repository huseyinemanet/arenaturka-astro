import type {PollRow} from '../db-types';
import {all,one} from '../db.mjs';
import {adminPage,adminListUrl} from '../admin-pagination.mjs';

export function loadAnketler(params:URLSearchParams){
const q=(params.get('q')||'').trim().slice(0,150);
const status=['published','draft','ended','trash'].includes(params.get('durum'))?params.get('durum'):'';
const now=Math.floor(Date.now()/1000),open="status='published' AND closed_at IS NULL AND (ends_at IS NULL OR ends_at>"+now+")";
const ended="status='published' AND (closed_at IS NOT NULL OR (ends_at IS NOT NULL AND ends_at<="+now+'))';
const scope={published:open,ended,draft:"status='draft'",trash:"status='trash'"}[status]||"status!='trash'";
const like='%'+q.replace(/[\\%_]/g,'\\$&')+'%',where=" WHERE ("+scope+") AND question LIKE ? ESCAPE '\\'";
const total=one<{n:number}>('SELECT COUNT(*) n FROM polls'+where,like).n,limit=20,page=adminPage(params.get('sayfa'),total,limit);
if(params.has('sayfa')&&params.get('sayfa')!==String(page))return {redirect:adminListUrl('/admin/anketler',params,page)};
const rows=all<PollRow & {total:number}>('SELECT p.*,(SELECT COUNT(*) FROM poll_votes v WHERE v.poll_id=p.id) total FROM polls p'+where+' ORDER BY COALESCE(published_at,created_at) DESC,id DESC LIMIT ? OFFSET ?',like,limit,(page-1)*limit);
const count=(condition:string)=>one<{n:number}>('SELECT COUNT(*) n FROM polls WHERE '+condition).n;
const tabs=[['','Tümü',count("status!='trash'")],['published','Yayında',count(open)],['draft','Taslak',count("status='draft'")],['ended','Biten',count(ended)],['trash','Çöp',count("status='trash'")]];
return {redirect:undefined,q,status,total,limit,page,rows,tabs};
}
