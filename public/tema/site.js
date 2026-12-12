const loadingFeedback=(anchor,kind,loading)=>document.dispatchEvent(new CustomEvent('arena:loading',{detail:{anchor,kind,loading}}));
// Native public forms resolve to readable, permanent paths, with a server fallback.
const cleanSegment=value=>encodeURIComponent(value.trim().normalize('NFC').replace(/\s+/g,'-'));
document.addEventListener('submit',event=>{const form=event.target;if(!form.matches('[data-clean-search],[data-clean-tags],[data-clean-archive]'))return;event.preventDefault();const data=new FormData(form);let path;
if(form.matches('[data-clean-tags]'))path='/konu-etiketleri'+(String(data.get('etiket')||'').trim()?'/arama/'+cleanSegment(String(data.get('etiket')).replace(/^#+/,'')):'');
else{const q=String(data.get('q')||'').trim(),category=form.querySelector('select')?.selectedOptions[0]?.dataset.path||'';path=category+(q?'/arama/'+cleanSegment(q):'')||'/haberler';}
window.location.assign(path);});
// One portal avoids clipping inside the scrollable social strip on phones.
(()=>{const tip=document.createElement('div');tip.className='site-tooltip';tip.id='site-social-tooltip';tip.role='tooltip';tip.hidden=true;document.body.append(tip);let active,hideTimer,suppressed;
const position=()=>{if(!active)return;const r=active.getBoundingClientRect(),t=tip.getBoundingClientRect(),left=Math.max(20,Math.min(innerWidth-t.width-20,r.left+r.width/2-t.width/2));tip.style.left=left+'px';tip.style.top=(r.bottom+10)+'px';tip.style.setProperty('--arrow-x',(r.left+r.width/2-left)+'px');};
const hide=()=>{clearTimeout(hideTimer);tip.hidden=true;tip.removeAttribute('data-open');if(active)active.removeAttribute('aria-describedby');active=null;};
const show=el=>{clearTimeout(hideTimer);if(suppressed===el)return;if(active&&active!==el)active.removeAttribute('aria-describedby');active=el;tip.replaceChildren();const text=document.createElement('span');text.textContent=el.dataset.socialLabel;tip.append(text);const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path');svg.setAttribute('viewBox','0 0 28 8');svg.setAttribute('aria-hidden','true');p.setAttribute('d','M12.833 1.333C13.127.996 13.553.803 14 .803s.873.193 1.167.53l2.845 3.252A10 10 0 0 0 25.538 8H28 0h2.462a10 10 0 0 0 7.526-3.415Z');svg.append(p);tip.append(svg);tip.hidden=false;position();el.setAttribute('aria-describedby',tip.id);requestAnimationFrame(()=>tip.setAttribute('data-open',''));};
const later=()=>{hideTimer=setTimeout(hide,120);};document.querySelectorAll('[data-social-label]').forEach(el=>{el.addEventListener('pointerenter',()=>show(el));el.addEventListener('pointerleave',()=>{suppressed=null;later();});el.addEventListener('focus',()=>show(el));el.addEventListener('blur',()=>{suppressed=null;later();});});tip.addEventListener('pointerenter',()=>clearTimeout(hideTimer));tip.addEventListener('pointerleave',later);document.addEventListener('keydown',event=>{if(event.key==='Escape'){suppressed=active;hide();}});window.addEventListener('resize',position);window.addEventListener('scroll',position,{passive:true,capture:true});})();
// Keep the selected navigation item visible in the horizontal phone menu.
(()=>{const align=()=>{document.querySelectorAll('.site-nav-item:is([aria-current="page"],[aria-current="true"])').forEach(link=>{if(!link.getBoundingClientRect().width)return;for(let parent=link.parentElement;parent&&parent!==document.body;parent=parent.parentElement){if(/auto|scroll/.test(getComputedStyle(parent).overflowX)&&parent.scrollWidth>parent.clientWidth){const item=link.getBoundingClientRect(),box=parent.getBoundingClientRect();if(item.left<box.left||item.right>box.right)parent.scrollTo({left:parent.scrollLeft+item.left-box.left-12,behavior:'instant'});break;}}});};requestAnimationFrame(align);let timer;window.addEventListener('resize',()=>{clearTimeout(timer);timer=setTimeout(align,180);});})();

// Text Loop: simultaneous upward exit/entry, matching Motion Primitives' 20px / 300ms timing.
// The requested blur is layered onto the Basic example's default movement.
(() => {
 const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
 document.querySelectorAll('.latest-news').forEach(strip=>{
  const links=[...strip.querySelectorAll('.latest-news-link')];
  if(links.length<2)return;
  let index=0,timer=0,inView=false,hovered=false,focused=false,ended=false,animations=[];
  const settle=()=>{
   animations.forEach(animation=>animation.cancel());animations=[];
   links.forEach((link,i)=>{link.hidden=i!==index;link.inert=false;link.classList.remove('is-loop-exiting');});
  };
  const clear=()=>{clearTimeout(timer);timer=0;settle();};
  const canRotate=()=>!ended&&inView&&!document.hidden&&!hovered&&!focused&&!reduced.matches;
  const schedule=()=>{clear();if(canRotate())timer=setTimeout(rotate,5000);};
  const rotate=()=>{
   if(!canRotate())return;
   settle();
   const previous=links[index];index=(index+1)%links.length;const next=links[index];
   previous.classList.add('is-loop-exiting');previous.inert=true;next.hidden=false;
   const options={duration:300,easing:'cubic-bezier(0,0,0.58,1)',fill:'both'};
   animations=[
    previous.animate([{transform:'translateY(0px)',opacity:1,filter:'blur(0px)'},{transform:'translateY(-20px)',opacity:0,filter:'blur(4px)'}],options),
    next.animate([{transform:'translateY(20px)',opacity:0,filter:'blur(4px)'},{transform:'translateY(0px)',opacity:1,filter:'blur(0px)'}],options)
   ];
   animations[1].onfinish=settle;
   timer=setTimeout(rotate,5000);
  };
  const observer=new IntersectionObserver(entries=>{inView=entries[0].isIntersecting;schedule();});observer.observe(strip);
  strip.addEventListener('mouseenter',()=>{hovered=true;schedule();});
  strip.addEventListener('mouseleave',()=>{hovered=false;schedule();});
  strip.addEventListener('focusin',()=>{focused=true;schedule();});
  strip.addEventListener('focusout',event=>{focused=strip.contains(event.relatedTarget);schedule();});
  document.addEventListener('visibilitychange',schedule);reduced.addEventListener('change',schedule);
  window.addEventListener('pagehide',()=>{ended=true;clear();observer.disconnect();});
  window.addEventListener('pageshow',()=>{if(ended){ended=false;observer.observe(strip);schedule();}});
 });
})();

// Animate the footer's back-to-top control, respecting motion preferences.
document.addEventListener('click',event=>{
 const link=event.target.closest('a[href="#top"]');
 if(!link||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
 event.preventDefault();
 window.scrollTo({top:0,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
});

// Header autocomplete uses the same ranked search as the full results page.
document.querySelectorAll('.inline-search').forEach(form=>{
 const input=form.querySelector('input'),panel=form.querySelector('.inline-search-panel'),list=panel.querySelector('ul'),status=panel.querySelector('[role=status]'),all=panel.querySelector('.inline-search-all');
 let timer,controller,version=0,active=-1,pending=false;
 const options=()=>[...list.querySelectorAll('[role=option]')];
 const close=()=>{panel.hidden=true;input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');active=-1;};
 const open=()=>{panel.hidden=false;input.setAttribute('aria-expanded','true');};
 const select=index=>{active=index;const rows=options();rows.forEach((a,i)=>a.setAttribute('aria-selected',String(i===index)));if(rows[index]){input.setAttribute('aria-activedescendant',rows[index].id);rows[index].scrollIntoView({block:'nearest'});}else input.removeAttribute('aria-activedescendant');};
 const normalize=value=>value.toLocaleLowerCase('tr').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i');
 const highlighted=(node,text,q)=>{const terms=q.split(/[^\p{L}\p{N}]+/u).map(normalize).filter(Boolean);for(const token of text.split(/(\s+)/)){const part=document.createElement(terms.some(t=>normalize(token).includes(t))?'strong':'span');part.textContent=token;node.append(part);}};
 const group=(label,rows,q)=>{
  if(!rows.length)return;const item=document.createElement('li'),heading=document.createElement('span'),group=document.createElement('ul');item.role='presentation';heading.className='inline-search-group';heading.id=input.id+'-group-'+list.children.length;heading.textContent=label;group.role='group';group.setAttribute('aria-labelledby',heading.id);item.append(heading,group);list.append(item);
  for(const row of rows){const li=document.createElement('li'),a=document.createElement('a');li.role='presentation';a.href=row.url;a.id=input.id+'-option-'+options().length;a.role='option';a.tabIndex=-1;a.setAttribute('aria-selected','false');
   if(row.thumbnail){const img=document.createElement('img');img.src=row.thumbnail;img.alt='';img.width=44;img.height=44;img.loading='lazy';img.className='inline-search-thumb';img.addEventListener('error',()=>img.remove(),{once:true});a.append(img);}
   const copy=document.createElement('span'),title=document.createElement('span');copy.className='inline-search-copy';title.className='inline-search-title';highlighted(title,row.title,q);copy.append(title);
   const detail=[row.subtitle,row.date?new Date(row.date*1000).toLocaleDateString('tr-TR'):null].filter(Boolean).join(' · ');if(detail){const small=document.createElement('small');small.textContent=detail;copy.append(small);}a.append(copy);li.append(a);group.append(li);
  }
 };
 list.addEventListener('click',event=>{if(pending)event.preventDefault();});
 input.addEventListener('input',()=>{
  clearTimeout(timer);controller?.abort();const request=++version,q=input.value.trim().slice(0,150);select(-1);status.classList.remove('sr-only');
  if(q.length<2){pending=false;list.replaceChildren();status.textContent='';input.removeAttribute('aria-busy');delete panel.dataset.pending;close();return;}
  pending=true;panel.dataset.pending='true';input.setAttribute('aria-busy','true');all.href='/arama/'+cleanSegment(q);all.textContent='«'+q+'» için tüm sonuçları gör';open();status.textContent='Aranıyor…';
  timer=setTimeout(async()=>{
   controller=new AbortController();const current=controller,timeout=setTimeout(()=>current.abort(),8000);
   try{const response=await fetch('/tema-servis/search?v=2&q='+encodeURIComponent(q),{signal:current.signal});if(!response.ok)throw Error();const result=await response.json();if(request!==version)return;
    list.replaceChildren();group('Oyunlar',result.games,q);group('İçerikler',result.posts,q);group('Bunu mu aradın?',result.suggestions,q);all.href=result.allResultsUrl;
    if(options().length){status.textContent=options().length+' öneri bulundu.';status.classList.add('sr-only');}else status.replaceChildren(form.querySelector('.inline-search-empty').content.cloneNode(true));
   }catch{if(request===version){list.replaceChildren();status.textContent='Öneriler yüklenemedi. Enter ile arayabilirsin.';}}
   finally{clearTimeout(timeout);if(request===version){pending=false;delete panel.dataset.pending;input.removeAttribute('aria-busy');}}
  },180);
 });
 input.addEventListener('focus',()=>{if(input.value.trim().length>=2&&(list.children.length||status.textContent))open();});
 input.addEventListener('keydown',event=>{
  const count=options().length;
  if(event.key==='Escape'){event.preventDefault();close();}
  else if(!pending&&(event.key==='ArrowDown'||event.key==='ArrowUp')&&count){event.preventDefault();open();select(active<0?(event.key==='ArrowDown'?0:count-1):(active+(event.key==='ArrowDown'?1:count-1))%count);}
  else if(event.key==='Enter'&&!pending&&!panel.hidden&&active>=0){event.preventDefault();location.assign(options()[active].href);}
 });
 form.addEventListener('focusout',event=>{if(!form.contains(event.relatedTarget))close();});
 document.addEventListener('pointerdown',event=>{if(!form.contains(event.target))close();});
 window.addEventListener('pagehide',()=>{clearTimeout(timer);controller?.abort();});
});