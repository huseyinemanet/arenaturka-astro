import type {APIRoute} from 'astro';
import {db} from '../../lib/db.mjs';
import {safeEqual} from '../../lib/core.mjs';
import {retryDatabaseWrite} from '../../lib/database-admission.mjs';
import {atomic,editAssignment,addVerifiedAlias} from '../../lib/games/repository.mjs';
export const POST:APIRoute=async({locals,request,redirect})=>{
 const form=await request.formData();
 if(!locals.admin||!safeEqual(String(form.get('csrf')||''),locals.admin.csrf))return new Response('Oturum doğrulaması başarısız',{status:403});
 const op=String(form.get('operation')||''),postId=Number(form.get('postId'));
 try{
 await retryDatabaseWrite(()=>atomic(db,()=>{
 if(op==='assignment')return editAssignment(db,{postId,contentVersion:Number(form.get('contentVersion')),controlVersion:Number(form.get('controlVersion')),mode:String(form.get('mode')),gameId:Number(form.get('gameId'))});
 const runtime=db.prepare('SELECT control_version FROM game_runtime WHERE id=1').get();
 if(runtime.control_version!==Number(form.get('controlVersion')))throw Object.assign(new Error('Ayarlar değişti. Sayfayı yenile.'),{status:409});
 if(op==='visibility')db.prepare("UPDATE settings SET value=? WHERE key='game_cards_visible'").run(form.get('visible')==='1'?'1':'0');
 else if(op==='ai'){const mode=String(form.get('aiMode'));if(!['off','pilot','monthly'].includes(mode))throw Object.assign(new Error('Gecersiz AI modu'),{status:400});db.prepare("UPDATE game_ai_runtime SET enabled=?,pilot_limit_micros=?,monthly_limit_micros=5000000,next_at=0,error='' WHERE id=1").run(mode==='off'?0:1,mode==='monthly'?0:1000000);}
 else if(op==='alias')addVerifiedAlias(db,Number(form.get('gameId')),String(form.get('alias')||''),String(locals.admin.username));
 else if(op==='retry'){db.prepare("UPDATE game_runtime SET auth_error='',next_api_at=0 WHERE id=1").run();db.prepare("UPDATE game_candidates SET next_at=0 WHERE status IN ('error','not_found','ambiguous','context_rejected')").run();}
 else throw Object.assign(new Error('Geçersiz işlem'),{status:400});
 db.prepare('UPDATE game_runtime SET control_version=control_version+1 WHERE id=1').run();
 }),{signal:request.signal});
 }catch(error){if(error.status)return new Response(error.message,{status:error.status});throw error;}
 return redirect(op==='assignment'?'/admin/oyunlar?sekme=eslesmeler&post='+postId:'/admin/oyunlar?sekme=eslesmeler&view=settings',303);
};
