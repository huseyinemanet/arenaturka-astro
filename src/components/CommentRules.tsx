import React,{useEffect,useRef,useState} from 'react';
import {Dialog,DialogClose,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle} from './ui/dialog';
import {Button} from './ui/button';
import {commentRules} from '../lib/comment-rules.mjs';
export default function CommentRules(){
 const [open,setOpen]=useState(false),trigger=useRef<HTMLElement|null>(null);
 useEffect(()=>{trigger.current?.setAttribute("aria-expanded",String(open));},[open]);
 useEffect(()=>{
  const show=(event:MouseEvent)=>{if(!(event.target instanceof Element))return;const link=event.target.closest<HTMLElement>('[data-comment-rules]');if(!link||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();trigger.current=link;setOpen(true);};
  document.addEventListener('click',show);return()=>document.removeEventListener('click',show);
 },[]);
 return <Dialog open={open} onOpenChange={setOpen}>
  <DialogContent id="comment-rules-dialog" aria-modal="true" finalFocus={trigger} className="flex max-h-[min(80dvh,42rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
   <DialogHeader className="shrink-0 p-4 pr-12">
    <DialogTitle>Yorum Kuralları</DialogTitle>
    <DialogDescription>Faydalı ve saygılı bir tartışma için aşağıdaki kuralları gözetin.</DialogDescription>
   </DialogHeader>
   <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 pb-4 text-sm leading-6" data-comment-rules-body tabIndex={0} aria-label="Kurallar">
    {commentRules.map(rule=><section className="space-y-1" key={rule.title}><h3 className="text-sm font-semibold">{rule.title}</h3><p className="text-muted-foreground">{rule.text}</p></section>)}
    <p className="text-muted-foreground">Ayrıntılar için <a className="text-primary underline underline-offset-4 hover:no-underline" href="/gizlilik">Gizlilik Politikası</a> ve <a className="text-primary underline underline-offset-4 hover:no-underline" href="/kullanim-kosullari">Kullanım Koşulları</a> sayfalarını inceleyebilirsiniz.</p>
   </div>
   <DialogFooter className="sticky bottom-0 mx-0 mb-0 shrink-0">
    <DialogClose render={<Button type="button"/>}>Kapat</DialogClose>
   </DialogFooter>
  </DialogContent>
 </Dialog>;
}
