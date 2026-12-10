import test from 'node:test';
import assert from 'node:assert/strict';
import { discover, CdpConnection } from '../src/core/cdp.mjs';

test('discovery rejects non-loopback sockets and mismatched native top-level URLs', async () => {
  const target = { id: 'native', type: 'page', url: 'app://-/index.html', webSocketDebuggerUrl: 'ws://127.0.0.1:9341/devtools/page/native' };
  const targets = [target, { ...target, id: 'external', url: 'https://example.org/' },
    { ...target, id: 'remote', webSocketDebuggerUrl: 'ws://192.168.1.2:9341/devtools/page/native' },
    { ...target, id: 'port', webSocketDebuggerUrl: 'ws://127.0.0.1:9342/devtools/page/native' },
    { ...target, id: 'worker', type: 'worker' }];
  let requested;
  const found = await discover(9341, { fetchImpl: async (url, options) => { requested = { url, options }; return { ok: true, json: async () => targets }; } });
  assert.deepEqual(found.map(t => t.id), ['native']);
  assert.equal(requested.url, 'http://127.0.0.1:9341/json/list');
  assert.equal(requested.options.redirect, 'error');
  await assert.rejects(discover(80), /port/);
  assert.throws(() => new CdpConnection('ws://example.org:9341/devtools/page/id'), /Untrusted/);
});

class Socket extends EventTarget {
  constructor() { super(); this.readyState = 0; queueMicrotask(() => { this.readyState = 1; this.dispatchEvent(new Event('open')); }); }
  emit(value) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(value) })); }
  send(text) { this.last = JSON.parse(text); }
  close() { this.readyState = 3; this.dispatchEvent(new Event('close')); }
}
test('concurrent open callers await one ready connection and share handshake failure', async () => {
  class DeferredSocket extends EventTarget {
    static instances = [];
    constructor() { super(); this.readyState = 0; DeferredSocket.instances.push(this); }
    ready() { this.readyState = 1; this.dispatchEvent(new Event('open')); }
    close() { this.readyState = 3; this.dispatchEvent(new Event('close')); }
  }
  const cdp = new CdpConnection('ws://127.0.0.1:9341/devtools/page/id', { WebSocketImpl: DeferredSocket, timeout: 1000 });
  let firstReady = false, secondReady = false;
  const first = cdp.open().then(() => { firstReady = true; });
  const second = cdp.open().then(() => { secondReady = true; });
  await new Promise(setImmediate);
  assert.equal(firstReady, false); assert.equal(secondReady, false); assert.equal(DeferredSocket.instances.length, 1);
  DeferredSocket.instances[0].ready(); await Promise.all([first, second]);
  assert.equal(cdp.socket.readyState, 1); await cdp.open(); assert.equal(DeferredSocket.instances.length, 1); cdp.close();
  const failed = new CdpConnection('ws://127.0.0.1:9341/devtools/page/id', { WebSocketImpl: DeferredSocket, timeout: 1000 });
  const failure1 = assert.rejects(failed.open(), /failed/), failure2 = assert.rejects(failed.open(), /failed/);
  failed.socket.dispatchEvent(new Event('error')); await Promise.all([failure1, failure2]);
  assert.equal(failed.closed, true); assert.equal(failed.socket.readyState, 3);
});
test('out-of-order CDP replies resolve only their request and closing rejects pending requests', async () => {
  const cdp = new CdpConnection('ws://127.0.0.1:9341/devtools/page/id', { WebSocketImpl: Socket });
  await cdp.open();
  const first = cdp.command('First'), second = cdp.command('Second');
  cdp.socket.emit({ id: 2, result: { value: 'second' } });
  cdp.socket.emit({ id: 1, result: { value: 'first' } });
  assert.deepEqual(await first, { value: 'first' }); assert.deepEqual(await second, { value: 'second' });
  const pending = cdp.command('Third'); const rejected = assert.rejects(pending, /closed/);
  cdp.close(); await rejected; assert.equal(cdp.pending.size, 0);
  await assert.rejects(cdp.command('AfterClose'), /not ready/);
});

test('CDP exceptions and timeouts remain errors and clear pending state', async () => {
  const cdp = new CdpConnection('ws://127.0.0.1:9341/devtools/page/id', { WebSocketImpl: Socket, timeout: 20 });
  await cdp.open();
  const evaluation = cdp.evaluate('unsupported()');
  cdp.socket.emit({ id: cdp.socket.last.id, result: { exceptionDetails: { text: 'Uncaught', exception: { description: 'ReferenceError: unsupported' } } } });
  await assert.rejects(evaluation, /ReferenceError/);
  await assert.rejects(cdp.command('NoReply'), /timed out/);
  assert.equal(cdp.pending.size, 0); cdp.close();
});
