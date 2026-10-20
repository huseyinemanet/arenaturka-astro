import nodemailer from 'nodemailer';
import {SITE} from './core.mjs';
export const memberMailConfigured=()=>['SMTP_HOST','SMTP_USER','SMTP_PASSWORD','SMTP_FROM'].every(key=>!!process.env[key])&&/^[a-f0-9]{64}$/.test(process.env.MEMBER_MAIL_QUEUE_KEY||'');
export async function sendMemberEmail(email,purpose,raw){
 if(!memberMailConfigured())throw new Error('Member email delivery is not configured');
 const port=Number(process.env.SMTP_PORT||587);
 const transport=nodemailer.createTransport({host:process.env.SMTP_HOST,port,secure:port===465,requireTLS:true,auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASSWORD},connectionTimeout:15000,socketTimeout:20000,disableFileAccess:true,disableUrlAccess:true});
 const account=purpose.startsWith('account-'),register=purpose==='register',url=new URL(account?'/hesabim/onay':register?'/eposta-dogrula':'/parola-sifirla',SITE);url.searchParams.set('token',raw);
 const subject=account?'ArenaTurka: hesap işlemini onayla':register?'ArenaTurka: e-posta adresini doğrula':'ArenaTurka: parolanı belirle';
 const intro=account?(purpose==='account-new'?'Yeni e-posta adresini doğrulamak için bağlantıyı aynı tarayıcıda aç.':'Hesabım ekranında başlattığın işlemi incelemek ve onaylamak için bağlantıyı aynı tarayıcıda aç. Bu bağlantıyı paylaşma. İsteği sen yapmadıysan bağlantıyı açma ve hesabının güvenliğini kontrol et.')+' Bağlantı 30 dakika geçerlidir.':register?'Üyeliğini tamamlamak için e-posta adresini doğrula. Bağlantı 24 saat geçerlidir.':'Parolanı belirlemek veya sıfırlamak için bağlantıyı aç. Bağlantı 30 dakika geçerlidir.';
 try{
  await transport.sendMail({from:process.env.SMTP_FROM,to:email,subject,text:intro+'\n\n'+url.href+'\n\nBu isteği sen yapmadıysan e-postayı yok sayabilirsin.'});
 }finally{transport.close();}
}
