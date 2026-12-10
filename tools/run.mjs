import { homedir } from 'node:os';
import { join } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { startDaemon } from '../src/core/daemon.mjs';
import { discover, CdpConnection } from '../src/core/cdp.mjs';

if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('Node.js 22 or newer is required');
const args = process.argv.slice(2);
const arg = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : args[i + 1]; };
const stateDir = arg('--state', join(homedir(), '.codex-prism-full'));
const port = Number(arg('--port', '9341'));
const operation = args[0] || 'start';
if (operation === 'status') {
  try { console.log(await readFile(join(stateDir, 'status.json'), 'utf8')); } catch { console.log(JSON.stringify({ running: false, error: 'No daemon status' })); }
} else if (operation === 'stop' || operation === 'restore') {
  let lock;
  try { lock = JSON.parse(await readFile(join(stateDir, 'daemon.lock'), 'utf8')); } catch {}
  let running = false;
  if (lock?.pid) try { process.kill(lock.pid, 0); running = true; } catch {}
  if (running) {
    await writeFile(join(stateDir, 'stop.request'), 'stop', { mode: 0o600 });
    const until = Date.now() + 20000;
    while (Date.now() < until) {
      try { await readFile(join(stateDir, 'daemon.lock')); } catch { running = false; break; }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    if (running) throw new Error('Daemon stop timed out; no process was forcibly killed');
  }
  // Also restores after an interrupted daemon when the native renderer remains open.
  for (const target of await discover(port).catch(() => [])) {
    const connection = new CdpConnection(target.webSocketDebuggerUrl);
    try { await connection.open(); await connection.evaluate('window.__codexPrismFull?.dispose(); true'); } finally { connection.close(); }
  }
  console.log(JSON.stringify({ restored: true }));
} else if (operation === 'start') {
  const daemon = await startDaemon({ port, stateDir });
  const stop = () => { void daemon.stop().then(() => { process.exitCode = 0; }); };
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
  console.log(JSON.stringify(daemon.status()));
} else throw new Error('Use start, status, stop, or restore');
