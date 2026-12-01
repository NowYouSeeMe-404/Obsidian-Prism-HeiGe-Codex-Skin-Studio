import { realpath, stat, open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { resolve, relative, isAbsolute, basename } from 'node:path';
import { randomUUID } from 'node:crypto';

const denied = /^(?:\.secrets|\.ssh|\.aws|\.azure|\.gnupg|\.kube|\.config|\.codex|\.hermes|\.env.*|(?:auth|oauth|token|tokens|credentials|secrets)(?:[._-].*)?\.json|config\.ya?ml|\.(?:bashrc|bash_profile|bash_login|zshrc|zprofile|zshenv|profile|netrc|npmrc)|id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?|(?:login data|cookies|web data|local state|preferences)|(?:default|profiles|user data|profile \d+)|(?:chrome|chromium|firefox|edge|brave|browser profiles))$/i;
export function safePath(path) {
  if (typeof path !== 'string' || !isAbsolute(path) || path.includes('\0') || path.split(/[\\/]/).some(p => p === '..' || denied.test(p)) || /\.(?:db|sqlite\d*|sqlite3|db3|mdb|ldb)(?:-(?:wal|shm))?$/i.test(path) || /(?:token|oauth|credential|secret).*\.json$/i.test(basename(path))) throw new Error('File path is not permitted');
  return resolve(path);
}
function within(root, path) { const r = relative(root, path); return !r.startsWith('..') && !isAbsolute(r); }
export async function createFileRegistry(allowedRoots) {
  const roots = await Promise.all(allowedRoots.map(async r => ({ lexical: safePath(r), real: safePath(await realpath(r)) })));
  const entries = new Map();
  async function validate(path) {
    const lexical = safePath(path); const real = safePath(await realpath(lexical));
    if (roots.length && !roots.some(r => within(r.lexical, lexical) && within(r.real, real))) throw new Error('File escapes selected roots');
    if (basename(real).includes(':')) throw new Error('Alternate file streams are not permitted');
    return real;
  }
  async function handle(id, fn) {
    const item = entries.get(id); if (!item) throw new Error('Unknown selected file');
    const real = await validate(item.path); if (real !== item.real) throw new Error('Selected file changed');
    const fd = await open(real, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try {
      const s = await fd.stat(); const again = await validate(item.path);
      if (!s.isFile() || !(s.mode & 0o444) || s.nlink > 1 || s.dev !== item.dev || s.ino !== item.ino || again !== real) throw new Error('Selected file changed or permissions revoked');
      return await fn(fd, s, item);
    } finally { await fd.close(); }
  }
  const describe = (item, s) => ({ id: item.id, name: basename(item.path), size: s.size, modifiedAt: s.mtime.toISOString() });
  return {
    async register(path) {
      if (entries.size >= 1000) throw new Error('Selected file limit reached');
      const real = await validate(path); const s = await stat(real); if (!s.isFile() || !(s.mode & 0o444) || s.nlink > 1) throw new Error('Select a readable regular file without hard links');
      const item = { id: randomUUID(), path: resolve(path), real, dev: s.dev, ino: s.ino }; entries.set(item.id, item);
      return describe(item, s);
    },
    stat(id) { return handle(id, (_fd, s, item) => describe(item, s)); },
    async read({ id, offset = 0, length = 65536, encoding = 'base64' }) {
      if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length < 1 || length > 1048576 || !['base64', 'utf8'].includes(encoding)) throw new Error('Invalid file range');
      return handle(id, async (fd, s) => {
        const buffer = Buffer.alloc(Math.min(length, Math.max(0, s.size - offset)));
        const { bytesRead } = await fd.read(buffer, 0, buffer.length, offset);
        return { id, offset, length: bytesRead, totalSize: s.size, encoding, data: buffer.subarray(0, bytesRead).toString(encoding), eof: offset + bytesRead >= s.size };
      });
    },
    clear() { entries.clear(); },
  };
}
