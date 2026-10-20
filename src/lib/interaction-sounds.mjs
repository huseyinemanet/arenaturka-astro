// Short, synthesized UI feedback inspired by recent.design's hover/press timbres.
// No audio downloads, and no AudioContext until a trusted user gesture.
const selector = 'a[href],button,summary,select,input[type="checkbox"],input[type="radio"],input[type="submit"],input[type="button"],input[type="reset"],[role="button"],[role="tab"],[role="menuitem"],[role="option"],[role="checkbox"],[role="switch"]';
let dispose;

export function initInteractionSounds() {
  if (dispose) return dispose;
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  const controller = new AbortController();
  const options = {capture: true, signal: controller.signal};
  let context, unlocked = false, keyboard = false, lastHover = -Infinity, lastClick = -Infinity;
  const voices = new Set();
  function stop() {
    for (const source of voices) { try { source.stop(); } catch {} }
    voices.clear();
  }
  function unlock(event) {
    if (!event.isTrusted) return;
    try {
      if (!context || context.state === 'closed') context = new Audio({latencyHint: 'interactive'});
      unlocked = true;
      if (context.state === 'suspended') context.resume().catch(() => {});
    } catch { unlocked = false; }
  }
  function control(target) {
    if (!(target instanceof Element)) return null;
    const element = target.closest(selector);
    if (!element || element.matches(':disabled') || element.closest('[inert],[aria-disabled="true"],[data-sound="off"], [contenteditable="true"]')) return null;
    return element;
  }
  function track(source, nodes) {
    voices.add(source);
    source.onended = () => {
      voices.delete(source);
      for (const node of [source, ...nodes]) node.disconnect();
    };
  }
  function tone(type, start, end, attack, decay, release, gain, now) {
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    const duration = attack + decay + release;
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(start, now);
    oscillator.frequency.exponentialRampToValueAtTime(end, now + duration);
    envelope.gain.setValueAtTime(0.0001, now);
    if (attack > 0) envelope.gain.linearRampToValueAtTime(gain, now + attack);
    else envelope.gain.setValueAtTime(gain, now);
    envelope.gain.setTargetAtTime(0.0001, now + attack, decay / 3);
    oscillator.connect(envelope); envelope.connect(context.destination);
    track(oscillator, [envelope]);
    oscillator.start(now); oscillator.stop(now + duration + 0.025);
  }
  function noise(frequency, gain, now) {
    const source = context.createBufferSource();
    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * 0.012), context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    source.buffer = buffer;
    const filter = context.createBiquadFilter(), envelope = context.createGain();
    filter.type = 'bandpass'; filter.frequency.value = frequency; filter.Q.value = 1.1;
    envelope.gain.setValueAtTime(gain, now);
    envelope.gain.setTargetAtTime(0.0001, now, 0.0015);
    source.connect(filter); filter.connect(envelope); envelope.connect(context.destination);
    track(source, [filter, envelope]); source.start(now); source.stop(now + 0.012);
  }
  function play(kind, element) {
    if (!unlocked || document.hidden || context?.state !== 'running') return;
    const time = performance.now();
    if (kind === 'hover' ? time - lastHover < 65 || time - lastClick < 100 : time - lastClick < 40) return;
    if (kind === 'hover') lastHover = time; else lastClick = time;
    try {
      const now = context.currentTime;
      if (kind === 'hover') {
        tone('sine', 1300, 1300, 0.005, 0.015, 0.008, 0.10, now);
      } else if (element.matches('a,[role="tab"],[role="menuitem"],summary,.icon-button')) {
        noise(7200, 0.06, now);
        tone('sine', 2200, 1800, 0, 0.014, 0.005, 0.17, now);
        tone('triangle', 320, 240, 0, 0.021, 0.008, 0.06, now);
      } else {
        noise(2100, 0.03, now);
        tone('triangle', 520, 430, 0.001, 0.038, 0.014, 0.17, now);
        tone('sine', 1220, 880, 0.001, 0.018, 0.007, 0.05, now);
      }
    } catch { /* Audio failure must never interrupt the action. */ }
  }
  document.addEventListener('pointerdown', event => { keyboard = false; unlock(event); }, options);
  document.addEventListener('keydown', event => {
    if (['Tab', 'Enter', ' '].includes(event.key) && !event.repeat) { keyboard = true; unlock(event); }
  }, options);
  document.addEventListener('pointerover', event => {
    if (!event.isTrusted || !['mouse', 'pen'].includes(event.pointerType) || event.buttons) return;
    const element = control(event.target);
    if (!element || (event.relatedTarget instanceof Node && element.contains(event.relatedTarget))) return;
    play('hover', element);
  }, options);
  document.addEventListener('focusin', event => {
    if (!event.isTrusted || !keyboard) return;
    const element = control(event.target);
    if (element) play('hover', element);
  }, options);
  document.addEventListener('click', event => {
    if (!event.isTrusted) return;
    const element = control(event.target);
    if (!element) return;
    unlock(event); play('click', element);
  }, options);
  function closeAudio() {
    stop(); unlocked = false;
    if (context) { context.close().catch(() => {}); context = undefined; }
  }
  window.addEventListener('pagehide', closeAudio, {signal: controller.signal});
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); }, {signal: controller.signal});
  dispose = () => { controller.abort(); closeAudio(); dispose = undefined; };
  return dispose;
}
