import {notifyAdmin, rememberAdminNotice} from './admin-toast';

export type AdminResult = {ok:boolean; message:string; conflict?:boolean; location?:string; errors?:Record<string,string>; saved?:boolean; item?:unknown};
export async function readAdminResult(response:Response):Promise<AdminResult> {
 if (response.redirected && ['/admin/giris','/admin/dogrula'].includes(new URL(response.url).pathname)) throw new Error('Oturumun sona erdi. Bu sayfadaki verileri koruyarak başka bir sekmede tekrar giriş yap.');
 if (!response.headers.get('content-type')?.includes('application/json')) {
  const text = await response.text();
  throw new Error(text && text.length < 500 && !/<(?:html|!doctype)/i.test(text) ? text : 'Sunucudan geçerli bir işlem sonucu alınamadı.');
 }
 const result = await response.json().catch(() => {throw new Error('İşlem sonucu doğrulanamadı. Sayfayı kontrol ederek tekrar dene.');});
 if (!result || typeof result !== 'object' || Array.isArray(result) || typeof result.ok !== 'boolean' || typeof result.message !== 'string') throw new Error('İşlem sonucu doğrulanamadı. Sayfayı kontrol ederek tekrar dene.');
 return {...result, ok:response.ok && result.ok};
}

export function adminFailure(cause:unknown) {
 if (cause instanceof Error && cause.name === 'TimeoutError') return 'İşlem zaman aşımına uğradı. Tekrar denemeden önce işlemin gerçekleşip gerçekleşmediğini kontrol et.';
 return cause instanceof Error && cause.name !== 'TypeError' ? cause.message : 'Sunucuya ulaşılamadı. Verilerin bu sayfada duruyor; bağlantını kontrol et.';
}

export function navigateAdminResult(result:AdminResult) {
 if (!result.location) {notifyAdmin(result.message, result.ok ? 'success' : 'error'); return;}
 const target = new URL(result.location, location.origin);
 if (target.origin !== location.origin || !/^\/admin(?:\/|$)/.test(target.pathname)) throw new Error('İşlem sonrası yönlendirme doğrulanamadı.');
 // Legacy result query parameters are for the HTML fallback only.
 ['kaydedildi','yuklendi','silindi','hata'].forEach(key => target.searchParams.delete(key));
 rememberAdminNotice({message:result.message, tone:result.ok ? 'success' : 'error'}, target.href);
 if (target.pathname === location.pathname && target.search === location.search) {
  // A hash-only navigation would skip hydration and leave its flash unread.
  history.replaceState(history.state,'',target.href); window.location.reload();
 } else window.location.assign(target.href);
}

function showFieldErrors(form:HTMLFormElement, errors:Record<string,string> = {}) {
 form.querySelectorAll('[data-admin-field-error],.settings-field-error').forEach(el => el.remove());
 form.querySelectorAll('[aria-describedby]').forEach(el => {
  const ids = el.getAttribute('aria-describedby')!.split(/\s+/).filter(id => !id.startsWith('admin-error-'));
  if (ids.length) el.setAttribute('aria-describedby',ids.join(' ')); else el.removeAttribute('aria-describedby');
 });
 form.querySelectorAll('[aria-invalid="true"]').forEach(el => el.removeAttribute('aria-invalid'));
 for (const [key, message] of Object.entries(errors)) {
  const field = (form.elements.namedItem(key) || document.getElementById('setting-' + key)) as HTMLElement | null;
  if (!field || !form.contains(field) || !('focus' in field)) continue;
  field.setAttribute('aria-invalid','true');
  const hint = document.createElement('p'); hint.dataset.adminFieldError = ''; hint.className = 'settings-field-error'; hint.textContent = message;
  hint.id = 'admin-error-' + key; field.setAttribute('aria-describedby', [field.getAttribute('aria-describedby'),hint.id].filter(Boolean).join(' ')); field.after(hint);
 }
 form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
}

