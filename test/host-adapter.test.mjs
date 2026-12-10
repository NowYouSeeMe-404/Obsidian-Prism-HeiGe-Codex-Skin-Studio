import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../src/browser/host-adapter.js', import.meta.url), 'utf8');
const factory = new vm.Script(`(${source})`).runInNewContext({ structuredClone, URL, Symbol });
const settle = () => new Promise(resolve => setTimeout(resolve, 15));
function fixture(config = {}) {
  let thread = 'local:one', disposed = 0;
  const fields = [], notifications = [], requests = [], observers = [], listeners = new Map();
  const props = { model: 'actual-model', reasoningEffort: 'low',
    models: [{ model: 'actual-model', displayName: 'Actual model', supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'high' }], defaultReasoningEffort: 'low' }], onSelectModel() {} };
  const power = { powerSelections: [], onSelectPower(value) { props.model = value.model; props.reasoningEffort = value.reasoningEffort; } };
  const trigger = { getBoundingClientRect: () => ({ width: 100 }), __reactFiberTest: { memoizedProps: props, return: { memoizedProps: power } } };
  const row = { getAttribute: key => ({ 'data-app-action-sidebar-thread-id': thread, 'data-app-action-sidebar-thread-host-id': 'host', 'data-sidebar-indicator': 'idle' })[key] };
  const lease = () => ({ [Symbol.dispose]() { disposed++; } });
  const manager = { dup() { return this; }, [Symbol.dispose]() { disposed++; },
    subscribe(options) { (options.type === 'thread' ? fields : notifications).push(options); return Promise.resolve(lease()); },
    async sendRequest(method) { requests.push(method); return { rateLimits: { primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: 1000 }, secondary: { usedPercent: 76, windowDurationMins: 10080, resetsAt: 2000 }, accountId: 'must-not-retain', credits: 'must-not-retain' }, accountId: 'must-not-retain' }; },
  };
  const nativeServices = { appServerManagers: { subscribe(hostId, listener) { assert.equal(hostId, 'host'); listener({ status: 'ready', manager }); return Promise.resolve(lease()); } } };
  const root = { document: { querySelector(selector) { return selector.includes('sidebar-thread-selected') ? row : null; }, querySelectorAll(selector) { return selector.includes('reasoning]') ? [trigger] : []; } },
    setTimeout, clearTimeout, requestAnimationFrame: fn => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout,
    MutationObserver: class { constructor(fn) { observers.push(fn); } observe() {} disconnect() {} },
    location: { origin: 'app://-' }, addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: name => listeners.delete(name) };
  const api = factory({ root, nativeServices, config });
  return { api, props, fields, notifications, requests, listeners, disposals: () => disposed,
    switchThread(value) { thread = value; observers[0]([{ target: {}, type: 'attributes' }]); } };
}

test('native subscriptions sanitize quota data and retain current context separately from cumulative usage', async () => {
  const f = fixture(); await settle();
  assert.equal(f.api.status().nativeConnected, true);
  assert.deepEqual(f.requests, ['account/rateLimits/read']);
  assert.equal(f.api.getTelemetry().rateLimits.primary.usedPercent, 25);
  assert.doesNotMatch(JSON.stringify(f.api.getTelemetry()), /accountId|credits|must-not-retain/);
  f.fields[0].listener({ total: { totalTokens: 1000000 }, last: { totalTokens: 12000 }, modelContextWindow: 200000, secret: 'never' });
  await settle();
  assert.equal(f.api.getTelemetry().tokenUsage.last.totalTokens, 12000);
  assert.equal(f.api.getTelemetry().tokenUsage.modelContextWindow, 200000);
  assert.doesNotMatch(JSON.stringify(f.api.getTelemetry()), /never|secret/);
  f.api.dispose(); assert.ok(f.disposals() >= 3); assert.equal(f.listeners.size, 0);
});
test('telemetry off creates no native subscriptions and releases collection immediately when disabled', async () => {
  const f = fixture({ telemetry: false }); await settle();
  assert.equal(f.fields.length, 0); assert.equal(f.requests.length, 0);
  assert.equal(f.api.status().nativeConnected, false);
  f.api.update({ telemetry: true }); await settle();
  assert.equal(f.fields.length, 1); assert.equal(f.requests.length, 1);
  f.api.update({ telemetry: false });
  assert.equal(f.api.status().nativeConnected, false); assert.ok(f.disposals() >= 3);
  f.fields[0].listener({ last: { totalTokens: 999 }, modelContextWindow: 1000 });
  assert.equal(f.api.getTelemetry().tokenUsage, null); assert.equal(f.api.getTelemetry().rateLimits, null);
  f.api.dispose();
});

test('thread switches release old leases and reject stale callbacks and foreign window notifications', async () => {
  const f = fixture(); await settle(); const old = f.fields[0];
  f.switchThread('local:two'); await settle();
  assert.equal(f.fields[1].key.threadId, 'local:two');
  assert.ok(f.disposals() >= 3);
  old.listener({ last: { totalTokens: 999 }, modelContextWindow: 1000 });
  assert.equal(f.api.getTelemetry().tokenUsage, null);
  f.listeners.get('message')({ source: {}, origin: 'app://-', data: { type: 'mcp-notification', hostId: 'host', method: 'account/rateLimits/updated', params: { primary: { usedPercent: 99 } } } });
  assert.equal(f.api.getTelemetry().rateLimits.primary.usedPercent, 25);
  f.fields[1].listener({ last: { totalTokens: 12 }, modelContextWindow: 200 });
  assert.equal(f.api.getTelemetry().tokenUsage.last.totalTokens, 12);
  f.api.dispose();
});

test('model and effort choices use native callbacks, verify results, and reject unsupported tiers', async () => {
  const f = fixture(); await settle();
  assert.equal((await f.api.listModels())[0].id, 'actual-model');
  await assert.rejects(f.api.selectEffort('invented-tier'), /not supported/);
  assert.equal(f.props.reasoningEffort, 'low');
  assert.equal((await f.api.selectEffort('high')).effort, 'high');
  assert.equal((await f.api.selectEffort('low')).effort, 'low');
  f.props.reasoningEffortDisabled = true;
  await assert.rejects(f.api.selectEffort('high'), /disabled/);
  f.api.dispose();
  await assert.rejects(f.api.selectEffort('high'), /disposed/);
});
