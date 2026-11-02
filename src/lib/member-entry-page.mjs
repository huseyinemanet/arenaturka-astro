import {memberFormToken,submitMemberEntry,registrationOpen,googleSignup,memberToken} from './member-credentials.mjs';
import {googleConfigured,googleLoginHref,safeReturn} from './member-auth.mjs';
import {memberMailConfigured} from './member-mail.mjs';
export async function loadMemberEntry(context,mode){
 const {request,url,cookies,locals}=context;
 context.response.headers.set('Cache-Control','private, no-store');
 context.response.headers.set('Referrer-Policy','strict-origin');
 if(locals.member&&['login','register'].includes(mode))return {redirect:mode==='login'?safeReturn(url.searchParams.get('sonraki')||'/'):'/hesabim'};
 const pending=mode==='register'?googleSignup(cookies.get('arena_google_signup')?.value):null;
 const titles={login:'Giriş yap',register:pending?'Üyeliğini tamamla':'Üye ol',forgot:'Parolamı unuttum',reset:'Yeni parola belirle',verify:'E-posta adresini doğrula'};
 let error=mode==='register'&&url.searchParams.has('google')&&!pending?'Google doğrulamanın süresi doldu. Google ile yeniden devam et.':'',next=safeReturn(url.searchParams.get('sonraki')||'/'),values={email:'',login:'',display_name:''};
 if(request.method==='POST'){
  let form;try{form=await request.formData();}catch{context.response.status=400;error='Form okunamadı. Yeniden dene.';}
  if(form){
   next=safeReturn(form.get('sonraki')||next);
   for(const key of Object.keys(values))values[key]=String(form.get(key)||'').slice(0,254);
   const action={login:'login',register:pending?'google-register':'register',forgot:'forgot',reset:'reset',verify:'verify'}[mode];
   const result=form.get('action')===action?await submitMemberEntry(context,form):{status:400,error:'Geçersiz işlem.'};
   if(result.status===303)return {redirect:result.to};
   context.response.status=result.status;error=result.error;if(result.status===503)context.response.headers.set('Retry-After','1');
  }
 }
 const errors={uye:'Bu Google hesabıyla giriş tamamlanamadı. Mevcut üyeysen e-posta ile parola belirlemeyi deneyebilir veya destek isteyebilirsin.',dogrulama:'Google ile giriş tamamlanamadı veya iptal edildi. Yeniden deneyebilirsin.',yapilandirma:'Google ile giriş şu anda kullanılamıyor.'};
 const notices={'kapandi':'Hesabın kapatıldı ve tüm oturumların sonlandırıldı.','eposta-degisti':'E-posta adresin değiştirildi ve tüm oturumların kapatıldı. Google bağlantın kaldırıldı. Yeni adresinle giriş yap; parolan yoksa “İlk parolamı belirle” bağlantısını kullan.','kullanici-adi':'Kullanıcı adın değiştirildi. Yeniden giriş yap.',eposta:'Adresin bu işleme uygunsa e-posta isteğini sıraya aldık. Gelen kutunu ve spam klasörünü kontrol et. Mevcut üyeysen parola belirlemek için “Parolamı unuttum” bağlantısını kullan.',dogrulandi:'E-posta adresin doğrulandı. Artık giriş yapabilirsin.',parola:'Parolan kaydedildi ve açık oturumların kapatıldı. Yeni parolanla giriş yapabilirsin.'};
 const raw=url.searchParams.get('token')||'',purpose=mode==='verify'?'register':'reset';
 return {mode,title:titles[mode],csrf:memberFormToken(cookies),pending,open:registrationOpen(),mailReady:memberMailConfigured(),googleReady:googleConfigured(),googleHref:googleLoginHref(),next,token:raw,tokenValid:['verify','reset'].includes(mode)?!!memberToken(raw,purpose):true,values,error:error||errors[url.searchParams.get('hata')]||'',notice:mode==='forgot'&&url.searchParams.get('durum')==='eposta'?'Adresin bu işleme uygunsa parola belirleme bağlantısı için e-posta isteğini sıraya aldık. Gelen kutunu ve spam klasörünü kontrol et. Bağlantı 30 dakika geçerlidir.':notices[url.searchParams.get('durum')]||''};
}
