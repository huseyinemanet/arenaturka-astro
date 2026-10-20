export function adminPage(value,total,limit){
 const pages=Math.max(1,Math.ceil(Math.max(0,total)/Math.max(1,limit)));
 const number=Math.floor(Number(value));return Math.min(pages,Math.max(1,Number.isFinite(number)?number:1));
}
export function adminListUrl(path,search,page=1,changes={}){
 const params=new URLSearchParams(search);
 for(const key of ['kaydedildi','yuklendi','silindi'])params.delete(key);
 for(const [key,value] of Object.entries(changes))value===null?params.delete(key):params.set(key,String(value));
 if(page>1)params.set('sayfa',String(page));else params.delete('sayfa');
 return path+(params.size?'?'+params:'');
}
