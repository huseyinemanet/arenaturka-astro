import {classifyComment,recordClassification} from '../lib/comment-moderation.mjs';
import {retryDatabaseWrite} from '../lib/database-admission.mjs';
import {siteSetting,commentAvailability} from '../lib/site-settings.mjs';
import {db,one,run} from '../lib/db.mjs';
import {validCommentToken,signComment} from '../lib/guest-comments.mjs';
import {cloudflareTurnstileConfigured,verifyTurnstile} from '../lib/cloudflare-services.mjs';
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));
import type {APIContext} from 'astro';
type CommentContext=Pick<APIContext,'request'|'url'> & {locals?:App.Locals};
export const POST=async({request,url,locals={}}:CommentContext)=>{
 const json=request.headers.get('accept')?.includes('application/json');
 const reply=(message,status=400,slug='',accepted=false)=>json?Response.json({message,accepted},{status}):new Response('<!doctype html><html lang="tr"><meta charset="utf-8"><title>Yorum gönderimi · ArenaTurka</title><body><main><h1>Yorum gönderimi</h1><p>'+escape(message)+'</p><a href="'+(slug?'/'+encodeURIComponent(slug):'/')+'">Siteye dön</a></main></body></html>',{status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
 if(request.headers.get('origin')!==url.origin)return reply('İstek doğrulanamadı. Sayfayı yenileyip yeniden deneyin.',403);
 if(Number(request.headers.get('content-length')||0)>16384)return reply('Yorum çok uzun.',413);
 let form;try{form=await request.formData();}catch{return reply('Form okunamadı.');}
 const id=Number(form.get('post_id')),post=one<{slug:string,created_at:number}>("SELECT slug,created_at FROM posts WHERE id=? AND status='published'",id);
 if(!post)return reply('Haber bulunamadı.',404);
 const now=Math.floor(Date.now()/1000);
 if(!validCommentToken(form.get('token'),id,now))return reply('Formun süresi dolmuş. Sayfayı yenileyip yeniden deneyin.',403,post.slug);
 if(String(form.get('website')||''))return reply('Yorumun alındı. İncelendikten sonra yayımlanacak.',202,post.slug);
 if(cloudflareTurnstileConfigured()&&!await verifyTurnstile(form.get('cf-turnstile-response'),{remoteIp:request.headers.get('cf-connecting-ip')||'',signal:request.signal}))return reply('Güvenlik doğrulaması tamamlanamadı. Lütfen doğrulamayı yenileyip tekrar dene.',403,post.slug);
 const member=locals.member;
 const availability=commentAvailability(post,member,now);if(!availability.open)return reply(availability.reason,403,post.slug);
 const name=member?member.display_name:String(form.get('name')||'').trim(),email=(member?member.email:String(form.get('email')||'').trim()).toLowerCase(),text=String(form.get('comment')||'').trim();
 if(email.length>254||! /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(email)||email.startsWith('.')||email.split('@')[0].endsWith('.')||email.split('@')[0].includes('..'))return reply('Geçerli bir e-posta adresi yazın. Adresiniz yayımlanmaz.',400,post.slug);
 if(now-Number(String(form.get('token')).split('.')[0])<2)return reply('Göndermeden önce birkaç saniye bekleyip yeniden deneyin.',429,post.slug);
 if((text.match(/https?:\/\/|www\./gi)||[]).length>Number(siteSetting('comment_link_limit')))return reply('Bir yorumda en fazla '+siteSetting('comment_link_limit')+' bağlantı paylaşabilirsiniz.',400,post.slug);
 if(name.length<2||name.length>60||text.length<5||text.length>Number(siteSetting('comment_max_length')))return reply('Adın 2–60, yorumun 5–'+siteSetting('comment_max_length')+' karakter arasında olmalı.',400,post.slug);
 const fingerprints=[signComment('ip:'+ (request.headers.get('x-real-ip')||'unknown')),signComment('email:'+email)],hash=signComment(id+':'+name+':'+text);
 const content=text.split(/\n\s*\n/).map(p=>'<p>'+escape(p).replace(/\r?\n/g,'<br>')+'</p>').join('');
 const result=await retryDatabaseWrite(()=>{
 db.exec('BEGIN IMMEDIATE');
 try{
  if(member&&!one('SELECT 1 FROM member_sessions s JOIN members m ON m.id=s.member_id JOIN member_identity_versions v ON v.member_id=m.id WHERE s.token_hash=? AND m.source_active=1 AND (s.expires_at=0 OR s.expires_at>?) AND v.version=?',member.token_hash,Math.floor(Date.now()/1000),member.identity_version)){db.exec('ROLLBACK');return reply('Oturumun değişti. Sayfayı yenileyip yeniden giriş yap.',401,post.slug);}
  if(one('SELECT id FROM guest_comments WHERE request_hash=?',hash)){db.exec('ROLLBACK');return reply('Bu yorum zaten alındı. İncelendikten sonra yayımlanacak.',202,post.slug);}
  for(const fingerprint of fingerprints){const rate=one<{fingerprint:string,window_start:number,last_at:number,count:number}>('SELECT * FROM comment_limits WHERE fingerprint=?',fingerprint);
  if(rate&&(now-rate.last_at<Number(siteSetting('comment_interval'))||now-rate.window_start<3600&&rate.count>=Number(siteSetting('comment_hourly_limit')))){db.exec('ROLLBACK');return reply('Kısa sürede çok sayıda yorum gönderdin. Biraz bekleyip yeniden deneyebilirsin.',429,post.slug);}}
  const classification=classifyComment({text,content,memberId:member?.member_id,email,now});
  const inserted=run('INSERT INTO guest_comments(post_id,author_name,author_email,content,created_at,request_hash,member_id) VALUES(?,?,?,?,?,?,?)',id,name,email,content,now,hash,member?.member_id??null);
  recordClassification(-Number(inserted.lastInsertRowid),classification,now);
  for(const fingerprint of fingerprints)run('INSERT INTO comment_limits VALUES(?,?,?,1) ON CONFLICT(fingerprint) DO UPDATE SET window_start=CASE WHEN window_start<? THEN ? ELSE window_start END,count=CASE WHEN window_start<? THEN 1 ELSE count+1 END,last_at=?',fingerprint,now,now,now-3600,now,now-3600,now);
  run('DELETE FROM comment_limits WHERE last_at<?',now-86400);db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}
 },{signal:request.signal});if(result)return result;
 return reply('Yorumun alındı. Moderasyon kurallarına göre yayımlanır veya incelemeye alınır.',202,post.slug,true);
};
