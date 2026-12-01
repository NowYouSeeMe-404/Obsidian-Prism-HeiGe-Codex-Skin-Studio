import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const packageRoot = fileURLToPath(new URL('../../', import.meta.url));
export const vendorModules = [
  ['dual-mascot-rig.js', 'mascotRig', '__agDualMascotRig'],
  ['motion-engine.js', 'motionEngine', '__agMotionEngine'],
  ['ripple-core.js', 'rippleCore', '__agCsRippleCore'],
  ['prism-rim-canvas.js', 'prismRimCanvas', '__agPrismRimCanvas'],
  ['stream-choreography.js', 'streamChoreography', '__agPrismStreamChoreography'],
  ['smooth-caret.js', 'smoothCaret', '__agPrismSmoothCaret'],
  ['conv-aura.js', 'convAura', '__agPrismConvAura'],
  ['vendor/periodic-picker/periodic-2d-style.js', 'periodic2dStyle', '__agPeriodic2dStyle'],
  ['vendor/periodic-picker/periodic-2d-view.js', 'periodic2dView', '__agPeriodic2dView'],
  ['vendor/effort-slider/upstream-client.js', 'effortSlider', 'AntigravityCodexEffortSlider'],
  ['vendor/periodic-picker/keyboard-3d-gl.js', 'keyboard3d', '__agPrismKeyboard3D'],
  ['vial-core.js', 'vialCore', '__agVialCore'],
];
export function compileStream(source, selectors) {
  if (!selectors || !['prose', 'conversation'].every(k => typeof selectors[k] === 'string' && selectors[k].length < 512)) throw new Error('Missing native stream selectors');
  const changes = [
    [`S_CV = '[data-testid="conversation-view"]'`, `S_CV = ${JSON.stringify(selectors.conversation)}`],
    [`const PROSE_SEL = '[data-testid="planner-response-text"],[data-testid="agent-response"] [data-markdown-root]';`, `const PROSE_SEL = ${JSON.stringify(selectors.prose)};`],
  ];
  for (const [before, after] of changes) {
    if (source.split(before).length !== 2) throw new Error('Stream source contract changed');
    source = source.replace(before, after);
  }
  return source;
}
export function compileSmoothCaret(source, editorSelector) {
  const before = `'[data-testid="agent-input-box"] [contenteditable="true"]'`;
  if (source.split(before).length !== 2) throw new Error('Smooth caret source contract changed');
  return source.replace(before, JSON.stringify(editorSelector));
}
export function compileConvAura(source, { conversation, running }) {
  const changes = [
    [`const CV_SEL = '[data-testid="conversation-view"]';`, `const CV_SEL = ${JSON.stringify(conversation)};`],
    [`'[data-testid="input-cancel-button"], [data-testid="stop-button"], [data-testid="cancel-button"], [data-testid="agent-loading"], [data-testid="thinking-collapsible-trigger"][data-op-thought-state="streaming"]'`, JSON.stringify(running)],
  ];
  for (const [before, after] of changes) {
    if (source.split(before).length !== 2) throw new Error('Conv aura source contract changed');
    source = source.replace(before, after);
  }
  return source;
}

