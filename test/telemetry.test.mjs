import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { createSettingsMiniDom } from '../vendor/obsidian-prism/test/helpers/mini-dom.mjs';
const source = await readFile(new URL('../src/browser/telemetry.js', import.meta.url), 'utf8');
const factory = new vm.Script(`(${source})`).runInNewContext();
const settle = () => new Promise(resolve => setImmediate(resolve));
function fixture(initial = {}, create = factory) {
  const { doc } = createSettingsMiniDom();
  let telemetry = initial, notify, option, mounts = 0, disposals = 0;
  const listeners = new Map(), frames = new Map(); let next = 0;
  doc.addEventListener = (name, fn) => listeners.set(`doc:${name}`, fn);
  doc.removeEventListener = name => listeners.delete(`doc:${name}`);
  const root = { document: doc, innerWidth: 1200, innerHeight: 900,
    requestAnimationFrame(fn) { frames.set(++next, fn); return next; }, cancelAnimationFrame(id) { frames.delete(id); },
    addEventListener(name, fn) { listeners.set(name, fn); }, removeEventListener(name) { listeners.delete(name); },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
  const host = { getComposer: () => ({ getBoundingClientRect: () => ({ left: 200, right: 1100, top: 700, width: 900 }) }),
    getTelemetry: () => structuredClone(telemetry), async getModelState() { return { running: false }; },
    subscribe(fn) { notify = fn; return () => { notify = null; }; } };
  const upstream = { vialCore: { mountPhysicalWaterVial(_canvas, options) { option = options; mounts++; return { step() {}, isSettled: () => true, getDebugState: () => ({ rendererMode: '2d', maxTokens: options.getState().maxTokens }), dispose() { disposals++; } }; } } };
  const api = create({ root, host, upstream });
  return { api, doc, root, host, frames, listeners, mounts: () => mounts, disposals: () => disposals, option: () => option,
    set(value) { telemetry = value; notify?.(); } };
}
test('unknown context never mounts the upstream renderer or invents a token capacity', async () => {
  const f = fixture(); await settle(); f.api.open();
  assert.equal(f.mounts(), 0); assert.equal(f.api.status().context.limit, null);
  assert.match(f.doc.getElementById('codex-prism-telemetry-button').textContent, /CTX —/);
  assert.doesNotMatch(f.doc.getElementById('codex-prism-telemetry').textContent, /512/);
  f.api.dispose(); assert.equal(f.frames.size, 0); assert.equal(f.listeners.size, 0);
});
test('vial uses actual last-turn tokens and native capacity, and releases GPU/animation on close', async () => {
  const f = fixture({ tokenUsage: { total: { totalTokens: 9000000 }, last: { totalTokens: 12000 }, modelContextWindow: 200000 }, rateLimits: { primary: { usedPercent: 25, windowDurationMins: 300 }, secondary: { usedPercent: 70, windowDurationMins: 10080 } } });
  await settle(); f.api.open();
  assert.equal(f.mounts(), 1); assert.equal(f.option().getState().maxTokens, 200000);
  assert.equal(f.option().getState().fill, .06);
  assert.equal(f.api.status().context.used, 12000);
  assert.match(f.doc.getElementById('codex-prism-telemetry-button').textContent, /CTX 6% · 5h 75%/);
  f.api.close(); assert.equal(f.disposals(), 1); assert.equal(f.frames.size, 0);
  f.api.open(); assert.equal(f.mounts(), 2);
  f.set({ tokenUsage: null }); await settle(); assert.equal(f.disposals(), 2);
  assert.equal(f.api.status().vial, null); f.api.dispose();
});
test('quota windows use actual durations and forecasts reset across hosts, reset dates, and consumption drops', async () => {
  let now = 1700000000000, hostId = 'one';
  class Clock extends Date { static now() { return now; } }
  const create = new vm.Script(`(${source})`).runInNewContext({ Date: Clock });
  const data = (usedPercent, resetsAt = 1701000000) => ({ rateLimits: { primary: { usedPercent, windowDurationMins: 60, resetsAt } } });
  const f = fixture(data(10), create); f.host.getThread = () => ({ hostId }); await settle();
  assert.match(f.doc.getElementById('codex-prism-telemetry-button').textContent, /1h 90%/);
  now += 120000; f.set(data(20)); await settle();
  assert.match(f.doc.getElementById('codex-prism-telemetry').textContent, /At observed pace/);
  hostId = 'two'; now += 120000; f.set(data(30)); await settle();
  assert.doesNotMatch(f.doc.getElementById('codex-prism-telemetry').textContent, /At observed pace/);
  now += 120000; f.set(data(40)); await settle();
  assert.match(f.doc.getElementById('codex-prism-telemetry').textContent, /At observed pace/);
  now += 120000; f.set(data(50, 1702000000)); await settle();
  assert.doesNotMatch(f.doc.getElementById('codex-prism-telemetry').textContent, /At observed pace/);
  now += 120000; f.set(data(60, 1702000000)); await settle();
  assert.match(f.doc.getElementById('codex-prism-telemetry').textContent, /At observed pace/);
  now += 120000; f.set(data(5, 1702000000)); await settle();
  assert.doesNotMatch(f.doc.getElementById('codex-prism-telemetry').textContent, /At observed pace/);
  f.api.dispose();
});
test('disable closes the panel and removes the active vial without affecting native composer', async () => {
  const f = fixture({ tokenUsage: { last: { totalTokens: 1000 }, modelContextWindow: 10000 } });
  await settle(); f.api.open(); f.api.update({ telemetry: false });
  assert.equal(f.doc.getElementById('codex-prism-telemetry').hidden, true);
  assert.equal(f.doc.getElementById('codex-prism-telemetry-button').hidden, true);
  assert.equal(f.disposals(), 1); f.api.dispose(); f.api.dispose();
  assert.equal(f.doc.getElementById('codex-prism-telemetry'), null);
});
