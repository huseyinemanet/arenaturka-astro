(()=>{
 let turnstileLoader;
 const loadTurnstile=()=>{
  if(window.turnstile)return Promise.resolve(window.turnstile);
  if(turnstileLoader)return turnstileLoader;
  turnstileLoader=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';script.async=true;script.defer=true;script.onload=()=>window.turnstile?resolve(window.turnstile):reject(new Error('Turnstile unavailable'));script.onerror=()=>reject(new Error('Turnstile unavailable'));document.head.append(script);});
  return turnstileLoader;
 };
 document.querySelectorAll('.public-comment-form').forEach(form=>{
  const button=form.querySelector('button[type="submit"]'),feedback=form.querySelector('.comment-feedback'),fallback=form.querySelector('[data-comment-fallback]');
  let readyAt=0,expiresAt=0,pending,turnstile,turnstileWidget;
  if(form.dataset?.turnstileSitekey){
   loadTurnstile().then(api=>{turnstile=api;turnstileWidget=api.render(form.querySelector('[data-turnstile]'),{sitekey:form.dataset.turnstileSitekey,action:'comment','error-callback':()=>{feedback.textContent='Güvenlik doğrulaması yüklenemedi. Sayfayı yenileyip tekrar dene.';}});}).catch(()=>{feedback.textContent='Güvenlik doğrulaması yüklenemedi. Sayfayı yenileyip tekrar dene.';});
  }
  const loadToken=()=>{
   if(pending)return pending;
   pending=(async()=>{
    const response=await fetch('/tema-servis/comment-token?post_id='+encodeURIComponent(form.elements.post_id.value),{cache:'no-store',credentials:'same-origin',headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000)});
    const data=await response.json();if(!response.ok||!data.token)throw new Error();
    form.elements.token.value=data.token;readyAt=Date.now()+2000;expiresAt=Date.now()+23*3600000;
    if(fallback)fallback.hidden=true;
   })().finally(()=>pending=null);
   return pending;
  };
  // Obtain protection privately when the form opens. Keep the server's minimum
  // token age check unchanged, including for very fast submissions.
  loadToken().catch(()=>{if(fallback)fallback.hidden=false;});button.disabled=false;
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(button.disabled)return;
   if(form.dataset?.turnstileSitekey&&(!turnstile||!turnstileWidget||!turnstile.getResponse(turnstileWidget))){feedback.textContent='Lütfen güvenlik doğrulamasını tamamla.';feedback.focus();return;}
   button.disabled=true;button.textContent='Gönderiliyor…';feedback.textContent='';
   try{
    if(pending)await pending;else if(Date.now()>=expiresAt)await loadToken();
    if(Date.now()<readyAt)await new Promise(resolve=>setTimeout(resolve,readyAt-Date.now()));
    const response=await fetch(form.action,{method:'POST',body:new FormData(form),headers:{Accept:'application/json'}}),data=await response.json();
    feedback.textContent=data.message;
    if(response.ok){form.querySelector('textarea').value='';form.querySelector('textarea').dispatchEvent(new Event('input',{bubbles:true}));feedback.dataset.success='true';if(data.accepted===true)document.dispatchEvent(new CustomEvent('arena:comment-success',{detail:{postId:Number(form.elements.post_id.value)}}));}
    else delete feedback.dataset.success;
   }catch{feedback.textContent='Yorum gönderilemedi. Bağlantını kontrol edip yeniden deneyebilirsin.';if(fallback)fallback.hidden=false;}
   finally{if(turnstile&&turnstileWidget)turnstile.reset(turnstileWidget);button.disabled=false;button.textContent='Yorumu gönder';feedback.focus();}
  });
 });
})();
