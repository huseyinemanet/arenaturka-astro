// Eligibility only. No cache, provider, public cache headers or storage here.
const privatePath=path=>/^\/(?:admin|api|auth|giris|kayit|hesabim|parolami-unuttum|parola-sifirla|eposta-dogrula|iletisim|is-birligi|yorum-gonder|yorum-bildir|tema-servis)(?:\/|$)/.test(path);
// Third-party analytics/CDN cookies never change server HTML. Only names are
// inspected, never values. Any other name, an empty header or a malformed pair
// still bypasses, so every arena_* cookie stays personal by default.
const inertCookie=name=>/^(?:_ga|_ga_[A-Z0-9]+|_gid|_gat(?:_[A-Za-z0-9_-]+)?|_gcl_(?:au|aw|dc)|cf_clearance|__cf_bm)$/.test(name);
const inertCookieHeader=value=>{const pairs=value.split(';').map(part=>part.trim()).filter(Boolean);return pairs.length>0&&pairs.every(pair=>pair.includes('=')&&inertCookie(pair.slice(0,pair.indexOf('='))));};
const candidatePath=path=>path==='/'||/^\/(?:haberler|hileler|incelemeler)(?:\/sayfa\/[1-9]\d*)?$/.test(path)||/^\/(?:kategori|platform)\/[^/]+(?:\/sayfa\/[1-9]\d*)?$/.test(path)||/^\/[^/.]+(?:\/yorumlar\/sayfa\/[1-9]\d*)?$/.test(path);
export function htmlRequestPolicy(request){
 const url=new URL(request.url);
 if(!['GET','HEAD'].includes(request.method))return {candidate:false,reason:'method'};
 // Do not let alternative encodings or partial requests alias reviewed cache keys.
 if(url.pathname.includes('%')||url.pathname.includes('//'))return {candidate:false,reason:'path-encoding'};
 if(request.headers.has('range'))return {candidate:false,reason:'range'};
 if(privatePath(url.pathname))return {candidate:false,reason:'private-path'};
 if(request.headers.has('authorization'))return {candidate:false,reason:'authorization'};
 // Unknown, empty, expired and invalid cookies also bypass. Only allowlisted inert analytics names are ignored.
 if(request.headers.has('cookie')&&!inertCookieHeader(request.headers.get('cookie')))return {candidate:false,reason:'cookie'};
 if(url.search||url.href.includes('?'))return {candidate:false,reason:'query'};
 if(!candidatePath(url.pathname))return {candidate:false,reason:'route'};
 return {candidate:true,reason:'candidate'};
}
export function htmlResponsePolicy(request,response,{setCookie=false,publicRouteVerified=false}={}){
 const initial=htmlRequestPolicy(request);
 if(!initial.candidate)return {eligible:false,reason:initial.reason};
 if(response.status!==200)return {eligible:false,reason:'status'};
 if(setCookie||response.headers.has('set-cookie'))return {eligible:false,reason:'set-cookie'};
 if(!response.headers.get('content-type')?.includes('text/html'))return {eligible:false,reason:'content-type'};
 if(/(?:private|no-store|no-cache)/i.test(response.headers.get('cache-control')||''))return {eligible:false,reason:'cache-control'};
 if(response.headers.has('vary'))return {eligible:false,reason:'vary'};
 if(!publicRouteVerified)return {eligible:false,reason:'unverified-route'};
 return {eligible:true,reason:'eligible'};
}
export function enforceHtmlPrivacy(request,response,{setCookie=false}={}){
 const url=new URL(request.url),policy=htmlRequestPolicy(request);
 const cookie=setCookie||response.headers.has('set-cookie');
 const relevant=response.headers.get('content-type')?.includes('text/html')||privatePath(url.pathname)||response.status>=300||cookie||url.searchParams.has('preview');
 if(relevant&&(!policy.candidate||response.status!==200||cookie))response.headers.set('Cache-Control','private, no-store');
 return response;
}
