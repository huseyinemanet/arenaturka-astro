const relative = new Intl.RelativeTimeFormat('tr-TR',{numeric:'auto'});
const numericRelative = new Intl.RelativeTimeFormat('tr-TR',{numeric:'always'});
const formatRelative=(amount,unit)=>{
  const numeric=(unit==='day'&&amount===-2)||(amount===-1&&['week','month','year'].includes(unit));
  return (numeric?numericRelative:relative).format(amount,unit);
};
const absolute = new Intl.DateTimeFormat('tr-TR',{dateStyle:'long',timeStyle:'medium',timeZone:'Europe/Istanbul'});
const calendar = new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Europe/Istanbul'});
// Database timestamps are Unix seconds; host timestamps are ISO strings.
export function timeDate(value) {
  if(value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? value : new Date(typeof value === 'number' ? value * 1000 : value);
  return Number.isFinite(date.getTime()) ? date : null;
}
export function absoluteTime(value) {
  const date=timeDate(value);
  return date ? absolute.format(date)+' · Türkiye saati' : 'Tarih bilinmiyor';
}
function dayIndex(date) {
  const parts=Object.fromEntries(calendar.formatToParts(date).map(p=>[p.type,p.value]));
  return Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day))/86400000;
}
export function relativeTime(value, now=Date.now(), dayOnly=false) {
  const date=timeDate(value);
  if(!date) return 'Henüz ölçülmedi';
  if(dayOnly) return formatRelative(dayIndex(date)-dayIndex(new Date(now)),'day');
  const seconds=(date.getTime()-now)/1000, elapsed=Math.abs(seconds);
  if(elapsed<60) return seconds>5?'birazdan':'az önce';
  const units=[['year',31536000],['month',2592000],['week',604800],['day',86400],['hour',3600],['minute',60]];
  const [unit,size]=units.find(([,size])=>elapsed>=size);
  const amount=unit==='day'?dayIndex(date)-dayIndex(new Date(now)):Math.trunc(seconds/size);
  return formatRelative(amount,unit);
}
