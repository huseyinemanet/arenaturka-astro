import {all,one,run} from './db.mjs';
import {writeDatabase} from './db-write.mjs';
import {detectOpportunities,canonicalPost,matchOpportunityPages} from './content-opportunities.mjs';
import {legacyPath} from './legacy-path.mjs';
export function opportunitySnapshot(){
 const row=one('SELECT * FROM seo_opportunity_snapshot WHERE id=1');
 const report=JSON.parse(row.payload);const posts=all("SELECT id,title,slug,created_at,updated_at FROM posts WHERE status='published'");
 const urls=new Set(posts.map(post=>canonicalPost(post.slug)));
 const reviews=new Map(all('SELECT key,state,version FROM seo_opportunity_reviews').map(r=>[r.key,r]));
 const current=report.current?matchOpportunityPages(report.current_page,urls,legacyPath):null;
 const previous=current?matchOpportunityPages(report.previous_page,urls,legacyPath):null;
 const items=current&&previous?detectOpportunities({...report,current_page:current.rows,previous_page:previous.rows},posts).map(item=>({...item,state:reviews.get(item.key)?.state||'open',version:reviews.get(item.key)?.version||0})):[];
 return {items,current:report.current||null,previous:report.previous||null,updatedAt:row.updated_at,error:row.error,collecting:row.lease_until>Date.now(),queued:row.requested_at>row.attempted_at,workerOnline:row.worker_at>Date.now()-120000,limited:report.current?['current_page','previous_page','current_query','previous_query'].filter(k=>report[k].length>=report.limit):[],counts:current?{pages:report.current_page.length,queries:report.current_query.length,matched:current.matched,redirected:current.redirected}:null};
}
export async function requestOpportunityRefresh(){return writeDatabase(()=>{
 const row=one('SELECT attempted_at,lease_until FROM seo_opportunity_snapshot WHERE id=1');
 if(row.lease_until>Date.now()||row.attempted_at>Date.now()-900000)return false;
 run('UPDATE seo_opportunity_snapshot SET requested_at=? WHERE id=1',Date.now());return true;
});}
export async function reviewOpportunity(key,state,version,actor){return writeDatabase(()=>{
 if(!opportunitySnapshot().items.some(item=>item.key===key))return {error:'missing',status:404};
 const old=one('SELECT version FROM seo_opportunity_reviews WHERE key=?',key);
 if((old?.version||0)!==version)return {error:'conflict',status:409};
 run(`INSERT INTO seo_opportunity_reviews(key,state,version,updated_at,actor) VALUES(?,?,1,?,?) ON CONFLICT(key) DO UPDATE SET state=excluded.state,version=version+1,updated_at=excluded.updated_at,actor=excluded.actor`,key,state,Date.now(),actor);
 return {ok:true,version:version+1};
});}
// Worker only: lease ownership prevents an interrupted collector overwriting a successor.
export async function collectOpportunities(service,owner,now=Date.now()){
 const claimed=await writeDatabase(()=>{
  run('UPDATE seo_opportunity_snapshot SET worker_at=? WHERE id=1',now);
  return run(`UPDATE seo_opportunity_snapshot SET lease_until=?,lease_owner=?,attempted_at=? WHERE id=1 AND lease_until<=? AND attempted_at<=? AND (updated_at<=? OR requested_at>attempted_at OR error!='')`,now+300000,owner,now,now,now-900000,now-86400000).changes>0;
 });
 if(!claimed)return false;
 try{
  const report=await service.opportunityReport();
  await writeDatabase(()=>{run("UPDATE seo_opportunity_snapshot SET payload=?,updated_at=?,lease_until=0,lease_owner='',error='' WHERE id=1 AND lease_owner=?",JSON.stringify(report),Date.now(),owner);run('DELETE FROM seo_opportunity_reviews WHERE updated_at<?',Date.now()-365*86400000);});
 }catch(error){await writeDatabase(()=>run("UPDATE seo_opportunity_snapshot SET lease_until=0,lease_owner='',error=? WHERE id=1 AND lease_owner=?",['setup','access','quota','busy'].includes(error.code)?error.code:'unavailable',owner));}
 return true;
}
