import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { createSettingsMiniDom } from '../vendor/obsidian-prism/test/helpers/mini-dom.mjs';

const require = createRequire(import.meta.url);
const source = await readFile(new URL('../src/browser/model-controls.js', import.meta.url), 'utf8');
const factory = new vm.Script(`(${source})`).runInNewContext();
const settle = () => new Promise(resolve => setImmediate(resolve));
const initialModels = [
  { id: 'native-a', label: 'Native A', supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'high' }] },
  { id: 'native-b', label: 'Native B', supportedReasoningEfforts: [{ reasoningEffort: 'future-tier' }] },
];
function fixture(upstream = {}, config = {}) {
  const { doc } = createSettingsMiniDom();
  const create = doc.createElement.bind(doc);
  doc.createElement = tag => { const el = create(tag); el.dataset = {}; el.focus = () => { doc.activeElement = el; }; return el; };
  doc.createElementNS = (_ns, tag) => doc.createElement(tag);
  let current = { model: 'native-a', effort: 'low' }, models = structuredClone(initialModels), notify;
  let subscriptions = 0, nativeClicks = 0;
  const calls = [];
  const host = {
    async listModels() { return models; }, async getModelState() { return { ...current }; },
    async selectModel(id) { calls.push(['model', id]); current = { model: id, effort: id === 'native-b' ? 'future-tier' : 'low' }; return { ...current }; },
    async selectEffort(effort) { calls.push(['effort', effort]); current = { ...current, effort }; return { ...current }; },
    getModelTrigger() { return { click() { nativeClicks++; } }; },
    subscribe(fn) { notify = fn; subscriptions++; return () => { subscriptions--; notify = null; }; },
  };
  const root = { document: doc, setTimeout, clearTimeout, matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) };
  const api = factory({ host, root, upstream, config });
  return { api, doc, host, calls, root, setModels: value => { models = value; }, setState: value => { current = value; },
    notify: () => notify?.(), subscriptions: () => subscriptions, nativeClicks: () => nativeClicks };
}

test('maps only live models and exact native tiers; validates selections before host mutation', async () => {
  const f = fixture(); await settle();
  assert.deepEqual(Array.from(f.api.status().modelIds), ['native-a', 'native-b']);
  assert.deepEqual(Array.from(f.api.status().efforts), ['low', 'high']);
  assert.equal(await f.api.selectModel('invented-model'), false);
  assert.equal(await f.api.selectEffort('xhigh'), false); assert.equal(f.calls.length, 0);
  assert.equal(await f.api.selectEffort('high'), true); assert.equal(f.api.status().effort, 'high');
  assert.equal(await f.api.selectModel('native-b'), true);
  assert.deepEqual(Array.from(f.api.status().efforts), ['future-tier']);
  assert.equal(f.api.status().effort, 'future-tier');
  f.api.dispose();
});

test('host selection mismatch recovers actual state and leaves controls retryable', async () => {
  const f = fixture(); await settle();
  f.host.selectEffort = async () => ({ model: 'native-a', effort: 'low' });
  assert.equal(await f.api.selectEffort('high'), false);
  assert.equal(f.api.status().effort, 'low'); assert.match(f.api.status().error, /not verified/);
  assert.equal(f.api.status().busy, false);
  f.host.selectEffort = async effort => ({ model: 'native-a', effort });
  assert.equal(await f.api.selectEffort('high'), true); assert.equal(f.api.status().error, null);
  f.api.dispose();
});

test('disable and disposal invalidate pending reads and detach host subscriptions', async () => {
  const f = fixture(); await settle();
  let resolve;
  f.host.listModels = () => new Promise(r => { resolve = r; });
  const pending = f.api.refresh();
  f.api.update({ enabled: false }); resolve(initialModels); await pending;
  assert.equal(f.api.status().renderer, 'unmounted'); assert.equal(f.subscriptions(), 0);
  assert.equal(f.doc.getElementById('codex-prism-model-panel'), null);
  f.api.dispose(); f.api.dispose(); assert.equal(f.api.status().disposed, true);
});

test('disposal during selection prevents late DOM/state resurrection', async () => {
  const f = fixture(); await settle(); let resolve;
  f.host.selectModel = () => new Promise(r => { resolve = r; });
  const pending = f.api.selectModel('native-b');
  f.api.dispose(); resolve({ model: 'native-b', effort: 'future-tier' });
  assert.equal(await pending, false); assert.equal(f.api.status().model, null);
  assert.equal(f.doc.getElementById('codex-prism-model-button'), null);
});

