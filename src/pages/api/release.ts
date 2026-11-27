import {safeEqual} from '../../lib/core.mjs';
import {DATA_DIR} from '../../lib/db.mjs';
import {createReleaseRequest,readReleaseStatus} from '../../lib/release-control.mjs';

const headers={'Cache-Control':'private, no-store'};
const memberAdmin=(locals:App.Locals)=>locals.member?.role==='admin'&&locals.admin?locals.member:null;
export const GET=async({locals}:{locals:App.Locals})=>{
 if(!memberAdmin(locals))return new Response('Yetkisiz',{status:403,headers});
 return Response.json({status:await readReleaseStatus(DATA_DIR)},{headers});
};
// Only a signed-in member administrator with an elevated session and a valid CSRF token may leave a
// request. The host runner revalidates everything and performs the release; this process never does.
export const POST=async({request,locals,redirect}:{request:Request;locals:App.Locals;redirect:(path:string,status?:number)=>Response})=>{
 const member=memberAdmin(locals),form=await request.formData();
 if(!member||!safeEqual(String(form.get('csrf')||''),String(member.csrf||'')))return new Response('Oturum doğrulaması başarısız',{status:403,headers});
 const wantsJson=request.headers.get('accept')?.includes('application/json');
 const result=form.get('confirm')==='yes'
  ?await createReleaseRequest(DATA_DIR,{commit:String(form.get('commit')||''),actor:'member:'+member.member_id,status:await readReleaseStatus(DATA_DIR)})
  :{ok:false,status:400,error:'Onay gerekli.'};
 if(wantsJson)return Response.json({ok:result.ok,message:result.ok?'Güncelleme isteği iletildi.':result.error},{status:result.status,headers});
 if(!result.ok)return new Response(result.error,{status:result.status,headers});
 return redirect('/admin/teknik#sunucu-surumu',303);
};
