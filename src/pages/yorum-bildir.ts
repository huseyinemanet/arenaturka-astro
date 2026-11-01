import type {APIContext} from 'astro';
import {one,run} from '../lib/db.mjs';
import {writeDatabase} from '../lib/db-write.mjs';
import {safeEqual} from '../lib/core.mjs';
export async function POST({request,url,locals}:APIContext){
 const reply=(message,status)=>new Response(message,{status,headers:{'Cache-Control':'private, no-store','Content-Type':'text/plain; charset=utf-8'}});
 const member=locals.member;
 if(!member)return reply('Şikayet göndermek için giriş yapın.',401);
 if(request.headers.get('origin')!==url.origin)return reply('İstek doğrulanamadı.',403);
 if(Number(request.headers.get('content-length')||0)>4096)return reply('Form çok uzun.',413);
 let form;try{form=await request.formData();}catch{return reply('Form okunamadı.',400);}
 if(!safeEqual(String(form.get('csrf')||''),member.csrf))return reply('İstek doğrulanamadı.',403);
 const id=Number(form.get('id')),reason=String(form.get('reason')||'').trim();
 if(!Number.isSafeInteger(id)||!id||reason.length<5||reason.length>500)return reply('5 ile 500 karakter arasında bir gerekçe yazın.',400);
 return writeDatabase(()=>{
  const now=Math.floor(Date.now()/1000);
  if(!one('SELECT 1 FROM member_sessions s JOIN members m ON m.id=s.member_id WHERE s.token_hash=? AND m.source_active=1 AND (s.expires_at=0 OR s.expires_at>?)',member.token_hash,now))return reply('Oturumun sona erdi.',401);
  const comment=one("SELECT c.id,p.slug FROM comment_entries c JOIN posts p ON p.id=c.post_id WHERE c.id=? AND c.status='approved' AND p.status='published'",id);
  if(!comment)return reply('Yorum bulunamadı.',404);
  if(one('SELECT id FROM comment_reports WHERE comment_id=? AND member_id=?',id,member.member_id))return reply('Bu yorum için bildirimin zaten alındı.',200);
  if(Number(one('SELECT COUNT(*) n FROM comment_reports WHERE member_id=? AND created_at>?',member.member_id,now-3600).n)>=5)return reply('Saatlik bildirim sınırına ulaştın.',429);
  run('INSERT INTO comment_reports(comment_id,member_id,reason,created_at) VALUES(?,?,?,?)',id,member.member_id,reason,now);
  run('INSERT INTO comment_moderation(comment_id,state,version) SELECT id,status,1 FROM comment_entries WHERE id=? ON CONFLICT(comment_id) DO UPDATE SET version=version+1',id);
  return new Response(null,{status:303,headers:{Location:'/'+encodeURIComponent(String(comment.slug))+'#yorum-'+id,'Cache-Control':'private, no-store'}});
 },{signal:request.signal});
}
