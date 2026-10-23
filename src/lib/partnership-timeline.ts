/** Decorative timeline: one shared clock, independent motion, arc and opacity tracks. */
export function initPartnershipTimeline(): () => void {
 const timeline = document.querySelector<HTMLElement>('.partnership-process');
 if (!timeline) return () => {};
 const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
 const animations: Animation[] = [];
 const timing = {
  cycle: 21200,
  step: 5550,
  steady: 1900,
  finish: 3150,
  fadeStart: 2550,
  fadeEnd: 3080,
  ringStart: 3120,
  ringComplete: 3640,
  checkStart: 3900,
  checkDrawComplete: 4550,
  transfer: 5050,
  resetStart: 20500,
  resetFadeEnd: 20700,
  resetEnd: 20900,
 } as const;
 const settle = 'cubic-bezier(.25,.4,.35,1)';
 let visible = false;
 const frame = (time: number, values: Record<string, string>): Keyframe => ({offset: time / timing.cycle, ...values});
 const animate = (element: Element | null, frames: Keyframe[]) => {
  if (!element) return;
  const animation = element.animate(frames, {duration: timing.cycle, iterations: Infinity, fill: 'both', easing: 'linear'});
  animation.pause();
  animations.push(animation);
 };
 const update = () => {
  for (const animation of animations) {
   if (visible && !document.hidden) animation.play();
   else animation.pause();
  }
 };
 const rebuild = () => {
  animations.splice(0).forEach(animation => animation.cancel());
  if (motion.matches) return;
  timeline.querySelectorAll('.partnership-timeline-node').forEach((node, index) => {
   const start = index * timing.step;
   const spinner = node.querySelector('.timeline-spinner');
   // Match the entry speed of the final easing to the steady rotation, then coast to zero.
   animate(spinner, [
    frame(0, {transform: 'rotate(0deg)'}),
    ...(start ? [frame(start, {transform: 'rotate(0deg)'})] : []),
    frame(start + timing.steady, {transform: 'rotate(720deg)', easing: settle}),
    frame(start + timing.finish, {transform: 'rotate(1011.6deg)'}),
    frame(timing.cycle, {transform: 'rotate(1011.6deg)'}),
   ]);
   animate(spinner, [
    frame(0, {opacity: '0'}),
    ...(start ? [frame(start, {opacity: '0'})] : []),
    frame(start + 140, {opacity: '1'}),
    frame(start + timing.fadeStart, {opacity: '1', easing: 'cubic-bezier(.4,0,.6,1)'}),
    frame(start + timing.fadeEnd, {opacity: '0'}), frame(timing.cycle, {opacity: '0'}),
   ]);
   const arc = (time: number, length: string, shift: string, easing = 'cubic-bezier(.4,0,.2,1)') =>
    frame(time, {strokeDasharray: length, strokeDashoffset: shift, easing});
   // The arc breathes twice, then contracts into a short fading tip. At completion:
   // 1011.6 rotation + 360 dash shift + 68.4 arc length = four full turns, tip at twelve.
   animate(node.querySelector('.timeline-ring-progress'), [
    arc(0, '.08 .92', '0'),
    ...(start ? [arc(start, '.08 .92', '0')] : []),
    arc(start + 450, '.48 .52', '-.08'),
    arc(start + 950, '.10 .90', '-.4'),
    arc(start + 1400, '.48 .52', '-.48'),
    arc(start + timing.steady, '.42 .58', '-.8', settle),
    arc(start + timing.finish, '.19 .81', '-1'),
    arc(timing.cycle, '.19 .81', '-1'),
   ]);
   animate(node.querySelector('.timeline-number'), [
    frame(0, {opacity: '1', transform: 'scale(1)'}),
    frame(start + timing.checkStart - 100, {opacity: '1', transform: 'scale(1)', easing: 'ease-out'}),
    frame(start + timing.checkStart + 40, {opacity: '0', transform: 'scale(.8)'}),
    frame(timing.resetFadeEnd, {opacity: '0', transform: 'scale(.8)', easing: 'ease-out'}),
    frame(timing.resetEnd, {opacity: '1', transform: 'scale(1)'}),
    frame(timing.cycle, {opacity: '1', transform: 'scale(1)'}),
   ]);
   animate(node, [
    frame(0, {backgroundColor: '#ffffff'}),
    frame(start + timing.checkStart, {backgroundColor: '#ffffff', easing: 'ease-out'}),
    frame(start + timing.checkDrawComplete, {backgroundColor: '#f0fdf4'}),
    frame(timing.resetStart, {backgroundColor: '#f0fdf4'}),
    frame(timing.resetFadeEnd, {backgroundColor: '#ffffff'}),
    frame(timing.cycle, {backgroundColor: '#ffffff'}),
   ]);
   // Trace a green completion ring clockwise from twelve, then keep it visible with the check.
   animate(node.querySelector('.timeline-ring-success'), [
    frame(0, {opacity: '0', strokeDashoffset: '1'}),
    frame(start + timing.ringStart - 1, {opacity: '0', strokeDashoffset: '1'}),
    frame(start + timing.ringStart, {opacity: '1', strokeDashoffset: '1', easing: 'cubic-bezier(.55,0,.85,.45)'}),
    frame(start + timing.ringComplete, {opacity: '1', strokeDashoffset: '0'}),
    frame(timing.resetStart, {opacity: '1', strokeDashoffset: '0'}),
    frame(timing.resetFadeEnd, {opacity: '0', strokeDashoffset: '0'}),
    frame(timing.cycle, {opacity: '0', strokeDashoffset: '1'}),
   ]);
   // Reveal the original outline icon by tracing its path after the ring is complete.
   const check = node.querySelector('.timeline-check');
   const checkPath = check?.querySelector('path');
   checkPath?.setAttribute('pathLength', '1');
   animate(check, [
    frame(0, {opacity: '0', transform: 'none'}),
    frame(start + timing.checkStart, {opacity: '0', transform: 'none'}),
    frame(start + timing.checkStart + 1, {opacity: '1', transform: 'none'}),
    frame(timing.resetStart, {opacity: '1', transform: 'none'}),
    frame(timing.resetFadeEnd, {opacity: '0', transform: 'none'}),
    frame(timing.cycle, {opacity: '0', transform: 'none'}),
   ]);
   animate(checkPath ?? null, [
    frame(0, {strokeDasharray: '1', strokeDashoffset: '1'}),
    frame(start + timing.checkStart, {strokeDasharray: '1', strokeDashoffset: '1', easing: 'cubic-bezier(.4,0,.3,1)'}),
    frame(start + timing.checkDrawComplete, {strokeDasharray: '1', strokeDashoffset: '0'}),
    frame(timing.resetEnd, {strokeDasharray: '1', strokeDashoffset: '0'}),
    frame(timing.cycle, {strokeDasharray: '1', strokeDashoffset: '1'}),
   ]);
   // The connector arrives as the next spinner wakes, after the check has settled.
   const light = node.parentElement?.querySelector<HTMLElement>('.timeline-connector-light');
   if (light) {
    animate(light, [
     frame(0, {opacity: '0', top: '-24px'}),
     frame(start + timing.transfer, {opacity: '0', top: '-24px'}),
     frame(start + timing.transfer + 50, {opacity: '1', top: '-20px', easing: 'cubic-bezier(.35,0,.3,1)'}),
     frame(start + timing.step, {opacity: '1', top: '100%'}),
     frame(start + timing.step + 40, {opacity: '0', top: '100%'}),
     frame(timing.cycle, {opacity: '0', top: '100%'}),
    ]);
   }
  });
  update();
 };
 const observer = new IntersectionObserver(([entry]) => {visible = entry.isIntersecting; update();}, {threshold: .25});
 observer.observe(timeline);
 document.addEventListener('visibilitychange', update);
 motion.addEventListener('change', rebuild);
 rebuild();
 return () => {
  observer.disconnect();
  document.removeEventListener('visibilitychange', update);
  motion.removeEventListener('change', rebuild);
  animations.splice(0).forEach(animation => animation.cancel());
 };
}
