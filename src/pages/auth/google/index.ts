import {beginGoogle,googleConfigured,googleLoginHref,cookieOptions} from '../../../lib/member-auth.mjs';
import {limitMemberAuth} from '../../../lib/member-credentials.mjs';
export const GET=({url,cookies,redirect,request})=>{
 if(googleLoginHref().startsWith('https://'))return redirect(googleLoginHref(),302);
 if(!googleConfigured())return redirect('/giris?hata=yapilandirma',303);
 if(!limitMemberAuth('oauth:'+(request.headers.get('x-real-ip')||'local'),20))return new Response('Çok fazla deneme. 15 dakika sonra tekrar dene.',{status:429});
 const flow=beginGoogle(url.searchParams.get('sonraki'));
 cookies.set('arena_oauth',flow.browser,{...cookieOptions,maxAge:600});
 return redirect(flow.url,302);
};
