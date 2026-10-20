(()=>{
 const rows=[...document.querySelectorAll('[data-footer-location]')];if(!rows.length)return;
 const cacheKey='arena-ip-location-v4',ttl=60*60*1000;
 const clean=value=>typeof value==='string'&&value.trim().length<=120?value.trim():'';
 const key=name=>name.replace(/ı/g,'i').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const hide=()=>rows.forEach(row=>{row.textContent='';row.hidden=true;});
 const show=label=>rows.forEach(row=>{
  row.hidden=false;row.textContent='Konumunuz: '+label;
  row.title='IP adresinizden tahmin edilir. VPN veya mobil bağlantıda farklı bir yer görünebilir.';
 });
 async function request(url){
  const response=await fetch(url,{signal:AbortSignal.timeout(4000),credentials:'omit',referrerPolicy:'no-referrer'});
  if(!response.ok)throw Error('Location unavailable');
  return response.json();
 }
 async function locate(){
  hide();
  try{
   const cached=JSON.parse(sessionStorage.getItem(cacheKey));
   if(cached&&clean(cached.city)&&Number.isFinite(cached.at)&&Date.now()>=cached.at&&Date.now()-cached.at<ttl){show(cached.city);return;}
  }catch{}
  try{
   // A direct request identifies the visitor's network, not the server's.
   const data=await request('https://ipwho.is/?fields=success,city,region,country_code');
   if(data?.success!==true)throw Error('Location unavailable');
   const country=clean(data.country_code);
   // In Turkey, region is the province even when city contains a district name.
   const city=country==='TR'?(clean(data.region)||clean(data.city)).replace(/\s+(Province|İli|Ili)$/i,''):clean(data.city);
   if(!city)throw Error('Location unavailable');
   // Display names: GeoNames, CC BY 4.0. See location-names-tr-LICENSE.txt.
   let names={};
   if(country==='TR')try{names=await request('/tema/location-names-tr.json');}catch{}
   const localize=name=>Object.hasOwn(names,key(name))?names[key(name)]:name;
   const label=localize(city);show(label);
   try{sessionStorage.setItem(cacheKey,JSON.stringify({city:label,at:Date.now()}));}catch{}
  }catch{hide();}
 }
 // The location is only shown in the footer. Avoid an external request on entry.
 if('IntersectionObserver' in window){
  const observer=new IntersectionObserver(entries=>{
   if(entries.some(entry=>entry.isIntersecting)){observer.disconnect();locate();}
  },{rootMargin:'400px'});
  // An empty location paragraph has no height until its text arrives.
  rows.forEach(row=>observer.observe(row.parentElement||row));
 }else locate();
})();
