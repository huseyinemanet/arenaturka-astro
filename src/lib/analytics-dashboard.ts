import flagNames from './analytics-flags.json';
import {mountTrafficChart,chartDate} from './analytics-chart';
type Row={dimensions:string[];values:number[]};
type Report={period:string;timeZone:string;summary:Record<string,number>;totals:number[];trend:Row[];channels:Row[];sources:Row[];countries:Row[];cities:Row[];devices:Row[];articles:{title:string;url:string;views:number}[];thresholded:boolean;pagesTruncated:boolean;updatedAt:string};
const root=document.querySelector<HTMLElement>('#analytics-report');
if(root){
 const state=document.querySelector<HTMLElement>('#analytics-state')!,notice=document.querySelector<HTMLElement>('#analytics-notice')!;
 const live=document.querySelector<HTMLElement>('#analytics-live-value')!,liveState=document.querySelector<HTMLElement>('#analytics-live-state')!;
 const select=document.querySelector<HTMLSelectElement>('#analytics-period')!,retry=document.querySelector<HTMLButtonElement>('#analytics-retry')!;
 const fmt=(n:number)=>new Intl.NumberFormat('tr-TR').format(n);
 const percent=(n:number,total:number)=>new Intl.NumberFormat('tr-TR',{style:'percent',maximumFractionDigits:1}).format(total?n/total:0);
 const labels:Record<string,string>={today:'Bugün',yesterday:'Dün','7d':'Son 7 gün','30d':'Son 30 gün'};
 const el=(tag:string,text='',cls='')=>{const node=document.createElement(tag);node.textContent=text;if(cls)node.className=cls;return node;};
 const icon=(name:string)=>(document.querySelector<HTMLTemplateElement>(`#analytics-icon-${name}`)||document.querySelector<HTMLTemplateElement>('#analytics-icon-grid'))!.content.cloneNode(true);
 const empty=(title='Henüz veri yok',description='Bu dönemde veri oluştuğunda burada görünecek.')=>{const n=el('div','','analytics-empty');n.append(icon('chart-column'),el('strong',title),el('p',description));return n;};
 const table=(headers:string[],rows:(string|HTMLElement)[][])=>{
  const wrap=el('div','','table-scroll'),t=el('table','','admin-table'),head=el('thead'),tr=el('tr');t.dataset.slot='table';wrap.dataset.slot='table-container';
  headers.forEach(h=>{const th=el('th',h);th.setAttribute('scope','col');tr.append(th);});head.append(tr);t.append(head);
  const body=el('tbody');rows.forEach(cells=>{const row=el('tr');cells.forEach(cell=>{const td=el('td');td.append(cell);row.append(td);});body.append(row);});t.append(body);wrap.append(t);return wrap;
 };
 function panel(title:string,name:string,caption='',tag=''){
  const section=el('section','','panel analytics-panel'),heading=el('div','','analytics-panel-heading'),copy=el('div'),line=el('div','','analytics-panel-title');line.append(icon(name),el('h2',title));copy.append(line);if(caption)copy.append(el('p',caption,'analytics-panel-caption'));heading.append(copy);if(tag)heading.append(el('span',tag,'analytics-panel-tag'));section.append(heading);return section;
 }
 function rankList(rows:Row[],name:(r:Row)=>string,iconName:(r:Row)=>string,share=false){
  if(!rows.length||rows.every(r=>!r.values[0]))return empty();
  const list=el('div','','analytics-rank-list'),total=rows.reduce((n,r)=>n+r.values[0],0),max=Math.max(1,...rows.map(r=>r.values[0]));
  for(const r of rows){const line=el('div','','analytics-rank-row'),tile=el('span','','analytics-icon-tile'),copy=el('div'),track=el('div','','analytics-rank-track'),fill=el('div','','analytics-rank-fill'),value=el('div',fmt(r.values[0]),'analytics-rank-value');const country=iconName(r);if(country.startsWith('country:')){const slug=countryFlag(country.slice(8));if(slug){const flag=document.createElement('img');flag.src='/analytics-flags/'+slug+'.svg';flag.alt='';flag.width=24;flag.height=24;tile.append(flag);}else tile.append(icon('globe'));}else tile.append(icon(country));copy.append(el('div',name(r),'analytics-rank-name'));fill.style.width=`${r.values[0]/max*100}%`;track.append(fill);copy.append(track);if(share)value.append(el('small',percent(r.values[0],total)));line.append(tile,copy,value);list.append(line);}return list;
 }
 const countryFlag=(name:string)=>{const aliases:Record<string,string>={'Türkiye':'turkey','Czechia':'czechia','South Korea':'south-korea','United States':'united-states','Myanmar (Burma)':'myanmar'};const slug=aliases[name]||name.toLowerCase().replace(/ /g,'-');return flagNames.includes(slug)?slug:null;};
 let disposeChart:(()=>void)|undefined;
 function render(d:Report){
  disposeChart?.();root!.replaceChildren();
  const meta=document.querySelector<HTMLElement>('#analytics-meta')!;meta.replaceChildren(icon('clock'),document.createTextNode(`${new Intl.DateTimeFormat('tr-TR',{timeZone:d.timeZone||'UTC',hour:'2-digit',minute:'2-digit'}).format(new Date(d.updatedAt))} güncellendi · ${d.timeZone||'GA4 saat dilimi'}`));
  for(const [i,v] of [d.totals[0],d.totals[2],d.totals[1]].entries()){document.querySelector(`[data-metric-value="${i}"]`)!.textContent=fmt(v);document.querySelector(`[data-metric-note="${i}"]`)!.textContent=`${labels[d.period]} · ${['tekil aktif kullanıcı','toplam görüntüleme','ilk kez gelen kullanıcı'][i]}`;}
  const periods=el('div','','analytics-periods');periods.setAttribute('aria-label','Dönemlere göre aktif kullanıcı');for(const [key,name] of Object.entries(labels)){const item=el('div','','analytics-period'+(d.period===key?' is-selected':''));item.append(el('span',name),el('strong',fmt(d.summary[key])));item.title='Aktif kullanıcı';periods.append(item);}root!.append(periods);
  const chartGrid=el('div','','analytics-chart-grid'),chart=el('section','','panel analytics-panel');chartGrid.append(chart);
  const deviceNames:Record<string,string>={desktop:'Bilgisayar',mobile:'Mobil',tablet:'Tablet'},deviceIcons:Record<string,string>={desktop:'laptop',mobile:'mobile',tablet:'tablet'};
  const devices=panel('Cihazlar','laptop','Aktif kullanıcı dağılımı');const total=d.devices.reduce((sum,r)=>sum+r.values[0],0),colors=['var(--primary)','color-mix(in srgb,var(--primary) 50%,var(--background))','var(--muted-foreground)'];
  if(total){const top=d.devices[0],summary=el('div','','analytics-device-summary'),tile=el('div','','analytics-icon-tile');tile.append(icon(deviceIcons[top.dimensions[0]]||'grid'));summary.append(tile,el('strong',percent(top.values[0],total)),el('span',`${deviceNames[top.dimensions[0]]||top.dimensions[0]} en çok kullanılan cihaz`));devices.append(summary);const bar=el('div','','analytics-device-bar');bar.setAttribute('aria-hidden','true');const legend=el('div','','analytics-device-legend');d.devices.forEach((r,i)=>{const segment=el('span');segment.style.width=`${r.values[0]/total*100}%`;segment.style.background=colors[i%colors.length];bar.append(segment);const row=el('div','','analytics-device-row');row.append(icon(deviceIcons[r.dimensions[0]]||'grid'),el('span',deviceNames[r.dimensions[0]]||r.dimensions[0]),el('strong',fmt(r.values[0])),el('small',percent(r.values[0],total)));legend.append(row);});devices.append(bar,legend);}else devices.append(empty());
  chartGrid.append(devices);root!.append(chartGrid);if(d.trend.length){disposeChart=mountTrafficChart(chart,d.trend,d.totals);const detail=el('details','','analytics-chart-data');detail.append(el('summary','Günlük verileri göster'),table(['Tarih','Kullanıcı','Görüntüleme'],d.trend.map(r=>[chartDate(r.dimensions[0]),fmt(r.values[0]),fmt(r.values[1])])));chart.append(detail);}else chart.append(empty('Trafik verisi yok'));
  const acquisition=el('div','','analytics-two-col'),channels=panel('Trafik kanalları','activity','Okurların sitene nasıl ulaşıyor?','Oturum');
  const channelLabels:Record<string,string>={Direct:'Doğrudan','Organic Search':'Organik arama',Referral:'Yönlendirme',Unassigned:'Atanmamış','Organic Social':'Organik sosyal medya','Paid Search':'Ücretli arama','Paid Social':'Ücretli sosyal medya','Organic Shopping':'Organik alışveriş','Paid Shopping':'Ücretli alışveriş','Organic Video':'Organik video','Paid Video':'Ücretli video',Display:'Görüntülü reklam',Email:'E-posta',Affiliates:'Satış ortakları','Cross-network':'Ağlar arası','Paid Other':'Diğer ücretli trafik','Audio':'Sesli reklam','SMS':'SMS','Mobile Push Notifications':'Mobil anlık bildirimler','AI Assistant':'Yapay zeka asistanı','(not set)':'Belirtilmemiş'};
  const channelIcons:Record<string,string>={'Organic Search':'search',Direct:'home',Referral:'link','Organic Social':'chat'};
  const channelRows=[...d.channels];for(const name of Object.keys(channelIcons))if(!channelRows.some(r=>r.dimensions[0]===name))channelRows.push({dimensions:[name],values:[0]});
  channels.append(rankList(channelRows,r=>channelLabels[r.dimensions[0]]||r.dimensions[0],r=>channelIcons[r.dimensions[0]]||'globe',true),el('div','Yüzdeler, listelenen kanallardaki oturum payını gösterir.','analytics-panel-foot'));
  const sources=panel('Kaynak ve medium','link','Trafiğin geldiği platformlar','İlk 20');
  if(d.sources.length){const rows=d.sources.map(r=>[r.dimensions[0],el('span',r.dimensions[1],'analytics-medium'),fmt(r.values[0])]);const t=table(['Kaynak','Medium','Oturum'],rows);t.classList.add('analytics-sources-table');sources.append(t);}else sources.append(empty());acquisition.append(channels,sources);root!.append(acquisition);
  const lower=el('div','','analytics-two-col'),news=panel('En çok okunanlar','news','Yayınlanmış haberlerin performansı','İlk 10');
  news.classList.add('analytics-news');
  if(d.articles.length)news.append(table(['Haber','Görüntüleme'],d.articles.map((a,i)=>{const cell=el('div','','analytics-article-name'),copy=el('div','','analytics-article-copy'),link=el('a',a.title) as HTMLAnchorElement;link.href=a.url;copy.append(link);cell.append(el('span',String(i+1).padStart(2,'0'),'analytics-article-rank'),copy);return [cell,fmt(a.views)];})));else news.append(empty('Henüz haber verisi yok','Yayınlanmış haberler okundukça sıralama burada oluşacak.'));
  const geo=panel('Okurlar nerede?','globe','Konuma göre aktif kullanıcı','İlk 20'),geoButtons=el('div','','analytics-segment'),geoBody=el('div','','analytics-geo-list');geoButtons.setAttribute('role','group');geoButtons.setAttribute('aria-label','Konum dağılımı');const buttons:HTMLButtonElement[]=[];
  for(const [i,key] of (['countries','cities'] as const).entries()){const b=el('button',i===0?'Ülkeler':'Şehirler') as HTMLButtonElement;b.type='button';b.setAttribute('aria-pressed',String(i===0));b.addEventListener('click',()=>{buttons.forEach((v,j)=>v.setAttribute('aria-pressed',String(i===j)));geoBody.replaceChildren(rankList(d[key],r=>r.dimensions[0],r=>i===0?'country:'+r.dimensions[0]:'pin'));});buttons.push(b);geoButtons.append(b);}geo.querySelector('.analytics-panel-heading')!.append(geoButtons);geoBody.append(rankList(d.countries,r=>r.dimensions[0],r=>'country:'+r.dimensions[0]));geo.append(geoBody);lower.append(news,geo);root!.append(lower);
  if(d.thresholded||d.pagesTruncated)root!.append(el('p','GA4 eşikleri veya rapor satır sınırı nedeniyle bazı veriler listelenmemiş olabilir.','analytics-panel-foot'));
 }
 let generation=0,controller:AbortController|undefined,liveBusy=false,stopped=false,timer:ReturnType<typeof setTimeout>;
 const message=(data:{state?:string;code?:string},status:number)=>status===401?'Yönetici doğrulaması sona erdi. /admin/dogrula sayfasından yeniden doğrula.':data.state==='setup'?'Analytics kurulumu gerekli. Sunucuda GA4_PROPERTY_ID ve GA4_SERVICE_ACCOUNT_JSON ayarlarını tamamla.':data.code==='access'?'GA4 erişimi doğrulanamadı. Service Account property Viewer yetkisini kontrol et.':status===429?'Rapor limiti doldu. Bir dakika sonra yeniden dene.':'Rapor şu anda alınamıyor. Bir dakika sonra yeniden dene.';
 async function historical(){
  const current=++generation;controller?.abort();controller=new AbortController();disposeChart?.();root!.replaceChildren(document.querySelector<HTMLTemplateElement>('#analytics-skeleton')!.content.cloneNode(true));root!.setAttribute('aria-busy','true');notice.hidden=false;state.textContent='Rapor yükleniyor…';retry.disabled=true;document.querySelectorAll('[data-metric-value]').forEach(n=>n.textContent='…');
  try{const response=await fetch(`/api/analytics/historical?period=${select.value}`,{signal:controller.signal});const d=await response.json();if(current!==generation)return;if(!response.ok){root!.replaceChildren(empty(d.state==='setup'?'Analytics bağlantısını kur':'Rapor yüklenemedi',message(d,response.status)));state.textContent=message(d,response.status);return;}render(d);notice.hidden=!d.totals.every((v:number)=>v===0);state.textContent=d.totals.every((v:number)=>v===0)?'Bu dönem için henüz trafik verisi yok.':`${labels[d.period]} raporu hazır.`;}
  catch(e){if(current===generation&&(e as Error).name!=='AbortError'){state.textContent='Bağlantı kurulamadı. Yeniden dene.';root!.replaceChildren(empty('Bağlantı kurulamadı','Yenile düğmesiyle tekrar deneyebilirsin.'));}}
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
 window.addEventListener('pagehide',()=>{stopped=true;controller?.abort();disposeChart?.();clearTimeout(timer);});
 window.addEventListener('pageshow',event=>{if(event.persisted){stopped=false;void realtime();void historical();}});
 void historical();void realtime();
}

export {};
