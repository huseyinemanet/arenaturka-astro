import {useEffect,useRef,useState} from 'react';
import {Dialog,DialogTrigger,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogFooter,DialogClose} from './ui/dialog';
import {Button} from './ui/button';
import {Input} from './ui/input';
import {Textarea} from './ui/textarea';
import {Label} from './ui/label';
import {IconRefreshClockwiseOutline12} from 'nucleo-ui-outline-12/components/IconRefreshClockwiseOutline12';
import {igdbImage} from '../lib/game-profile-presentation';
import {IconPlusOutline12} from 'nucleo-ui-outline-12/components/IconPlusOutline12';

type RecordData={id:number;name:string;normalized?:string;description?:string;cover?:string|null;coverSuggestions?:string[]};
type Props={kind:'tag'|'category';csrf:string;records:RecordData[];initialRecord?:RecordData|null};
export default function TaxonomyCreateDialog({kind,csrf,records,initialRecord}:Props){
 const [open,setOpen]=useState(!!initialRecord),[record,setRecord]=useState<RecordData|null>(initialRecord||null);
 const [suggestionIndex,setSuggestionIndex]=useState(-1);
 const returnFocus=useRef<HTMLElement|null>(null);
 useEffect(()=>{
  const edit=(event:MouseEvent)=>{
   if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||!(event.target instanceof Element))return;
   const target=event.target.closest<HTMLElement>(`[data-taxonomy-edit="${kind}"]`);
   const found=target&&records.find(item=>item.id===Number(target.dataset.taxonomyId));
   if(!target||!found)return;
   event.preventDefault();returnFocus.current=target;setRecord(found);setSuggestionIndex(-1);setOpen(true);
  };
  document.addEventListener('click',edit);return()=>document.removeEventListener('click',edit);
 },[kind,records]);
 const changeOpen=(next:boolean)=>{setOpen(next);if(!next&&initialRecord){const url=new URL(location.href);url.searchParams.delete('duzenle');url.hash='';history.replaceState(history.state,'',url);}};
 const tag=kind==='tag',label=tag?'etiket':'kategori',prefix=`create-${kind}`;
 const suggestions=record?.coverSuggestions||[];
 const suggestion=suggestions[suggestionIndex];
 const preview=suggestion?igdbImage(suggestion,'t_screenshot_big'):record?.cover;
 return <Dialog open={open} onOpenChange={changeOpen}>
  <DialogTrigger onClick={event=>{returnFocus.current=event.currentTarget;setRecord(null);setSuggestionIndex(-1);}} render={<Button type="button"/>}><IconPlusOutline12 aria-hidden="true"/>Yeni {label}</DialogTrigger>
  <DialogContent finalFocus={returnFocus} className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
   <DialogHeader className="shrink-0 p-4 pr-12">
    <DialogTitle>{record?(tag?'Etiketi düzenle':'Kategoriyi düzenle'):'Yeni '+label}</DialogTitle>
    <DialogDescription>{record?'Bilgileri güncelle ve değişiklikleri kaydet.':tag?'Haberlerin için yeni bir konu etiketi ekle.':'İçeriklerin için yeni bir alan aç.'}</DialogDescription>
   </DialogHeader>
   <form key={record?.id||'new'} action="/api/manage" method="post" encType={tag?undefined:"multipart/form-data"} className="flex min-h-0 flex-col">
    <input type="hidden" name="csrf" value={csrf}/><input type="hidden" name="action" value={tag?'save-tag':'save-category'}/><input type="hidden" name="id" value={record?.id||''}/>
    <div className="grid min-h-0 gap-4 overflow-y-auto overscroll-contain px-4 pb-4">
     <div className="grid gap-2"><Label htmlFor={`${prefix}-name`}>{tag?'Etiket adı':'Kategori adı'} <span aria-hidden="true">*</span></Label><Input id={`${prefix}-name`} name="name" defaultValue={record?.name||''} required maxLength={tag?120:undefined} placeholder={tag?'Örn. Minecraft':'Örn. Oyun incelemeleri'}/></div>
     {tag&&<div className="grid gap-2"><Label htmlFor={`${prefix}-normalized`}>Kısa ad</Label><Input id={`${prefix}-normalized`} name="normalized" defaultValue={record?.normalized||''} maxLength={120} aria-describedby={`${prefix}-slug-help`} placeholder="Örn. minecraft"/><p id={`${prefix}-slug-help`} className="text-sm text-muted-foreground">Adreste kullanılır; boşsa addan üretilir.{record&&' Kısa ad değişirse etiket adresi de değişir.'}</p></div>}
     <div className="grid gap-2"><Label htmlFor={`${prefix}-description`}>Açıklama</Label><Textarea id={`${prefix}-description`} name="description" defaultValue={record?.description||''} rows={3} maxLength={tag?600:undefined} placeholder={tag?undefined:'Bu kategoride neler var?'}/></div>
     {!tag&&<div className="grid gap-2">
      <Label htmlFor={`${prefix}-cover`}>Kapak Görseli</Label>
      {preview&&<img src={preview} alt="" className="aspect-[3/1] w-full rounded-md object-cover"/>}
      <Input id={`${prefix}-cover`} name="cover_file" type="file" onChange={()=>setSuggestionIndex(-1)} accept="image/jpeg,image/png,image/webp,image/avif,image/gif"/>
      {suggestions.length>0&&<div className="flex flex-wrap items-center gap-2">
       <Button type="button" variant="outline" disabled={suggestionIndex===0&&suggestions.length===1} onClick={()=>{
        const file=document.getElementById(`${prefix}-cover`);
        if(file instanceof HTMLInputElement)file.value='';
        setSuggestionIndex((suggestionIndex+1)%suggestions.length);
       }}><IconRefreshClockwiseOutline12 aria-hidden="true"/>{suggestion?'Sonraki öneri':'IGDB’den öner'}</Button>
       {suggestion&&<><input type="hidden" name="cover_suggestion" value={suggestion}/><span className="text-sm text-muted-foreground" aria-live="polite">{suggestionIndex+1} / {suggestions.length}</span><Button type="button" variant="ghost" onClick={()=>setSuggestionIndex(-1)}>Öneriyi kaldır</Button></>}
      </div>}
      {record?.cover&&!suggestion&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" name="remove_cover" value="1"/>Mevcut kapağı kaldır</label>}
     </div>}

    </div>
    <DialogFooter className="mx-0 mb-0 shrink-0"><DialogClose render={<Button variant="outline" type="button"/>}>Vazgeç</DialogClose><Button type="submit">{record?'Değişiklikleri kaydet':tag?'Etiket ekle':'Kategori oluştur'}</Button></DialogFooter>
   </form>
  </DialogContent>
 </Dialog>;
}
