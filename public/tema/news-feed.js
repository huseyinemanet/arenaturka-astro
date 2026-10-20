(()=>{
const loadingFeedback=(anchor,kind,loading)=>document.dispatchEvent(new CustomEvent('arena:loading',{detail:{anchor,kind,loading}}));
(() => {
 // Original Nucleo plus and loader artwork, with CSS motion only.
 const makeLoadIndicator=button=>{
  const host=button.querySelector('.at-v395ve-container');
  const plus=host?.querySelector('[data-nucleo="plus"]');
  const loader=document.createElement('span');loader.className='nucleo-load-spinner';loader.setAttribute('aria-hidden','true');
  if(host){host.classList.add('nucleo-load-indicator');host.append(loader);}
  plus?.classList.add('nucleo-load-plus');
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
  return {reduced,set(loading){host?.classList.toggle('is-loading',loading);}};
 };
 document.querySelectorAll('.arena-load-more').forEach(more=>{
  const indicator=makeLoadIndicator(more),status=document.createElement('span');status.className='load-more-status';status.setAttribute('role','status');more.append(status);
  const load=async()=>{
   if(more.getAttribute('aria-disabled')==='true')return;
   document.dispatchEvent(new CustomEvent('arena:load-more-click',{detail:{page:Number(more.dataset.page)+1}}));
   more.setAttribute('aria-disabled','true');more.setAttribute('aria-busy','true');more.setAttribute('aria-label','Haberler yükleniyor');status.textContent='Haberler yükleniyor.';
   loadingFeedback(more.closest('.at-15s7b5z-container')||more,'news',true);
   indicator.set(true);const started=performance.now(),page=Number(more.dataset.page)+1,controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);
   let failed=false,hasMore=true,payload=null;
   try{
    const response=await fetch('/tema-servis/native-news?variant='+more.dataset.variant+'&page='+page,{signal:controller.signal});if(!response.ok)throw Error();payload=await response.json();if(typeof payload.html!=='string'||typeof payload.more!=='boolean')throw Error();
   }catch{failed=true;}
   finally{
    clearTimeout(timeout);
    const remaining=indicator.reduced.matches?0:Math.max(0,380-(performance.now()-started));if(remaining)await new Promise(resolve=>setTimeout(resolve,remaining));
    indicator.set(false);
    if(payload&&!failed){try{more.closest('.arena-native-news').querySelector('.at-15s7b5z-container').insertAdjacentHTML('beforebegin',payload.html);more.dataset.page=String(page);const next=more.closest('.arena-native-news').querySelector('.home-news-pagination a');if(next)next.href='/haberler/sayfa/'+(page+1);hasMore=payload.more;document.dispatchEvent(new CustomEvent('arena:load-more-success',{detail:{page}}));}catch{failed=true;}}
    loadingFeedback(more.closest('.at-15s7b5z-container')||more,'news',false);
    status.textContent=failed?'Haberler yüklenemedi. Yeniden deneyebilirsin.':'Yeni haberler yüklendi.';
    more.removeAttribute('aria-disabled');more.removeAttribute('aria-busy');more.setAttribute('aria-label',failed?'Yükleme başarısız. Yeniden dene':'Daha fazla haber yükle');if(!hasMore)more.hidden=true;
   }
  };
  more.addEventListener('click',load);
 });
})();
})();
