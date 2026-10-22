type Job={id:number;status:string;phase:string;processed:number;total:number;errorCode:string;result?:{ok?:boolean;details?:string[];updatedPosts?:number}};
export function initBackgroundJobs(){
 document.querySelectorAll<HTMLElement>('[data-background-jobs]').forEach(root=>{
  if(root.dataset.ready)return;root.dataset.ready='true';
  let timer:ReturnType<typeof setTimeout>|undefined,stopped=false,pending:AbortController|undefined;
  const stop=()=>{stopped=true;clearTimeout(timer);pending?.abort();};
  window.addEventListener('pagehide',stop);
  const poll=async()=>{
   if(stopped||!root.isConnected)return;
   if(document.hidden){timer=setTimeout(poll,3000);return;}
   try{
    pending=new AbortController();const timeout=setTimeout(()=>pending?.abort(),10000);
    const url=new URL('/api/jobs',location.origin);url.searchParams.set('kind',root.dataset.kind!);if(root.dataset.resource)url.searchParams.set('resource',root.dataset.resource);
    let response:Response;try{response=await fetch(url,{signal:pending.signal,headers:{Accept:'application/json'}});}finally{clearTimeout(timeout);}
    if(response.redirected||response.status===403){stop();return;}
    if(!response.ok)throw new Error('Status unavailable');
    const data=await response.json();
    if(!Array.isArray(data.jobs))throw new Error('Invalid status');
    const workerState=root.querySelector<HTMLElement>('[data-worker-state]')!;workerState.hidden=!!data.worker?.healthy;workerState.textContent='İşleyiciye ulaşılamıyor. İşler kayıtlı; işleyici açıldığında devam edecek.';
    const labels:Record<string,string>={queued:'Sırada',running:'Çalışıyor',succeeded:'Tamamlandı',failed:'Başarısız'};
    for(const job of data.jobs as Job[]){
     const row=root.querySelector<HTMLElement>(`[data-job-id="${Number(job.id)}"]`);if(!row)continue;
     row.dataset.state=job.status==='succeeded'&&job.result?.ok===false?'warning':job.status;
     row.querySelector<HTMLElement>('[data-job-progress-area]')!.hidden=!['queued','running'].includes(job.status);
     row.querySelector('[data-job-status]')!.textContent=job.status==='succeeded'&&job.result?.ok===false?'Sorun bulundu':labels[job.status]||'Bilinmiyor';
     const phase=row.querySelector('[data-job-phase]')!;if(phase.textContent!==job.phase)phase.textContent=job.phase;
     const progress=row.querySelector<HTMLProgressElement>('progress')!;progress.max=Math.max(job.total,1);progress.value=job.processed;
     row.querySelector('[data-job-count]')!.textContent=job.total?`${job.processed} / ${job.total}`:'Hazırlanıyor';
     const error=row.querySelector<HTMLElement>('[data-job-error]')!;error.hidden=!job.errorCode;error.textContent=job.errorCode?'İşlem tamamlanamadı. Son kaydedilen noktadan yeniden deneyebilirsiniz.':'';
     const details=row.querySelector<HTMLElement>('[data-job-details]')!;
     const lines=[...(job.result?.details||[]),...(typeof job.result?.updatedPosts==='number'?[`İçeriği güncellenen haber: ${job.result.updatedPosts}`]:[])].slice(0,20);
     row.querySelector<HTMLElement>('[data-job-disclosure]')!.hidden=!lines.length;
     const signature=JSON.stringify(lines);if(details.dataset.signature!==signature){details.replaceChildren(...lines.map(line=>{const item=document.createElement('li');item.textContent=String(line);return item;}));details.dataset.signature=signature;}
     row.querySelector<HTMLElement>('[data-job-retry]')!.hidden=job.status!=='failed';
    }
    if(data.jobs.every((job:Job)=>!['queued','running'].includes(job.status))){stop();return;}
   }catch{if(stopped)return;const state=root.querySelector<HTMLElement>('[data-worker-state]');if(state){state.hidden=false;state.textContent='Güncel durum alınamadı. Bağlantı yeniden denenecek.';}}
   if(!stopped)timer=setTimeout(poll,2000);
  };
  window.addEventListener('pageshow',event=>{if(event.persisted&&root.isConnected){stopped=false;clearTimeout(timer);timer=setTimeout(poll,500);}});
  timer=setTimeout(poll,500);
 });
}
