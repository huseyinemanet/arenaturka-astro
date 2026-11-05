import {buttonVariants} from './control-variants';
import {notifyAdmin} from './admin-toast';
type PollOption={id:number;label:string;votes:number;percent:number};
type Poll={id:number;version:string;question:string;open:boolean;endsAt:number|null;total:number;selected:number|null;options:PollOption[]};
const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export async function initPollSidebar(){
 const root=document.querySelector<HTMLElement>('[data-poll-sidebar]');if(!root||root.dataset.ready)return;root.dataset.ready='true';
 let polls:Poll[];try{polls=JSON.parse(root.querySelector('[data-poll-data]')!.textContent!);}catch{return;}
 const stage=root.querySelector<HTMLElement>('[data-poll-stage]')!,notice=root.querySelector<HTMLElement>('[data-poll-notice]')!;
 const nav=root.querySelector<HTMLElement>('.arena-polls-navigation')!;
 // Load private state sequentially: the first request establishes the visitor cookie.
 try{const fresh:Poll[]=[];for(const poll of polls){const response=await fetch('/api/polls/'+poll.id,{cache:'no-store',credentials:'same-origin',headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000)});if(response.status===404)continue;const data=await response.json();if(!response.ok||!data.poll)throw new Error();fresh.push(data.poll);}polls=fresh;if(!polls.length){root.hidden=true;return;}}
 catch{notice.textContent='Anket yüklenemedi. Sayfayı yenileyip tekrar dene.';return;}
 const reduced=matchMedia('(prefers-reduced-motion: reduce)'),choices=new Map<number,number>(),results=new Set<number>(),requests=new Set<number>();
 let index=0,manual=false,hover=false,busy=false,transitioning=false,disposed=false,controller:AbortController|null=null;
 const current=()=>polls[index];
 const say=(message:string,error=false)=>{notice.textContent=message;notice.setAttribute('role',error?'alert':'status');};
 let barAnimations:Animation[]=[];
 const stopBarAnimations=()=>{barAnimations.forEach(animation=>animation.cancel());barAnimations=[];};
 reduced.addEventListener('change',stopBarAnimations);
 const render=(animateResults=false)=>{
  stopBarAnimations();
  const poll=current();if(!poll){root.hidden=true;return;}root.hidden=false;
  const show=!!poll.selected||results.has(poll.id)||!poll.open;
  const end=poll.endsAt?new Intl.DateTimeFormat('tr-TR',{timeZone:'Europe/Istanbul',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(poll.endsAt*1000)):null;
  nav.hidden=polls.length<2;
  stage.innerHTML=`<form data-poll-form><fieldset ${busy?'disabled':''}><legend>${escape(poll.question)}</legend><p class="arena-poll-meta">${poll.open?(end?'Bitiş: '+escape(end):'Süresiz'):'Anket sona erdi'}</p><div class="arena-poll-options">${poll.options.map(option=>show?`<div class="arena-poll-result ${option.id===poll.selected?'is-selected':''}"><div><span>${escape(option.label)}${option.id===poll.selected?' <small>Senin oyun</small>':''}</span><strong>%${option.percent}</strong></div><div class="arena-poll-meter"><progress max="100" value="${option.percent}" aria-label="${escape(option.label)}: ${option.votes} oy"></progress><span class="arena-poll-fill" aria-hidden="true" style="transform:scaleX(${option.percent/100})"></span></div><span class="arena-poll-votes">${option.votes} oy</span></div>`:`<label class="arena-poll-choice"><input type="radio" name="poll-option" value="${option.id}" ${choices.get(poll.id)===option.id?'checked':''}/><span>${escape(option.label)}</span></label>`).join('')}</div>${show?`<div class="arena-poll-footer"><span>${poll.total} oy</span>${poll.selected?'<span>Oy kullandın</span>':''}</div>`:''}<div class="arena-poll-actions">${!show?`<button data-slot="button" data-variant="default" data-size="default" class="${buttonVariants({className:'arena-poll-submit'})}" type="submit" ${!choices.has(poll.id)||busy?'disabled':''}>${busy?'Gönderiliyor…':'Oy ver'}</button><button data-slot="button" data-variant="outline" data-size="default" class="${buttonVariants({variant:'outline'})}" type="button" data-poll-results>Sonuçlar</button>`:!poll.selected&&poll.open?`<button data-slot="button" data-variant="outline" data-size="default" class="${buttonVariants({variant:'outline'})}" type="button" data-poll-return>Ankete dön</button>`:''}</div></fieldset></form>`;
  if(animateResults&&!reduced.matches){
   stage.querySelectorAll<HTMLElement>('.arena-poll-fill').forEach(fill=>{
    barAnimations.push(fill.animate([{transform:'scaleX(0)'},{transform:fill.style.transform}],{duration:700,easing:'cubic-bezier(.22,1,.36,1)'}));
   });
  }
 };
 const load=async(id:number)=>{
  const response=await fetch('/api/polls/'+id,{cache:'no-store',credentials:'same-origin',headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000)});
  const data=await response.json();if(!response.ok||!data.poll)throw new Error(data.error||'Anket yüklenemedi.');return data.poll as Poll;
 };
 const setPoll=(poll:Poll)=>{const target=polls.findIndex(p=>p.id===poll.id);if(target>=0){if(polls[target].version!==poll.version){choices.delete(poll.id);results.delete(poll.id);}polls[target]=poll;}};
 const move=(direction:number,automatic=false)=>{
  if(busy||transitioning||polls.length<2)return;if(!automatic)manual=true;
  // Once the visitor leaves an expired poll it is removed from the rotation.
  const old=current(),nextId=polls[(index+direction+polls.length)%polls.length].id;
  transitioning=true;
  if(!reduced.matches)stage.classList.add('is-fading');
  window.setTimeout(()=>{
   if(disposed)return;
   polls=polls.filter(p=>p.open||p.id!==old.id);index=Math.max(0,polls.findIndex(p=>p.id===nextId));
   render();say('');stage.classList.remove('is-fading');transitioning=false;
  },reduced.matches?0:200);
 };
 root.querySelector('[data-poll-prev]')!.addEventListener('click',()=>move(-1));root.querySelector('[data-poll-next]')!.addEventListener('click',()=>move(1));
 root.addEventListener('mouseenter',()=>hover=true);root.addEventListener('mouseleave',()=>hover=false);
 stage.addEventListener('change',event=>{
  const input=event.target as HTMLInputElement;if(input.name!=='poll-option')return;
  choices.set(current().id,Number(input.value));stage.querySelector<HTMLButtonElement>('[type="submit"]')!.disabled=false;
 });
 stage.addEventListener('click',async event=>{
  const target=(event.target as HTMLElement).closest('button');if(!target||busy)return;
  const poll=current();
  if(target.hasAttribute('data-poll-return')){results.delete(poll.id);render();stage.querySelector<HTMLInputElement>('input')?.focus();}
  if(target.hasAttribute('data-poll-results')){
   if(requests.has(poll.id))return;requests.add(poll.id);target.setAttribute('aria-busy','true');
   try{const fresh=await load(poll.id);if(disposed)return;setPoll(fresh);results.add(poll.id);if(current().id===poll.id){render();stage.querySelector<HTMLButtonElement>('[data-poll-return]')?.focus();say('');}}
   catch{say('Sonuçlar yüklenemedi. Tekrar dene.',true);}finally{requests.delete(poll.id);target.removeAttribute('aria-busy');}
  }
 });
 stage.addEventListener('submit',async event=>{
  event.preventDefault();const poll=current(),optionId=choices.get(poll.id);if(!optionId||busy||!poll.open)return;
  let animateResults=false;
  busy=true;const button=stage.querySelector<HTMLButtonElement>('[type="submit"]')!;button.disabled=true;button.textContent='Gönderiliyor…';say('');
  stage.querySelector('fieldset')!.disabled=true;
  try{
   controller=new AbortController();const timeout=window.setTimeout(()=>controller?.abort(),15000);
   let response:Response;try{response=await fetch('/api/polls/'+poll.id+'/vote',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({optionId,version:poll.version}),signal:controller.signal});}finally{clearTimeout(timeout);}
   const data=await response.json();if(disposed)return;
   if(data.poll)setPoll(data.poll);
   if(!response.ok){
    if(data.poll?.selected||data.poll&&!data.poll.open)results.add(poll.id);
    say(data.error||'Oy kaydedilemedi. Tekrar dene.',true);
   }else{animateResults=true;results.add(poll.id);say('');notifyAdmin('Oyun kaydedildi. Teşekkürler.');}
  }catch{say('Bağlantı kurulamadı. Seçimin duruyor; tekrar deneyebilirsin.',true);}
  finally{busy=false;if(!disposed){render(animateResults);stage.querySelector<HTMLButtonElement>('button')?.focus();}}
 });
 render();
 const rotation=window.setInterval(()=>{
  const poll=current();if(!poll)return;
  if(!document.hidden&&!reduced.matches&&!manual&&!hover&&!root.contains(document.activeElement)&&!busy&&!requests.size&&!choices.has(poll.id)&&!results.has(poll.id)&&!poll.selected&&poll.open)move(1,true);
 },10000);
 const expiry=window.setInterval(()=>{
  if(document.hidden||busy||transitioning||disposed)return;
  const now=Date.now()/1000;
  const visibleId=current()?.id;
  polls=polls.filter(p=>p.id===visibleId||p.open&&(p.endsAt===null||p.endsAt>now));
  index=Math.max(0,polls.findIndex(p=>p.id===visibleId));
  const poll=current();if(!poll)return;
  if(poll.open&&poll.endsAt!==null&&poll.endsAt<=now){poll.open=false;results.add(poll.id);render();say('Anket sona erdi.');load(poll.id).then(fresh=>{if(disposed)return;setPoll(fresh);if(current()?.id===fresh.id)render();}).catch(()=>{});}
  if(polls.every(p=>!p.open)&&!results.has(poll.id))root.hidden=true;
  nav.hidden=polls.length<2;
 },1000);
 // Refresh visible polls for votes and manual closures without interrupting a choice.
 const refresh=window.setInterval(async()=>{
  const poll=current();if(document.hidden||busy||transitioning||requests.size||!poll)return;
  requests.add(poll.id);
  try{const fresh=await load(poll.id);if(disposed)return;const changed=fresh.version!==poll.version;setPoll(fresh);if(current()?.id===poll.id){if(changed){render();say('Anket güncellendi. Seçimini yeniden yapabilirsin.');}else if(!fresh.open||fresh.selected||results.has(poll.id)){results.add(poll.id);if(!fresh.open||!root.contains(document.activeElement))render();}}}
  catch{/* The existing form stays available; submit checks the authoritative state. */}
  finally{requests.delete(poll.id);}
 },30000);
 window.addEventListener('pagehide',()=>{disposed=true;stopBarAnimations();reduced.removeEventListener('change',stopBarAnimations);controller?.abort();clearInterval(rotation);clearInterval(expiry);clearInterval(refresh);});
 window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
}
