import { mkdir, open, readFile, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { discover, CdpConnection } from './cdp.mjs';
import { buildInjection } from './loader.mjs';
import { createPrismService } from '../service/index.mjs';

export const RPC_ACTIONS = Object.freeze([
  'config.get', 'config.patch', 'config.export', 'config.import',
  'partitions.list', 'partitions.create', 'partitions.update', 'partitions.remove', 'partitions.assign',
  'files.stat', 'files.read', 'wallpaper.get', 'wallpaper.set',
  'translation.configure', 'translation.status', 'translation.translate', 'usage.history',
]);
const maxMessage = 350000, maxReply = 1600000;
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; } };

// Evaluated only by the trusted daemon, never exposed as a renderer RPC action.
function usageSnapshot() {
  const host = window.__codexPrismFull?.host;
  if (!host) return null;
  const value = host.getTelemetry(), thread = host.getThread();
  const count = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
  const opaque = s => typeof s === 'string' && /^[A-Za-z0-9_.:-]{1,100}$/.test(s) ? s : null;
  const quota = q => ({ usedPercent: Number.isFinite(q?.usedPercent) && q.usedPercent >= 0 && q.usedPercent <= 100 ? q.usedPercent : null,
    resetsAt: Number.isFinite(q?.resetsAt) && q.resetsAt > 0 && q.resetsAt < 8640000000000 ? new Date(q.resetsAt * 1000).toISOString() : null });
  const record = { context: { used: count(value.tokenUsage?.last?.totalTokens), limit: count(value.tokenUsage?.modelContextWindow) },
    primary: quota(value.rateLimits?.primary), secondary: quota(value.rateLimits?.secondary), threadId: opaque(thread.threadId), hostId: opaque(thread.hostId) };
  return record.context.used === null && record.primary.usedPercent === null && record.secondary.usedPercent === null ? null : record;
}

export async function acquireLock(stateDir) {
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  const path = join(stateDir, 'daemon.lock');
  const token = randomBytes(16).toString('hex');
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = await open(path, 'wx', 0o600);
      try { await fd.writeFile(JSON.stringify({ pid: process.pid, token })); await fd.sync(); } finally { await fd.close(); }
      return async () => {
        try { if (JSON.parse(await readFile(path, 'utf8')).token === token) await unlink(path); } catch {}
      };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      let prior;
      try { prior = JSON.parse(await readFile(path, 'utf8')); } catch { throw new Error('Prism lock is invalid; inspect the state directory'); }
      if (!Number.isSafeInteger(prior.pid) || prior.pid < 1 || alive(prior.pid)) throw new Error('Prism daemon is already running');
      // Fail closed. A human can remove a confirmed stale lock; concurrent stale reclamation
      // can otherwise rename a new owner's lock between the read and rename.
      throw new Error('Prism daemon lock is stale; remove daemon.lock only after confirming the recorded process has exited');
    }
  }
  throw new Error('Prism daemon lock contention');
}

export async function createRpcHandler({ connection, service, bindingName, nonce, contextAllowed = () => true }) {
  const active = new Set(); let closed = false;
  async function handle(event) {
    if (closed || event.name !== bindingName || !contextAllowed(event.executionContextId) || typeof event.payload !== 'string' || event.payload.length > maxMessage) return;
    let message; try { message = JSON.parse(event.payload); } catch { return; }
    if (message?.nonce !== nonce || !Number.isSafeInteger(message.id) || message.id < 1 || active.has(message.id)) return;
    const reply = { nonce, id: message.id, ok: false };
    if (active.size >= 32) reply.error = 'Prism request limit reached';
    else if (!RPC_ACTIONS.includes(message.action)) reply.error = 'Prism action is unavailable';
    else {
      active.add(message.id);
      try {
        reply.value = await service.dispatch(message.action, message.params ?? {});
        if (JSON.stringify(reply.value).length > maxReply) throw new Error('Reply too large');
        reply.ok = true;
      } catch { reply.error = 'Prism service rejected the request'; delete reply.value; }
      finally { active.delete(message.id); }
    }
    if (!closed) {
      try { await connection.command('Runtime.evaluate', { expression: `window.__codexPrismReceive?.(${JSON.stringify(reply)})`, contextId: event.executionContextId, returnByValue: true }); } catch {}
    }
  }
  return { handle, close() { closed = true; }, status: () => ({ active: active.size }) };
}