// Stringified into the native renderer. No Node objects or host credentials cross this boundary.
function install(payload, factories, runVendors) {
  const root = window, doc = root.document;
  root.__codexPrismFull?.dispose();
  root.__codexPrismVisual?.dispose();
  root.__cpvHostTest?.dispose();
  const disposals = [], globals = new Map(), attributes = new Map(), properties = new Map();
  let disposed = false, host, engines, controls, studio, workbench, telemetry, current = payload.config;
  const element = doc.documentElement;
  const saveGlobal = key => { if (!globals.has(key)) globals.set(key, Object.getOwnPropertyDescriptor(root, key)); };
  const attr = (key, value) => { if (!attributes.has(key)) attributes.set(key, element.getAttribute(key)); element.setAttribute(key, value); };
  const property = (key, value) => { if (!properties.has(key)) properties.set(key, [element.style.getPropertyValue(key), element.style.getPropertyPriority(key)]); element.style.setProperty(key, value); };
  const pending = new Map(); let sequence = 0;
  function service(action, params = {}) {
    if (disposed) return Promise.reject(new Error('Prism runtime disposed'));
    if (pending.size >= 32) return Promise.reject(new Error('Prism request limit reached'));
    const id = ++sequence, message = JSON.stringify({ nonce: payload.nonce, id, action, params });
    if (message.length > 350000) return Promise.reject(new Error('Prism request too large'));
    return new Promise((resolve, reject) => {
      const timer = root.setTimeout(() => { pending.delete(id); reject(new Error('Prism service timed out')); }, 20000);
      pending.set(id, { resolve, reject, timer });
      try { root[payload.bindingName](message); } catch (error) { root.clearTimeout(timer); pending.delete(id); reject(error); }
    });
  }
  saveGlobal('__codexPrismReceive');
  root.__codexPrismReceive = message => {
    if (message?.nonce !== payload.nonce) return;
    const item = pending.get(message.id); if (!item) return;
    pending.delete(message.id); root.clearTimeout(item.timer);
    message.ok ? item.resolve(message.value) : item.reject(new Error(message.error || 'Prism service failed'));
  };
  function configForEngines(config) {
    return { ...config, mascots: config.mascot === false ? false : config.mascotSpec || 'crab',
      motion: config.motion === false ? 'off' : config.motion,
      ambientBreathing: config.ambientBreathing !== false,
      habitat: config.habitat === false ? false : config.habitatMode || 'auto',
      theme: config.theme === 'system' ? (root.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : ['crystal', 'alabaster', 'light', 'dawn'].includes(config.theme) ? 'light' : 'dark' };
  }
  function theme(config) {
    let name = config.theme;
    if (name === 'system') name = root.matchMedia('(prefers-color-scheme: light)').matches ? 'crystal' : 'obsidian';
    name = ({ light: 'crystal', dark: 'obsidian', prism: 'obsidian', dawn: 'alabaster', midnight: 'obsidian' })[name] || name;
    const palette = payload.palettes[name] || payload.palettes.obsidian;
    attr('data-cpv', name); attr('data-cpv-motion', String(config.motion !== false));
    attr('data-cpv-code-font', config.codeFont || 'default'); attr('data-cpv-corners', config.cornerRadius || 'balanced');
    attr('data-ag-cs-style', 'prism'); attr('data-ag-cs-theme', palette.colors.scheme); attr('data-ag-cs-palette', name);
    for (const [key, value] of Object.entries(palette.colors)) property(`--cpv-${key}`, value);
    property('--cpv-glow-intensity', String(Number.isFinite(config.glowIntensity) ? config.glowIntensity : .5));
    property('--ag-ambient-mul', config.glow === false ? '0' : String(Number.isFinite(config.glowIntensity) ? config.glowIntensity : .5));
    property('--cpv-radius', ({ sharp: '4px', balanced: '13px', soft: '22px' })[config.cornerRadius] || '13px');
    property('--cpv-code-font', ({ jetbrains: '"JetBrains Mono",Consolas,monospace', cascadia: '"Cascadia Code",Consolas,monospace', sfmono: '"SFMono-Regular","SF Mono",Consolas,monospace' })[config.codeFont] || 'ui-monospace,SFMono-Regular,Consolas,monospace');
    property('--cpv-fanren-bg', name === 'fanren' && payload.fanrenWallpaper ? `url("${payload.fanrenWallpaper}")` : 'none');
  }
  function update(config) {
    if (disposed) throw new Error('Prism runtime disposed');
    current = { ...current, ...config }; theme(current); host?.update?.(current);
    engines?.update(configForEngines(current)); controls?.update({ ...current, motion: current.motion === false ? 'off' : current.motion, modelControls: current.modelPicker !== 'off' }); studio?.update(current); workbench?.update(current); telemetry?.update(current);
    return current;
  }
  function dispose() {
    if (disposed) return; disposed = true;
    for (const instance of [telemetry, workbench, studio, controls, engines, host]) { try { instance?.dispose(); } catch {} }
    for (const cleanup of disposals.reverse()) { try { cleanup(); } catch {} }
    for (const item of pending.values()) { root.clearTimeout(item.timer); item.reject(new Error('Prism runtime disposed')); } pending.clear();
    for (const [key, value] of attributes) value === null ? element.removeAttribute(key) : element.setAttribute(key, value);
    for (const [key, [value, priority]] of properties) value ? element.style.setProperty(key, value, priority) : element.style.removeProperty(key);
    for (const [key, descriptor] of globals) descriptor ? Object.defineProperty(root, key, descriptor) : delete root[key];
    if (root.__codexPrismFull === api) delete root.__codexPrismFull;
  }
  const api = { update, dispose, service, get host() { return host; }, get engines() { return engines; }, get controls() { return controls; }, get studio() { return studio; }, get workbench() { return workbench; }, get telemetry() { return telemetry; },
    status: () => ({ version: 1, disposed, theme: current.theme, host: host?.status(), engines: engines?.status(), controls: controls?.status(), studio: studio?.status(), workbench: workbench?.status(), telemetry: telemetry?.status(), pending: pending.size }) };
  try {
    for (const key of [...payload.exports, '__agCodexEffortSliderDisableAutoBoot']) saveGlobal(key);
    root.__agCodexEffortSliderDisableAutoBoot = true;
    host = factories.host({ root, config: current });
    const upstream = runVendors(host);
    for (const css of payload.css) { const style = doc.createElement('style'); style.setAttribute('data-codex-prism-owned', 'stylesheet'); style.textContent = css; doc.head.appendChild(style); disposals.push(() => style.remove()); }
    theme(current);
    engines = factories.engines({ root, host, upstream, config: configForEngines(current) });
    controls = factories.controls({ root, host, upstream, config: { ...current, motion: current.motion === false ? 'off' : current.motion, modelControls: current.modelPicker !== 'off' } });
    studio = factories.studio({ root, host, service, config: current, onConfig: async value => {
      if (!disposed) update(value); return value;
    } });
    workbench = factories.workbench({ root, host, service, config: current });
    telemetry = factories.telemetry({ root, host, upstream, service, config: current });
    const media = root.matchMedia('(prefers-color-scheme: light)');
    const changed = () => { if (current.theme === 'system') update({}); };
    media.addEventListener('change', changed); disposals.push(() => media.removeEventListener('change', changed));
    root.__codexPrismFull = api;
    return api.status();
  } catch (error) { dispose(); throw error; }
}

export async function buildInjection({ bindingName, nonce, config = {}, rootDir = packageRoot } = {}) {
  if (!/^__codexPrismRpc_[a-f0-9]{16}$/.test(bindingName) || !/^[a-f0-9]{32}$/.test(nonce)) throw new Error('Invalid binding identity');
  const read = file => readFile(resolve(rootDir, file), 'utf8');
  const sources = await Promise.all(vendorModules.map(([file]) => read(`vendor/obsidian-prism/${file}`)));
  // Validate the immutable stream/caret/aura contracts before contacting the renderer.
  compileStream(sources[4], { prose: 'main', conversation: 'main' });
  compileSmoothCaret(sources[5], '[data-codex-composer][contenteditable="true"], .ProseMirror[contenteditable="true"]');
  compileConvAura(sources[6], { conversation: 'main', running: '[data-sidebar-indicator="working"]' });
  const [host, engines, controls, studio, workbench, telemetry, css, nativeCss, studioCss, workbenchCss, palettes] = await Promise.all([
    ...['host-adapter', 'original-engines', 'model-controls', 'studio', 'workbench', 'telemetry'].map(name => read(`src/browser/${name}.js`)),
    read('vendor/obsidian-prism/style.css'), read('tools/assets/prism.css'), read('src/browser/studio.css'), read('src/browser/workbench.css'), read('tools/assets/palettes.json'),
  ]);
  const scripts = sources.map((source, index) => {
    const [file, member, globalName] = vendorModules[index];
    if (member === 'streamChoreography') {
      const selectors = { prose: '[class*="MarkdownRoot"]:not(.rich-text-user-turn)', conversation: 'main' };
      const compiled = compileStream(source, selectors);
      return `if(host.streamSelectors?.prose!==${JSON.stringify(selectors.prose)} || host.streamSelectors?.conversation!==${JSON.stringify(selectors.conversation)}) throw new Error('Native stream mapping changed'); (function(module,exports,require){\n${compiled}\n})(undefined,undefined,undefined); upstream.${member}=window[${JSON.stringify(globalName)}]; upstream.streamSelectors={...host.streamSelectors};`;
    }
    if (member === 'smoothCaret') {
      const compiled = compileSmoothCaret(source, '[data-codex-composer][contenteditable="true"], .ProseMirror[contenteditable="true"]');
      return `(function(module,exports,require){\n${compiled}\n})(undefined,undefined,undefined); upstream.${member}=window[${JSON.stringify(globalName)}]; // ${file}\n`;
    }
    if (member === 'convAura') {
      const compiled = compileConvAura(source, { conversation: 'main', running: '[data-app-action-sidebar-thread-selected="true"][data-sidebar-indicator="working"]' });
      return `(function(module,exports,require){\n${compiled}\n})(undefined,undefined,undefined); upstream.${member}=window[${JSON.stringify(globalName)}]; // ${file}\n`;
    }
    return `(function(module,exports,require){\n${source}\n})(undefined,undefined,undefined); upstream.${member}=window[${JSON.stringify(globalName)}]; // ${file}\n`;
  }).join('\n');
  let fanrenWallpaper = null;
  try { const buf = await readFile(resolve(rootDir, 'tools/assets/fanren-hanli-4k.jpg')); fanrenWallpaper = `data:image/jpeg;base64,${buf.toString('base64')}`; } catch {}
  const payload = { bindingName, nonce, config, palettes: JSON.parse(palettes), css: [css, nativeCss, studioCss, workbenchCss], exports: vendorModules.map(m => m[2]), fanrenWallpaper };
  return `(${install.toString()})(${JSON.stringify(payload)}, {host:(${host}),engines:(${engines}),controls:(${controls}),studio:(${studio}),workbench:(${workbench}),telemetry:(${telemetry})}, function(host){const upstream={};${scripts}\nreturn upstream;})`;
}
