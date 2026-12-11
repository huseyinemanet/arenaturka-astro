export function initPostLikes(){
 for(const root of document.querySelectorAll<HTMLElement>('[data-post-like]')){
  if(root.dataset.likeReady)continue;root.dataset.likeReady='1';
  const button=root.querySelector<HTMLButtonElement>('[data-like-button]')!,count=root.querySelector<HTMLElement>('[data-like-count]')!,status=root.querySelector<HTMLElement>('[data-like-status]')!,tooltip=root.querySelector<HTMLElement>('[data-like-tooltip]')!;
  const endpoint='/api/post-likes/'+root.dataset.postLike;
  let liked=false,total=0,csrf='',busy=false;
  function render(){button.setAttribute('aria-pressed',String(liked));const label=liked?'Beğeniyi geri al':'Yazıyı beğen';button.setAttribute('aria-label',label+' · '+total+' beğeni');tooltip.textContent=label;count.textContent=new Intl.NumberFormat('tr-TR').format(total);}
  async function call(options:RequestInit={}){const response=await fetch(endpoint,{...options,credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(10000)});const data=await response.json();if(!response.ok)throw new Error(data.error||'Beğeni kaydedilemedi. Tekrar dene.');if(!Number.isSafeInteger(data.count)||data.count<0||typeof data.liked!=='boolean')throw new Error('Beğeni bilgisi okunamadı.');return data;}
  async function refresh(){if(busy)return;busy=true;button.disabled=true;try{const data=await call();csrf=data.csrf;liked=data.liked;total=data.count;render();status.textContent='';}catch{status.textContent='Beğeni bilgisi yüklenemedi. Tekrar denemek için kalbe bas.';}finally{busy=false;button.disabled=false;}}
  button.addEventListener('click',async()=>{
   if(busy)return;if(!csrf){await refresh();return;}
   busy=true;button.disabled=true;const before={liked,total};liked=!liked;total+=liked?1:-1;render();status.textContent='';
   try{const data=await call({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({liked,csrf})});liked=data.liked;total=data.count;render();status.textContent=liked?'Yazı beğenildi.':'Beğeni geri alındı.';}
   catch(error){liked=before.liked;total=before.total;render();status.textContent=error instanceof Error?error.message:'Beğeni kaydedilemedi. Tekrar dene.';tooltip.textContent=status.textContent;csrf='';}
   finally{busy=false;button.disabled=false;}
  });
  window.addEventListener('pageshow',event=>{if(event.persisted)void refresh();});
  window.addEventListener('focus',()=>void refresh());
  void refresh();
 }
}
