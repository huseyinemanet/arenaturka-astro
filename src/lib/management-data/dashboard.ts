import type {PostWithAuthor} from '../db-types';
import {all,one,stats,postSelect} from '../db.mjs';
import {opportunitySnapshot} from '../opportunity-store.mjs';
import {OPPORTUNITY_TYPES} from '../content-opportunities.mjs';

export function loadManagementDashboard(){
const s=stats(),recent=all<PostWithAuthor>(postSelect+" WHERE p.status='published' ORDER BY p.created_at DESC LIMIT 5");
const categories=all<{name:string,n:number}>('SELECT c.name,COUNT(p.id) n FROM categories c LEFT JOIN posts p ON p.category_id=c.id GROUP BY c.id ORDER BY n DESC LIMIT 5');
const months=all<{month:string,n:number}>("SELECT strftime('%Y-%m',created_at,'unixepoch') month,COUNT(*) n FROM posts WHERE status='published' GROUP BY month ORDER BY month DESC LIMIT 7").reverse();
// Same state resolution as the comment moderation page: moderation state wins over the stored status.
const comments=one<{total:number,pending:number}>("SELECT COUNT(*) total,COALESCE(SUM(COALESCE(m.state,c.status)='pending'),0) pending FROM comment_entries c LEFT JOIN comment_moderation m ON m.comment_id=c.id WHERE COALESCE(m.state,c.status)<>'trash'");
// 404s are routine crawler noise; only real failures need attention.
const errors=one<{n:number}>("SELECT COUNT(*) n FROM error_logs WHERE status<>404 AND created_at>=unixepoch('now','-1 day')").n;
// Opportunity data comes from a background snapshot that may not exist yet; the overview must still load.
let opportunities:{key:string,type:string,typeLabel:string,title:string,postId:number|null,reason:string}[]=[],opportunityTotal=0;
try{const open=opportunitySnapshot().items.filter((i:{state:string})=>i.state==='open');opportunityTotal=open.length;opportunities=open.slice(0,3).map((i:any)=>({key:i.key,type:i.type,typeLabel:(OPPORTUNITY_TYPES as Record<string,string>)[i.type]||i.type,title:i.title,postId:i.postId,reason:i.reason}));}catch{}
return {s,recent,categories,months,comments,errors,opportunities,opportunityTotal};
}
