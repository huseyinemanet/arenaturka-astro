import {useState} from 'react';
import {Dialog,DialogTrigger,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogFooter,DialogClose} from './ui/dialog';
import {Button} from './ui/button';
import {Input} from './ui/input';
import {Label} from './ui/label';

export default function PostPermalinkDialog({existing,kind='post'}:{existing:boolean;kind?:'post'|'page'}){
 const [open,setOpen]=useState(false),[draft,setDraft]=useState('');
 const changeOpen=(next:boolean)=>{
  if(next)setDraft(document.querySelector<HTMLInputElement>('#post-slug')?.value||'');
  setOpen(next);
 };
 const apply=()=>{
  const field=document.querySelector<HTMLInputElement>('#post-slug');
  if(field&&field.value!==draft.trim()){
   field.value=draft.trim();
   field.dispatchEvent(new Event('input',{bubbles:true}));
  }
  setOpen(false);
 };
 return <Dialog open={open} onOpenChange={changeOpen}>
  <DialogTrigger className="editor-permalink-trigger" type="button">Kalıcı Bağlantı</DialogTrigger>
  <DialogContent className="gap-0 p-0 sm:max-w-lg">
   <DialogHeader className="p-4 pr-12">
    <DialogTitle>Kalıcı Bağlantı</DialogTitle>
    <DialogDescription>{existing?'Adres değişirse eski bağlantı yeni adrese yönlendirilir.':'Boş bırakırsan başlıktan oluşturulur.'}</DialogDescription>
   </DialogHeader>
   <div className="grid gap-2 px-4 pb-4">
    <Label htmlFor="permalink-draft">Bağlantı adresi</Label>
    <Input id="permalink-draft" value={draft} onChange={event=>setDraft(event.target.value)} placeholder="Başlıktan oluşturulur" aria-describedby="permalink-help" onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();event.stopPropagation();apply();}}}/>
    <p id="permalink-help" className="text-sm text-muted-foreground">Değişiklik, {kind==='page'?'sayfayı':'haberi'} kaydettiğinde geçerli olur.</p>
   </div>
   <DialogFooter className="mx-0 mb-0"><DialogClose render={<Button variant="outline" type="button"/>}>Vazgeç</DialogClose><Button type="button" onClick={apply}>Uygula</Button></DialogFooter>
  </DialogContent>
 </Dialog>;
}
