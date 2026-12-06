// Keep stored excerpts and visible article introductions intact.
export function metaDescription(value, limit=155){
 const text=String(value??'').replace(/\s+/gu,' ').trim();
 const chars=Array.from(text);
 if(chars.length<=limit)return text;
 const prefix=chars.slice(0,limit-1).join('');
 const boundary=prefix.lastIndexOf(' ');
 return (boundary>limit/2?prefix.slice(0,boundary):prefix).replace(/[\s,;:.-]+$/u,'')+'…';
}