export function initAdminActions() {
 document.addEventListener('submit', async event => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || event.defaultPrevented || form.method.toLowerCase() !== 'post' || form.method === 'dialog' || form.matches('#post-form,#media-picker-upload')) return;
  // An input named "action" shadows HTMLFormElement.action in native forms.
  const target = new URL(form.getAttribute('action') || location.href,location.href);
  if (target.origin !== location.origin || !(/^\/api\/(manage|maintenance|login)$/.test(target.pathname) || /^\/admin\/ayarlar(?:\/|$)/.test(target.pathname))) return;
  event.preventDefault();
  if (form.dataset.adminPending) return;
  const data = new FormData(form, (event as SubmitEvent).submitter as HTMLButtonElement | null);
  const buttons = [...form.elements].filter((element):element is HTMLButtonElement => element instanceof HTMLButtonElement && element.type === 'submit').map(button => ({button,disabled:button.disabled}));
  form.dataset.adminPending = 'true'; form.setAttribute('aria-busy','true'); buttons.forEach(({button}) => button.disabled = true);
  let navigating = false;
  try {
   const response = await fetch(target, {method:'POST',body:data,headers:{Accept:'application/json'},signal:AbortSignal.timeout(target.pathname === '/api/maintenance' ? 120000 : (data.get('action') === 'upload-media' || (data.get('avatar_file') instanceof File && (data.get('avatar_file') as File).size > 0)) ? 75000 : 30000)});
   const result = await readAdminResult(response);
   if (!result.ok) {showFieldErrors(form,result.errors); notifyAdmin(result.message,'error');}
   form.dispatchEvent(new CustomEvent('admin:result',{detail:result}));
   if (result.ok) {navigateAdminResult(result); navigating = !!result.location;}
  } catch (cause) {
   notifyAdmin(adminFailure(cause),'error');
   form.dispatchEvent(new CustomEvent('admin:result',{detail:{ok:false}}));
  } finally {
   if (!navigating) {delete form.dataset.adminPending; form.removeAttribute('aria-busy'); buttons.forEach(({button,disabled}) => button.disabled = disabled);}
  }
 });
 document.querySelectorAll<HTMLAnchorElement>('a[href="/api/export"]').forEach(link => link.addEventListener('click', async event => {
  event.preventDefault(); if (link.dataset.adminPending) return;
  link.dataset.adminPending = 'true'; link.setAttribute('aria-busy','true');
  try {
   const response = await fetch(link.href,{signal:AbortSignal.timeout(30000)});
   if (!response.ok || response.redirected || !response.headers.get('content-disposition')?.includes('attachment')) throw new Error('Dışa aktarma tamamlanamadı. Oturumunu ve bağlantını kontrol et.');
   const blob = await response.blob(), url = URL.createObjectURL(blob), download = document.createElement('a');
   download.href = url; download.download = 'arenaturka-cms-export.json'; download.click(); setTimeout(() => URL.revokeObjectURL(url),10000);
   notifyAdmin('Dışa aktarma hazırlandı. Dosya indirmesi başlatıldı.');
  } catch (cause) {notifyAdmin(adminFailure(cause),'error');}
  finally {delete link.dataset.adminPending; link.removeAttribute('aria-busy');}
 }));
 // Native no-JS notices become one-shot toasts once the island is ready.
 document.querySelectorAll<HTMLElement>('[data-admin-result]').forEach(el => {
  if (performance.getEntriesByType('navigation').some(entry => (entry as PerformanceNavigationTiming).type === 'back_forward')) {el.hidden = true; return;}
  notifyAdmin(el.textContent?.trim() || '',el.dataset.tone === 'error' ? 'error' : 'success'); el.hidden = true;
 });
 const url = new URL(location.href);
 ['kaydedildi','yuklendi','silindi','hata'].forEach(key => url.searchParams.delete(key));
 history.replaceState(history.state,'',url);
}
