import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const factoryText = fs.readFileSync(new URL('../src/browser/original-engines.js', import.meta.url), 'utf8');
const streamSelectors = { prose: '[class*="MarkdownRoot"]:not(.rich-text-user-turn)', conversation: 'main' };
const rigText = fs.readFileSync(new URL('../vendor/obsidian-prism/dual-mascot-rig.js', import.meta.url), 'utf8');

function harness() {
  let counter = 1;
  const timers = new Map(), rafs = new Map(), observers = new Set();
  const events = (obj) => {
    obj.listeners = new Map();
    obj.addEventListener = (type, fn) => { if (!obj.listeners.has(type)) obj.listeners.set(type, new Set()); obj.listeners.get(type).add(fn); };
    obj.removeEventListener = (type, fn) => obj.listeners.get(type)?.delete(fn);
    obj.dispatch = (type, props = {}) => { for (const fn of [...(obj.listeners.get(type) || [])]) fn({ type, button: 0, pointerId: 1, preventDefault() {}, stopPropagation() {}, ...props }); };
    return obj;
  };
  let doc;
  const make = (tag) => {
    const attrs = new Map(), properties = new Map();
    const node = events({ tagName: tag.toUpperCase(), nodeType: 1, ownerDocument: doc, parentNode: null,
      children: [], dataset: {}, className: '', clientWidth: 720, width: 96, height: 84,
      style: { setProperty: (k,v) => properties.set(k,v), removeProperty: (k) => properties.delete(k), getPropertyValue: (k) => properties.get(k) || '' },
      getAttribute: (k) => attrs.get(k) ?? null, hasAttribute: (k) => attrs.has(k), setAttribute: (k,v) => attrs.set(k,String(v)), removeAttribute: (k) => attrs.delete(k),
      appendChild(ch) { ch.parentNode?.removeChild(ch); this.children.push(ch); ch.parentNode = this; return ch; },
      insertBefore(ch, ref) { const i = this.children.indexOf(ref); if (i < 0) return this.appendChild(ch); ch.parentNode = this; this.children.splice(i,0,ch); return ch; },
      removeChild(ch) { const i = this.children.indexOf(ch); if (i >= 0) this.children.splice(i,1); ch.parentNode = null; },
      remove() { this.parentNode?.removeChild(this); },
      get firstChild() { return this.children[0] || null; }, get childNodes() { return this.children; }, get parentElement() { return this.parentNode; },
      get isConnected() { return this === doc.body || this === doc.head || this === doc.documentElement || !!this.parentNode?.isConnected; },
      getBoundingClientRect() { const width = Number.parseFloat(this.style.width) || 720; return { left: 20, top: 400, right: 20 + width, bottom: 484, width, height: 84 }; },
      matches(selector) { return selector.split(',').some((sel) => { sel = sel.trim();
        if (sel === streamSelectors.prose) return this.className.includes('MarkdownRoot') && !this.classList.contains('rich-text-user-turn');
        if (/^[a-z]+$/i.test(sel)) return this.tagName.toLowerCase() === sel.toLowerCase();
        if (sel.startsWith('.')) return this.classList.contains(sel.slice(1));
        const m = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(sel); return m ? this.hasAttribute(m[1]) && (m[2] === undefined || this.getAttribute(m[1]) === m[2]) : false;
      }); },
      closest(selector) { for (let cur = this; cur; cur = cur.parentElement) if (cur.matches(selector)) return cur; return null; },
      querySelector(selector) { return this.querySelectorAll(selector)[0] || null; },
      querySelectorAll(selector) { const all = this.children.flatMap((ch) => [ch, ...ch.querySelectorAll(selector)]); return [...new Set(all)].filter((ch) => ch.matches(selector)); },
      getContext(kind) { if (kind !== '2d') return null; return new Proxy({}, { get: (_,key) => {
        if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop() {} });
        if (key === 'createImageData' || key === 'getImageData') return (w,h) => ({ width: w, height: h, data: new Uint8ClampedArray(w*h*4) });
        if (key === 'measureText') return () => ({ width: 8 });
        return () => {};
      }, set: () => true }); },
    });
    node.classList = { contains: (v) => node.className.split(/\s+/).includes(v), add: (v) => { node.className += ` ${v}`; }, remove: (v) => { node.className = node.className.split(/\s+/).filter(x => x !== v).join(' '); } };
    return node;
  };
  doc = events({ hidden: false, createElement: make, querySelectorAll: () => [], querySelector: () => null, getElementById: () => null });
  doc.body = make('body'); doc.head = make('head'); doc.documentElement = make('html');
  doc.querySelectorAll = (sel) => [...doc.body.querySelectorAll(sel), ...doc.head.querySelectorAll(sel)];
  const root = events({ document: doc, innerWidth: 1000, innerHeight: 800, devicePixelRatio: 1,
    matchMedia: () => events({ matches: false }),
    requestAnimationFrame: (fn) => { const id = counter++; rafs.set(id,fn); return id; }, cancelAnimationFrame: (id) => rafs.delete(id),
    setTimeout: (fn) => { const id = counter++; timers.set(id,fn); return id; }, clearTimeout: (id) => timers.delete(id),
    setInterval: (fn) => { const id = counter++; timers.set(id,fn); return id; }, clearInterval: (id) => timers.delete(id),
  });
  root.ResizeObserver = class { constructor(fn) { this.fn = fn; observers.add(this); } observe() {} disconnect() { observers.delete(this); } };
  root.MutationObserver = class { constructor(fn) { this.fn = fn; this.targets = []; observers.add(this); }
    observe(node) { this.targets.push(node); observers.add(this); } disconnect() { this.targets = []; observers.delete(this); } };
  doc.defaultView = root;
  const context = vm.createContext({ ...root, window: root, document: doc, performance: { now: () => 1000 }, console });
  vm.runInContext(rigText, context);
  for (const file of ['motion-engine.js', 'ripple-core.js', 'prism-rim-canvas.js', 'stream-choreography.js']) {
    let text = fs.readFileSync(new URL(`../vendor/obsidian-prism/${file}`, import.meta.url), 'utf8');
    if (file === 'stream-choreography.js') {
      const replacements = [[`S_CV = '[data-testid="conversation-view"]'`, `S_CV = ${JSON.stringify(streamSelectors.conversation)}`],
        [`const PROSE_SEL = '[data-testid="planner-response-text"],[data-testid="agent-response"] [data-markdown-root]';`, `const PROSE_SEL = ${JSON.stringify(streamSelectors.prose)};`]];
      for (const [before, after] of replacements) { assert.equal(text.split(before).length, 2); text = text.replace(before, after); }
    }
    vm.runInContext(text, context);
  }
  const factory = vm.runInContext(`(${factoryText})`, context);
  let composer = make('div'), callback, unsubscribed = 0;
  composer.setAttribute('data-composer-surface-variant','default'); doc.body.appendChild(composer);
  const host = { streamSelectors, getVisibleSummaryNodes: () => doc.querySelectorAll(streamSelectors.prose), getComposer: () => composer, subscribe: (fn) => { callback = fn; return () => { unsubscribed++; callback = null; }; }, getModelState: () => ({ model: 'gpt-5.5', running: false }) };
  return { root, doc, timers, rafs, observers, make, host, factory, rig: context.__agDualMascotRig,
    upstream: { mascotRig: context.__agDualMascotRig, motionEngine: context.__agMotionEngine, rippleCore: context.__agCsRippleCore, streamSelectors,
      prismRimCanvas: context.__agPrismRimCanvas, streamChoreography: context.__agPrismStreamChoreography },
    stepFrame(now) { const callbacks = [...rafs.values()]; rafs.clear(); for (const fn of callbacks) fn(now); },
    changeComposer(next) { composer = next; callback?.(); }, changed() { callback?.(); }, get unsubscribed() { return unsubscribed; } };
}

