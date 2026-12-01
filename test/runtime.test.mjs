import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import vm from 'node:vm';
import { compileStream, buildInjection, vendorModules } from '../src/core/loader.mjs';
import { acquireLock, createRpcHandler, RPC_ACTIONS, startDaemon } from '../src/core/daemon.mjs';

const bindingName = '__codexPrismRpc_0123456789abcdef', nonce = '0123456789abcdef0123456789abcdef';
async function temp(t) { const dir = await mkdtemp(join(tmpdir(), 'prism-runtime-')); t.after(() => rm(dir, { recursive: true, force: true })); return dir; }
const stream = `var S_CV = '[data-testid="conversation-view"]'; const PROSE_SEL = '[data-testid="planner-response-text"],[data-testid="agent-response"] [data-markdown-root]';`;
const smoothCaretStub = `var ED_SEL = '[data-testid="agent-input-box"] [contenteditable="true"]';`;
const convAuraStub = `const CV_SEL = '[data-testid="conversation-view"]'; const RUNNING_SEL = '[data-testid="input-cancel-button"], [data-testid="stop-button"], [data-testid="cancel-button"], [data-testid="agent-loading"], [data-testid="thinking-collapsible-trigger"][data-op-thought-state="streaming"]';`;

test('guarded stream compilation rejects missing, duplicate and invalid contracts', () => {
  const selectors = { prose: '[class*="MarkdownRoot"]', conversation: 'main' };
  assert.match(compileStream(stream, selectors), /S_CV = "main"/);
  assert.throws(() => compileStream(stream.replace('S_CV', 'CHANGED'), selectors), /contract/);
  assert.throws(() => compileStream(stream + stream, selectors), /contract/);
  assert.throws(() => compileStream(stream, {}), /selectors/);
});

