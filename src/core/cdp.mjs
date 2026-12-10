const LOOPBACK = '127.0.0.1';
export async function discover(port = 9341, { fetchImpl = fetch, timeout = 3000 } = {}) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new TypeError('Invalid loopback debugging port');
  const response = await fetchImpl(`http://${LOOPBACK}:${port}/json/list`, { signal: AbortSignal.timeout(timeout), redirect: 'error' });
  if (!response.ok) throw new Error('Codex debugging discovery failed');
  const targets = await response.json();
  if (!Array.isArray(targets) || targets.length > 256) throw new Error('Invalid debugging target inventory');
  return targets.filter(t => {
    if (t.type !== 'page' || t.url !== 'app://-/index.html') return false;
    try { const u = new URL(t.webSocketDebuggerUrl); return u.protocol === 'ws:' && u.hostname === LOOPBACK && Number(u.port) === port && !u.username && !u.password && /^\/devtools\/page\/[\w-]+$/.test(u.pathname); } catch { return false; }
  });
}
export class CdpConnection {
  constructor(url, { WebSocketImpl = WebSocket, timeout = 15000 } = {}) {
    const u = new URL(url);
    if (u.protocol !== 'ws:' || u.hostname !== LOOPBACK || !u.port || u.username || u.password || !/^\/devtools\/page\/[\w-]+$/.test(u.pathname)) throw new Error('Untrusted debugging address');
    this.url = url; this.WebSocketImpl = WebSocketImpl; this.timeout = timeout;
    this.nextId = 1; this.pending = new Map(); this.listeners = new Map(); this.socket = null; this.closed = false; this.opening = null;
  }
  open() {
    if (this.closed) return Promise.reject(new Error('Debugging connection closed'));
    if (!this.opening) this.opening = this.#connect().catch(error => { this.close(); throw error; });
    return this.opening;
  }
  async #connect() {
    const socket = this.socket = new this.WebSocketImpl(this.url);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { reject(new Error('Debugging connection timed out')); this.close(); }, this.timeout);
      socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
      socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Debugging connection failed')); }, { once: true });
      socket.addEventListener('close', () => { clearTimeout(timer); reject(new Error('Debugging connection closed before ready')); this.close(); });
    });
    socket.addEventListener('message', e => {
      let value; try { value = JSON.parse(String(e.data)); } catch { return; }
      if (value.id) {
        const entry = this.pending.get(value.id); if (!entry) return;
        clearTimeout(entry.timer); this.pending.delete(value.id);
        value.error ? entry.reject(new Error(value.error.message || 'Debugging request failed')) : entry.resolve(value.result);
      } else if (value.method) {
        for (const fn of this.listeners.get(value.method) || []) { try { fn(value.params); } catch {} }
      }
    });
  }
  on(method, callback) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(callback);
    return () => this.listeners.get(method)?.delete(callback);
  }
  command(method, params = {}) {
    if (this.closed || this.socket?.readyState !== 1) return Promise.reject(new Error('Debugging connection is not ready'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`Debugging command timed out: ${method}`)); }, this.timeout);
      this.pending.set(id, { resolve, reject, timer });
      try { this.socket.send(JSON.stringify({ id, method, params })); } catch (error) { clearTimeout(timer); this.pending.delete(id); reject(error); }
    });
  }
  async evaluate(expression, { returnByValue = true } = {}) {
    const result = await this.command('Runtime.evaluate', { expression, returnByValue, awaitPromise: true, userGesture: false });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'Renderer evaluation failed');
    return returnByValue ? result.result.value : result.result;
  }
  close() {
    if (this.closed) return; this.closed = true;
    for (const entry of this.pending.values()) { clearTimeout(entry.timer); entry.reject(new Error('Debugging connection closed')); }
    this.pending.clear(); this.listeners.clear(); try { this.socket?.close(); } catch {}
  }
}