test('mounts original four-actor rig, original habitat/debug/stack API and cleans every tracked resource', () => {
  const h = harness();
  // Export name is validated against the actual UMD, rather than a stand-in rig.
  assert.equal(typeof h.rig.mountDualMascotStage, 'function');
  const api = h.factory({ upstream: { mascotRig: h.rig }, config: { reducedMotion: true, glow: false, habitat: 'campfire' }, host: h.host, root: h.root });
  assert.equal(api.status().mascot.actors.length, 4);
  assert.equal(api.status().mascot.habitat.preview, 'campfire');
  assert.equal(api.debug('stackOnto', 'cat', 'clawd'), true);
  assert.equal(api.status().mascot.actors.find(a => a.id === 'cat').stackedOn, 'clawd');
  assert.equal(api.debug('pullFromStack', 'cat'), true);
  assert.equal(api.debug('inspectPose', { pose: 'wow', tick: 12 }).pose, 'wow');
  assert.ok(api.debug('listPoses').includes('rickroll'));
  api.dispose(); api.dispose();
  assert.equal(h.unsubscribed, 1);
  assert.equal(h.timers.size, 0); assert.equal(h.rafs.size, 0); assert.equal(h.observers.size, 0);
  assert.equal(h.doc.body.children.length, 1); assert.equal(h.doc.head.children.length, 0);
});