export async function startDaemon({ port = 9341, stateDir, pollMs = 1500, discoverImpl = discover, Connection = CdpConnection, serviceFactory = createPrismService, injectionBuilder = buildInjection } = {}) {
  if (!stateDir || !Number.isFinite(pollMs) || pollMs < 100) throw new Error('Invalid daemon options');
  stateDir = resolve(stateDir);
  const unlock = await acquireLock(stateDir);
  let service;
  try { service = await serviceFactory({ stateDir }); } catch (error) { await unlock(); throw error; }
  const sessions = new Map(); let stopped = false, timer, polling = false, stopPromise, lastError = null;
  const controlPath = join(stateDir, 'stop.request'), statusPath = join(stateDir, 'status.json');
  try { await unlink(controlPath); } catch (error) { if (error.code !== 'ENOENT') { await service.close(); await unlock(); throw error; } }
  async function release(session, restore = true) {
    session.rpc?.close(); session.cleanups.forEach(fn => fn());
    if (restore) try { await session.connection.evaluate('window.__codexPrismFull?.dispose(); true'); } catch {}
    try { await session.connection.command('Runtime.removeBinding', { name: session.bindingName }); } catch {}
    session.connection.close();
  }
  async function attach(target) {
    const connection = new Connection(target.webSocketDebuggerUrl);
    const bindingName = `__codexPrismRpc_${randomBytes(8).toString('hex')}`, nonce = randomBytes(16).toString('hex');
    const session = { connection, bindingName, cleanups: [], contextIds: new Set(), installed: false, installing: false, currentUrl: target.url, topFrameId: null, usageKey: null, stage: 'connect' };
    try {
      await connection.open();
      session.stage = 'frame';
      const tree = await connection.command('Page.getFrameTree'); session.topFrameId = tree.frameTree.frame.id;
      session.cleanups.push(connection.on('Runtime.executionContextCreated', ({ context }) => {
        if (context.auxData?.isDefault && context.auxData.frameId === session.topFrameId && context.origin === 'app://-') session.contextIds.add(context.id);
      }));
      session.cleanups.push(connection.on('Runtime.executionContextDestroyed', ({ executionContextId }) => session.contextIds.delete(executionContextId)));
      session.cleanups.push(connection.on('Runtime.executionContextsCleared', () => { session.contextIds.clear(); session.installed = false; }));
      session.cleanups.push(connection.on('Page.frameNavigated', ({ frame }) => { if (!frame.parentId) { session.currentUrl = frame.url; session.topFrameId = frame.id; session.contextIds.clear(); session.installed = false; } }));
      await connection.command('Runtime.enable'); await connection.command('Page.enable');
      session.stage = 'binding';
      session.rpc = await createRpcHandler({ connection, service, bindingName, nonce, contextAllowed: id => session.currentUrl === 'app://-/index.html' && session.contextIds.has(id) });
      session.cleanups.push(connection.on('Runtime.bindingCalled', event => { void session.rpc.handle(event); }));
      await connection.command('Runtime.addBinding', { name: bindingName });
      session.install = async () => {
        if (session.installing || session.currentUrl !== 'app://-/index.html') return;
        session.installing = true;
        try {
          const config = await service.dispatch('config.get');
          session.stage = 'bundle';
          const expression = await injectionBuilder({ bindingName, nonce, config });
          const targetStillValid = await connection.evaluate("location.href === 'app://-/index.html'");
          if (!targetStillValid || stopped) return;
          session.stage = 'install';
          await connection.evaluate(expression); session.installed = true; session.stage = 'ready';
        } finally { session.installing = false; }
      };
      await session.install();
      return session;
    } catch { await release(session); throw new Error(`Renderer attach failed at ${session.stage}`); }
  }
  function status() { return { running: !stopped, pid: process.pid, port, windows: sessions.size, installed: [...sessions.values()].filter(s => s.installed).length, error: lastError }; }
  async function tick() {
    if (stopped || polling) return; polling = true;
    try {
      let stopRequested = false; try { await readFile(controlPath); stopRequested = true; } catch (e) { if (e.code !== 'ENOENT') throw e; }
      if (stopRequested) { void stop(); return; }
      const targets = await discoverImpl(port); const ids = new Set(targets.map(t => t.id)); let failed = false;
      for (const [id, session] of sessions) if (!ids.has(id) || session.connection.closed) { sessions.delete(id); await release(session); }
      for (const target of targets) {
        try {
          let session = sessions.get(target.id);
          if (!session) { session = await attach(target); sessions.set(target.id, session); }
          else if (!session.installed) await session.install();
          if (session.installed && (await service.dispatch('config.get')).telemetry !== false) {
            const snapshot = await session.connection.evaluate(`(${usageSnapshot.toString()})()`);
            const key = JSON.stringify(snapshot);
            if (snapshot && key !== session.usageKey) { await service.dispatch('usage.record', snapshot); session.usageKey = key; }
          }
        } catch (error) { failed = true; lastError = /^Renderer attach failed at (connect|frame|binding|bundle|install|ready)$/.test(error.message) ? error.message : 'Renderer telemetry or reinjection failed'; }
      }
      if (!failed && sessions.size && [...sessions.values()].every(s => s.installed)) lastError = null;
    } catch { lastError = 'Waiting for the loopback Codex debugging endpoint'; }
    finally {
      polling = false;
      if (!stopped) {
        try { await writeFile(statusPath, JSON.stringify(status(), null, 2), { mode: 0o600 }); } catch {}
        timer = setTimeout(tick, pollMs);
      }
    }
  }
  function stop() {
    if (stopPromise) return stopPromise;
    stopped = true; clearTimeout(timer);
    stopPromise = (async () => {
      // In-flight attach must finish before service and lock are released.
      while (polling) await new Promise(resolve => setTimeout(resolve, 20));
      await Promise.allSettled([...sessions.values()].map(s => release(s))); sessions.clear();
      await service.close();
      try { await writeFile(statusPath, JSON.stringify(status(), null, 2), { mode: 0o600 }); } catch {}
      try { await unlink(controlPath); } catch {}
      await unlock();
    })();
    return stopPromise;
  }
  await tick();
  return { status, stop };
}
