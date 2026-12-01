import { cp, mkdir, readdir, readFile, writeFile, lstat } from 'node:fs/promises';
import { resolve, join, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { packageRoot, buildInjection } from '../src/core/loader.mjs';
import vm from 'node:vm';

const output = resolve(process.argv[2] || join(packageRoot, 'dist', 'codex-prism-full'));
if (output === packageRoot || packageRoot.startsWith(output + '/') || output.includes('/vendor/')) throw new Error('Unsafe stage destination');
await mkdir(output, { recursive: true });
if ((await readdir(output)).length) throw new Error('Stage destination must be empty');
// Compile first; an incomplete integration must never be advertised as a runnable package.
const expression = await buildInjection({ bindingName: '__codexPrismRpc_0123456789abcdef', nonce: '0123456789abcdef0123456789abcdef' });
new vm.Script(expression);
for (const name of ['src', 'vendor', 'tools', 'docs', 'test', 'LICENSE', 'NOTICE', 'README.md', 'package.json']) {
  await cp(join(packageRoot, name), join(output, name), { recursive: true, dereference: false, errorOnExist: true });
}
const manifest = [];
async function walk(path) {
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const full = join(path, entry.name), stat = await lstat(full);
    if (stat.isSymbolicLink()) throw new Error('Symlinks are not allowed in a portable package');
    if (entry.isDirectory()) await walk(full);
    else manifest.push({ path: relative(output, full).replaceAll('\\', '/'), bytes: stat.size, sha256: createHash('sha256').update(await readFile(full)).digest('hex') });
  }
}
await walk(output);
manifest.sort((a, b) => a.path.localeCompare(b.path));
await writeFile(join(output, 'MANIFEST.json'), JSON.stringify({ version: 1, files: manifest }, null, 2));
console.log(JSON.stringify({ stage: output, files: manifest.length, bytes: manifest.reduce((n, f) => n + f.bytes, 0) }));