test('deduplicates native IDs/tiers, tolerates absent capability, and native fallback remains callable', async () => {
  const f = fixture(); await settle();
  f.setModels([{ ...initialModels[0], supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'low' }] }, initialModels[0], null]);
  await f.api.refresh(); assert.equal(f.api.status().modelIds.length, 1); assert.equal(f.api.status().efforts.length, 1);
  await f.api.open();
  f.doc.getElementById('codex-prism-model-panel').querySelectorAll('button').find(b => b.textContent === 'Native selector').click();
  assert.equal(f.nativeClicks(), 1); assert.equal(f.api.status().open, false);
  f.setModels([]); await f.api.refresh(); assert.equal(f.api.status().modelIds.length, 0);
  assert.equal(await f.api.selectEffort('low'), false); f.api.dispose();
});

test('actual upstream 2D renderer consumes only injected native catalog, with no 512K claim', async () => {
  const upstream = {
    periodic2dView: require('../vendor/obsidian-prism/vendor/periodic-picker/periodic-2d-view.js'),
    periodic2dStyle: require('../vendor/obsidian-prism/vendor/periodic-picker/periodic-2d-style.js'),
  };
  const f = fixture(upstream); await settle(); await f.api.open();
  assert.equal(f.api.status().renderer, 'upstream-2d');
  const panel = f.doc.getElementById('codex-prism-model-panel');
  assert.equal(panel.querySelectorAll('.ag-pp2d-cell').length, 2);
  assert.match(panel.textContent, /Native A/); assert.doesNotMatch(panel.textContent, /Gemini|512K/);
  panel.querySelectorAll('.ag-pp2d-cell')[1].click(); await settle();
  assert.equal(f.api.status().model, 'native-b');
  f.api.dispose(); assert.equal(f.doc.getElementById(upstream.periodic2dStyle.STYLE_ID), null);
});

test('slider seat uses verified native tiers and handles asynchronous host failure', async () => {
  let seat, unmounts = 0;
  const f = fixture({ effortSlider: { mountCodexEffortSlider(opts) { seat = opts.seat; return { refresh() {}, unmount() { unmounts++; } }; } } });
  await settle(); await f.api.open(); assert.equal(f.api.status().originalEffortSlider, true);
  assert.deepEqual(Array.from(seat._read().effortLevels, e => e.effort), ['low', 'high']);
  f.host.selectEffort = async () => { throw new Error('native failure'); };
  seat.selectEffort({ effort: 'high' }); await settle();
  assert.equal(seat._read().currentEffort, 'low'); assert.match(f.api.status().error, /not verified/);
  f.api.dispose(); assert.ok(unmounts >= 1);
});

test('3D adapter supplies real slots and explicit deck data; close releases renderer', async () => {
  let options, lastState, disposals = 0;
  const f = fixture({ keyboard3d: { createKeyboard3DRenderer(opts) {
    options = opts;
    return { setState(value) { lastState = value; }, dispose() { disposals++; },
      pick() { return { kind: 'key', slotZ: 1001 }; } };
  } } }, { modelPicker: '3d' });
  await settle(); await f.api.open();
  assert.equal(f.api.status().renderer, 'upstream-3d');
  assert.equal(options.enableAuxPad, false);
  assert.deepEqual(Array.from(options.slots, s => s.modelId), ['native-a', 'native-b']);
  assert.equal(lastState.deckInfo.title, 'Native A'); assert.equal(lastState.reducedMotion, true);
  assert.equal(lastState.deckInfo.levels.length, 2);
  f.doc.getElementById('codex-prism-model-panel').querySelector('canvas').click(); await settle();
  assert.equal(f.api.status().model, 'native-b');
  f.api.close(); assert.ok(disposals >= 1); assert.equal(f.api.status().renderer, 'native-list'); f.api.dispose();
});

test('unchanged upstream effort renderer can mount and dispose against the native seat', async () => {
  const f = fixture({ effortSlider: require('../vendor/obsidian-prism/vendor/effort-slider/upstream-client.js') });
  await settle(); await f.api.open();
  assert.equal(f.api.status().originalEffortSlider, true);
  assert.ok(f.doc.getElementById('codex-prism-model-panel').querySelector('.ces-root'));
  f.api.close(); assert.equal(f.api.status().originalEffortSlider, false); f.api.dispose();
});
