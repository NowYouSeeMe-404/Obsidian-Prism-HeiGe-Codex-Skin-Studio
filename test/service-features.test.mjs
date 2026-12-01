import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { createPrismService } from '../src/service/index.mjs';

async function fixture(t, options = {}) {
  const stateDir = await mkdtemp(join(tmpdir(), 'prism-features-'));
  const service = await createPrismService({ stateDir, ...options });
  t.after(async () => { await service.close(); await rm(stateDir, { recursive: true, force: true }); });
  return { stateDir, service, call: (action, params) => service.dispatch(action, params) };
}

test('expanded settings round trip and invalid patches are atomic', async t => {
  const { call } = await fixture(t);
  const patch = { theme: 'crystal', modelPicker: '3d', effortSlider: false, telemetry: false,
    glow: true, glowIntensity: 0, mascotSpec: 'r:c2,k1+m', habitatMode: 'starjar',
    translationMode: 'bilingual', codeFont: 'cascadia', cornerRadius: 'soft', followSystem: false, language: 'zh-TW' };
  const settings = await call('config.patch', patch);
  for (const [key, value] of Object.entries(patch)) assert.equal(settings[key], value);
  for (const invalid of [{ glowIntensity: NaN }, { glowIntensity: 1.01 }, { modelPicker: 'fake' },
    { mascotSpec: 'r:c4,k4' }, { mascotSpec: 'r:c1,c1' }, { habitat: 'true' }, { apiKey: 'private' }]) {
    await assert.rejects(call('config.patch', invalid));
    assert.deepEqual(await call('config.get'), settings);
  }
  settings.theme = 'dark';
  assert.equal((await call('config.get')).theme, 'crystal');
  const exported = await call('config.export');
  await call('config.patch', { theme: 'dark' });
  assert.deepEqual(await call('config.import', exported), exported);
  await call('config.import', { config: { theme: 'warm' } });
  assert.equal((await call('config.get')).modelPicker, '2d');
});

test('partition creation validates explicitly supplied optional colors', async t => {
  const { call } = await fixture(t);
  for (const color of ['', null, 0, false]) await assert.rejects(call('partitions.create', { name: 'Invalid color', color }));
  assert.equal((await call('partitions.list')).items.length, 0);
});

test('OpenAI translation sends only supplied text and keeps credentials memory only', async t => {
  let request;
  const { stateDir, call } = await fixture(t, { translationFetch: async (url, opts) => {
    request = { url, ...opts }; return new Response(JSON.stringify({ choices: [{ message: { content: '你好' } }] }));
  } });
  await assert.rejects(call('translation.configure', { endpoint: 'http://127.0.0.1:12345/v1/chat/completions', protocol: 'openai' }));
  const status = await call('translation.configure', { endpoint: 'http://127.0.0.1:12345/v1/chat/completions', apiKey: 'test-memory-key', protocol: 'openai', model: 'translator/model' });
  assert.equal(status.model, 'translator/model');
  assert.equal(JSON.stringify(status).includes('test-memory-key'), false);
  assert.equal((await call('translation.translate', { text: 'hello', targetLanguage: 'zh-CN' })).translatedText, '你好');
  const body = JSON.parse(request.body);
  assert.equal(body.model, 'translator/model'); assert.equal(body.stream, false);
  assert.deepEqual(body.messages[1], { role: 'user', content: 'hello' });
  assert.equal(request.headers.authorization, 'Bearer test-memory-key');
  assert.equal(request.redirect, 'manual');
  await call('config.patch', { motion: false });
  for (const output of [JSON.stringify(await call('config.export')), await readFile(join(stateDir, 'state.json'), 'utf8')]) {
    assert.equal(output.includes('test-memory-key'), false); assert.equal(output.includes('/v1/chat/completions'), false);
  }
  await call('translation.configure', { endpoint: null });
  assert.equal((await call('translation.status')).model, null);
  await assert.rejects(call('translation.translate', { text: 'hello', targetLanguage: 'zh' }));
});

test('translation rejects missing or coerced languages before requesting', async t => {
  let requests = 0;
  const { call } = await fixture(t, { translationFetch: async () => { requests++; return new Response('{"translation":"ok"}'); } });
  await call('translation.configure', { endpoint: 'http://127.0.0.1:12345' });
  for (const targetLanguage of [undefined, null, 123, ['en']]) {
    await assert.rejects(call('translation.translate', { text: 'hello', targetLanguage }));
  }
  await assert.rejects(call('translation.translate', { text: 'hello', targetLanguage: 'en', sourceLanguage: ['auto'] }));
  assert.equal(requests, 0);
});

