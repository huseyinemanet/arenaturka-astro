// Shared by the browser and server. Link values are never fetched automatically.
export function safePartnershipURL(value){
 try{const u=new URL(String(value).trim());if(u.protocol!=='https:'||u.username||u.password||u.port||u.hostname==='localhost'||/^(?:\d+\.|\[)/.test(u.hostname))return '';return u.href.length<=2000?u.href:'';}catch{return '';}
}
export function parsePartnershipBudget(value){
 const text=String(value).trim().replace(/^₺\s*|\s*(?:TL|TRY|₺)$/gi,'').trim();
 if(!text)return NaN;
 const grouped=/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(text);
 if(!grouped&&!/^\d+(?:[.,]\d{1,2})?$/.test(text))return NaN;
 const amount=Number(grouped?text.replaceAll('.','').replace(',','.'):text.replace(',','.'));
 const cents=Math.round(amount*100);
 return Number.isSafeInteger(cents)&&cents>0&&cents<=9999999999?cents:NaN;
}
// Turkish input: dots group thousands; a comma separates kuruş. Keep malformed
// characters visible so validation can explain them instead of changing the amount.
export function formatPartnershipBudgetInput(value){
 const text=String(value);
 if(!/^[\d.,]*$/.test(text)||text.split(',').length>2)return text;
 const [whole,fraction]=text.split(',');
 const digits=whole.replaceAll('.','');
 const grouped=digits.replace(/\B(?=(\d{3})+(?!\d))/g,'.');
 return grouped+(fraction===undefined?'':','+fraction);
}
export function formatPartnershipBudget(value){
 const cents=parsePartnershipBudget(value);
 return Number.isFinite(cents)?new Intl.NumberFormat('tr-TR',{minimumFractionDigits:cents%100?2:0,maximumFractionDigits:2}).format(cents/100)+' TL':String(value);
}
export function partnershipFieldError(name,value){
 const text=String(value).trim();
 if(name==='website'&&!safePartnershipURL(text))return 'https:// ile başlayan geçerli bir web adresi yazın.';
 if(name==='material_url'&&text&&!safePartnershipURL(text))return 'Geçerli bir HTTPS belge bağlantısı yazın.';
 if(name==='email'&&!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(text))return 'Geçerli bir e-posta adresi yazın.';
 if(name==='budget'&&text&&!Number.isFinite(parsePartnershipBudget(text)))return 'Geçerli bir TL tutarı yazın. Örn. 10.000 veya 10.000,50. Tutar sıfırdan büyük olmalı.';
 return '';
}
