// Keep reports aggregate-only: never retain URLs, referrers, samples or tokens.
export const CSP_POLICY=[
 "default-src 'self'",
 "base-uri 'self'",
 "object-src 'none'",
 "frame-ancestors 'self'",
 "form-action 'self'",
 "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://www.google-analytics.com https://platform.twitter.com https://cdn.syndication.twimg.com https://static.cloudflareinsights.com https://challenges.cloudflare.com",
 "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://platform.twitter.com",
 "font-src 'self' data: https://fonts.gstatic.com",
 "img-src 'self' data: blob: https:",
 "media-src 'self' blob: https:",
 "connect-src 'self' https://ipwho.is https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://*.cloudflareinsights.com https://cloudflareinsights.com https://syndication.twitter.com https://cdn.syndication.twimg.com https://challenges.cloudflare.com",
 "frame-src https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com https://platform.twitter.com https://syndication.twitter.com https://challenges.cloudflare.com",
 "worker-src 'self' blob:",
 "report-uri /api/security-report"
].join('; ');
export function securityHeaders(response){
 response.headers.set('X-Content-Type-Options','nosniff');
 response.headers.set('Permissions-Policy','camera=(), microphone=(), geolocation=()');
 response.headers.set('Content-Security-Policy-Report-Only',CSP_POLICY);
 return response;
}
const totals=Object.create(null),windows=new Map();
const directives=new Set(['default-src','base-uri','object-src','frame-ancestors','form-action','script-src','script-src-elem','script-src-attr','style-src','style-src-elem','style-src-attr','font-src','img-src','media-src','connect-src','frame-src','worker-src']);
export async function acceptSecurityReport(request){
 const now=Date.now(),ip=request.headers.get('x-real-ip')||'local';
 for(const [key,value] of windows)if(now-value.start>60000)windows.delete(key);
 const entry=windows.get(ip)||{start:now,count:0};
 if(entry.count>=20||(!windows.has(ip)&&windows.size>=1000))return new Response(null,{status:429});
 entry.count++;windows.set(ip,entry);
 // Bound actual streamed bytes as well as Content-Length.
 const reader=request.body?.getReader();if(!reader)return new Response(null,{status:400});
 let bytes=0,text='';const decoder=new TextDecoder();
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>16384){await reader.cancel();return new Response(null,{status:413});}text+=decoder.decode(value,{stream:true});}
  text+=decoder.decode();const report=JSON.parse(text)?.['csp-report'];
  const directive=String(report?.['effective-directive']||'');
  if(directives.has(directive))totals[directive]=Math.min((totals[directive]||0)+1,1000000);
  return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
 }catch{return new Response(null,{status:400});}finally{reader.releaseLock();}
}
export const securityReportCounts=()=>({...totals});
