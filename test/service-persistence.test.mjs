import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { replaceStateFile } from '../src/service/persistence.mjs';

test('Windows sharing violations retry without removing the last committed state', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'prism-atomic-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const committed = join(dir, 'state.json'), temporary = join(dir, 'temporary');
  await writeFile(committed, 'old'); await writeFile(temporary, 'new');
  let attempts = 0; const waits = [];
  await replaceStateFile(temporary, committed, { platform: 'win32', wait: async ms => { waits.push(ms); assert.equal(await readFile(committed, 'utf8'), 'old'); },
    renameFile: async (from, to) => { if (++attempts < 3) throw Object.assign(new Error('busy'), { code: 'EPERM' }); await rename(from, to); } });
  assert.equal(await readFile(committed, 'utf8'), 'new'); assert.deepEqual(waits, [10, 20]);
  await writeFile(temporary, 'next'); attempts = 0;
  await assert.rejects(replaceStateFile(temporary, committed, { platform: 'win32', wait: async () => {}, renameFile: async () => { attempts++; throw Object.assign(new Error('locked'), { code: 'EACCES' }); } }), /locked/);
  assert.equal(attempts, 5); assert.equal(await readFile(committed, 'utf8'), 'new');
  assert.equal(await readFile(temporary, 'utf8'), 'next');
});

test('nontransient and non-Windows rename errors fail immediately', async () => {
  for (const [platform, code] of [['linux', 'EPERM'], ['win32', 'ENOSPC']]) {
    let calls = 0;
    await assert.rejects(replaceStateFile('source', 'destination', { platform, wait: async () => assert.fail('unexpected retry'), renameFile: async () => { calls++; throw Object.assign(new Error('failed'), { code }); } }), /failed/);
    assert.equal(calls, 1);
  }
});
