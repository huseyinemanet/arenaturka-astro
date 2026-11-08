// Fills the overview "Trafik ve arama" panels from the existing admin-only report APIs.
// Each panel fails independently so a slow or unconfigured provider never blocks the page.
type Row={keys:string[],clicks:number,impressions:number};
const nf=new Intl.NumberFormat('tr-TR');
const num=(v:unknown)=>nf.format(Math.round(Number(v)||0));
const root=document.querySelector<HTMLElement>('[data-dash-insights]');
const set=(key:string,text:string)=>{root?.querySelectorAll<HTMLElement>(`[data-dash="${key}"]`).forEach(n=>{n.textContent=text;n.classList.remove('is-loading');});};
const fail=(keys:string[],text='Alınamadı')=>keys.forEach(k=>{set(k,'—');root?.querySelectorAll<HTMLElement>(`[data-dash-note="${k}"]`).forEach(n=>{n.textContent=text;});});
async function get(url:string){const r=await fetch(url,{signal:AbortSignal.timeout(25000)});const d=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(new Error('x'),{status:r.status,code:d.code||d.state});return d;}
const reason=(e:any)=>e?.status===401?'Oturum yenile':e?.code==='setup'?'Bağlantı kurulmamış':'Alınamadı';
function delta(current:number,previous:number){if(!previous)return '';const p=(current/previous-1)*100;return (p>=0?'+':'−')+Math.abs(p).toFixed(0).replace('.',',')+'% önceki döneme göre';}
function list(key:string,items:{label:string,value:string,href?:string}[],empty:string){
 const ul=root?.querySelector<HTMLElement>(`[data-dash-list="${key}"]`);if(!ul)return;ul.replaceChildren();ul.classList.remove('is-loading');
 if(!items.length){const li=document.createElement('li');li.className='insight-empty';li.textContent=empty;ul.append(li);return;}
 for(const item of items){const li=document.createElement('li');const name=document.createElement(item.href?'a':'span');name.textContent=item.label;if(item.href)(name as HTMLAnchorElement).href=item.href;name.className='insight-label';const v=document.createElement('strong');v.textContent=item.value;li.append(name,v);ul.append(li);}
}
if(root){
 get('/api/analytics/realtime').then(d=>set('live',num(d.activeUsers))).catch(e=>fail(['live'],reason(e)));
 get('/api/analytics/historical?period=7d').then(d=>{
  set('visitors',num(d.totals?.[0]));set('views',num(d.totals?.[2]));
  list('articles',(d.articles||[]).map((a:{title:string,url:string,views:number})=>({label:a.title,value:num(a.views),href:a.url})),'Bu dönemde veri yok.');
 }).catch(e=>{fail(['visitors','views'],reason(e));list('articles',[],reason(e));});
 get('/api/search-console/report?days=7').then(d=>{
  set('clicks',num(d.total?.clicks));set('impressions',num(d.total?.impressions));
  const note=root.querySelector<HTMLElement>('[data-dash-note="clicks"]');if(note)note.textContent=delta(d.total?.clicks||0,d.previousTotal?.clicks||0)||'Son 7 gün';
  list('queries',((d.query||[]) as Row[]).slice(0,5).map(r=>({label:r.keys[0],value:num(r.clicks)+' tık'})),'Bu dönemde veri yok.');
 }).catch(e=>{fail(['clicks','impressions'],reason(e));list('queries',[],reason(e));});
}
