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
 const listElement=root?.querySelector<HTMLOListElement>(`[data-dash-list="${key}"]`);
 if(!listElement)return;
 const rows=items.map(item=>{
  const li=document.createElement('li');
  const row=document.createElement(item.href?'a':'div');
  row.className='insight-row';
  if(row instanceof HTMLAnchorElement&&item.href)row.href=item.href;
  const label=document.createElement('span');
  label.className='insight-label';
  label.textContent=item.label;
  const value=document.createElement('strong');
  value.className='insight-value';
  value.textContent=item.value;
  row.append(label,value);
  li.append(row);
  return li;
 });
 if(!rows.length){
  const placeholder=document.createElement('li');
  placeholder.className='insight-empty';
  placeholder.textContent=empty;
  rows.push(placeholder);
 }
 listElement.replaceChildren(...rows);
 listElement.setAttribute('aria-busy','false');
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
  list('queries',((d.query||[]) as Row[]).slice(0,5).map(r=>({label:r.keys[0],value:num(r.clicks)})),'Bu dönemde veri yok.');
 }).catch(e=>{fail(['clicks','impressions'],reason(e));list('queries',[],reason(e));});
}
