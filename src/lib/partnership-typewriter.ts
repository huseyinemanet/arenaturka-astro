/** Reveal the complete, accessible label without changing its layout or adding a cursor. */
export function initPartnershipTypewriter(): () => void {
 const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
 const animations = new Map<Element, Animation>();
 const started = new Set<Element>();
 const update = () => {
  for (const [element, animation] of animations) {
   if (animation.playState === 'finished') continue;
   if (motion.matches) animation.finish();
   else if (started.has(element) && !document.hidden) animation.play();
   else animation.pause();
  }
 };
 const observer = new IntersectionObserver(entries => {
  for (const entry of entries) {
   if (!entry.isIntersecting) continue;
   const text = entry.target.querySelector('[data-partnership-typewriter]');
   if (text) started.add(text);
   const background = entry.target.querySelector('.partnership-eyebrow-background');
   if (background) started.add(background);
   observer.unobserve(entry.target);
  }
  update();
 }, {threshold: .8});
 if (!motion.matches) {
  document.querySelectorAll('[data-partnership-typewriter]').forEach(element => {
   const characters = Array.from(element.textContent ?? '').length;
   if (!characters) return;
   const animation = element.animate([
    {clipPath: 'inset(0 100% 0 0)'},
    {clipPath: 'inset(0 0% 0 0)'},
   ], {duration: characters * 70, delay: 120, easing: `steps(${characters}, end)`, fill: 'both'});
   animation.pause();
   animations.set(element, animation);
   const background = element.parentElement?.querySelector('.partnership-eyebrow-background');
   if (background) {
    const reveal = background.animate([{width: '12px'}, {width: '100%'}], {
     duration: characters * 70, delay: 120, easing: `steps(${characters}, end)`, fill: 'both',
    });
    reveal.pause();
    animations.set(background, reveal);
   }
   observer.observe(element.parentElement ?? element);
  });
 }
 document.addEventListener('visibilitychange', update);
 motion.addEventListener('change', update);
 return () => {
  observer.disconnect();
  document.removeEventListener('visibilitychange', update);
  motion.removeEventListener('change', update);
  for (const animation of animations.values()) animation.cancel();
 };
}
