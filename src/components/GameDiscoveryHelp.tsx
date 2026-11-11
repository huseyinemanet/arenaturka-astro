import {Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogClose} from './ui/dialog';
import {Button} from './ui/button';

export default function GameDiscoveryHelp() {
 return <Dialog>
  <DialogTrigger render={<Button variant="ghost" type="button" className="my-2 h-auto px-0 py-2 text-xs text-muted-foreground"/>}>Yeniden araştırma nasıl çalışır?</DialogTrigger>
  <DialogContent className="sm:max-w-lg">
   <DialogHeader className="gap-1">
    <DialogTitle>Yeniden araştırma nasıl çalışır?</DialogTitle>
    <DialogDescription>Oyun adayları, son araştırmanın sonucuna göre yeniden kontrol edilir.</DialogDescription>
   </DialogHeader>
   <dl className="grid gap-3 text-sm">
    <div className="flex justify-between gap-4"><dt>Tam sonuç bulunamadı</dt><dd className="text-muted-foreground">7, 30, sonra 90 gün</dd></div>
    <div className="flex justify-between gap-4"><dt>Kayıt çakışması</dt><dd className="text-muted-foreground">30 gün</dd></div>
    <div className="flex justify-between gap-4"><dt>Bağlam reddedildi</dt><dd className="text-muted-foreground">90 gün</dd></div>
   </dl>
   <p className="text-sm text-muted-foreground">Yeni içerik kanıtı veya yönetici isteği beklemeyi kaldırabilir. Saatler Türkiye saatidir.</p>
   <DialogFooter><DialogClose render={<Button variant="outline" type="button"/>}>Anladım</DialogClose></DialogFooter>
  </DialogContent>
 </Dialog>;
}
