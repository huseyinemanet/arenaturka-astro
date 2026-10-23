import nodemailer from 'nodemailer';
import {Socket} from 'node:net';
import {SITE} from './core.mjs';
export const mailTransportConfigured=()=>['SMTP_HOST','SMTP_USER','SMTP_PASSWORD','SMTP_FROM'].every(key=>!!process.env[key])&&/^[a-f0-9]{64}$/.test(process.env.MEMBER_MAIL_QUEUE_KEY||'');
export const memberMailConfigured=()=>!!process.env.MEMBER_MAIL_QUEUE_KEY&&(/^[a-f0-9]{64}$/.test(process.env.MEMBER_MAIL_QUEUE_KEY))&&(process.env.MEMBER_MAIL_AVAILABLE==='1'||mailTransportConfigured());
export async function sendMemberEmail(email,purpose,raw,{signal,messageId,expiresAt}={}){
 const account=purpose.startsWith('account-'),register=purpose==='register',url=new URL(account?'/hesabim/onay':register?'/eposta-dogrula':'/parola-sifirla',SITE);url.searchParams.set('token',raw);
 const subject=account?'ArenaTurka: hesap işlemini onayla':register?'ArenaTurka: e-posta adresini doğrula':'ArenaTurka: parolanı belirle';
 const intro=account?(purpose==='account-new'?'Yeni e-posta adresini doğrulamak için bağlantıyı aynı tarayıcıda aç.':'Hesabım ekranında başlattığın işlemi incelemek ve onaylamak için bağlantıyı aynı tarayıcıda aç. Bu bağlantıyı paylaşma. İsteği sen yapmadıysan bağlantıyı açma ve hesabının güvenliğini kontrol et.')+' Bağlantı 30 dakika geçerlidir.':register?'Üyeliğini tamamlamak için e-posta adresini doğrula. Bağlantı 24 saat geçerlidir.':'Parolanı belirlemek veya sıfırlamak için bağlantıyı aç. Bağlantı 30 dakika geçerlidir.';
 return sendSystemEmail({to:email,subject,text:intro+'\n\n'+url.href+'\n\nBu isteği sen yapmadıysan e-postayı yok sayabilirsin.'},{signal,messageId,expiresAt});
}
// Only the independent mail worker receives transport credentials. No HTML,
// attachments, arbitrary sender, or file/URL loading is accepted here.
export async function sendSystemEmail({to,replyTo,subject,text},{signal,messageId,expiresAt}={}){
 if(!mailTransportConfigured())throw new Error('Mail delivery is not configured');
 const port=Number(process.env.SMTP_PORT||587);
 const socket=new Socket();socket.on('error',()=>{});
 const transport=nodemailer.createTransport({socket,host:process.env.SMTP_HOST,port,secure:port===465,requireTLS:true,auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASSWORD},connectionTimeout:15000,socketTimeout:20000,disableFileAccess:true,disableUrlAccess:true});
 const abort=()=>socket.destroy(new Error('Mail delivery interrupted'));signal?.addEventListener('abort',abort,{once:true});
 const timeout=setTimeout(abort,Math.max(1,Math.min(70000,expiresAt?expiresAt*1000-Date.now():70000)));timeout.unref();
 try{
  if(signal?.aborted)throw new Error('Mail worker stopping');
  const result=await transport.sendMail({messageId,from:process.env.SMTP_FROM,to,replyTo,subject,text});
  if(!result.accepted?.length||result.rejected?.length)throw new Error('SMTP did not accept recipient');
 }finally{clearTimeout(timeout);signal?.removeEventListener('abort',abort);socket.destroy();transport.close();}
}
