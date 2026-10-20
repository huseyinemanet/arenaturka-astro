import type {MediaItem} from './render-models';
export type {MediaItem} from './render-models';
export class MediaSelection{
 items=new Map<number,MediaItem>();
 active:number|null=null;
 constructor(public multiple=true){}
 add(item:MediaItem){if(!this.multiple)this.items.clear();if(!this.items.has(item.id))this.items.set(item.id,{...item});this.active=item.id;}
 toggle(item:MediaItem){if(this.multiple&&this.items.has(item.id)){this.items.delete(item.id);this.active=[...this.items.keys()].at(-1)??null;}else this.add(item);}
 clear(){this.items.clear();this.active=null;}
 get values(){return [...this.items.values()];}
 get current(){return this.active===null?undefined:this.items.get(this.active);}
}
export async function uploadMediaBatch(files:File[],upload:(file:File)=>Promise<MediaItem>,progress:(done:number,total:number)=>void,maxMB=15){
 const items:MediaItem[]=[],failures:{file:File;error:string}[]=[];
 for(const [index,file] of files.entries()){
  progress(index,files.length);
  try{
   if(!file.size||file.size>maxMB*1024*1024)throw new Error('En fazla '+maxMB+' MB boyutunda bir görsel seç.');
   if(!['image/png','image/jpeg','image/webp','image/gif','image/avif'].includes(file.type))throw new Error('PNG, JPG, WebP, GIF veya AVIF seç.');
   items.push(await upload(file));
  }catch(error){failures.push({file,error:error instanceof Error?error.message:'Görsel yüklenemedi.'});}
  progress(index+1,files.length);
 }
 return {items,failures};
}
export function mediaImagesHtml(items:MediaItem[]){
 const escape=(value:string)=>value.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
 return items.map(item=>{const image='<img src="'+escape(item.url)+'" alt="'+escape(item.alt.trim())+'" loading="lazy" decoding="async">';return item.caption?.trim()?'<figure>'+image+'<figcaption>'+escape(item.caption.trim())+'</figcaption></figure>':image;}).join('\n');
}
