import type {APIRoute} from 'astro';
import {callbackPayment} from '../../../lib/iyzico-payments.mjs';
import {readPartnershipForm} from '../../../lib/partnership-form.mjs';
export const POST:APIRoute=async({request})=>{
 const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','Content-Type':'text/html; charset=utf-8','X-Robots-Tag':'noindex, nofollow'};
 const parsed=await readPartnershipForm(request,['token'],4096);
 if(parsed.error)return new Response('Bildirim okunamadı.',{status:parsed.status,headers});
 try{const result=await callbackPayment(parsed.form.get('token'));
 return new Response('<!doctype html><html lang="tr"><meta name="viewport" content="width=device-width"><title>Ödeme sonucu · ArenaTurka</title><main><h1>Ödeme sonucu</h1><p>'+(result.saved?'Ödemeniz doğrulandı. Size gönderilen özel teklif bağlantısından güncel durumu görebilirsiniz.':result.error?'Ödeme henüz doğrulanamadı. Özel teklif bağlantınızdan sonucu kontrol edin; tekrar ödeme yapmadan önce ekiple iletişime geçin.':'Ödeme kontrol ediliyor. Özel teklif bağlantınızdan güncel durumu takip edebilirsiniz.')+'</p></main></html>',{status:result.error?result.status:200,headers});
 }catch{return new Response('Ödeme kontrolü daha sonra tekrar denenecek.',{status:503,headers});}
};
