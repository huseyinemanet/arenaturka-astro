import {useState} from 'react';
import {Dialog,DialogTrigger,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogFooter,DialogClose} from './ui/dialog';
import {Button} from './ui/button';
import {Input} from './ui/input';
import {Textarea} from './ui/textarea';
import {Label} from './ui/label';
import {NativeSelect,NativeSelectOption} from './ui/native-select';
import {IconPlusOutline12} from 'nucleo-ui-outline-12/components/IconPlusOutline12';

export default function MemberGroupCreateDialog({csrf}:{csrf:string}){
 const [open,setOpen]=useState(false),[kind,setKind]=useState('automatic');
 return <Dialog open={open} onOpenChange={next=>{setOpen(next);if(next)setKind('automatic');}}>
  <DialogTrigger render={<Button type="button"/>}><IconPlusOutline12 aria-hidden="true"/>Yeni grup</DialogTrigger>
  <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
   <DialogHeader className="shrink-0 p-4 pr-12"><DialogTitle>Yeni grup</DialogTitle><DialogDescription>Otomatik rütbe veya elle atanabilen özel bir grup oluştur.</DialogDescription></DialogHeader>
   <form action="/api/manage" method="post" className="flex min-h-0 flex-col">
    <input type="hidden" name="csrf" value={csrf}/><input type="hidden" name="action" value="save-member-group"/>
    <div className="grid min-h-0 gap-4 overflow-y-auto overscroll-contain px-4 pb-4">
     <div className="grid gap-2"><Label htmlFor="create-group-name">Grup adı <span aria-hidden="true">*</span></Label><Input id="create-group-name" name="name" required maxLength={60} placeholder="Örn. Deneyimli Üye"/></div>
     <div className="grid gap-2"><Label htmlFor="create-group-kind">Grup türü</Label><NativeSelect id="create-group-kind" name="kind" value={kind} onChange={event=>setKind(event.target.value)} aria-describedby={kind==='manual'?'create-group-kind-help':undefined}><NativeSelectOption value="automatic">Otomatik rütbe</NativeSelectOption><NativeSelectOption value="manual">Özel grup (elle atama)</NativeSelectOption></NativeSelect>{kind==='manual'&&<p id="create-group-kind-help" className="text-sm text-muted-foreground">Özel grupları Üyeler ekranından ata.</p>}</div>
     {kind==='automatic'&&<div className="grid gap-2"><Label htmlFor="create-group-threshold">Rütbe eşiği <span aria-hidden="true">*</span></Label><Input id="create-group-threshold" name="min_comments" type="number" min={0} max={1000000000} step={1} defaultValue={0} required aria-describedby="create-group-threshold-help"/><p id="create-group-threshold-help" className="text-sm text-muted-foreground">Yayımlanan haberler + onaylı yorumlar. Başlangıç rütbesi için 0 kullan.</p></div>}
     <div className="grid gap-2"><Label htmlFor="create-group-color">Rozet rengi <span aria-hidden="true">*</span></Label><Input id="create-group-color" name="color" type="color" defaultValue="#64748b" required/></div>
     <div className="grid gap-2"><Label htmlFor="create-group-description">Açıklama</Label><Textarea id="create-group-description" name="description" maxLength={300} rows={2} placeholder="Bu grup neyi temsil ediyor?"/></div>
    </div>
    <DialogFooter className="mx-0 mb-0 shrink-0"><DialogClose render={<Button variant="outline" type="button"/>}>Vazgeç</DialogClose><Button type="submit">Grup oluştur</Button></DialogFooter>
   </form>
  </DialogContent>
 </Dialog>;
}
