import type {PostWithAuthor} from '../db-types';
import {all,one,stats,postSelect} from '../db.mjs';
import {opportunitySnapshot} from '../opportunity-store.mjs';
import {OPPORTUNITY_TYPES} from '../content-opportunities.mjs';
import {plain} from '../core.mjs';

export type DashboardView='full'|'moderator'|'editor';
export const dashboardViewLabels:Record<DashboardView,string>={full:'Yönetici',moderator:'Moderatör',editor:'Editör'};
const moderatorGroups=new Set(['moderatör','süper moderatör']),editorGroups=new Set(['yazar','editör']);
// Presentation only: every administrator keeps the same access. Unknown groups and the legacy
// admin account fall back to the complete overview so nothing is hidden by accident.
export function resolveDashboardView(admin:object|null|undefined,requested?:string|null){
 let view:DashboardView='full';
 const session=(admin||{}) as {auth_kind?:string,member_id?:number};
 const memberId=session.auth_kind==='member'&&Number.isSafeInteger(session.member_id)?Number(session.member_id):null;
 if(memberId){
  const name=(one<{name:string|null}>('SELECT g.name FROM members m LEFT JOIN member_groups g ON g.id=m.assigned_group_id WHERE m.id=?',memberId)?.name||'').trim().toLocaleLowerCase('tr-TR');
  view=moderatorGroups.has(name)?'moderator':editorGroups.has(name)?'editor':'full';
 }
 const preview=requested&&Object.hasOwn(dashboardViewLabels,requested)?requested as DashboardView:null;
 return {view:preview||view,assigned:view,memberId,previewing:!!preview&&preview!==view};
}

export function loadManagementDashboard(memberId:number|null=null){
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
// Editor view: the member's own drafts; the legacy admin account has no author identity, so it sees all drafts.
const drafts=all<{id:number,title:string,updated_at:number}>(`SELECT id,title,updated_at FROM posts WHERE status='draft'${memberId?' AND author_id=?':''} ORDER BY updated_at DESC LIMIT 5`,...(memberId?[memberId]:[]));
const draftCount=one<{n:number}>(`SELECT COUNT(*) n FROM posts WHERE status='draft'${memberId?' AND author_id=?':''}`,...(memberId?[memberId]:[])).n;
const publishedCount=memberId?one<{n:number}>("SELECT COUNT(*) n FROM posts WHERE status='published' AND author_id=?",memberId).n:s.posts;
// Moderator view: newest comments waiting for a decision.
const pendingComments=all<{id:number,post_id:number,author_name:string,content:string,created_at:number,title:string}>("SELECT c.id,c.post_id,c.author_name,c.content,c.created_at,p.title FROM comment_entries c JOIN posts p ON p.id=c.post_id LEFT JOIN comment_moderation m ON m.comment_id=c.id WHERE COALESCE(m.state,c.status)='pending' ORDER BY c.created_at DESC LIMIT 5").map(c=>({...c,content:plain(c.content).slice(0,160)}));
return {s,recent,categories,months,comments,errors,opportunities,opportunityTotal,drafts,draftCount,publishedCount,pendingComments};
}
