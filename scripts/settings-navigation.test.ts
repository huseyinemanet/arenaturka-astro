import test from 'node:test';
import assert from 'node:assert/strict';
import {initSettingsForm} from '../src/lib/settings-form';

test('Settings guard protects pending and failed saves, and re-arms after Back or another edit',()=>{
 const previous={window:globalThis.window,document:globalThis.document,location:globalThis.location};
 const win=new EventTarget(),field={value:'saved',dataset:{saved:'saved'}},feedback={textContent:''};
 const form=Object.assign(new EventTarget(),{querySelectorAll:()=>[field],querySelector:()=>feedback});
 const doc=Object.assign(new EventTarget(),{querySelector:(selector:string)=>selector==='#site-settings-form'?form:null});
 Object.assign(globalThis,{window:win,document:doc,location:{hash:'',pathname:'/admin/ayarlar/genel'}});
 const guarded=()=>{const event=new Event('beforeunload',{cancelable:true});win.dispatchEvent(event);return event.defaultPrevented;};
 const result=(detail:object)=>form.dispatchEvent(new CustomEvent('admin:result',{detail}));
 try{
  initSettingsForm();assert.equal(guarded(),false);
  field.value='edited';form.dispatchEvent(new Event('input'));assert.equal(guarded(),true);
  form.dispatchEvent(new Event('submit',{cancelable:true}));assert.equal(guarded(),true,'pending save must retain protection');
  result({ok:false});assert.equal(guarded(),true);
  result({ok:true});assert.equal(guarded(),true,'unconfirmed navigation must not bypass protection');
  result({ok:true,location:'/admin/ayarlar/genel'});assert.equal(guarded(),false);
  win.dispatchEvent(new Event('pageshow'));assert.equal(guarded(),true,'Back must re-arm protection');
  result({ok:true,location:'/admin/ayarlar/genel'});field.value='another edit';form.dispatchEvent(new Event('change'));assert.equal(guarded(),true);
 }finally{Object.assign(globalThis,previous);}
});
