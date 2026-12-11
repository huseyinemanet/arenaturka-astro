import {canDeleteContent,permissionDenied} from '../../../lib/roles.mjs';
import {retryDatabaseWrite} from '../../../lib/database-admission.mjs';
import type {APIRoute} from 'astro';
import {jobs} from '../../../lib/background-jobs.mjs';
import {safeEqual} from '../../../lib/core.mjs';
export const POST:APIRoute=async({locals,request,params,redirect})=>{
 const form=await request.formData();
 if(!locals.admin||!safeEqual(String(form.get('csrf')||''),locals.admin.csrf))return new Response('Oturum doğrulaması başarısız',{status:403});
 const id=Number(params.id),job=Number.isSafeInteger(id)&&id>0?jobs.get(id):null;
 if(job?.operation.startsWith('content-')&&!canDeleteContent(locals.admin))return permissionDenied();
 if(!job)return new Response('İşlem bulunamadı',{status:404});
 if(!await retryDatabaseWrite(()=>jobs.retry(id),{signal:request.signal}))return new Response('Yalnız başarısız işlemler yeniden denenebilir',{status:409});
 return redirect(job.operation.startsWith('content-')?'/admin/icerik-aktarimi':job.kind==='media'?'/admin/medya/'+job.resource_id:'/admin/bakim#son-islem',303);
};
