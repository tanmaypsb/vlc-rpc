const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { IpcTransport, FrameDecoder, encodeFrame, OPCODE, pipePaths } = require('../src/rpc/ipcTransport');

class PeerSocket extends EventEmitter {
  constructor() { super(); this.writes = []; this.destroyed = false; }
  write(data) { this.writes.push(Buffer.from(data)); return true; }
  destroy() { if (this.destroyed) return; this.destroyed = true; this.emit('close'); }
  end() { this.destroy(); }
  connected() { this.emit('connect'); }
  send(opcode, data) { this.emit('data', encodeFrame(opcode, data)); }
}
function createConnected() {
  const socket = new PeerSocket();
  const transport = new IpcTransport({ clientId: 'fixture', socketFactory: () => socket, platform: 'win32' });
  const connecting = transport.connect();
  socket.connected();
  socket.send(OPCODE.FRAME, { cmd: 'DISPATCH', evt: 'READY', data: { user: { username: 'fixture' } } });
  return connecting.then(() => ({ socket, transport }));
}

test('decoder handles fragmented header and payload, split UTF-8, and coalesced frames', () => {
  const decoder = new FrameDecoder();
  const first = encodeFrame(OPCODE.FRAME, { text: '雪' });
  const second = encodeFrame(OPCODE.PING, { value: 2 });
  assert.deepEqual(decoder.push(first.subarray(0, 3)), []);
  assert.deepEqual(decoder.push(first.subarray(3, 9)), []);
  const rest = Buffer.concat([first.subarray(9), second]);
  const frames = decoder.push(rest);
  assert.equal(frames.length, 2);
  assert.equal(frames[0].data.text, '雪');
  assert.equal(frames[1].opcode, OPCODE.PING);
});

test('decoder state is isolated and reset between connections', () => {
  const first = new FrameDecoder();
  const second = new FrameDecoder();
  const frame = encodeFrame(OPCODE.FRAME, { value: 'one' });
  first.push(frame.subarray(0, 5));
  assert.equal(second.push(encodeFrame(OPCODE.FRAME, { value: 'two' }))[0].data.value, 'two');
  first.reset();
  assert.equal(first.push(encodeFrame(OPCODE.FRAME, { value: 'fresh' }))[0].data.value, 'fresh');
});

test('malformed JSON and oversized frame lengths are rejected safely', () => {
  const malformed = Buffer.alloc(9);
  malformed.writeInt32LE(OPCODE.FRAME, 0); malformed.writeInt32LE(1, 4); malformed[8] = 0xff;
  assert.throws(() => new FrameDecoder().push(malformed), /Malformed IPC JSON/);
  const huge = Buffer.alloc(8); huge.writeInt32LE(4, 0); huge.writeInt32LE(99, 4);
  assert.throws(() => new FrameDecoder(32).push(huge), /Invalid IPC frame length/);
  assert.throws(() => encodeFrame(1, 'x'.repeat(100), 8), /exceeds configured limit/);
});

test('Windows discovery uses Discord named-pipe paths', () => {
  assert.equal(pipePaths('win32')[0], '\\\\?\\pipe\\discord-ipc-0');
  assert.equal(pipePaths('win32').length, 10);
});

test('handshake is sent and READY transitions connecting to ready', async () => {
  const { socket, transport } = await createConnected();
  assert.equal(transport.state, 'ready');
  const decoder = new FrameDecoder();
  assert.equal(decoder.push(socket.writes[0])[0].data.client_id, 'fixture');
  await transport.close(0);
});

test('requests correlate acknowledgements by nonce and reject Discord errors', async () => {
  const { socket, transport } = await createConnected();
  const request = transport.request('SET_ACTIVITY', { x: 1 });
  const sent = new FrameDecoder().push(socket.writes.at(-1))[0].data;
  socket.send(OPCODE.FRAME, { nonce: 'wrong', data: {} });
  assert.equal(transport.pending.size, 1);
  socket.send(OPCODE.FRAME, { nonce: sent.nonce, data: { ok: true } });
  assert.deepEqual(await request, { ok: true });
  const rejected = transport.request('SET_ACTIVITY');
  const failed = new FrameDecoder().push(socket.writes.at(-1))[0].data;
  socket.send(OPCODE.FRAME, { nonce: failed.nonce, evt: 'ERROR', data: { message: 'denied' } });
  await assert.rejects(rejected, /denied/);
  await transport.close(0);
});