test('translation rejects private destinations and URL credentials without replacing valid settings', async t => {
  const { call } = await fixture(t);
  const configured = await call('translation.configure', { endpoint: 'http://127.0.0.1:12345' });
  for (const endpoint of ['https://10.0.0.1', 'https://169.254.169.254', 'https://100.64.0.1', 'https://172.16.0.1',
    'https://192.168.0.1', 'https://[fd00::1]', 'https://[fe80::1]', 'https://[::ffff:10.0.0.1]',
    'https://user:password@example.invalid', 'https://example.invalid?key=private', 'https://example.invalid/#private']) {
    await assert.rejects(call('translation.configure', { endpoint }));
    assert.deepEqual(await call('translation.status'), configured);
  }
});

test('translation sanitizes body errors and rejects malformed responses', async t => {
  let response = { status: 200, text: async () => { throw new Error('private-response-key'); } };
  const { call } = await fixture(t, { translationFetch: async () => response });
  await call('translation.configure', { endpoint: 'http://127.0.0.1:12345', apiKey: 'private-response-key' });
  await assert.rejects(call('translation.translate', { text: 'hello', targetLanguage: 'en' }), error => !error.message.includes('private-response-key'));
  for (const raw of ['null', '[]', '{', '{"translation":123}', JSON.stringify({ translation: '汉'.repeat(90000) }), JSON.stringify({ translation: 'ok', padding: '汉'.repeat(90000) })]) {
    response = new Response(raw);
    await assert.rejects(call('translation.translate', { text: 'hello', targetLanguage: 'en' }), /translation response/i);
  }
  assert.equal((await call('translation.status')).active, 0);
});

test('usage retains unknowns, validates atomically, filters and survives reload without exporting history', async t => {
  const { stateDir, call, service } = await fixture(t);
  const first = await call('usage.record', { time: '2026-12-01T01:00:00Z', hostId: 'local', threadId: 'thread-1', model: 'gpt-5.5', context: { used: 0 } });
  assert.deepEqual(first.context, { used: 0, limit: null });
  assert.deepEqual(first.primary, { usedPercent: null, resetsAt: null });
  await call('usage.record', { time: '2026-12-01T02:00:00Z', hostId: 'remote', threadId: 'thread-2', primary: { usedPercent: 50, resetsAt: '2026-12-02T00:00:00Z' } });
  for (const invalid of [{ context: { used: -1 } }, { primary: { usedPercent: 101 } }, { context: { limit: 1.5 } }, { time: '123' }, { time: '2026-02-30T00:00:00Z' }, { time: '2026-12-01T24:00:00Z' }, { hostId: '../private' }, { token: 'private' }]) {
    await assert.rejects(call('usage.record', invalid));
  }
  assert.equal((await call('usage.history')).retained, 2);
  assert.deepEqual((await call('usage.history', { hostId: 'local', threadId: 'thread-1' })).items, [first]);
  assert.equal((await call('usage.history', { since: '2026-12-01T01:30:00Z' })).items.length, 1);
  const detached = await call('usage.history'); detached.items[0].context.used = 999;
  assert.equal((await call('usage.history')).items[0].context.used, 0);
  const exported = await call('config.export'); assert.equal('usage' in exported, false);
  await call('config.import', exported); assert.equal((await call('usage.history')).retained, 2);
  await service.close();
  const reopened = await createPrismService({ stateDir });
  try { assert.equal((await reopened.dispatch('usage.history')).retained, 2); }
  finally { await reopened.close(); }
});

test('state requires an absolute directory and persisted usage requires its original timestamp', async t => {
  const { stateDir, call, service } = await fixture(t);
  await assert.rejects(createPrismService({ stateDir: relative(process.cwd(), stateDir) }));
  await call('usage.record', {}); await service.close();
  const path = join(stateDir, 'state.json'); const state = JSON.parse(await readFile(path, 'utf8'));
  delete state.usage[0].time; await writeFile(path, JSON.stringify(state));
  await assert.rejects(createPrismService({ stateDir }), /valid Prism state/);
});

test('usage retention trims oldest observations and bounds history queries', async t => {
  const { stateDir, call, service } = await fixture(t);
  const snapshot = await call('usage.record', { time: '2026-12-01T00:00:00Z' });
  await service.close();
  const path = join(stateDir, 'state.json'), state = JSON.parse(await readFile(path, 'utf8'));
  state.usage = Array.from({ length: 1000 }, (_, n) => ({ ...snapshot, time: new Date(Date.parse(snapshot.time) + n * 1000).toISOString() }));
  await writeFile(path, JSON.stringify(state));
  const reopened = await createPrismService({ stateDir });
  try {
    const last = await reopened.dispatch('usage.record', { time: '2026-12-01T01:00:00Z' });
    const history = await reopened.dispatch('usage.history', { limit: 1000 });
    assert.equal(history.retained, 1000); assert.equal(history.items.length, 1000);
    assert.equal(history.items[0].time, state.usage[1].time);
    assert.deepEqual(history.items.at(-1), last);
    assert.equal((await reopened.dispatch('usage.history', { limit: 1 })).items.length, 1);
    for (const limit of [0, 1001, '1']) await assert.rejects(reopened.dispatch('usage.history', { limit }));
  } finally { await reopened.close(); }
});
