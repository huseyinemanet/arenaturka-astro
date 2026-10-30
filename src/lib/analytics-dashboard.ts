type Row={dimensions:string[];values:number[]};
type Report={period:string;timeZone:string;summary:Record<string,number>;totals:number[];trend:Row[];channels:Row[];sources:Row[];countries:Row[];cities:Row[];devices:Row[];articles:{title:string;url:string;views:number}[];thresholded:boolean;pagesTruncated:boolean;updatedAt:string};
const root=document.querySelector<HTMLElement>('#analytics-report');
if(root){
 const state=document.querySelector<HTMLElement>('#analytics-state')!;
 const live=document.querySelector<HTMLElement>('#analytics-live-value')!;
 const liveState=document.querySelector<HTMLElement>('#analytics-live-state')!;
 const select=document.querySelector<HTMLSelectElement>('#analytics-period')!;
 const retry=document.querySelector<HTMLButtonElement>('#analytics-retry')!;
 const fmt=(n:number)=>new Intl.NumberFormat('tr-TR').format(n);
 const labels:Record<string,string>={today:'Bugün',yesterday:'Dün','7d':'Son 7 gün','30d':'Son 30 gün'};
 const el=(tag:string,text='',cls='')=>{const node=document.createElement(tag);node.textContent=text;if(cls)node.className=cls;return node;};
 const table=(headers:string[],rows:(string|HTMLElement)[][])=>{
  const wrap=el('div','','analytics-table-scroll'),t=el('table','','analytics-table'),head=el('thead'),tr=el('tr');
  headers.forEach(h=>{const th=el('th',h);th.setAttribute('scope','col');tr.append(th);});head.append(tr);t.append(head);
  const body=el('tbody');rows.forEach(cells=>{const row=el('tr');cells.forEach(cell=>{const td=el('td');td.append(cell);row.append(td);});body.append(row);});t.append(body);wrap.append(t);return wrap;
 };
 const panel=(title:string,headers:string[],rows:(string|HTMLElement)[][])=>{const p=el('section','','panel analytics-panel');p.append(el('h2',title,'admin-section-title'));p.append(rows.length?table(headers,rows):el('p','Bu dönem için veri yok.','muted analytics-empty'));return p;};
 function render(d:Report){
  root!.replaceChildren();
  const meta=el('p',`Saat dilimi: ${d.timeZone||'GA4 property ayarı'} · Son veri alımı: ${new Intl.DateTimeFormat('tr-TR',{timeZone:d.timeZone||'UTC',dateStyle:'short',timeStyle:'short'}).format(new Date(d.updatedAt))}`,'muted analytics-meta');root!.append(meta);
  root!.append(el('p','Bugünün verileri henüz tamamlanmamış olabilir. Kullanıcılar dönem içinde tekilleştirilir; günlük veya dağılım satırları toplanarak toplam kullanıcı hesaplanmaz.','muted analytics-period-note'));
  const cards=el('section','','stat-grid');
  for(const [label,value] of [...Object.entries(labels).map(([key,label])=>[`${label} · aktif kullanıcı`,d.summary[key]]),[`${labels[d.period]} · sayfa görüntüleme`,d.totals[2]],[`${labels[d.period]} · yeni kullanıcı`,d.totals[1]]] as [string,number][]){const card=el('div','','stat-card analytics-stat');card.append(el('span',label),el('strong',fmt(value),'stat-value'));cards.append(card);}root!.append(cards);
  const trend=el('section','','panel analytics-panel');trend.append(el('h2','Günlük trafik · aktif kullanıcı','admin-section-title'));
  if(d.trend.length){
   const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 800 180');svg.setAttribute('class','analytics-chart');svg.setAttribute('role','img');svg.setAttribute('aria-label','Günlük aktif kullanıcı grafiği. Kesin değerler aşağıdaki tabloda.');
   const max=Math.max(1,...d.trend.map(r=>r.values[0]));const points=d.trend.map((r,i)=>`${20+i*760/Math.max(1,d.trend.length-1)},${160-r.values[0]/max*140}`);
   const line=document.createElementNS(svg.namespaceURI,'polyline');line.setAttribute('points',points.join(' '));line.setAttribute('fill','none');line.setAttribute('stroke','currentColor');line.setAttribute('stroke-width','3');svg.append(line);
   points.forEach(point=>{const [x,y]=point.split(',');const c=document.createElementNS(svg.namespaceURI,'circle');c.setAttribute('cx',x);c.setAttribute('cy',y);c.setAttribute('r','3');c.setAttribute('fill','currentColor');svg.append(c);});trend.append(svg);
   const date=(v:string)=>`${v.slice(6,8)}.${v.slice(4,6)}.${v.slice(0,4)}`;
   const axis=el('div','','analytics-chart-labels muted');axis.append(el('span',date(d.trend[0].dimensions[0])),el('span',date(d.trend[d.trend.length-1].dimensions[0])));trend.append(axis);
   const detail=el('details');detail.append(el('summary','Günlük verileri tablo olarak göster'),table(['Tarih','Aktif kullanıcı','Görüntüleme'],d.trend.map(r=>[date(r.dimensions[0]),fmt(r.values[0]),fmt(r.values[1])])));trend.append(detail);
  }else trend.append(el('p','Bu dönem için veri yok.','muted analytics-empty'));root!.append(trend);
  const grids=el('div','','analytics-panels');
  const channelMap=new Map(d.channels.map(r=>[r.dimensions[0],r.values[0]]));for(const name of ['Organic Search','Direct','Referral','Organic Social'])if(!channelMap.has(name))channelMap.set(name,0);
  grids.append(panel('Trafik kanalları',['Kanal','Oturum'],[...channelMap].map(([name,n])=>[name,fmt(n)])),panel('Kaynak / medium · ilk 20',['Kaynak / medium','Oturum'],d.sources.map(r=>[r.dimensions.join(' / '),fmt(r.values[0])])));
  for(const [key,title] of [['countries','Ülkeler · ilk 20'],['cities','Şehirler · ilk 20'],['devices','Cihazlar']] as const)grids.append(panel(title,[key==='devices'?'Cihaz':'Konum','Aktif kullanıcı'],d[key].map(r=>[({mobile:'Mobil',desktop:'Desktop',tablet:'Tablet'} as Record<string,string>)[r.dimensions[0]]||r.dimensions[0],fmt(r.values[0])])));
  root!.append(grids);
  root!.append(panel('En çok okunan 10 haber',['Haber','URL','Görüntüleme'],d.articles.map(a=>{const link=el('a',a.title) as HTMLAnchorElement;link.href=a.url;return [link,a.url,fmt(a.views)];})));
  if(d.thresholded||d.pagesTruncated)root!.append(el('p','GA4 eşikleri veya rapor satır sınırı nedeniyle bazı veriler listelenmemiş olabilir.','muted'));
 }
 let generation=0,controller:AbortController|undefined,liveBusy=false,stopped=false,timer:ReturnType<typeof setTimeout>;
 const message=(data:{state?:string;code?:string},status:number)=>status===401?'Yönetici doğrulaması sona erdi. /admin/dogrula sayfasından yeniden doğrula.':data.state==='setup'?'Analytics kurulumu gerekli. Sunucuda GA4_PROPERTY_ID ve GA4_SERVICE_ACCOUNT_JSON ayarlarını tamamla.':data.code==='access'?'GA4 erişimi doğrulanamadı. Service Account property Viewer yetkisini kontrol et.':status===429?'Rapor limiti doldu. Bir dakika sonra yeniden dene.':'Rapor şu anda alınamıyor. Bir dakika sonra yeniden dene.';
 async function historical(){
  const current=++generation;controller?.abort();controller=new AbortController();root!.replaceChildren();root!.setAttribute('aria-busy','true');state.textContent='Rapor yükleniyor…';retry.disabled=true;
  try{const response=await fetch(`/api/analytics/historical?period=${select.value}`,{signal:controller.signal});const d=await response.json();if(current!==generation)return;if(!response.ok){state.textContent=message(d,response.status);return;}render(d);state.textContent=d.totals.every((v:number)=>v===0)?'Bu dönem için henüz trafik verisi yok.':`${labels[d.period]} raporu hazır.`;}
  catch(e){if(current===generation&&(e as Error).name!=='AbortError')state.textContent='Bağlantı kurulamadı. Yeniden dene.';}
  finally{if(current===generation){root!.setAttribute('aria-busy','false');retry.disabled=false;}}
 }
 async function realtime(){
  if(liveBusy||stopped||document.hidden)return;liveBusy=true;
  try{const r=await fetch('/api/analytics/realtime',{signal:AbortSignal.timeout(15000)});const d=await r.json();if(stopped)return;if(r.ok){live.textContent=fmt(d.activeUsers);liveState.textContent='Güncel';}else{live.textContent='…';liveState.textContent=message(d,r.status);}}
  catch{if(!stopped){live.textContent='…';liveState.textContent='Canlı veri alınamadı. Yeniden denenecek.';}}
  finally{liveBusy=false;if(!stopped){clearTimeout(timer);timer=setTimeout(realtime,45000);}}
 }
 select.addEventListener('change',historical);retry.addEventListener('click',()=>{void historical();void realtime();});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void realtime();});
 window.addEventListener('pagehide',()=>{stopped=true;controller?.abort();clearTimeout(timer);});
 window.addEventListener('pageshow',event=>{if(event.persisted){stopped=false;void realtime();void historical();}});
 void historical();void realtime();
}

export {};
