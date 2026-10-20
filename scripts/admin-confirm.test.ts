import test from 'node:test';
import assert from 'node:assert/strict';
import {confirmDestructiveAction,ADMIN_CONFIRM_EVENT} from '../src/lib/admin-confirm';
import {destructiveConfirmation} from '../src/lib/admin-destructive';
const options={title:'Silinsin mi?',description:'Bu işlem geri alınamaz.',actionLabel:'Sil'};
test('A missing dialog host cannot authorize deletion',async()=>{
 const previous=globalThis.document;globalThis.document=new EventTarget() as Document;
 try{assert.equal(await confirmDestructiveAction(options),false);}finally{globalThis.document=previous;}
});
test('Cancel, duplicate requests and repeated opens never reuse an approval',async()=>{
 const previous=globalThis.document,document=new EventTarget();globalThis.document=document as Document;
 let detail:any;document.addEventListener(ADMIN_CONFIRM_EVENT,event=>{detail=(event as CustomEvent).detail;detail.claim();});
 try{
  const first=confirmDestructiveAction(options);assert.equal(await confirmDestructiveAction(options),false);
  detail.resolve(false);assert.equal(await first,false);
  const accepted=confirmDestructiveAction(options);detail.resolve(true);assert.equal(await accepted,true);
  const cancelled=confirmDestructiveAction(options);detail.resolve(false);assert.equal(await cancelled,false);
 }finally{globalThis.document=previous;}
});
test('Destructive policy uses submitted scope and keeps reversible actions immediate',()=>{
 const data=new FormData();data.set('action','delete-errors');data.set('scope','selected');assert.equal(destructiveConfirmation(data),null);
 data.append('ids','1');data.append('ids','2');assert.match(destructiveConfirmation(data)!.title,/2 hata/);
 data.set('scope','all');assert.match(destructiveConfirmation(data)!.description,/Filtrelerden bağımsız/);
 data.set('action','delete-member-group');assert.match(destructiveConfirmation(data,'Editörler')!.title,/Editörler/);
 data.set('action','delete-post');assert.equal(destructiveConfirmation(data)!.actionLabel,'Haberi sil');
 data.set('action','delete-member');assert.equal(destructiveConfirmation(data)!.actionLabel,'Üyeyi sil');
 data.set('action','purge-media');assert.equal(destructiveConfirmation(data)!.actionLabel,'Kalıcı olarak sil');
 for(const action of ['save-post','archive-post','restore-post','moderate-comment','logout']){data.set('action',action);assert.equal(destructiveConfirmation(data),null);}
 data.set('operation','cleanup');assert.match(destructiveConfirmation(data)!.description,/30 günden eski/);
});
