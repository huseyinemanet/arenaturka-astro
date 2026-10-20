import {safeEqual} from '../../lib/core.mjs';
import {maintenance} from '../../lib/maintenance-service.mjs';
export const POST=async({request,locals,redirect})=>{
 const form=await request.formData();
 if(!locals.admin||!safeEqual(String(form.get('csrf')||''),locals.admin.csrf))return new Response('Oturum doğrulaması başarısız',{status:403});
 const result=await maintenance.execute(String(form.get('operation')||''),{confirmed:form.get('confirm')==='yes'});
 if(request.headers.get('accept')?.includes('application/json'))return Response.json({ok:!result.error&&result.ok!==false,message:result.error||result.message||'Bakım işlemi tamamlandı.',job:result.job,location:!result.error?'/admin/bakim#son-islem':undefined},{status:result.error?(result.status||400):202});
 if(result.error)return new Response(result.error,{status:result.status});
 return redirect('/admin/bakim#son-islem',303);
};
