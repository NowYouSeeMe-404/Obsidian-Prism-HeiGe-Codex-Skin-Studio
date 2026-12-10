import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, chmod, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createPrismService } from '../src/service/index.mjs';

test('serialized updates persist; wallpaper and file grants reset on reopen', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'prism-edge-')); let service;
  try {
    service = await createPrismService({ stateDir: join(dir, 'state'), allowedRoots: [dir] });
    assert.equal((await service.dispatch('wallpaper.get')).enabled, false);
    await Promise.all(Array.from({ length: 12 }, (_, n) => service.dispatch('partitions.create', { name: `P${n}` })));
    const file = join(dir, 'wall.png'); await writeFile(file, 'image');
    const registered = await service.dispatch('files.register', { path: file });
    await service.dispatch('wallpaper.set', { enabled: true, type: 'image', fileId: registered.id });
    await chmod(file, 0);
    await assert.rejects(service.dispatch('files.read', { id: registered.id }));
    await chmod(file, 0o600);
    const exported = await service.dispatch('config.export');
    await service.close();
    await assert.rejects(service.dispatch('config.get'));
    service = await createPrismService({ stateDir: join(dir, 'state'), allowedRoots: [dir] });
    assert.deepEqual(await service.dispatch('config.export'), exported);
    assert.equal((await service.dispatch('partitions.list')).items.length, 12);
    assert.equal((await service.dispatch('wallpaper.get')).enabled, false);
    await assert.rejects(service.dispatch('files.stat', { id: registered.id }));
    assert.equal((await readFile(join(dir, 'state', 'state.json'), 'utf8')).includes('wall.png'), false);
  } finally { await service?.close(); await rm(dir, { recursive: true, force: true }); }
});

test('translation success and two-request bound; caller text only', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'prism-translate-')); let release;
  const gate = new Promise(r => { release = r; }); const bodies = [];
  const service = await createPrismService({ stateDir: dir, translationFetch: async (_url, opts) => { bodies.push(JSON.parse(opts.body)); await gate; return new Response(JSON.stringify({ translatedText: '你好' })); } });
  try {
    await service.dispatch('translation.configure', { endpoint: 'http://127.0.0.1:12345/translate' });
    const first = service.dispatch('translation.translate', { text: 'hello', targetLanguage: 'zh' });
    const second = service.dispatch('translation.translate', { text: 'world', targetLanguage: 'zh' });
    await assert.rejects(service.dispatch('translation.translate', { text: 'third', targetLanguage: 'zh' }));
    release(); assert.equal((await first).translatedText, '你好'); await second;
    assert.deepEqual(bodies.map(b => b.text).sort(), ['hello', 'world']);
  } finally { release(); await service.close(); await rm(dir, { recursive: true, force: true }); }
});
