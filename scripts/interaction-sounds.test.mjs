import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const source = (await readFile(new URL('../src/lib/interaction-sounds.mjs', import.meta.url), 'utf8')).replace('export function', 'function');
function harness(stored = null, blockedStorage = false) {
  let now = 0, created = 0, started = 0, stopped = 0, closed = 0;
  const docEvents = {}, winEvents = {}, attributes = new Map();
  class Element {
    constructor(kind = 'button', disabled = false) { this.kind = kind; this.disabled = disabled; }
    closest(s) { return s.startsWith('a[href]') ? this : this.disabled ? this : null; }
    matches(s) { return s === ':disabled' ? this.disabled : this.kind === 'link'; }
    hasAttribute(s) { return this.kind === 'toggle' && s === 'data-arena-sound-toggle'; }
    contains(node) { return node === this; }
    setAttribute(k, v) { attributes.set(k, v); }
    querySelector() { return {toggleAttribute(){}}; }
  }
  const toggle = new Element('toggle');
  const param = () => ({value: 0, setValueAtTime(){}, exponentialRampToValueAtTime(){}, linearRampToValueAtTime(){}, setTargetAtTime(){}});
  const node = () => ({frequency:param(), gain:param(), Q:param(), connect(){}, disconnect(){}, start(){started++;}, stop(){stopped++; this.onended?.();}});
  class Audio {
    constructor() { created++; this.state = 'running'; this.sampleRate = 44100; this.currentTime = 0; }
    createOscillator() { return node(); }
    createGain() { return node(); }
    createBiquadFilter() { return node(); }
    createBufferSource() { return node(); }
    createBuffer(_, length) { return {getChannelData: () => new Float32Array(length)}; }
    resume() { this.state = 'running'; return Promise.resolve(); }
    close() { closed++; this.state = 'closed'; return Promise.resolve(); }
  }
  const document = {hidden:false, querySelectorAll: () => [toggle], addEventListener: (name, fn) => docEvents[name] = fn};
  const window = {AudioContext:Audio, addEventListener:(name, fn) => winEvents[name] = fn};
  const localStorage = {getItem(){if(blockedStorage)throw Error();return stored;},setItem(_, value){if(blockedStorage)throw Error();stored = value;}};
  const context = vm.createContext({window, document, localStorage, Element, Node:Element, AbortController, performance:{now:()=>now}, Float32Array, Math});
  vm.runInContext(source, context);
  const cleanup = context.initInteractionSounds();
  const emit = (name, props = {}) => docEvents[name]({isTrusted:true, target:new Element(), pointerType:'mouse', ...props});
  return {emit, winEvents, document, toggle, Element, attributes, cleanup, init:()=>context.initInteractionSounds(), advance:()=>now+=200, counts:()=>({created, started, stopped, closed}), stored:()=>stored};
}

test('audio is lazy, trusted-gesture gated, touch hover is silent, nested hover does not repeat', () => {
  const h = harness();
  h.emit('pointerover'); assert.equal(h.counts().created, 0);
  h.emit('click', {isTrusted:false}); assert.equal(h.counts().created, 0);
  h.emit('pointerdown'); assert.equal(h.counts().created, 1);
  h.emit('pointerover', {pointerType:'touch'}); assert.equal(h.counts().started, 0);
  const target = new h.Element('link');
  h.emit('pointerover', {target, relatedTarget:target}); assert.equal(h.counts().started, 0);
  h.emit('pointerover', {target}); assert.equal(h.counts().started, 1);
  h.emit('pointerover', {target}); assert.equal(h.counts().started, 1);
  h.advance(); h.emit('click', {target}); assert.equal(h.counts().started, 4);
  h.cleanup();
});

test('keyboard feedback, lifecycle reset and singleton are supported', () => {
  const h = harness(null, true);
  assert.equal(h.init(), h.cleanup);
  h.emit('keydown', {key:'Tab'}); h.emit('focusin'); assert.equal(h.counts().started, 1);
  h.document.hidden = true; h.advance(); h.emit('click'); assert.equal(h.counts().started, 1);
  h.winEvents.pagehide(); assert.equal(h.counts().closed, 1);
  h.document.hidden = false; h.advance(); h.emit('pointerdown'); h.emit('click');
  assert.equal(h.counts().created, 2); assert.equal(h.counts().started, 4);
  h.cleanup();
});
