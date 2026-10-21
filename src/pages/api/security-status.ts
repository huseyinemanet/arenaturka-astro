import {securityReportCounts} from '../../lib/security-headers.mjs';
import type {APIRoute} from 'astro';
export const GET:APIRoute=({locals})=>{
 if(!locals.admin)return new Response(null,{status:401,headers:{'Cache-Control':'private, no-store'}});
 return Response.json({reporting:true,violations:securityReportCounts()},{headers:{'Cache-Control':'private, no-store'}});
};
