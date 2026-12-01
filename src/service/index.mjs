import { mkdir, readFile, open, unlink, lstat } from 'node:fs/promises';
import { join, resolve, isAbsolute } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createFileRegistry } from './files.mjs';
import { createTranslation } from './translation.mjs';
import { validateUsage, recordUsage, historyUsage } from './usage.mjs';
import { replaceStateFile } from './persistence.mjs';

const DEFAULTS = Object.freeze({ theme: 'fanren', locale: 'en', scene: 'default', motion: true, mascot: true, promptHelper: true, studio: true,
  modelPicker: '2d', effortSlider: true, telemetry: true, glow: true, glowIntensity: 0.78, mascotSpec: 'quad', habitat: true, habitatMode: 'auto', partitions: true,
  translationMode: 'off', codeFont: 'default', cornerRadius: 'balanced', followSystem: true, language: 'en' });
const ENUMS = {
  theme: ['system', 'light', 'dark', 'obsidian', 'warm', 'crystal', 'alabaster', 'fanren', 'prism', 'dawn', 'midnight'],
  modelPicker: ['off', '2d', '3d'], habitatMode: ['auto', 'lamp', 'lantern', 'candle', 'campfire', 'crystal', 'starjar', 'cactus', 'hourglass', 'coffee', 'books', 'vinyl'],
  translationMode: ['off', 'bilingual', 'immersive'], codeFont: ['default', 'jetbrains', 'cascadia', 'sfmono'], cornerRadius: ['sharp', 'balanced', 'soft'],
  language: ['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'tr'],
};
// Grammar matches the vendored rig parseMascotSpec; no browser code is executed in Node.
function validMascotSpec(v) {
  if (typeof v !== 'string' || v.length > 80) return false;
  if (['off', 'crab', 'dual', 'minis', 'quad', 'quad-minis'].includes(v)) return true;
  const match = /^r:(?:([ckdw][0-4](?:,[ckdw][0-4])*)?(\+m)?)$/.exec(v); if (!match || v.length <= 2) return false;
  const tokens = match[1]?.split(',') || []; return new Set(tokens.map(t => t[0])).size === tokens.length && tokens.reduce((n, t) => n + Number(t[1]), 0) <= 6;
}
function object(v) { return v !== null && typeof v === 'object' && !Array.isArray(v) && [Object.prototype, null].includes(Object.getPrototypeOf(v)); }
function keys(v, allowed) { if (!object(v) || Object.keys(v).some(k => !allowed.includes(k))) throw new Error('Invalid schema or unknown property'); }
function text(v, max = 100) { if (typeof v !== 'string' || !v.trim() || v.length > max || /[\x00-\x1f]/.test(v)) throw new Error('Invalid text'); return v; }
function config(v, partial = false) {
  keys(v, Object.keys(DEFAULTS)); const result = partial ? {} : { ...DEFAULTS };
  for (const [k, value] of Object.entries(v)) {
    if (typeof DEFAULTS[k] === 'boolean') { if (typeof value !== 'boolean') throw new Error('Invalid config boolean'); }
    else if (ENUMS[k]) { if (!ENUMS[k].includes(value)) throw new Error('Invalid config option'); }
    else if (k === 'mascotSpec') { if (!validMascotSpec(value)) throw new Error('Invalid mascot spec'); }
    else if (k === 'glowIntensity') { if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error('Invalid glow intensity'); }
    else text(value, 80);
    result[k] = value;
  }
  return result;
}
function validatePartitions(value) {
  keys(value, ['items', 'assignments']);
  if (!Array.isArray(value.items) || value.items.length > 1000 || !object(value.assignments) || Object.keys(value.assignments).length > 20000) throw new Error('Invalid partitions');
  const ids = new Map();
  for (const i of value.items) { keys(i, ['id', 'name', 'parentId', 'color']); text(i.id); text(i.name); if (i.parentId !== null) text(i.parentId); if (i.color !== undefined && !/^#[0-9a-f]{6}$/i.test(i.color)) throw new Error('Invalid color'); if (ids.has(i.id)) throw new Error('Duplicate partition'); ids.set(i.id, i); }
  for (const item of value.items) { let node = item; const seen = new Set(); while (node) { if (seen.has(node.id) || seen.size >= 3) throw new Error('Partition cycle or depth exceeds three'); seen.add(node.id); if (node.parentId !== null && !ids.has(node.parentId)) throw new Error('Unknown parent partition'); node = ids.get(node.parentId); } }
  for (const [thread, id] of Object.entries(value.assignments)) { text(thread, 200); if (['__proto__', 'constructor', 'prototype'].includes(thread) || !ids.has(id)) throw new Error('Unknown or invalid assigned partition'); }
  return value;
}
function initial() { return { version: 1, config: { ...DEFAULTS }, partitions: { items: [], assignments: {} }, usage: [] }; }
function validateState(s) { keys(s, ['version', 'config', 'partitions', 'usage']); if (s.version !== 1) throw new Error('Unsupported config version'); return { version: 1, config: config(s.config), partitions: validatePartitions(s.partitions), usage: validateUsage(s.usage ?? []) }; }
const copy = value => structuredClone(value);

/** Trusted Node API. Never expose files.register to a renderer without native selection. */
export async function createPrismService({ stateDir, allowedRoots = [], translationFetch = globalThis.fetch } = {}) {
  if (typeof stateDir !== 'string' || !isAbsolute(stateDir) || !Array.isArray(allowedRoots)) throw new Error('Absolute stateDir and valid allowedRoots required');
  const directory = resolve(stateDir); await mkdir(directory, { recursive: true, mode: 0o700 });
  if ((await lstat(directory)).isSymbolicLink()) throw new Error('State directory cannot be a symlink');
  const statePath = join(directory, 'state.json'); let state = initial();
  try { if ((await lstat(statePath)).isSymbolicLink()) throw new Error('State cannot be a symlink'); const data = (await readFile(statePath, 'utf8')).replace(/^\uFEFF/, ''); if (data.length > 2097152) throw new Error('State too large'); state = validateState(JSON.parse(data)); } catch (e) { if (e.code !== 'ENOENT') throw new Error('Cannot load valid Prism state'); }
  const files = await createFileRegistry(allowedRoots); const translation = createTranslation(translationFetch);
  let wallpaper = { enabled: false, type: null, fileId: null }; let closed = false; let pending = Promise.resolve();
  async function persist(next) {
    validateState(next); const serialized = JSON.stringify(next, null, 2); if (serialized.length > 2097152) throw new Error('State too large');
    const temporary = join(directory, `.state-${randomUUID()}.tmp`); let fd;
    try { fd = await open(temporary, 'wx', 0o600); await fd.writeFile(serialized, 'utf8'); await fd.sync(); await fd.close(); fd = null; await replaceStateFile(temporary, statePath); state = next; }
    finally { if (fd) await fd.close(); await unlink(temporary).catch(() => {}); }
  }
  async function run(action, p) {
    if (closed) throw new Error('Service closed');
    if (!object(p)) throw new Error('Parameters must be an object');
    switch (action) {
      case 'config.get': return copy(state.config);
      case 'config.patch': { const next = copy(state); next.config = { ...next.config, ...config(p, true) }; await persist(next); return copy(next.config); }
      case 'config.export': { const { usage, ...portable } = state; return copy(portable); }
      case 'config.import': {
        // Full exports and a config-only envelope are accepted. Everything validates before any write.
        let next;
        if ('version' in p) { keys(p, ['version', 'config', 'partitions']); next = { ...validateState(copy(p)), usage: copy(state.usage) }; }
        else { keys(p, ['config']); next = { ...copy(state), config: config(p.config) }; }
        await persist(next); const { usage, ...portable } = state; return copy(portable);
      }
      case 'partitions.list': return copy(state.partitions);
      case 'partitions.create': {
        keys(p, ['name', 'parentId', 'color']); const item = { id: randomUUID(), name: text(p.name), parentId: p.parentId ?? null, ...(Object.hasOwn(p, 'color') ? { color: p.color } : {}) };
        const next = copy(state); next.partitions.items.push(item); await persist(next); return copy(item);
      }
      case 'partitions.update': {
        keys(p, ['id', 'name', 'parentId', 'color']); const next = copy(state); const item = next.partitions.items.find(i => i.id === p.id); if (!item) throw new Error('Unknown partition');
        for (const k of ['name', 'parentId', 'color']) if (Object.hasOwn(p, k)) item[k] = p[k]; await persist(next); return copy(item);
      }
      case 'partitions.remove': {
        keys(p, ['id']); const next = copy(state); if (!next.partitions.items.some(i => i.id === p.id)) throw new Error('Unknown partition');
        const removed = new Set([p.id]); let changed; do { changed = false; for (const i of next.partitions.items) if (removed.has(i.parentId) && !removed.has(i.id)) { removed.add(i.id); changed = true; } } while (changed);
        next.partitions.items = next.partitions.items.filter(i => !removed.has(i.id)); for (const [k,v] of Object.entries(next.partitions.assignments)) if (removed.has(v)) delete next.partitions.assignments[k]; await persist(next); return { removedIds: [...removed] };
      }
      case 'partitions.assign': {
        keys(p, ['threadId', 'partitionId']); text(p.threadId, 200); if (['__proto__', 'constructor', 'prototype'].includes(p.threadId)) throw new Error('Invalid thread ID'); const next = copy(state);
        if (p.partitionId === null) delete next.partitions.assignments[p.threadId]; else next.partitions.assignments[p.threadId] = p.partitionId; await persist(next); return copy(next.partitions);
      }
      case 'files.register': keys(p, ['path']); return files.register(p.path);
      case 'files.stat': keys(p, ['id']); return files.stat(p.id);
      case 'files.read': keys(p, ['id', 'offset', 'length', 'encoding']); return files.read(p);
      case 'wallpaper.get': return copy(wallpaper);
      case 'wallpaper.set': {
        keys(p, ['enabled', 'type', 'fileId']); if (p.enabled === false) { wallpaper = { enabled: false, type: null, fileId: null }; return copy(wallpaper); }
        if (p.enabled !== true || !['image', 'video'].includes(p.type)) throw new Error('Invalid wallpaper');
        const file = await files.stat(p.fileId); if (!(p.type === 'image' ? /\.(png|jpe?g|webp|gif|avif)$/i : /\.(mp4|webm|mov)$/i).test(file.name)) throw new Error('Unsupported wallpaper file');
        wallpaper = { enabled: true, type: p.type, fileId: p.fileId }; return copy(wallpaper);
      }
      case 'usage.record': { const next = copy(state); const snapshot = recordUsage(p); next.usage = [...next.usage, snapshot].slice(-1000); await persist(next); return copy(snapshot); }
      case 'usage.history': return historyUsage(state.usage, p);
      case 'translation.configure': keys(p, ['endpoint', 'apiKey', 'protocol', 'model']); return translation.configure(p);
      case 'translation.status': return translation.status();
      case 'translation.translate': keys(p, ['text', 'targetLanguage', 'sourceLanguage']); return translation.translate(p);
      default: throw new Error('Unknown service action');
    }
  }
  return {
    dispatch(action, params = {}) {
      if (closed) return Promise.reject(new Error('Service closed'));
      // Translation concurrency is separately bounded; all state mutations serialize.
      if (action === 'translation.translate') return run(action, params);
      const result = pending.then(() => run(action, params)); pending = result.catch(() => {}); return result;
    },
    async close() { await pending; closed = true; files.clear(); translation.close(); wallpaper = { enabled: false, type: null, fileId: null }; },
  };
}