test('updates/reinjection replace mounts, restore optical markers, and reject stale async host state', async () => {
  const h = harness(); let resolve;
  h.host.getModelState = () => new Promise(r => { resolve = r; });
  const api = h.factory({ upstream: { mascotRig: h.rig }, config: { glow: false, reducedMotion: true }, host: h.host, root: h.root });
  await Promise.resolve();
  const oldResolve = resolve;
  const next = h.make('div'); h.doc.body.appendChild(next); h.changeComposer(next);
  oldResolve({ model: 'claude', running: true }); await Promise.resolve();
  assert.equal(api.status().mascot.camp, 'gpt');
  api.update({ mascots: 'c1k0d0w0', habitat: false });
  assert.equal(api.status().mascot.actors.length, 1);
  const stageEl = h.doc.body.children.find(el => el.className === 'codex-prism-original-stage');
  assert.equal(stageEl.style.left, '20px'); assert.equal(stageEl.style.width, '720px');
  assert.equal(stageEl.querySelectorAll('.ag-v2-habitat-prop')[0].style.display, 'none');
  const replacement = h.factory({ upstream: { mascotRig: h.rig }, config: { glow: false, reducedMotion: true }, host: h.host, root: h.root });
  assert.equal(api.status().disposed, true);
  replacement.dispose(); assert.equal(h.timers.size,0); assert.equal(h.observers.size,0);
});

test('original pointer drag changes actor geometry and remains bounded after release', () => {
  const h = harness();
  const api = h.factory({ upstream: { mascotRig: h.rig }, config: { glow: false, reducedMotion: true }, host: h.host, root: h.root });
  const stage = h.doc.body.children.find(el => el.className === 'codex-prism-original-stage');
  const cat = stage.children.find(el => el.getAttribute('data-mascot-id') === 'cat');
  const before = api.status().mascot.actors.find(a => a.id === 'cat');
  cat.dispatch('pointerdown', { clientX: before.worldCx + 20, clientY: 400 });
  cat.dispatch('pointermove', { clientX: -10000, clientY: 400 });
  cat.dispatch('pointerup', { clientX: -10000, clientY: 400 });
  const after = api.status().mascot.actors.find(a => a.id === 'cat');
  assert.notEqual(after.x, before.x); assert.ok(after.worldCx >= 0 && after.worldCx <= 720);
  api.dispose(); assert.equal(h.timers.size,0);
});

test('real motion/rim/ripple/stream exports mount and dispose; disabled modules retain no resources', () => {
  const h = harness();
  const api = h.factory({ upstream: h.upstream, host: h.host, root: h.root });
  const status = api.status();
  assert.deepEqual({ ...status.errors }, {});
  assert.equal(status.motion, true); assert.equal(status.rim, true);
  assert.equal(status.ripple, '2d'); assert.equal(status.horizon, '2d'); assert.equal(status.stream.loaded, true);
  assert.equal(status.stream.observing, false);
  assert.match(status.stream.limitation, /No visible/);
  const composer = h.host.getComposer();
  assert.equal(composer.getAttribute('data-ag-cs-prism-box'), '1');
  assert.ok(composer.classList.contains('surface-composer-card'));
  api.update({ reducedMotion: true, glow: false, mascots: false });
  assert.equal(api.status().motion,false); assert.equal(api.status().rim,false); assert.equal(api.status().ripple,null);
  assert.equal(composer.getAttribute('data-ag-cs-prism-box'), null);
  assert.equal(composer.classList.contains('surface-composer-card'), false);
  api.dispose();
  assert.equal(h.timers.size,0); assert.equal(h.rafs.size,0); assert.equal(h.observers.size,0);
  for (const event of ['pointerover','pointerdown','focusin']) assert.equal(composer.listeners.get(event)?.size || 0,0);
});


