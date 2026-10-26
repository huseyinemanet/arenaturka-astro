export type DraftSelection={id:number;version:number;title:string};
export type PublishOutcome={id:number;title:string;ok:boolean;message:string};
export const BULK_PUBLISH_LIMIT=100;
// One guarded publication per HTTP request keeps web writes bounded. Never
// refresh submitted versions or replay an uncertain request automatically.
export async function publishDraftSelection(entries:DraftSelection[],csrf:string,options:{signal?:AbortSignal;stopped?:()=>boolean;progress?:(result:PublishOutcome)=>void;send?:typeof fetch}={}){
 if(!entries.length||entries.length>BULK_PUBLISH_LIMIT||new Set(entries.map(e=>e.id)).size!==entries.length||entries.some(e=>!Number.isSafeInteger(e.id)||e.id<1||!Number.isSafeInteger(e.version)||e.version<1))throw new Error('Geçerli en fazla 100 taslak seçin.');
 const results:PublishOutcome[]=[];
 for(const entry of entries){
  if(options.signal?.aborted||options.stopped?.())break;
  let result:PublishOutcome,halt=false;
  try{
   const form=new FormData();form.set('action','publish-post');form.set('csrf',csrf);form.set('id',String(entry.id));form.set('version',String(entry.version));
   const response=await (options.send||fetch)('/api/manage',{method:'POST',body:form,credentials:'same-origin',headers:{Accept:'application/json'},signal:options.signal});
   const data=await response.json();
   result={id:entry.id,title:entry.title,ok:response.ok&&data.ok===true,message:response.status===409&&data.conflict?'Bu taslak seçimden sonra değişti. Güncel halini kontrol edip yeniden seçin.':data.message||'İşlem tamamlanamadı.'};
   halt=![200,400,404,409].includes(response.status);
  }catch{
   result={id:entry.id,title:entry.title,ok:false,message:'Bağlantı kesildi. Bu haberin yayın durumunu listeyi yenileyerek kontrol edin.'};halt=true;
  }
  results.push(result);options.progress?.(result);
  if(halt)break;
 }
 return results;
}
