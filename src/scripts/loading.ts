// Use the same registry Skeleton markup for every asynchronous placeholder.
const template = document.querySelector<HTMLTemplateElement>('#arena-skeleton-template');
function skeleton(className: string) {
  const node = template!.content.firstElementChild!.cloneNode(true) as HTMLElement;
  node.classList.add(...className.split(' ').filter(Boolean));
  return node;
}
function placeholders(kind: 'news' | 'search', anchor: Element) {
  const group = document.createElement('div');
  group.className = `arena-loading-${kind}`;
  group.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 3; i++) {
    const row = document.createElement('div');
    row.className = 'arena-loading-row';
    if (kind === 'news') row.append(skeleton('arena-loading-cover'));
    const copy = document.createElement('div');
    copy.className = 'arena-loading-copy';
    copy.append(skeleton('arena-loading-title'), skeleton('arena-loading-line'));
    if (kind === 'news') copy.append(skeleton('arena-loading-meta'));
    row.append(copy); group.append(row);
  }
  anchor.before(group);
  return () => group.remove();
}
// Events keep placeholders tied to the actual request lifetime, including errors.
const pending = new Map<Element, () => void>();
document.addEventListener('arena:loading', ((event: CustomEvent) => {
  const {anchor, kind, loading} = event.detail;
  pending.get(anchor)?.(); pending.delete(anchor);
  if (loading && anchor?.isConnected) pending.set(anchor, placeholders(kind, anchor));
}) as EventListener);

const tracked = new WeakSet<HTMLImageElement>();
const versions = new WeakMap<HTMLImageElement, number>();
const awaitingImage = new WeakSet<HTMLImageElement>();
const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
const reveals = new Map<HTMLImageElement, {overlay: HTMLElement; animation?: Animation}>();
function clearReveal(image: HTMLImageElement) {
  const reveal = reveals.get(image);
  if (!reveal) return;
  reveals.delete(image);
  reveal.animation?.cancel();
  reveal.overlay.remove();
}
function alignReveal(image: HTMLImageElement, overlay: HTMLElement) {
  const rect = image.getBoundingClientRect();
  // An absolutely positioned sibling shares the image's existing containing block.
  // Do not introduce wrappers or change the positioning of imported page elements.
  let block = image.parentElement;
  while (block && block !== document.documentElement) {
    const style = getComputedStyle(block);
    if (style.display !== 'contents' && (style.position !== 'static' || style.transform !== 'none' || style.filter !== 'none' || style.perspective !== 'none' || /layout|paint|strict|content/.test(style.contain))) break;
    block = block.parentElement;
  }
  const bounds = block?.getBoundingClientRect();
  const root = !block || block === document.documentElement;
  const left = root ? rect.left + scrollX : rect.left - bounds!.left - block!.clientLeft + block!.scrollLeft;
  const top = root ? rect.top + scrollY : rect.top - bounds!.top - block!.clientTop + block!.scrollTop;
  Object.assign(overlay.style, {left: `${left}px`, top: `${top}px`, width: `${rect.width}px`, height: `${rect.height}px`});
}
function startReveal(image: HTMLImageElement) {
  clearReveal(image);
  // Header slides already own a crossfade. Cached images stay visible immediately.
  if (motion.matches || image.classList.contains('arena-header-slide') || !image.getClientRects().length) return;
  const overlay = skeleton('arena-image-reveal');
  overlay.classList.remove('animate-pulse', 'bg-muted', 'rounded-md');
  const style = getComputedStyle(image);
  overlay.style.setProperty('pointer-events', 'none', 'important');
  Object.assign(overlay.style, {position: 'absolute', margin: '0', padding: '0', border: '0', boxSizing: 'border-box', borderRadius: style.borderRadius, backgroundColor: style.backgroundColor, zIndex: style.zIndex});
  image.after(overlay);
  alignReveal(image, overlay);
  reveals.set(image, {overlay});
}
function finishReveal(image: HTMLImageElement) {
  const reveal = reveals.get(image);
  if (!reveal) return;
  if (motion.matches) { clearReveal(image); return; }
  const animation = reveal.overlay.animate([{opacity: 1}, {opacity: 0}], {duration: 320, easing: 'cubic-bezier(.2,0,0,1)', fill: 'forwards'});
  reveal.animation = animation;
  animation.finished.then(() => { if (reveals.get(image) === reveal) clearReveal(image); }, () => {});
}
function alignReveals() { reveals.forEach(({overlay}, image) => alignReveal(image, overlay)); }
window.addEventListener('resize', alignReveals, {passive: true});
document.addEventListener('scroll', alignReveals, {passive: true, capture: true});
motion.addEventListener('change', () => { if (motion.matches) [...reveals.keys()].forEach(clearReveal); });
function eligible(image: HTMLImageElement) {
  const source = image.getAttribute('src') || '';
  return source && !image.closest('[contenteditable]') && !/\.svg(?:[?#]|$)|^data:|\/tema\/assets\//i.test(source) && !image.hasAttribute('data-no-skeleton');
}
function track(image: HTMLImageElement) {
  clearReveal(image);
  awaitingImage.delete(image);
  if (!eligible(image)) { image.removeAttribute('data-image-loading'); return; }
  if (!tracked.has(image)) {
    tracked.add(image);
    image.addEventListener('load', () => settle(image));
    image.addEventListener('error', () => { clearReveal(image); awaitingImage.delete(image); versions.set(image, (versions.get(image) || 0) + 1); image.removeAttribute('data-image-loading'); });
  }
  versions.set(image, (versions.get(image) || 0) + 1);
  image.setAttribute('data-image-loading', '');
  if (image.complete) settle(image);
  else awaitingImage.add(image);
}
async function settle(image: HTMLImageElement) {
  const version = versions.get(image);
  if (image.naturalWidth > 0) {
    if (awaitingImage.has(image)) { awaitingImage.delete(image); startReveal(image); }
    try { await image.decode(); } catch { /* Load/error state still ends feedback. */ }
  }
  if (versions.get(image) === version) {
    image.removeAttribute('data-image-loading');
    finishReveal(image);
  }
}
function scan(root: ParentNode) { root.querySelectorAll<HTMLImageElement>('img').forEach(track); }
scan(document);
const observer = new MutationObserver(records => {
  for (const record of records) {
    if (record.type === 'attributes') track(record.target as HTMLImageElement);
    else for (const node of record.addedNodes) {
      if (node instanceof HTMLImageElement) track(node);
      else if (node instanceof Element) scan(node);
    }
  }
});
const observe = () => observer.observe(document.body, {childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'srcset', 'sizes']});
observe();
window.addEventListener('pagehide', () => { observer.disconnect(); [...reveals.keys()].forEach(clearReveal); pending.forEach(remove => remove()); pending.clear(); });
window.addEventListener('pageshow', event => { if (event.persisted) { scan(document); observe(); } });
