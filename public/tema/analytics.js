(() => {
 'use strict';
 const source=document.currentScript;
 let context;try{context=JSON.parse(source?.dataset.context||'{}');}catch{return;}
 // Only send explicitly listed values. Form names, emails and comments never enter analytics.
 const base={site_platform:'astro'};
 if(context.post_id)base.content_id='post_'+Number(context.post_id);
 if(context.category_id)base.board_id=Number(context.category_id);
 const track=(name,params={})=>{try{if(typeof window.gtag==='function')window.gtag('event',name,{...base,...params});}catch{}};
 const start=()=>{
  if(context.type==='post')track('view_topic',{topic_id:Number(context.post_id)});
  if(context.type==='category')track('view_board');
  if(context.type==='search'&&context.page===1){
   const term=String(context.search_term||'').slice(0,100)
    .replace(/[^\s@]+@[^\s@]+/g,'[redacted]').replace(/\+?\d[\d\s().-]{7,}\d/g,'[redacted]');
   track('search',{search_term:term,result_count:context.result_count,search_type:context.search_type});
   if(context.result_count===0)track('search_no_results',{search_term:term});
  }
  document.addEventListener('arena:load-more-click',event=>track('load_more_click',{page_number:event.detail.page,ui_location:'news_feed'}));
  document.addEventListener('arena:load-more-success',event=>track('load_more',{page_number:event.detail.page,ui_location:'news_feed'}));
  document.addEventListener('arena:comment-success',event=>track('comment_submit',{content_id:'post_'+Number(event.detail.postId),moderation_status:'pending'}));
  document.addEventListener('arena:advisor',event=>{const d=event.detail||{};if(['start','results','open'].includes(d.event))track('advisor_'+d.event,{...(Number.isSafeInteger(d.count)?{result_count:d.count}:{}),...(Number.isSafeInteger(d.gameId)?{game_id:d.gameId}:{})});});
  if(context.type!=='post')return;
  // Reading is a proxy: 30 visible seconds and reaching 75% of the visible article body.
  // Responsive copies share one timer and one event per document.
  let elapsed=0,last=performance.now(),reached=false,finished=false,timer=0;
  const check=()=>{
   const now=performance.now();
   if(!document.hidden){
    elapsed+=now-last;
    const article=[...document.querySelectorAll('.native-article-body')].find(node=>node.getBoundingClientRect().height>0);
    if(article){const box=article.getBoundingClientRect();if((window.innerHeight-box.top)/box.height>=.75)reached=true;}
   }
   last=now;
   if(elapsed>=30000&&reached&&!finished){finished=true;track('content_read',{visible_seconds:Math.floor(elapsed/1000),percent_scrolled:75});stop();}
  };
  const stop=()=>{clearInterval(timer);timer=0;window.removeEventListener('scroll',check);document.removeEventListener('visibilitychange',visibility);};
  const visibility=()=>{last=performance.now();};
  const resume=()=>{if(finished||timer)return;last=performance.now();timer=setInterval(check,1000);window.addEventListener('scroll',check,{passive:true});document.addEventListener('visibilitychange',visibility);};
  window.addEventListener('pagehide',stop);
  window.addEventListener('pageshow',resume);
  resume();
 };
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
