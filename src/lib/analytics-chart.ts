export type TrafficRow={dimensions:string[];values:number[]};
export const chartDate=(v:string)=>new Intl.DateTimeFormat('tr-TR',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(`${v.slice(0,4)}-${v.slice(4,6)}-${v.slice(6,8)}T12:00:00Z`));
export function chartScale(rows:TrafficRow[],metric:number){
 const max=Math.max(1,...rows.map(r=>r.values[metric]||0));
 const unit=10**Math.floor(Math.log10(max));return Math.ceil(max/unit)*unit;
}
// Small SVG chart with pointer, touch, roving keyboard focus and a persistent data table.
export function mountTrafficChart(host:HTMLElement,rows:TrafficRow[],totals:number[],options?:{title:string;labels:[string,string];notes:[string,string]}){
 const labels=options?.labels||['Ziyaretçi','Görüntüleme'];
 const fmt=(n:number)=>new Intl.NumberFormat('tr-TR').format(n);
 const make=(tag:string,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;n.className=cls;return n;};
 const svgEl=(tag:string,attrs:Record<string,string>)=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);Object.entries(attrs).forEach(([k,v])=>n.setAttribute(k,v));return n;};
 const toolbar=make('div','','analytics-panel-heading');
 const title=make('div','','analytics-panel-title');title.append(make('h2',options?.title||'Günlük trafik'));
 const controls=make('div','','analytics-segment');controls.setAttribute('role','group');controls.setAttribute('aria-label','Grafikte gösterilen bilgi');toolbar.append(title,controls);
 const summary=make('div','','analytics-chart-summary'),current=make('div'),value=make('strong'),label=make('span'),peak=make('div','','analytics-chart-peak');current.append(value,label);summary.append(current,peak);
 const plot=make('div','','analytics-plot');plot.setAttribute('role','group');plot.setAttribute('aria-label',options?'Günlük arama performansı. Günler arasında sol ve sağ ok tuşlarıyla gezinin.':'Günlük ziyaretçi sayıları. Günler arasında sol ve sağ ok tuşlarıyla gezinin.');
 const svg=svgEl('svg',{'class':'analytics-chart','aria-label':options?.title||'Günlük ziyaretçi ve görüntüleme grafiği'}),tip=make('div','','analytics-tooltip');tip.hidden=true;tip.id='analytics-chart-tooltip';tip.setAttribute('role','tooltip');plot.append(svg,tip);
 const footer=make('div','','analytics-chart-footer'),legend=make('span'),dot=make('i'),legendText=make('span');legend.append(dot,legendText);footer.append(legend,make('span','Ayrıntı için grafikte bir gün seç.'));
 if(options)host.append(toolbar,summary,plot,footer);
 else {
  toolbar.replaceChildren(title);
  legendText.textContent='Görüntüleme';
  const visitors=make('span','Aktif ziyaretçi','analytics-legend-visitors');
  visitors.prepend(make('i'));
  footer.replaceChildren(legend,visitors);
  toolbar.append(footer);
  host.append(toolbar,plot);
 }
 let metric=0;const buttons:HTMLButtonElement[]=[];
 for(const [i,text] of (options?labels:[]).entries()){const b=make('button',text) as HTMLButtonElement;b.type='button';b.setAttribute('aria-pressed',String(i===0));b.addEventListener('click',()=>{metric=i;draw();});controls.append(b);buttons.push(b);}
 function draw(){
  tip.hidden=true;svg.replaceChildren();buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(metric===i)));
  if(options){
   value.textContent=fmt(metric===0?totals[0]:totals[2]);
   label.textContent=options.notes[metric];
   legendText.textContent=labels[metric];
   const best=rows.reduce((a,b)=>(b.values[metric]||0)>(a.values[metric]||0)?b:a,rows[0]);
   peak.replaceChildren(make('span','En yoğun gün'),make('strong',`${chartDate(best.dimensions[0])} · ${fmt(best.values[metric]||0)}`));
  }
  const width=Math.max(280,plot.clientWidth),height=235,left=options?38:2,right=options?12:2,top=18,bottom=205,span=width-left-right,ceiling=options?chartScale(rows,metric):Math.max(chartScale(rows,0),chartScale(rows,1));
  svg.setAttribute('viewBox',`0 0 ${width} ${height}`);svg.setAttribute('preserveAspectRatio','none');
  for(const n of options?[0,1,2,3,4]:[0,4]){
   const y=top+(bottom-top)*n/4;
   svg.append(svgEl('line',{x1:String(left),x2:String(width-right),y1:String(y),y2:String(y),class:'analytics-gridline'}));
   if(!options&&n===4)continue;
   const t=svgEl('text',{x:String(options?left-9:left),y:String(options?y+3:y-5),'text-anchor':options?'end':'start',class:'analytics-axis-label'});
   t.textContent=new Intl.NumberFormat('tr-TR',{notation:ceiling>=10000?'compact':'standard',maximumFractionDigits:1}).format(ceiling*(1-n/4));
   svg.append(t);
  }
  const metricPoints=(index:number)=>rows.map((r,i)=>({
   x:rows.length===1?left+span/2:left+span*i/(rows.length-1),
   y:bottom-(r.values[index]||0)/ceiling*(bottom-top),
  }));
  const points=metricPoints(options?metric:1);
  const visitors=options?null:metricPoints(0);
  const defs=svgEl('defs',{}),gradient=svgEl('linearGradient',{id:'analytics-chart-fill',x1:'0',x2:'0',y1:'0',y2:'1'});gradient.append(svgEl('stop',{offset:'0%','stop-color':'currentColor','stop-opacity':'.15'}),svgEl('stop',{offset:'100%','stop-color':'currentColor','stop-opacity':'.01'}));defs.append(gradient);svg.append(defs);
  const curve=(series:typeof points)=>series.reduce((path,p,i)=>{
   if(!i)return `M ${p.x} ${p.y}`;
   const prev=series[i-1],step=(p.x-prev.x)/4;
   return `${path} C ${prev.x+step} ${prev.y} ${p.x-step} ${p.y} ${p.x} ${p.y}`;
  },'');
  const line=curve(points);
  if(options){
   svg.append(svgEl('polygon',{points:`${points[0].x},${bottom} ${points.map(p=>`${p.x},${p.y}`).join(' ')} ${points.at(-1)!.x},${bottom}`,fill:'url(#analytics-chart-fill)'}));
   svg.append(svgEl('polyline',{points:points.map(p=>`${p.x},${p.y}`).join(' '),fill:'none',stroke:'currentColor','stroke-width':'2','stroke-linejoin':'round','stroke-linecap':'round'}));
  }else{
   svg.append(svgEl('path',{d:`${line} L ${points.at(-1)!.x} ${bottom} H ${points[0].x} Z`,fill:'url(#analytics-chart-fill)'}));
   for(const [series,name] of [[line,'analytics-views-line'],[curve(visitors!),'analytics-visitor-line']]){
    svg.append(svgEl('path',{d:series,class:name,fill:'none',stroke:'currentColor','stroke-width':'1.5','stroke-linecap':'round','vector-effect':'non-scaling-stroke'}));
   }
  }
  const cursor=svgEl('line',{'class':'analytics-chart-cursor',y1:String(top),y2:String(bottom),visibility:'hidden'});
  svg.append(cursor);
  const markerSeries=visitors?[points,visitors]:[points];
  const markers=markerSeries.map((_,i)=>svgEl('circle',{
   r:'4',fill:'var(--background)',stroke:'currentColor','stroke-width':'2',
   class:i?'analytics-chart-marker analytics-visitor-line':'analytics-chart-marker',visibility:'hidden',
  }));
  svg.append(...markers);
  const mark=(index:number)=>markers.forEach((marker,i)=>{
   marker.setAttribute('visibility','visible');
   marker.setAttribute('cx',String(markerSeries[i][index].x));
   marker.setAttribute('cy',String(markerSeries[i][index].y));
  });
  const hits:SVGElement[]=[];
  const show=(i:number)=>{const p=points[i],r=rows[i];cursor.setAttribute('visibility','visible');cursor.setAttribute('x1',String(p.x));cursor.setAttribute('x2',String(p.x));mark(i);tip.replaceChildren(make('strong',chartDate(r.dimensions[0])));for(const [j,n] of (options?labels:['Aktif ziyaretçi','Görüntüleme']).entries()){const row=make('div','','analytics-tooltip-row');row.append(make('span',n),make('b',fmt(r.values[j]||0)));tip.append(row);}tip.hidden=false;tip.style.left=`${Math.max(4,Math.min(plot.clientWidth-tip.offsetWidth-4,p.x/width*plot.clientWidth-tip.offsetWidth/2))}px`;hits.forEach((h,j)=>h.setAttribute('tabindex',i===j?'0':'-1'));};
  points.forEach((p,i)=>{const step=span/Math.max(1,rows.length-1),start=rows.length===1?left:Math.max(left,p.x-step/2),end=rows.length===1?width-right:Math.min(width-right,p.x+step/2);const hit=svgEl('rect',{x:String(start),y:String(top),width:String(end-start),height:String(bottom-top),'class':'analytics-chart-hit',tabindex:i===0?'0':'-1',role:'button','aria-label':`${chartDate(rows[i].dimensions[0])}: ${fmt(rows[i].values[0]||0)} ${options?labels[0]:'aktif ziyaretçi'}, ${fmt(rows[i].values[1]||0)} ${options?labels[1]:'görüntüleme'}`});hit.addEventListener('pointerenter',()=>show(i));hit.addEventListener('pointerdown',()=>show(i));hit.addEventListener('focus',()=>show(i));hit.addEventListener('keydown',event=>{const e=event as KeyboardEvent;let next=i;if(e.key==='ArrowRight')next=Math.min(rows.length-1,i+1);else if(e.key==='ArrowLeft')next=Math.max(0,i-1);else if(e.key==='Home')next=0;else if(e.key==='End')next=rows.length-1;else if(e.key==='Escape'){tip.hidden=true;cursor.setAttribute('visibility','hidden');if(rows.length>1)markers.forEach(marker=>marker.setAttribute('visibility','hidden'));return;}else return;e.preventDefault();hits[next].focus();});hits.push(hit);svg.append(hit);});
  const labelIndexes=[...new Set((options?[0,Math.floor((rows.length-1)/2),rows.length-1]:[0,rows.length-1]))];for(const i of labelIndexes){const t=svgEl('text',{x:String(points[i].x),y:'229','text-anchor':i===0?'start':i===rows.length-1?'end':'middle','class':'analytics-axis-label'});t.textContent=chartDate(rows[i].dimensions[0]);svg.append(t);}
  if(rows.length===1)mark(0);
 }
 const hide=()=>{if(!plot.contains(document.activeElement)){tip.hidden=true;svg.querySelector('.analytics-chart-cursor')?.setAttribute('visibility','hidden');if(rows.length>1)svg.querySelectorAll('.analytics-chart-marker').forEach(marker=>marker.setAttribute('visibility','hidden'));}};
 plot.addEventListener('pointerleave',hide);plot.addEventListener('focusout',()=>queueMicrotask(hide));
 const resize=new ResizeObserver(()=>draw());resize.observe(plot);draw();
 return ()=>{resize.disconnect();};
}
