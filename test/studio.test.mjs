import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { createSettingsMiniDom } from '../vendor/obsidian-prism/test/helpers/mini-dom.mjs';
const source = await readFile(new URL('../src/browser/studio.js', import.meta.url), 'utf8');
const factory = new vm.Script(`(${source})`).runInNewContext();
const settle = () => new Promise(r => setImmediate(r));
function fixture(config = {}) {
  const { doc } = createSettingsMiniDom();
  const create = doc.createElement.bind(doc);
  doc.createElement = tag => { const el = create(tag); el.focus = () => { doc.activeElement = el; }; el.contains = other => { while (other) { if (other === el) return true; other = other.parentElement; } return false; }; return el; };
  const calls = [], revoked = [], filters = [], saves = [];
  let subscriber, subscriptions = 0, telemetry = {}, model = { effort: 'high' }, data = { items: [{ id: 'p1', name: 'Project' }], assignments: { 'local:t1': 'p1' } };
  const state = { theme: 'system', locale: 'en', modelPicker: '2d', mascotSpec: 'crab', translationMode: 'bilingual', ...config };
  const host = { getTelemetry: () => telemetry, getModelState: () => model,
    getThreads: () => [{ id: 't1', hostId: 'local', title: 'Visible chat' }, { id: 't2', hostId: 'local', title: 'Other' }],
    filterThreads: ids => filters.push(ids), navigateThread: (...args) => calls.push(['navigate', ...args]),
    subscribe(fn) { subscriber = fn; subscriptions++; return () => { subscriptions--; subscriber = null; }; },
  };
  const service = async (action, params) => { calls.push([action, params]);
    if (action === 'config.patch') { Object.assign(state, params); return { ...state }; }
    if (action === 'partitions.list') return structuredClone(data);
    if (action === 'partitions.assign') { data.assignments[params.threadId] = params.partitionId; return structuredClone(data); }
    if (action === 'usage.history') return { items: [] };
    if (action === 'translation.translate') return { translatedText: '<script>safe text</script>' };
    return {};
  };
  let url = 0, selection;
  const root = { document: doc, TextDecoder, Blob, URL: { createObjectURL: () => `blob:test-${++url}`, revokeObjectURL: value => revoked.push(value) }, getSelection: () => selection };
  const api = factory({ root, host, service, config: state, onConfig: value => saves.push(value) });
  const button = text => doc.querySelectorAll('button').find(b => b.textContent === text);
  const input = text => doc.querySelectorAll('input,select,textarea').find(el => el.getAttribute('aria-label') === text);
  return { api, host, doc, root, calls, saves, revoked, filters, button, input, subscriptions: () => subscriptions,
    setTelemetry: value => { telemetry = value; }, notify: () => subscriber?.(), select: value => { selection = value; } };
}

test('real context uses last turn rather than cumulative session; missing fields remain unavailable', async () => {
  const f = fixture(); await settle();
  assert.equal(f.api.status().contextLimit, null); assert.match(f.doc.getElementById('codex-prism-studio').textContent, /Unavailable/);
  f.setTelemetry({ tokenUsage: { total: { totalTokens: 59000000 }, last: { totalTokens: 73054 }, modelContextWindow: 475000 }, rateLimits: { primary: { usedPercent: 28, windowDurationMins: 300, resetsAt: 1800000000 }, secondary: { usedPercent: 80 } } });
  await f.api.refresh();
  assert.equal(f.api.status().contextUsed, 73054); assert.equal(f.api.status().contextLimit, 475000);
  assert.match(f.doc.getElementById('codex-prism-studio').textContent, /28.0% used/);
  const progress = f.doc.querySelector('progress'); assert.equal(progress.value, 73054); assert.equal(progress.max, 475000);
  assert.equal(f.api.status().wallpaper, false); f.api.dispose();
});

test('settings persist via service then notify runtime; partition filters and navigation use actual host IDs', async () => {
  const f = fixture(); await settle();
  const select = f.input('Theme'); select.value = 'prism'; select.dispatchEvent({ type: 'change' }); await settle();
  assert.equal(f.saves.at(-1).theme, 'prism'); assert.equal(f.calls.some(([action]) => action === 'config.patch'), true);
  f.api.open(); await settle();
  const filter = f.input('Filter partition'); filter.value = 'p1'; filter.dispatchEvent({ type: 'change' });
  assert.deepEqual(f.filters.at(-1), ['t1']); f.button('Visible chat').click(); await settle();
  assert.deepEqual(f.calls.at(-1), ['navigate', 't1', 'local']);
  f.api.dispose(); assert.equal(f.filters.at(-1), null); assert.equal(f.subscriptions(), 0);
});