test('acknowledgement timeout removes pending request', async () => {
  const { transport } = await createConnected();
  transport.requestTimeoutMs = 10;
  await assert.rejects(transport.request('SET_ACTIVITY'), /timed out/);
  assert.equal(transport.pending.size, 0);
  await transport.close(0);
});

function createFakeClock() {
  let nextId = 0; // Intentionally start at 0 to catch falsy timer-ID bugs.
  const timers = new Map();
  const scheduled = [];
  return {
    timers,
    scheduled,
    clock: {
      setTimeout(fn, ms) {
        const id = nextId++;
        const entry = { id, fn, ms };
        timers.set(id, entry);
        scheduled.push(ms);
        return id;
      },
      clearTimeout(id) {
        timers.delete(id);
      },
    },
    activeCount() {
      return timers.size;
    },
    async runNext() {
      const next = timers.values().next().value;
      assert.ok(next, 'expected a pending timer');
      timers.delete(next.id);
      next.fn();
      await new Promise((resolve) => setImmediate(resolve));
      return next.ms;
    },
    async flushAll() {
      for (const entry of [...timers.values()]) {
        timers.delete(entry.id);
        entry.fn();
      }
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

async function flushMicrotasks(count = 5) {
  for (let i = 0; i < count; i += 1) await Promise.resolve();
}

test('connection failures allow a fresh connection attempt', async () => {
  const sockets = [];
  const transport = new IpcTransport({ clientId: 'fixture', platform: 'win32', socketFactory: () => { const socket = new PeerSocket(); sockets.push(socket); queueMicrotask(() => socket.emit('error', new Error('refused'))); return socket; }, connectTimeoutMs: 5 });
  const first = transport.connect();
  await assert.rejects(first, /connection failed|READY timeout/);
  const second = transport.connect();
  assert.notEqual(first, second);
  await assert.rejects(second, /connection failed|READY timeout/);
  await transport.close(0);
});

test('ping is answered and shutdown is idempotent with cleanup', async () => {
  const { socket, transport } = await createConnected();
  socket.send(OPCODE.PING, { ping: 1 });
  assert.equal(new FrameDecoder().push(socket.writes.at(-1))[0].opcode, OPCODE.PONG);
  await Promise.all([transport.close(5), transport.close(5)]);
  assert.equal(transport.state, 'disconnected');
  assert.equal(transport.pending.size, 0);
});

test('reconnect backoff starts at 1000ms, doubles, and caps at 30000ms', async () => {
  const fake = createFakeClock();
  const transport = new IpcTransport({
    clientId: 'fixture-secret-id',
    platform: 'win32',
    clock: fake.clock,
    connectTimeoutMs: 500,
    socketFactory: () => {
      const socket = new PeerSocket();
      queueMicrotask(() => socket.emit('error', new Error('refused')));
      return socket;
    },
  });

  await assert.rejects(transport.connect(), /connection failed/);
  assert.equal(fake.activeCount(), 1);
  assert.equal(fake.scheduled.at(-1), 1000);

  const observed = [fake.scheduled.at(-1)];
  for (let i = 0; i < 6; i += 1) {
    await fake.runNext();
    await flushMicrotasks(25);
    assert.equal(fake.activeCount(), 1);
    observed.push(fake.scheduled.at(-1));
  }

  assert.deepEqual(observed, [1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  await transport.close(0);
  assert.equal(fake.activeCount(), 0);
});

test('backoff resets to 1000ms after READY and recovers automatically on disconnect', async () => {
  const fake = createFakeClock();
  let attempt = 0;
  let activeSocket = null;
  let readyCount = 0;
  const transport = new IpcTransport({
    clientId: 'fixture',
    platform: 'win32',
    clock: fake.clock,
    connectTimeoutMs: 500,
    socketFactory: () => {
      const socket = new PeerSocket();
      activeSocket = socket;
      const currentAttempt = attempt;
      queueMicrotask(() => {
        if (currentAttempt < 3) {
          socket.emit('error', new Error('refused'));
        } else {
          socket.connected();
          socket.send(OPCODE.FRAME, { cmd: 'DISPATCH', evt: 'READY', data: { user: { username: 'ok' } } });
        }
      });
      return socket;
    },
  });
  transport.on('ready', () => { readyCount += 1; });

  await assert.rejects(transport.connect(), /connection failed/); // attempt 0 failed -> 1000ms
  attempt = 1;
  await fake.runNext(); // attempt 1 failed -> 2000ms
  await flushMicrotasks(25);
  attempt = 2;
  await fake.runNext(); // attempt 2 failed -> 4000ms
  await flushMicrotasks(25);
  assert.deepEqual(fake.scheduled.filter((ms) => ms !== 500), [1000, 2000, 4000]);

  attempt = 3;
  await fake.runNext(); // attempt 3 succeeds -> READY resets backoff
  await flushMicrotasks(10);
  assert.equal(transport.state, 'ready');
  assert.equal(readyCount, 1);
  assert.equal(fake.activeCount(), 0);

  // Unexpected disconnect must schedule at reset 1000ms delay, then 2000ms on next failure.
  const pending = transport.request('SET_ACTIVITY', {});
  activeSocket.destroy();
  await assert.rejects(pending, /closed/);
  assert.equal(transport.state, 'disconnected');
  assert.equal(fake.activeCount(), 1);
  assert.equal(fake.scheduled.at(-1), 1000);

  attempt = 0;
  await fake.runNext();
  await flushMicrotasks(25);
  assert.equal(fake.scheduled.at(-1), 2000);

  // Automatic recovery on next retry succeeds.
  attempt = 3;
  await fake.runNext();
  await flushMicrotasks(10);
  assert.equal(transport.state, 'ready');
  assert.equal(readyCount, 2);

  const closing = transport.close(0);
  await fake.runNext();
  await closing;
  assert.equal(fake.activeCount(), 0);
});

test('connect and READY timeouts are bounded and trigger automatic retry', async () => {
  const fake = createFakeClock();
  const sockets = [];
  const transport = new IpcTransport({
    clientId: 'fixture',
    platform: 'win32',
    clock: fake.clock,
    connectTimeoutMs: 250,
    socketFactory: () => {
      const socket = new PeerSocket();
      sockets.push(socket);
      return socket;
    },
  });

  // Connect timeout bounds hanging pipe discovery.
  const firstAttempt = transport.connect();
  const firstRejection = assert.rejects(firstAttempt, /connect timeout/);
  assert.equal(fake.activeCount(), 1);
  assert.equal(await fake.runNext(), 250);
  await firstRejection;
  assert.equal(sockets[0].destroyed, true);
  assert.equal(fake.activeCount(), 1);
  assert.equal(fake.scheduled.at(-1), 1000);

  // Reconnect triggers attempt 2; peer connects but never sends READY.
  const secondDelay = await fake.runNext();
  assert.equal(secondDelay, 1000);
  const secondSocket = sockets.at(-1);
  secondSocket.connected();
  assert.equal(fake.activeCount(), 1);
  assert.equal(await fake.runNext(), 250); // READY timeout
  assert.equal(secondSocket.destroyed, true);
  assert.equal(transport.state, 'disconnected');
  assert.equal(fake.activeCount(), 1);
  assert.equal(fake.scheduled.at(-1), 2000);

  await transport.close(0);
  assert.equal(fake.activeCount(), 0);
});

test('handshake failures reject promptly, emit sanitized diagnostics, and schedule retry', async () => {
  const fake = createFakeClock();
  const diagnostics = [];
  let mode = 'write-error';
  let socket = null;
  const transport = new IpcTransport({
    clientId: 'super-secret-client-id',
    platform: 'win32',
    clock: fake.clock,
    socketFactory: () => {
      socket = new PeerSocket();
      if (mode === 'write-error') {
        socket.write = () => { throw new Error('raw-write-secret'); };
      }
      return socket;
    },
  });
  transport.on('diagnostic', (msg) => diagnostics.push(msg));

  // Handshake write error.
  const attempt1 = transport.connect();
  socket.connected();
  await assert.rejects(attempt1, /raw-write-secret|write/);
  assert.equal(fake.activeCount(), 1);
  assert.equal(fake.scheduled.at(-1), 1000);

  // Peer closes after handshake before READY.
  mode = 'close-before-ready';
  const attempt2 = transport.connect();
  assert.equal(fake.activeCount(), 1); // Old timer cleared, only connect timer active.
  socket.connected();
  socket.destroy();
  await assert.rejects(attempt2, /handshake closed/);
  assert.equal(fake.activeCount(), 1);
  assert.equal(fake.scheduled.at(-1), 2000);

  // Peer sends OPCODE.CLOSE before READY.
  const attempt3 = transport.connect();
  socket.connected();
  socket.send(OPCODE.CLOSE, {});
  await assert.rejects(attempt3, /requested IPC close/);
  assert.equal(fake.activeCount(), 1);
  assert.equal(fake.scheduled.at(-1), 4000);

  // Peer sends malformed frame before READY.
  const attempt4 = transport.connect();
  socket.connected();
  socket.emit('data', Buffer.from([1, 0, 0, 0, 1, 0, 0, 0, 0xff]));
  await assert.rejects(attempt4, /Malformed IPC JSON/);
  assert.equal(fake.activeCount(), 1);
  assert.equal(fake.scheduled.at(-1), 8000);

  assert.ok(diagnostics.length >= 2);
  for (const msg of diagnostics) {
    assert.ok(!msg.includes('super-secret-client-id'));
    assert.ok(!msg.includes('pipe'));
    assert.ok(!msg.includes('raw-write-secret'));
  }

  await transport.close(0);
  assert.equal(fake.activeCount(), 0);
});

test('stale socket events and concurrent calls never duplicate attempts or retries', async () => {
  const fake = createFakeClock();
  const sockets = [];
  const transport = new IpcTransport({
    clientId: 'fixture',
    platform: 'win32',
    clock: fake.clock,
    socketFactory: () => {
      const socket = new PeerSocket();
      sockets.push(socket);
      return socket;
    },
  });

  // Concurrent connect() calls share one attempt and one socket.
  const p1 = transport.connect();
  const p2 = transport.connect();
  assert.equal(p1, p2);
  assert.equal(sockets.length, 1);

  // Emitting both error and close on pipe 0 advances to pipe 1 only once.
  const sock0 = sockets[0];
  sock0.emit('error', new Error('refused'));
  sock0.emit('close');
  assert.equal(sockets.length, 2);

  // Connect pipe 1 and reach READY.
  const sock1 = sockets[1];
  sock1.connected();
  sock1.send(OPCODE.FRAME, { cmd: 'DISPATCH', evt: 'READY', data: {} });
  await p1;
  assert.equal(transport.state, 'ready');

  // Late events from stale pipe 0 must not disconnect active pipe 1 or schedule retries.
  sock0.emit('error', new Error('late error'));
  sock0.emit('close');
  assert.equal(transport.state, 'ready');
  assert.equal(fake.activeCount(), 0);

  // Unexpected close on active pipe 1 schedules exactly one reconnect timer.
  sock1.destroy();
  sock1.emit('error', new Error('after close'));
  transport.scheduleReconnect();
  assert.equal(transport.state, 'disconnected');
  assert.equal(fake.activeCount(), 1);
  assert.deepEqual(fake.scheduled.filter((ms) => ms !== 5000), [1000]);

  // Manual connect cancels the pending reconnect timer.
  const p3 = transport.connect();
  const sock2 = sockets[2];
  // Connect timer only (reconnect timer cleared).
  assert.equal(fake.activeCount(), 1);
  assert.equal([...fake.timers.values()][0].ms, 5000);
  // Stale events from sock1 must not interrupt sock2.
  sock1.emit('close');
  sock1.emit('error', new Error('stale'));
  assert.equal(transport.state, 'connecting');
  sock2.connected();
  sock2.send(OPCODE.FRAME, { cmd: 'DISPATCH', evt: 'READY', data: {} });
  await p3;
  assert.equal(transport.state, 'ready');
  assert.equal(fake.activeCount(), 0);

  const closing = transport.close(0);
  await fake.runNext();
  await closing;
  assert.equal(fake.activeCount(), 0);
});

test('shutdown cancels reconnect timers, aborts connecting, and bounds ready close', async () => {
  const fake = createFakeClock();
  let socket = null;
  let attempts = 0;
  const transport1 = new IpcTransport({
    clientId: 'fixture',
    platform: 'win32',
    clock: fake.clock,
    socketFactory: () => {
      attempts += 1;
      socket = new PeerSocket();
      queueMicrotask(() => socket.emit('error', new Error('refused')));
      return socket;
    },
  });

  await assert.rejects(transport1.connect(), /connection failed/);
  assert.equal(fake.activeCount(), 1);
  const attemptsBeforeClose = attempts;
  await transport1.close(50);
  assert.equal(fake.activeCount(), 0);
  await fake.flushAll();
  assert.equal(attempts, attemptsBeforeClose);
  await assert.rejects(transport1.connect(), /closed/);

  // Shutdown while connecting rejects pending connect promptly without scheduling retries.
  let connectingSocket = null;
  const transport2 = new IpcTransport({
    clientId: 'fixture',
    platform: 'win32',
    clock: fake.clock,
    socketFactory: () => {
      connectingSocket = new PeerSocket();
      return connectingSocket;
    },
  });
  const pendingConnect = transport2.connect();
  await transport2.close(500);
  await assert.rejects(pendingConnect, /shutdown/);
  assert.equal(connectingSocket.destroyed, true);
  assert.equal(fake.activeCount(), 0);

  // Bounded shutdown when ready peer ignores OPCODE.CLOSE.
  let readySocket = null;
  const transport3 = new IpcTransport({
    clientId: 'fixture',
    platform: 'win32',
    clock: fake.clock,
    socketFactory: () => {
      readySocket = new PeerSocket();
      return readySocket;
    },
  });
  const p3 = transport3.connect();
  readySocket.connected();
  readySocket.send(OPCODE.FRAME, { cmd: 'DISPATCH', evt: 'READY', data: {} });
  await p3;

  let closeResolved = false;
  const closePromise = transport3.close(100).then(() => { closeResolved = true; });
  assert.equal(new FrameDecoder().push(readySocket.writes.at(-1))[0].opcode, OPCODE.CLOSE);
  assert.equal(closeResolved, false);
  assert.equal(fake.activeCount(), 1);
  assert.equal(await fake.runNext(), 100);
  await closePromise;
  assert.equal(closeResolved, true);
  assert.equal(readySocket.destroyed, true);
  assert.equal(transport3.state, 'disconnected');
  assert.equal(fake.activeCount(), 0);
});

test('pending request limit is enforced and Discord error messages are bounded', async () => {
  const { socket, transport } = await createConnected();
  transport.maxPending = 2;
  const r1 = transport.request('SET_ACTIVITY', { n: 1 });
  const r2 = transport.request('SET_ACTIVITY', { n: 2 });
  await assert.rejects(transport.request('SET_ACTIVITY', { n: 3 }), /pending request limit/);

  const decoder = new FrameDecoder();
  const frame1 = decoder.push(socket.writes[1])[0].data;
  const frame2 = decoder.push(socket.writes[2])[0].data;
  socket.send(OPCODE.FRAME, { nonce: frame1.nonce, evt: 'ERROR', data: { message: 'token=fixture-secret\n' + 'e'.repeat(300) } });
  await assert.rejects(r1, (err) => (
    err.message.length === 160 &&
    !err.message.includes('fixture-secret') &&
    !err.message.includes('\n') &&
    err.message.includes('[redacted]')
  ));
  socket.send(OPCODE.FRAME, { nonce: frame2.nonce, data: { ok: true } });
  assert.deepEqual(await r2, { ok: true });
  await transport.close(0);
});
