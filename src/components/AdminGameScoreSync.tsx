import {useEffect,useState} from 'react';
import {Progress} from './ui/progress';

type Job={id:string;status:'running'|'done'|'error';total:number;processed:number;changed:number;unavailable:number};
type Snapshot={job:Job|null;available:boolean;waiting:boolean};
const format=(value:number)=>value.toLocaleString('tr-TR');

export default function AdminGameScoreSync(){
 const [message,setMessage]=useState('');
 const [progress,setProgress]=useState<{processed:number;total:number}|null>(null);

 useEffect(()=>{
  const button=document.querySelector<HTMLButtonElement>('[data-score-sync]');
  if(!button)return;
  const controller=new AbortController();
  const endpoint='/api/game-score-sync';
  let sending=false,running=false,pinned=false,activeId='',timer:number|undefined;
  // Show the result of a run that ended with a reload, once.
  try{const saved=sessionStorage.getItem('score-sync-result');if(saved){sessionStorage.removeItem('score-sync-result');pinned=true;setMessage(saved);}}catch{}

  function render({job,available,waiting}:Snapshot){
   running=job?.status==='running';
   button.disabled=sending||!available||running;
   setProgress(job?.status==='running'?{processed:job.processed,total:job.total}:null);
   if(!job){setMessage(available?'':'Puanları güncellemek için IGDB bağlantısı ve arka plan worker’ı gerekli.');return;}
   if(job.status==='running'){
    activeId=job.id;pinned=false;
    const suffix=!available?' · Bağlantı bekleniyor':waiting?' · IGDB yeniden deneme bekleniyor':'';
    setMessage(format(job.processed)+' / '+format(job.total)+' oyun kontrol edildi'+suffix);
   }else{
    const checked=format(job.processed-job.unavailable)+' oyun kontrol edildi.';
    const result=job.changed?format(job.changed)+' oyunun puan bilgisi güncellendi.':'Puan bilgileri güncel.';
    const unavailable=job.unavailable?' '+format(job.unavailable)+' oyun kontrol edilemedi.':'';
    const text=(job.status==='error'?'Güncelleme yarıda kaldı. ':'')+checked+
     (job.changed||job.status==='done'?' '+result:'')+unavailable;
    // A finished run is only news on the page that watched it. Old results stay hidden; interrupted runs stay visible.
    if(job.status!=='error'&&activeId!==job.id){if(!pinned)setMessage('');return;}
    if(job.status==='done'&&job.changed){
     try{sessionStorage.setItem('score-sync-result',text);}catch{}
     location.reload();
     return;
    }
    setMessage(text);
   }
  }
  async function refresh(){
   if(sending)return;
   try{
    const response=await fetch(endpoint,{signal:controller.signal});
    if(!response.ok)throw Error('unavailable');
    const data=await response.json();
    if(!controller.signal.aborted)render(data);
   }catch{
    if(!controller.signal.aborted)setMessage('Puan eşitleme durumu okunamadı.');
   }finally{
    if(!controller.signal.aborted)timer=window.setTimeout(refresh,running?2500:15000);
   }
  }
  async function startSync(){
   if(sending)return;
   sending=true;
   button.disabled=true;
   window.clearTimeout(timer);
   try{
    const response=await fetch(endpoint,{method:'POST',signal:controller.signal,headers:{'X-CSRF-Token':button.dataset.csrf||''}});
    const data=await response.json();
    if(!response.ok)throw Error(data.error||'Puan eşitlemesi başlatılamadı.');
    if(!controller.signal.aborted)render({...data,available:true,waiting:false});
   }catch(error){
    if(!controller.signal.aborted)setMessage(error instanceof Error?error.message:'Puan eşitlemesi başlatılamadı.');
   }finally{
    sending=false;
    if(!controller.signal.aborted)timer=window.setTimeout(refresh,running?2500:15000);
   }
  }
  button.addEventListener('click',startSync);
  void refresh();
  return ()=>{
   controller.abort();
   window.clearTimeout(timer);
   button.removeEventListener('click',startSync);
  };
 },[]);

 return <section className="panel game-score-sync p-[var(--admin-card-padding)] mb-[var(--admin-space)]"
  aria-label="Puan eşitlemesi" data-score-sync-status hidden={!message}>
  <p className="small m-0" role="status" data-score-sync-message>{message}</p>
  {progress&&<Progress className="mt-2" data-score-sync-progress aria-label="Puan kontrolü ilerlemesi"
   value={progress.processed} max={Math.max(1,progress.total)}/>}
 </section>;
}
