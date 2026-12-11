import {useState} from 'react';
import {Dialog,DialogTrigger,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogFooter,DialogClose} from './ui/dialog';
import {Button} from './ui/button';
import {Input} from './ui/input';
import {Textarea} from './ui/textarea';
import {Label} from './ui/label';
import {NativeSelect,NativeSelectOption} from './ui/native-select';
import {IconPlusOutline12} from 'nucleo-ui-outline-12/components/IconPlusOutline12';
type Emoji={id:number;label:string;tooltip:string;code:string;aliases:string[];size:number;enabled:boolean;src:string};
export default function EmojiDialog({canDelete=false,csrf,revision,item}:{canDelete?:boolean;csrf:string;revision:number;item?:Emoji}){
 const [open,setOpen]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const submit=async(event:React.FormEvent<HTMLFormElement>)=>{
  event.preventDefault();const form=event.currentTarget;setBusy(true);setError('');
  try{const response=await fetch('/api/manage',{method:'POST',body:new FormData(form),headers:{Accept:'application/json'}});const result=await response.json();if(!response.ok||!result.ok){setError(result.message||'Kaydedilemedi.');return;}location.assign('/admin/ayarlar/emojiler?kaydedildi=1');}catch{setError('Bağlantı kurulamadı. Alanlar korundu; tekrar deneyin.');}finally{setBusy(false);}
 };
 return <Dialog open={open} onOpenChange={value=>{if(!busy){setOpen(value);setError('');}}}>
 <DialogTrigger render={<Button type="button" variant={item?'outline':'default'} size={item?'sm':'default'}/>}>{!item&&<IconPlusOutline12 aria-hidden="true"/>}{item?'Düzenle':'Emoji ekle'}</DialogTrigger>
 <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
 <DialogHeader className="shrink-0 p-4 pr-12"><DialogTitle>{item?'Emojiyi düzenle':'Emoji ekle'}</DialogTitle><DialogDescription>Görselini, kısayollarını ve yorum formundaki görünümünü ayarla.</DialogDescription></DialogHeader>
 <form action="/api/manage" method="post" encType="multipart/form-data" onSubmit={submit} className="flex min-h-0 flex-col">
 <input type="hidden" name="csrf" value={csrf}/><input type="hidden" name="action" value="save-emoji"/><input type="hidden" name="id" value={item?.id||0}/><input type="hidden" name="revision" value={revision}/>
 <div className="grid min-h-0 gap-4 overflow-y-auto overscroll-contain px-4 pb-4">
 {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
 <div className="flex items-center gap-4 rounded-lg border p-3">{item?<img src={item.src} alt="" className="size-10 shrink-0 object-contain"/>:<div className="flex size-10 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"><IconPlusOutline12/></div>}<div className="grid min-w-0 flex-1 gap-2"><Label htmlFor={'emoji-file-'+(item?.id||0)}>Görsel {!item&&'*'}</Label><Input id={'emoji-file-'+(item?.id||0)} type="file" name="image" accept=".svg,.png,.gif,.webp" required={!item}/><p className="text-xs text-muted-foreground">SVG, PNG, GIF, WEBP · En fazla 256 KB</p></div></div>
 <div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><div className="grid gap-2"><Label htmlFor={'emoji-name-'+(item?.id||0)}>Ad *</Label><Input id={'emoji-name-'+(item?.id||0)} name="label" defaultValue={item?.label} maxLength={80} placeholder="Örn. Gülümse" required/></div><div className="grid gap-2"><Label htmlFor={'emoji-code-'+(item?.id||0)}>Kısayol *</Label><Input id={'emoji-code-'+(item?.id||0)} name="code" defaultValue={item?.code} maxLength={40} placeholder=":)" required/></div></div>
 <div className="grid gap-2"><Label htmlFor={'emoji-tip-'+(item?.id||0)}>Tooltip mesajı</Label><Input id={'emoji-tip-'+(item?.id||0)} name="tooltip" defaultValue={item?.tooltip} maxLength={200} placeholder="Boşsa emoji adı kullanılır"/></div>
 <div className="grid gap-2"><Label htmlFor={'emoji-alias-'+(item?.id||0)}>Alternatif kısayollar</Label><Textarea id={'emoji-alias-'+(item?.id||0)} name="aliases" defaultValue={item?.aliases.join('\n')} rows={2} placeholder={':smile:\n:-)'}/><p className="text-xs text-muted-foreground">Her satıra bir kısayol. En fazla 10 alternatif.</p></div>
 <div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><div className="grid gap-2"><Label htmlFor={'emoji-size-'+(item?.id||0)}>Boyut (px)</Label><Input id={'emoji-size-'+(item?.id||0)} name="size" type="number" min={12} max={64} defaultValue={item?.size||22} required/></div><div className="grid gap-2"><Label htmlFor={'emoji-visible-'+(item?.id||0)}>Yorum formunda</Label><NativeSelect id={'emoji-visible-'+(item?.id||0)} name="enabled" defaultValue={item?.enabled===false?'0':'1'}><NativeSelectOption value="1">Göster</NativeSelectOption><NativeSelectOption value="0">Gizle</NativeSelectOption></NativeSelect></div></div>
 <p className="text-xs text-muted-foreground">Boyut araç çubuğu için geçerlidir. Gizlenen emojiler eski yorumlarda görünür kalır.</p>
 </div>
 <DialogFooter className="mx-0 mb-0 shrink-0"><DialogClose render={<Button variant="outline" type="button" disabled={busy}/>}>Vazgeç</DialogClose><Button type="submit" disabled={busy}>{busy?'Kaydediliyor…':item?'Değişiklikleri kaydet':'Emoji ekle'}</Button></DialogFooter>
 </form>
 {item&&canDelete&&<details className="border-t px-4 py-3 text-xs text-muted-foreground"><summary className="cursor-pointer">Emojiyi kaldır</summary><form action="/api/manage" method="post" className="mt-3 grid gap-3"><input type="hidden" name="csrf" value={csrf}/><input type="hidden" name="action" value="delete-emoji"/><input type="hidden" name="id" value={item.id}/><input type="hidden" name="revision" value={revision}/><label className="flex items-start gap-2"><input type="checkbox" name="confirm" value="yes" required/>Silmeyi onaylıyorum. Eski yorumlarda kısayol düz metin olarak kalır.</label><Button type="submit" variant="destructive" size="sm">Emojiyi sil</Button></form></details>}
 </DialogContent></Dialog>;
}
