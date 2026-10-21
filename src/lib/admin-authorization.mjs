export class AdminAuthorizationError extends Error{
 constructor(){super('Administrator verification expired');this.name='AdminAuthorizationError';this.code='ADMIN_REAUTH_REQUIRED';}
}
export const adminUnauthorized=()=>Response.json({ok:false,message:'Yönetici doğrulaman sona erdi. Bu sayfadaki verileri koruyarak başka bir sekmede /admin/dogrula adresini aç.',reauthenticate:'/admin/dogrula'},{status:401,headers:{'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'}});
