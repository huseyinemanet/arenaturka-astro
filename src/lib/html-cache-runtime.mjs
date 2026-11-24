import {db} from './db.mjs';
import {SEO} from './site-config.mjs';
import {articleRoute} from './urls.mjs';
import {createHtmlInvalidation} from './html-invalidation.mjs';
import {createHtmlCache,htmlCacheConfig} from './html-cache.mjs';
import {setPerformanceCacheSnapshot} from './request-performance.mjs';
const config=htmlCacheConfig();
const readSwitch=db.prepare("SELECT value FROM settings WHERE key='html_cache_enabled'");
// Default is off. The administrator setting is read per request, so no release is needed to change it.
const switchOn=()=>readSwitch.get()?.value==='1';
const origin=new URL(SEO.origin);
export function pilotRequest(request){
 const url=new URL(request.url),route=articleRoute(url.pathname);
 if(url.origin!==origin.origin||!route||route.page!==1||url.pathname!=='/'+route.slug||route.slug.startsWith('smf-topic-'))return false;
 for(const name of ['host','x-forwarded-host'])if(request.headers.has(name)&&request.headers.get(name)!==origin.host)return false;
 if(request.headers.has('x-forwarded-proto')&&request.headers.get('x-forwarded-proto')!==origin.protocol.slice(0,-1))return false;
 if(/(?:^|;\s*)arena_admin=/.test(request.headers.get('cookie')||''))return false;
 if(/no-cache|no-store/i.test(request.headers.get('cache-control')||'')||/no-cache/i.test(request.headers.get('pragma')||''))return false;
 if(['if-none-match','if-modified-since','if-match','if-unmodified-since','forwarded'].some(name=>request.headers.has(name)))return false;
 return true;
}
const pilot=config.enabled?createHtmlCache({config,invalidation:createHtmlInvalidation(db),eligible:pilotRequest,active:switchOn,resolve(request){
 const slug=new URL(request.url).pathname.slice(1);
 const post=db.prepare("SELECT id,created_at FROM posts WHERE slug=? AND status='published' AND NOT EXISTS(SELECT 1 FROM pages WHERE slug=?) AND NOT EXISTS(SELECT 1 FROM post_slug_history WHERE slug=?)").get(slug,slug,slug);
 if(!post)return null;
 const now=Date.now();
 const days=Number(db.prepare("SELECT value FROM settings WHERE key='comment_close_days'").get()?.value||0);
 const closes=days>0?(post.created_at+days*86400)*1000:Infinity;
 const poll=db.prepare("SELECT MIN(ends_at) ends_at,COUNT(*) total FROM polls WHERE status='published' AND closed_at IS NULL AND (ends_at IS NULL OR ends_at>?)").get(Math.floor(now/1000));
 // Relative server text changes at minute granularity. Expire at the next
 // minute as well as exact poll/comment boundaries; client clocks keep updating.
 return {hasPolls:poll.total>0,expires:Math.min(Math.floor(now/60000)*60000+60000,closes>now?closes:Infinity,poll?.ends_at?poll.ends_at*1000:Infinity)};
}}):null;
export const htmlCacheSnapshot=()=>pilot?{...pilot.snapshot(),enabled:true,on:switchOn()}:{enabled:false,on:false,paused:false,entries:0,HIT:0,MISS:0};
export const clearHtmlCache=()=>pilot?.clear();
setPerformanceCacheSnapshot(htmlCacheSnapshot);
export async function withHtmlCache(context,render){
 if(!pilot)return render(false);
 return pilot.serve(context.request,async allowed=>{
  context.locals.htmlCacheCandidate=allowed;context.locals.htmlCacheArticle=false;
  return render(allowed);
 },{resolved:route=>{context.locals.htmlCacheHasPolls=route.hasPolls;},verified:()=>context.locals.htmlCacheArticle===true&&!context.locals.member&&!context.locals.admin,setCookie:()=>!context.cookies.headers().next().done});
}
