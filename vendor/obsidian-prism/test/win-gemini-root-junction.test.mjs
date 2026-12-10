import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const fsSafe = require('../src/utils/fs-safe.cjs');
const fsAtomic = require('../src/utils/fs-atomic.cjs');
const { assertNoSymlink } = await import('../src/security/net-guard.mjs');
const { resolveTrustedGeminiSubdir } = await import('../vendor/wallpaper/media-security.mjs');
const { getDefaultAddonsDir, validateAddonsDir } = await import('../sidecars/daemon/addon-registry.mjs');

function makeMockWinFs({ linkMap, dirSet, fileSet }) {
  const norm = (p) => path.resolve(String(p)).toLowerCase();
  const lstatSync = (p) => {
    const k = norm(p);
    if (linkMap.has(k)) return { isSymbolicLink: () => true, isDirectory: () => false, isFile: () => false };
    if (dirSet.has(k)) return { isSymbolicLink: () => false, isDirectory: () => true, isFile: () => false };
    if (fileSet.has(k)) return { isSymbolicLink: () => false, isDirectory: () => false, isFile: () => true, nlink: 1 };
    const e = new Error(`ENOENT: ${p}`);
    e.code = 'ENOENT';
    throw e;
  };
  const statSync = (p) => {
    const k = norm(p);
    const target = linkMap.has(k) ? norm(linkMap.get(k)) : k;
    if (dirSet.has(target)) return { isSymbolicLink: () => false, isDirectory: () => true, isFile: () => false };
    if (fileSet.has(target)) return { isSymbolicLink: () => false, isDirectory: () => false, isFile: () => true, nlink: 1 };
    const e = new Error(`ENOENT: ${p}`);
    e.code = 'ENOENT';
    throw e;
  };
  const realpathSync = (p) => {
    const k = norm(p);
    if (linkMap.has(k)) return linkMap.get(k);
    return path.resolve(String(p));
  };
  realpathSync.native = realpathSync;
  return { lstatSync, statSync, realpathSync };
}

test('resolveTrustedWindowsGeminiRootJunction allows migrated ~/.gemini/{config,antigravity,antigravity-cli} junctions and blocks untrusted targets', () => {
  const home = path.resolve(path.join(os.tmpdir(), 'prism-fake-home'));
  const cfgLink = path.join(home, '.gemini', 'config');
  const agyLink = path.join(home, '.gemini', 'antigravity');
  const otherLink = path.join(home, '.gemini', 'random-subdir');
  const realCfg = path.resolve(path.join(os.tmpdir(), 'prism-data', 'config'));
  const realAgy = path.resolve(path.join(os.tmpdir(), 'prism-data', 'userdata'));
  const winSys = 'C:\\Windows\\System32';

  const mockFs = makeMockWinFs({
    linkMap: new Map([
      [cfgLink.toLowerCase(), realCfg],
      [agyLink.toLowerCase(), realAgy],
      [otherLink.toLowerCase(), realCfg],
    ]),
    dirSet: new Set([realCfg.toLowerCase(), realAgy.toLowerCase(), winSys.toLowerCase()]),
    fileSet: new Set(),
  });

  // Allowed on win32 for trusted subdirs pointing to safe local dirs
  assert.equal(
    fsSafe.resolveTrustedWindowsGeminiRootJunction(cfgLink, { platform: 'win32', fsImpl: mockFs, homeDir: home }),
    realCfg
  );
  assert.equal(
    fsSafe.resolveTrustedWindowsGeminiRootJunction(agyLink, { platform: 'win32', fsImpl: mockFs, homeDir: home }),
    realAgy
  );

  // Blocked on non-win32 platforms
  assert.equal(
    fsSafe.resolveTrustedWindowsGeminiRootJunction(cfgLink, { platform: 'linux', fsImpl: mockFs, homeDir: home }),
    null
  );

  // Blocked for non-whitelisted subdirs under ~/.gemini
  assert.equal(
    fsSafe.resolveTrustedWindowsGeminiRootJunction(otherLink, { platform: 'win32', fsImpl: mockFs, homeDir: home }),
    null
  );

  // Blocked if junction points to Windows system directory or UNC share
  const evilSysFs = makeMockWinFs({
    linkMap: new Map([[cfgLink.toLowerCase(), winSys]]),
    dirSet: new Set([winSys.toLowerCase()]),
    fileSet: new Set(),
  });
  assert.equal(
    fsSafe.resolveTrustedWindowsGeminiRootJunction(cfgLink, { platform: 'win32', fsImpl: evilSysFs, homeDir: home }),
    null
  );

  const evilUncFs = makeMockWinFs({
    linkMap: new Map([[cfgLink.toLowerCase(), '\\\\evil-host\\share\\config']]),
    dirSet: new Set(['\\\\evil-host\\share\\config']),
    fileSet: new Set(),
  });
  assert.equal(
    fsSafe.resolveTrustedWindowsGeminiRootJunction(cfgLink, { platform: 'win32', fsImpl: evilUncFs, homeDir: home }),
    null
  );
});

test('Windows real NTFS junction end-to-end: trusted subdir passes while arbitrary junctions remain strictly blocked', { skip: process.platform !== 'win32' }, (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-win-junc-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  const fakeHome = path.join(tmpRoot, 'home');
  const fakeGemini = path.join(fakeHome, '.gemini');
  const realCfg = path.join(tmpRoot, 'data', 'config');
  const realAgy = path.join(tmpRoot, 'data', 'antigravity');
  const evilTarget = path.join(tmpRoot, 'evil-target');
  const evilLink = path.join(tmpRoot, 'evil-link');

  fs.mkdirSync(fakeGemini, { recursive: true });
  fs.mkdirSync(realCfg, { recursive: true });
  fs.mkdirSync(realAgy, { recursive: true });
  fs.mkdirSync(evilTarget, { recursive: true });

  const cfgJunc = path.join(fakeGemini, 'config');
  const agyJunc = path.join(fakeGemini, 'antigravity');
  fs.symlinkSync(realCfg, cfgJunc, 'junction');
  fs.symlinkSync(realAgy, agyJunc, 'junction');
  fs.symlinkSync(evilTarget, evilLink, 'junction');

  // 1) media-security trusted subdir resolves canonical path
  assert.equal(resolveTrustedGeminiSubdir('config', fakeHome).toLowerCase(), fs.realpathSync.native(realCfg).toLowerCase());
  assert.equal(resolveTrustedGeminiSubdir('antigravity', fakeHome).toLowerCase(), fs.realpathSync.native(realAgy).toLowerCase());

  // 2) addon-registry accepts default addons dir via trusted junction
  const addonsDir = getDefaultAddonsDir(fakeHome);
  const val = validateAddonsDir(addonsDir, { homeDir: fakeHome });
  assert.equal(val.ok, true);

  // 3) Arbitrary junction outside trusted roots is still rejected everywhere
  assert.throws(() => assertNoSymlink(path.join(evilLink, 'a.json')), /Refusing symbolic link path/);
  assert.equal(fsAtomic.hasSymlinkSegment(tmpRoot, path.join(evilLink, 'a.json')), true);
  assert.throws(
    () => fsSafe.writeFileAtomicNoSymlinkSync(path.join(evilLink, 'a.json'), '{}', { mkdir: false }),
    /Refusing symbolic link/
  );
});
