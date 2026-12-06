(() => {
 window.dataLayer = window.dataLayer || [];
 window.gtag = function () { window.dataLayer.push(arguments); };
 window.gtag('js', new Date());
 window.gtag('config', 'G-KRNP581HEL');
 if (document.currentScript?.dataset.deferTracking !== '1') return;
 let started = false;
 const start = () => {
  if (started) return;
  started = true;
  clearTimeout(deadline);
  window.removeEventListener('pagehide', start);
  const script = document.createElement('script');
  script.async = true;
  script.src = 'https://www.googletagmanager.com/gtag/js?id=G-KRNP581HEL';
  document.head.append(script);
 };
 const deadline = setTimeout(start, 3500);
 const afterLoad = () => {
  if ('requestIdleCallback' in window) window.requestIdleCallback(start, {timeout: 1000});
  else setTimeout(start, 0);
 };
 window.addEventListener('pagehide', start, {once:true});
 if (document.readyState === 'complete') afterLoad();
 else window.addEventListener('load', afterLoad, {once:true});
})();
