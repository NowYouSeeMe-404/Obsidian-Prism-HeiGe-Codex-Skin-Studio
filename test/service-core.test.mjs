import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPrismService } from '../src/service/index.mjs';

async function fixture(t, extra = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'prism-test-'));
  const root = join(dir, 'selected'); await mkdir(root);
  const service = await createPrismService({ stateDir: join(dir, 'state'), allowedRoots: [root], ...extra });
  t.after(async () => { await service.close(); await rm(dir, { recursive: true, force: true }); });
  return { dir, root, service, call: (a, p) => service.dispatch(a, p) };
}
test('explicit files: bounded reads, credentials, symlink escape, stale selection', async t => {
  const { dir, root, call } = await fixture(t);
  const path = join(root, 'note.txt'); await writeFile(path, 'hello world');
  const f = await call('files.register', { path });
  assert.equal((await call('files.read', { id: f.id, offset: 6, length: 5, encoding: 'utf8' })).data, 'world');
  await assert.rejects(call('files.read', { id: f.id, length: 1048577 }));
  for (const name of ['.env.local', 'auth.json', 'tokens.json', 'config.yaml', 'data.sqlite', '.bashrc']) {
    const secret = join(root, name); await writeFile(secret, 'secret');
    await assert.rejects(call('files.register', { path: secret }));
  }
  await writeFile(join(dir, 'outside.txt'), 'outside');
  await symlink(join(dir, 'outside.txt'), join(root, 'escape.txt'));
  await assert.rejects(call('files.register', { path: join(root, 'escape.txt') }));
  await rm(path); await symlink(join(dir, 'outside.txt'), path);
  await assert.rejects(call('files.read', { id: f.id }));
});
test('config schema import rejects atomically, export contains no credentials', async t => {
  const { dir, call } = await fixture(t);
  await call('config.patch', { theme: 'dark', locale: 'zh-CN' });
  const before = await readFile(join(dir, 'state', 'state.json'), 'utf8');
  await assert.rejects(call('config.import', { config: { theme: 'light', apiKey: 'secret' } }));
  assert.equal(await readFile(join(dir, 'state', 'state.json'), 'utf8'), before);
  assert.equal((await call('config.get')).theme, 'dark');
  assert.equal(JSON.stringify(await call('config.export')).includes('apiKey'), false);
});
test('partition depth, cycles, subtree deletion and assignment cleanup', async t => {
  const { call } = await fixture(t);
  const a = await call('partitions.create', { name: 'A' });
  const b = await call('partitions.create', { name: 'B', parentId: a.id });
  const c = await call('partitions.create', { name: 'C', parentId: b.id });
  await assert.rejects(call('partitions.create', { name: 'D', parentId: c.id }));
  await assert.rejects(call('partitions.update', { id: a.id, parentId: c.id }));
  await call('partitions.assign', { threadId: 'thread-1', partitionId: c.id });
  await call('partitions.remove', { id: b.id });
  assert.deepEqual((await call('partitions.list')).assignments, {});
  assert.equal((await call('partitions.list')).items.length, 1);
});
test('translation default off, rejects unsafe endpoint and redirect', async t => {
  let requests = 0;
  const { call } = await fixture(t, { translationFetch: async () => { requests++; return new Response('', { status: 302 }); } });
  await assert.rejects(call('translation.translate', { text: 'visible', targetLanguage: 'zh' }));
  assert.equal(requests, 0);
  await assert.rejects(call('translation.configure', { endpoint: 'http://169.254.169.254/latest' }));
  await call('translation.configure', { endpoint: 'http://127.0.0.1:12345/translate', apiKey: 'memory-only' });
  await assert.rejects(call('translation.translate', { text: 'visible', targetLanguage: 'zh' }));
  assert.equal(requests, 1);
  assert.equal(JSON.stringify(await call('config.export')).includes('memory-only'), false);
});