async function fixture(dir) {
  const put = async (file, content) => { const path = join(dir, file); await mkdir(dirname(path), { recursive: true }); await writeFile(path, content); };
  for (const [file, key, globalName] of vendorModules) {
    const prefix = key === 'streamChoreography' ? stream : key === 'smoothCaret' ? smoothCaretStub : key === 'convAura' ? convAuraStub : '';
    await put(`vendor/obsidian-prism/${file}`, `${prefix}\nif(typeof module !== 'undefined') throw Error('Wrong branch'); globalThis[${JSON.stringify(globalName)}]={key:${JSON.stringify(key)}};`);
  }
  const selectors = { prose: '[class*="MarkdownRoot"]:not(.rich-text-user-turn)', conversation: 'main' };
  await put('src/browser/host-adapter.js', `({root})=>({streamSelectors:${JSON.stringify(selectors)},status:()=>({alive:true}),dispose:()=>root.events.push('host')})`);
  for (const name of ['original-engines', 'model-controls', 'studio', 'workbench', 'telemetry']) await put(`src/browser/${name}.js`, `({root,config})=>{root.events.push(${JSON.stringify(name)}); if(root.fail === ${JSON.stringify(name)}) throw Error('Factory failure'); return {update:v=>root.updates.push(v),status:()=>({alive:true}),dispose:()=>root.events.push(${JSON.stringify('dispose-' + name)})}}`);
  for (const name of ['vendor/obsidian-prism/style.css', 'tools/assets/prism.css', 'src/browser/studio.css', 'src/browser/workbench.css']) await put(name, '/* fixture stylesheet */');
  await put('tools/assets/palettes.json', JSON.stringify({ obsidian: { colors: { scheme: 'dark', accent: '#123456' } }, crystal: { colors: { scheme: 'light', accent: '#abcdef' } } }));
}
function realm() {
  const attributes = new Map([['data-cpv', 'existing']]), properties = new Map([['--cpv-accent', ['red', 'important']]]), styles = new Set();
  const root = { events: [], updates: [], setTimeout, clearTimeout, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
  root.document = { documentElement: { getAttribute: k => attributes.get(k) ?? null, setAttribute: (k, v) => attributes.set(k, v), removeAttribute: k => attributes.delete(k), style: {
    getPropertyValue: k => properties.get(k)?.[0] || '', getPropertyPriority: k => properties.get(k)?.[1] || '', setProperty: (k, v, p) => properties.set(k, [v, p || '']), removeProperty: k => properties.delete(k),
  } }, createElement: () => ({ setAttribute() {}, remove() { styles.delete(this); } }), head: { appendChild: el => styles.add(el) } };
  root.window = root; root.globalThis = root; root[bindingName] = () => {};
  return { root, attributes, properties, styles, context: vm.createContext(root) };
}

test('loader executes browser exports; reinjection, config update and rollback restore ownership', async t => {
  const dir = await temp(t); await fixture(dir);
  const expression = await buildInjection({ rootDir: dir, bindingName, nonce, config: { theme: 'obsidian', motion: false } });
  new vm.Script(expression);
  const r = realm();
  vm.runInContext(expression, r.context);
  assert.equal(r.styles.size, 4); assert.equal(r.root.__codexPrismFull.status().host.alive, true);
  assert.equal(r.root.__agCsRippleCore.key, 'rippleCore');
  assert.equal(r.root.__agCodexEffortSliderDisableAutoBoot, true);
  r.root.__codexPrismFull.update({ theme: 'crystal' });
  assert.equal(r.attributes.get('data-cpv'), 'crystal');
  assert.ok(r.root.updates.some(v => v.motion === 'off'));
  vm.runInContext(expression, r.context); assert.equal(r.styles.size, 4);
  r.root.__codexPrismFull.dispose(); r.root.__codexPrismFull?.dispose();
  assert.equal(r.styles.size, 0); assert.equal(r.root.__agCsRippleCore, undefined);
  assert.equal(r.root.__agCodexEffortSliderDisableAutoBoot, undefined);
  assert.equal(r.attributes.get('data-cpv'), 'existing'); assert.deepEqual(r.properties.get('--cpv-accent'), ['red', 'important']);
  r.root.fail = 'studio'; assert.throws(() => vm.runInContext(expression, r.context), /Factory failure/);
  assert.equal(r.styles.size, 0); assert.equal(r.root.__agCsRippleCore, undefined); assert.equal(r.root.__codexPrismReceive, undefined);
});

test('renderer Promise bridge bounds requests, authenticates replies and rejects pending calls on disposal', async t => {
  const dir = await temp(t); await fixture(dir); const r = realm(); const sent = [];
  r.root[bindingName] = text => sent.push(JSON.parse(text));
  vm.runInContext(await buildInjection({ rootDir: dir, bindingName, nonce }), r.context);
  const promise = r.root.__codexPrismFull.service('config.get');
  r.root.__codexPrismReceive({ nonce: 'bad', id: sent[0].id, ok: true, value: 'wrong' });
  r.root.__codexPrismReceive({ nonce, id: sent[0].id, ok: true, value: 'right' });
  assert.equal(await promise, 'right');
  const pending = r.root.__codexPrismFull.service('config.get');
  const requests = [pending, ...Array.from({ length: 31 }, () => r.root.__codexPrismFull.service('config.get'))];
  await assert.rejects(r.root.__codexPrismFull.service('config.get'), /limit/);
  const checks = requests.map(p => assert.rejects(p, /disposed/));
  r.root.__codexPrismFull.dispose(); await Promise.all(checks);
});

test('RPC denies file grants, fake telemetry, wrong contexts, oversized input and secret error leakage', async () => {
  const calls = [], replies = [];
  const handler = await createRpcHandler({ connection: { command: async (_, params) => replies.push(params) },
    service: { dispatch: async (action, params) => { calls.push([action, params]); if (params.fail) throw Error('secret-token'); return { ok: true }; } }, bindingName, nonce, contextAllowed: id => id === 7 });
  const event = (action, params = {}, id = 1) => ({ name: bindingName, executionContextId: 7, payload: JSON.stringify({ nonce, id, action, params }) });
  assert.equal(RPC_ACTIONS.includes('files.register'), false); assert.equal(RPC_ACTIONS.includes('usage.record'), false);
  await handler.handle(event('files.register')); await handler.handle(event('usage.record', {}, 2));
  assert.equal(calls.length, 0); assert.match(replies[0].expression, /unavailable/);
  await handler.handle({ ...event('config.get'), executionContextId: 8 });
  await handler.handle({ ...event('config.get'), payload: 'x'.repeat(350001) }); assert.equal(calls.length, 0);
  await handler.handle(event('config.get', { fail: true }, 3)); assert.equal(calls.length, 1);
  assert.doesNotMatch(replies.at(-1).expression, /secret-token/); assert.equal(replies.at(-1).contextId, 7);
  handler.close(); await handler.handle(event('config.get')); assert.equal(calls.length, 1);
});

test('singleton refuses live and stale locks and releases only owned lock', async t => {
  const dir = await temp(t), release = await acquireLock(dir);
  await assert.rejects(acquireLock(dir), /already running/);
  await release(); const again = await acquireLock(dir); await again();
  await writeFile(join(dir, 'daemon.lock'), JSON.stringify({ pid: 2147483647, token: 'stale' }));
  await assert.rejects(acquireLock(dir), /stale/);
});

test('daemon attaches top context, reinjects after navigation, records only changed trusted usage, restores on stop', async t => {
  const dir = await temp(t), connections = [], calls = []; let bridgeOptions;
  class Connection {
    constructor() { this.listeners = new Map(); this.closed = false; this.expressions = []; connections.push(this); }
    async open() {}
    on(name, callback) { this.listeners.set(name, callback); return () => this.listeners.delete(name); }
    emit(name, params) { this.listeners.get(name)?.(params); }
    async command(name) {
      if (name === 'Page.getFrameTree') return { frameTree: { frame: { id: 'top' } } };
      if (name === 'Runtime.enable') { this.emit('Runtime.executionContextCreated', { context: { id: 1, origin: 'app://-', auxData: { isDefault: true, frameId: 'top' } } }); this.emit('Runtime.executionContextCreated', { context: { id: 2, origin: 'app://-', auxData: { isDefault: true, frameId: 'child' } } }); }
      return {};
    }
    async evaluate(expression) { this.expressions.push(expression); if (expression.includes('usageSnapshot')) return { context: { used: 12, limit: 100 } }; return true; }
    close() { this.closed = true; }
  }
  const daemon = await startDaemon({ stateDir: dir, pollMs: 100, Connection,
    discoverImpl: async () => [{ id: 'window', url: 'app://-/index.html', webSocketDebuggerUrl: 'ws://127.0.0.1:9341/devtools/page/window' }],
    serviceFactory: async () => ({ dispatch: async (a, p) => { calls.push([a, p]); return {}; }, close: async () => {} }),
    injectionBuilder: async options => { bridgeOptions = options; return 'INSTALL_PRISM'; },
  });
  t.after(() => daemon.stop());
  assert.equal(daemon.status().installed, 1);
  const c = connections[0];
  const event = executionContextId => ({ name: bridgeOptions.bindingName, executionContextId, payload: JSON.stringify({ nonce: bridgeOptions.nonce, id: 5, action: 'config.get' }) });
  // Install and sampling both read config; compare RPC side effects to the observed baseline.
  const configReads = calls.filter(([a]) => a === 'config.get').length;
  c.emit('Runtime.bindingCalled', event(2)); assert.equal(calls.filter(([a]) => a === 'config.get').length, configReads);
  c.emit('Runtime.bindingCalled', event(1)); assert.equal(calls.filter(([a]) => a === 'config.get').length, configReads + 1);
  c.emit('Runtime.executionContextsCleared', {}); c.emit('Page.frameNavigated', { frame: { id: 'top', url: 'app://-/index.html' } });
  c.emit('Runtime.bindingCalled', event(1)); assert.equal(calls.filter(([a]) => a === 'config.get').length, configReads + 1);
  await new Promise(resolve => setTimeout(resolve, 140));
  assert.equal(c.expressions.filter(s => s === 'INSTALL_PRISM').length, 2);
  assert.equal(calls.filter(([a]) => a === 'usage.record').length, 1);
  await daemon.stop(); assert.equal(c.closed, true); assert.ok(c.expressions.some(s => s.includes('dispose')));
  assert.equal(JSON.parse(await readFile(join(dir, 'status.json'), 'utf8')).running, false);
  const unlock = await acquireLock(dir); await unlock();
});

test('telemetry off prevents CDP sampling and history writes at startup and after disabling', async t => {
  const dir = await temp(t), calls = [], expressions = [], installed = [];
  let telemetry = false, used = 12;
  class Connection {
    constructor() { this.closed = false; }
    async open() {}
    on() { return () => {}; }
    async command(name) { return name === 'Page.getFrameTree' ? { frameTree: { frame: { id: 'top' } } } : {}; }
    async evaluate(expression) {
      expressions.push(expression);
      return expression.includes('usageSnapshot') ? { context: { used, limit: 100 } } : true;
    }
    close() { this.closed = true; }
  }
  const daemon = await startDaemon({ stateDir: dir, pollMs: 100, Connection,
    discoverImpl: async () => [{ id: 'window', url: 'app://-/index.html', webSocketDebuggerUrl: 'ws://127.0.0.1:9341/devtools/page/window' }],
    serviceFactory: async () => ({ dispatch: async (action, params) => { calls.push([action, params]); return action === 'config.get' ? { telemetry } : {}; }, close: async () => {} }),
    injectionBuilder: async options => { installed.push(options.config); return 'INSTALL_PRISM'; },
  });
  t.after(() => daemon.stop());
  const samples = () => expressions.filter(value => value.includes('usageSnapshot')).length;
  const records = () => calls.filter(([action]) => action === 'usage.record').length;
  const configReads = () => calls.filter(([action]) => action === 'config.get').length;
  const until = async predicate => {
    const deadline = Date.now() + 2000;
    while (!predicate() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(predicate(), 'Daemon did not reach the expected sampling state');
  };
  assert.equal(daemon.status().installed, 1); assert.equal(installed[0].telemetry, false);
  assert.equal(samples(), 0); assert.equal(records(), 0);
  const initialReads = configReads(); await until(() => configReads() >= initialReads + 2);
  assert.equal(samples(), 0); assert.equal(records(), 0);
  telemetry = true; await until(() => records() === 1);
  assert.equal(samples(), 1); assert.equal(calls.find(([action]) => action === 'usage.record')[1].context.used, 12);
  telemetry = false; used = 50;
  const enabledSamples = samples(), enabledRecords = records(), enabledReads = configReads();
  await until(() => configReads() >= enabledReads + 2);
  assert.equal(samples(), enabledSamples); assert.equal(records(), enabledRecords);
  await daemon.stop();
});