test('compiled original stream marks actual Codex response blocks and refreshes observed roots', () => {
  const h = harness(), main = h.make('main'), prose = h.make('div'), user = h.make('div');
  prose.className = 'MarkdownRoot_abc'; user.className = 'MarkdownRoot_abc rich-text-user-turn';
  main.appendChild(prose); main.appendChild(user); h.doc.body.appendChild(main);
  const api = h.factory({ upstream: h.upstream, config: { glow: false }, host: h.host, root: h.root });
  assert.equal(api.status().stream.observing, true);
  assert.equal(api.status().stream.roots, 1);
  const observer = [...h.observers].find(o => o.targets?.includes(prose));
  assert.ok(observer); assert.equal(observer.targets.includes(user), false);
  const block = h.make('p'); prose.appendChild(block);
  observer.fn([{ type: 'childList', target: prose, addedNodes: [block] }]);
  assert.equal(block.classList.contains('ag-cs-stream-chunk'), true);
  assert.equal(prose.getAttribute('data-testid'), null);
  assert.equal(main.getAttribute('data-testid'), null);
  prose.remove(); h.changed();
  assert.equal(api.status().stream.observing, false);
  const next = h.make('div'); next.className = 'MarkdownRoot_xyz'; main.appendChild(next); h.changed();
  assert.equal(api.status().stream.observing, true);
  api.dispose();
  assert.equal(block.classList.contains('ag-cs-stream-chunk'), false);
  assert.equal(h.timers.size, 0); assert.equal(h.rafs.size, 0); assert.equal(h.observers.size, 0);
});

test('missing or mismatched compiled stream selector metadata reports unavailable mapping', () => {
  const h = harness();
  const api = h.factory({ upstream: { ...h.upstream, streamSelectors: undefined }, config: { glow: false }, host: h.host, root: h.root });
  assert.equal(api.status().stream.loaded, false);
  assert.match(api.status().stream.limitation, /mapping/);
  api.dispose(); assert.equal(h.observers.size, 0);
});

test('real ripple sleeps after bounded draw, wakes on pointer input, and stops when hidden/disposed', () => {
  const h = harness();
  // Isolate the original optical renderer from the mascot and rim's own animation schedules.
  const api = h.factory({ upstream: { rippleCore: h.upstream.rippleCore }, host: h.host, root: h.root });
  assert.equal(api.status().ripple, '2d');
  for (let now = 1000; now < 8000 && h.rafs.size; now += 40) h.stepFrame(now);
  assert.equal(api.status().rippleAnimating, false);
  assert.equal(api.status().horizonSleeping, true);
  assert.equal(h.rafs.size, 0);
  assert.deepEqual({ ...api.status().errors }, { mascot: 'Original mascotRig export not loaded' });
  h.root.dispatch('pointerdown', { clientX: 50, clientY: 410 });
  assert.equal(api.status().rippleAnimating, true);
  h.doc.hidden = true; h.doc.dispatch('visibilitychange');
  assert.equal(h.rafs.size, 0);
  h.doc.hidden = false; h.doc.dispatch('visibilitychange');
  assert.equal(api.status().rippleAnimating, true);
  for (let now = 10000; now < 18000 && h.rafs.size; now += 40) h.stepFrame(now);
  assert.equal(h.rafs.size, 0);
  api.dispose(); assert.equal(h.timers.size, 0); assert.equal(h.observers.size, 0);
});

test('ambientBreathing keeps horizon alive while visible, pauses when hidden, and cleans up on dispose', () => {
  const h = harness();
  const api = h.factory({ upstream: { rippleCore: h.upstream.rippleCore }, config: { ambientBreathing: true }, host: h.host, root: h.root });
  assert.equal(api.status().ambientBreathing, true);
  for (let now = 1000; now < 9000; now += 40) h.stepFrame(now);
  assert.equal(api.status().rippleAnimating, true);
  assert.ok(h.rafs.size > 0);
  h.doc.hidden = true; h.doc.dispatch('visibilitychange');
  assert.equal(api.status().rippleAnimating, false);
  assert.equal(h.rafs.size, 0);
  h.doc.hidden = false; h.doc.dispatch('visibilitychange');
  assert.equal(api.status().rippleAnimating, true);
  api.dispose();
  assert.equal(h.rafs.size, 0); assert.equal(h.timers.size, 0); assert.equal(h.observers.size, 0);
});

test('route switches animate main container and trigger mascot/ripple choreography without leaking timers', async () => {
  const h = harness(), main = h.make('main');
  h.doc.body.appendChild(main);
  let threadId = 'thread-1';
  h.host.getModelState = () => ({ model: 'gpt-5.5', running: false, threadId });
  const api = h.factory({ upstream: h.upstream, config: { glow: false }, host: h.host, root: h.root });
  await Promise.resolve(); await Promise.resolve();
  threadId = 'thread-2';
  h.changed();
  await Promise.resolve(); await Promise.resolve();
  assert.equal(main.classList.contains('codex-prism-route-enter'), true);
  api.dispose();
  assert.equal(main.classList.contains('codex-prism-route-enter'), false);
  assert.equal(h.timers.size, 0); assert.equal(h.rafs.size, 0); assert.equal(h.observers.size, 0);
});