test('text preview streams multibyte chunks and treats markup as text; credentials rejected before read', async () => {
  const f = fixture(); await settle(); let reads = 0;
  await assert.rejects(f.api.viewFile({ name: '.env.production', size: 4, stream() { reads++; } }), /Credential/);
  assert.equal(reads, 0);
  const bytes = new TextEncoder().encode('<script>你好</script>');
  const file = { name: 'example.txt', size: bytes.length, stream: () => new ReadableStream({ start(c) { c.enqueue(bytes.slice(0, 10)); c.enqueue(bytes.slice(10, 12)); c.enqueue(bytes.slice(12)); c.close(); } }) };
  await f.api.viewFile(file);
  const pre = f.doc.querySelector('.cp-studio-preview').querySelector('pre');
  assert.equal(pre.textContent, '<script>你好</script>'); assert.equal(pre.children.length, 0); f.api.dispose();
});

test('safe media elements release URLs; HTML sandbox blocks scripts, same origin and external resources', async () => {
  const f = fixture(); await settle();
  await f.api.viewFile({ name: 'photo.png', size: 10 });
  const img = f.doc.querySelector('.cp-studio-preview').querySelector('img'); assert.equal(img.src, 'blob:test-1');
  f.root.DOMParser = class { parseFromString() { return { querySelectorAll: () => [], documentElement: { outerHTML: '<p>Sanitized sample</p>' } }; } };
  await f.api.viewFile({ name: 'page.html', size: 20, text: async () => '<script>fetch("https://example.test")</script>' });
  assert.deepEqual(f.revoked, ['blob:test-1']);
  const frame = f.doc.querySelector('.cp-studio-preview').querySelector('iframe');
  assert.equal(frame.getAttribute('sandbox'), ''); assert.match(frame.srcdoc, /default-src &#39;none&#39;/);
  assert.equal(frame.getAttribute('referrerpolicy'), 'no-referrer'); f.api.dispose();
});

test('preset wallpaper is reported and Disable wallpaper removes the preset without writes during disposal', async () => {
  const f = fixture({ theme: 'fanren' }); await settle();
  f.root.getComputedStyle = () => ({ getPropertyValue: () => 'url("data:image/jpeg;base64,test")' });
  assert.equal(f.api.status().wallpaper, true);
  f.button('Disable wallpaper').click(); await settle();
  assert.equal(f.saves.at(-1).theme, 'obsidian');
  assert.equal(f.api.status().wallpaper, false);
  const writes = f.calls.filter(([action]) => action === 'config.patch').length;
  f.api.dispose();
  assert.equal(f.calls.filter(([action]) => action === 'config.patch').length, writes);
});

test('translation sends only explicitly captured visible selection after explicit translate click', async () => {
  const f = fixture(); await settle();
  assert.equal(f.calls.some(([a]) => a.startsWith('translation.')), false);
  const message = f.doc.createElement('div'); message.className = 'rich-text-user-turn'; message.getClientRects = () => [1];
  const text = f.doc.createElement('span'); message.appendChild(text); f.doc.body.appendChild(message);
  f.select({ anchorNode: text, focusNode: text, toString: () => 'Visible selected words' });
  f.button('Capture selection').click(); await settle(); assert.equal(f.calls.some(([a]) => a === 'translation.translate'), false);
  f.button('Translate captured text').click(); await settle();
  const request = f.calls.find(([a]) => a === 'translation.translate'); assert.equal(request[1].text, 'Visible selected words');
  assert.match(f.doc.getElementById('codex-prism-studio').textContent, /<script>safe text/); f.api.dispose();
});

test('disposal and reinjection unsubscribe and prevent delayed file resurrection', async () => {
  const f = fixture(); await settle(); let finish;
  const pending = f.api.viewFile({ name: 'page.html', size: 10, text: () => new Promise(r => { finish = r; }) });
  f.api.dispose(); finish('<h1>late</h1>'); await pending;
  assert.equal(f.doc.getElementById('codex-prism-studio'), null); assert.equal(f.subscriptions(), 0);
  f.api.dispose(); assert.equal(f.api.status().disposed, true);
});

function captureVisible(f, value = 'Explicit visible selection') {
  const message = f.doc.createElement('div'); message.className = 'rich-text-user-turn'; message.getClientRects = () => [1];
  const text = f.doc.createElement('span'); message.appendChild(text); f.doc.body.appendChild(message);
  f.select({ anchorNode: text, focusNode: text, toString: () => value }); f.button('Capture selection').click();
}

test('simple translation configuration omits inactive model and never persists credentials', async () => {
  const f = fixture(); await settle();
  const protocol = f.input('Translation protocol'), model = f.input('Translation model');
  assert.equal(protocol.value, 'simple'); assert.equal(model.disabled, true); assert.equal(model.parentElement.hidden, true);
  f.input('Translation endpoint').value = 'https://translate.example/simple'; f.input('Translation API key').value = 'private-key';
  model.value = 'inactive-provider-model'; f.button('Configure endpoint').click(); await settle();
  const request = f.calls.find(([action]) => action === 'translation.configure')[1];
  assert.equal(request.protocol, 'simple'); assert.equal(request.apiKey, 'private-key'); assert.equal('model' in request, false);
  assert.equal(f.input('Translation API key').value, ''); assert.equal(f.calls.some(([action]) => action === 'config.patch'), false);
  assert.match(f.doc.getElementById('codex-prism-studio').textContent, /Connection has not been tested/); f.api.dispose();
});

test('OpenAI protocol requires an explicit provider model before configuring', async () => {
  const f = fixture(); await settle(); const protocol = f.input('Translation protocol');
  protocol.value = 'openai'; protocol.dispatchEvent({type:'change'});
  assert.equal(f.input('Translation model').disabled, false); assert.equal(f.input('Translation model').parentElement.hidden, false);
  f.input('Translation endpoint').value = 'https://translate.example/v1/chat/completions';
  f.button('Configure endpoint').click(); await settle();
  assert.equal(f.calls.some(([action]) => action === 'translation.configure'), false); assert.match(f.api.status().error, /model ID/); f.api.dispose();
});

test('OpenAI translation config sends the selected model, protocol and memory-only key', async () => {
  const f = fixture(); await settle(); const protocol = f.input('Translation protocol');
  protocol.value = 'openai'; protocol.dispatchEvent({type:'change'});
  f.input('Translation endpoint').value = ' https://translate.example/v1/chat/completions ';
  f.input('Translation model').value = ' provider/translator-1 '; f.input('Translation API key').value = 'private-key';
  f.button('Configure endpoint').click(); await settle();
  const request = f.calls.find(([action]) => action === 'translation.configure')[1];
  assert.equal(request.protocol, 'openai'); assert.equal(request.model, 'provider/translator-1');
  assert.equal(request.endpoint, 'https://translate.example/v1/chat/completions'); assert.equal(request.apiKey, 'private-key');
  assert.equal(f.saves.length, 0); f.api.dispose();
});

test('switching OpenAI to simple omits stale provider model values', async () => {
  const f = fixture(); await settle(); const protocol = f.input('Translation protocol');
  protocol.value = 'openai'; protocol.dispatchEvent({type:'change'}); f.input('Translation model').value = 'stale-model';
  protocol.value = 'simple'; protocol.dispatchEvent({type:'change'}); f.input('Translation endpoint').value = 'https://translate.example/simple';
  f.button('Configure endpoint').click(); await settle();
  const request = f.calls.find(([action]) => action === 'translation.configure')[1];
  assert.equal('model' in request, false); assert.equal(request.protocol, 'simple'); f.api.dispose();
});

test('empty endpoint disables translation without sending inactive credentials or model', async () => {
  const f = fixture(); await settle(); const protocol = f.input('Translation protocol');
  protocol.value = 'openai'; protocol.dispatchEvent({type:'change'}); f.input('Translation API key').value = 'unused-key';
  f.button('Configure endpoint').click(); await settle();
  const request = f.calls.find(([action]) => action === 'translation.configure')[1];
  assert.deepEqual(Object.keys(request), ['endpoint']); assert.equal(request.endpoint, null);
  assert.match(f.doc.getElementById('codex-prism-studio').textContent, /Translation disabled/); f.api.dispose();
});

test('all nine translation targets are selectable and only explicit captured text is translated', async () => {
  const f = fixture(); await settle(); const target = f.input('Translation target language');
  const ids = target.children.map(option => option.value);
  assert.deepEqual(ids, ['en','zh-CN','zh-TW','ja','ko','es','fr','de','tr']);
  captureVisible(f); await settle();
  for (const language of ids) { target.value = language; f.button('Translate captured text').click(); await settle(); }
  const calls = f.calls.filter(([action]) => action === 'translation.translate');
  assert.equal(calls.length, 9); assert.deepEqual(calls.map(([,params]) => params.targetLanguage), ids);
  assert.equal(calls.every(([,params]) => params.text === 'Explicit visible selection'), true); f.api.dispose();
});


test('disabled Studio does not subscribe or collect usage until explicitly enabled', async () => {
  const f = fixture({studio:false}); await settle();
  assert.equal(f.subscriptions(), 0); assert.equal(f.calls.length, 0); f.api.open(); assert.equal(f.api.status().open, false);
  f.api.update({studio:true}); await settle(); assert.equal(f.subscriptions(), 1); assert.equal(f.calls.some(([a]) => a === 'usage.history'), true);
  f.api.update({studio:false}); assert.equal(f.subscriptions(), 0); const before = f.calls.length;
  await f.api.refresh(); assert.equal(f.calls.length, before); f.api.dispose();
});

test('promptHelper false and translationMode off prevent their explicit actions', async () => {
  const f = fixture({promptHelper:false,translationMode:'off'}); await settle(); let inserts = 0; f.host.insertDraft = () => { inserts++; };
  assert.equal(f.button('Append to composer').disabled, true); f.button('Append to composer').click(); assert.equal(inserts, 0);
  captureVisible(f); await settle(); assert.equal(f.button('Translate captured text').disabled, true);
  f.button('Translate captured text').click(); await settle(); assert.equal(f.calls.some(([a]) => a === 'translation.translate'), false);
  f.api.update({promptHelper:true,translationMode:'bilingual'}); f.button('Append to composer').click(); await settle(); assert.equal(inserts, 1);
  f.button('Translate captured text').click(); await settle(); assert.equal(f.calls.some(([a]) => a === 'translation.translate'), true); f.api.dispose();
});
