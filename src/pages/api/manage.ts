import {withAdminResult} from '../../lib/admin-result';
import {safeEqual} from '../../lib/core.mjs';
import {dispatchManagementAction} from '../../lib/management-actions';
import type {ManagementContext} from '../../lib/management-actions/types';

export const POST=async(context:ManagementContext)=>withAdminResult(context,async()=>{
 const form=await context.request.formData(),admin=context.locals.admin;
 if(!admin||!safeEqual(String(form.get('csrf')||''),admin.csrf))return new Response('Oturum doğrulaması başarısız',{status:403});
 const action=String(form.get('action')||''),now=Math.floor(Date.now()/1000);
 return dispatchManagementAction({request:context.request,locals:context.locals,redirect:context.redirect,cookies:context.cookies,form,admin,action,now});
});
