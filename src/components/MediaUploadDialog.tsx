import {Dialog,DialogTrigger,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogFooter,DialogClose} from './ui/dialog';
import {Button} from './ui/button';
import {Input} from './ui/input';
import {Label} from './ui/label';
import {IconPlusOutline12} from 'nucleo-ui-outline-12/components/IconPlusOutline12';

export default function MediaUploadDialog({csrf,limit}:{csrf:string;limit:number}){
 return <Dialog>
  <DialogTrigger render={<Button type="button"/>}><IconPlusOutline12 aria-hidden="true"/>Yeni görsel yükle</DialogTrigger>
  <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
   <DialogHeader className="shrink-0 p-4 pr-12"><DialogTitle>Yeni görsel yükle</DialogTitle><DialogDescription>Medya kütüphanesine bir görsel ekle.</DialogDescription></DialogHeader>
   <form action="/api/manage" method="post" encType="multipart/form-data" className="flex min-h-0 flex-col">
    <input type="hidden" name="csrf" value={csrf}/><input type="hidden" name="action" value="upload-media"/>
    <div className="grid min-h-0 gap-4 overflow-y-auto overscroll-contain px-4 pb-4">
     <div className="grid gap-2"><Label htmlFor="library-upload-file">Görsel dosyası <span aria-hidden="true">*</span></Label><Input id="library-upload-file" name="file" type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" required aria-describedby="library-upload-file-help"/><p id="library-upload-file-help" className="text-sm text-muted-foreground">PNG, JPG, WebP, GIF, AVIF · Dosya başına en fazla {limit} MB</p></div>
     <div className="grid gap-2"><Label htmlFor="library-upload-alt">Alternatif metin (isteğe bağlı)</Label><Input id="library-upload-alt" name="alt" maxLength={300} placeholder="Görseli kısaca tanımla" aria-describedby="library-upload-alt-help"/><p id="library-upload-alt-help" className="text-sm text-muted-foreground">Boş bırakırsan dosya adı kullanılır.</p></div>
    </div>
    <DialogFooter className="mx-0 mb-0 shrink-0"><DialogClose render={<Button variant="outline" type="button"/>}>Vazgeç</DialogClose><Button type="submit">Yükle</Button></DialogFooter>
   </form>
  </DialogContent>
 </Dialog>;
}
