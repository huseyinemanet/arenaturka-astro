// One passive listener and one timer per article, with no polling or requests.
export function initArticleNext(){
 const card=document.querySelector<HTMLElement>('[data-article-next]');
 const body=document.querySelector<HTMLElement>('.native-article-body');
 const footers=Array.from(document.querySelectorAll<HTMLElement>('footer.native-responsive-chrome .native-chrome-variant > div'));
 if(!card||!body||card.dataset.initialized)return;
 card.dataset.initialized='true';
 let elapsed=false,dismissed=false,frame=0;
 const update=()=>{
  frame=0;
  const rect=body.getBoundingClientRect();
  const readingLine=window.innerHeight*.75;
  const reached=window.scrollY>160&&rect.top+rect.height*.6<=readingLine;
  const editing=document.activeElement?.matches('input,textarea,[contenteditable="true"]');
  const overlay=!!document.querySelector('[role="dialog"],dialog[open],.article-lightbox:not([hidden])');
  const atFooter=footers.some(footer=>{const bounds=footer.getBoundingClientRect();return bounds.height>0&&bounds.top<=window.innerHeight;});
  card.hidden=atFooter||dismissed||!elapsed||!reached||document.hidden||!!editing||overlay;
 };
 const schedule=()=>{if(!frame)frame=requestAnimationFrame(update);};
 const timer=window.setTimeout(()=>{elapsed=true;update();},12000);
 const stop=()=>{
  clearTimeout(timer);cancelAnimationFrame(frame);
  window.removeEventListener('scroll',schedule);window.removeEventListener('resize',schedule);
  document.removeEventListener('visibilitychange',schedule);document.removeEventListener('focusin',schedule);document.removeEventListener('focusout',schedule);document.removeEventListener('keydown',escape);
 };
 const dismiss=()=>{dismissed=true;card.hidden=true;stop();};
 const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!card.hidden)dismiss();};
 card.querySelector('[data-next-dismiss]')?.addEventListener('click',dismiss,{once:true});
 window.addEventListener('scroll',schedule,{passive:true});window.addEventListener('resize',schedule);
 document.addEventListener('visibilitychange',schedule);document.addEventListener('focusin',schedule);document.addEventListener('focusout',schedule);document.addEventListener('keydown',escape);
 window.addEventListener('pagehide',stop,{once:true});
}
