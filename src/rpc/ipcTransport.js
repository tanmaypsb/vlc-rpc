const { EventEmitter } = require('events');
const net = require('net');
const crypto = require('crypto');

const OPCODE = { HANDSHAKE: 0, FRAME: 1, CLOSE: 2, PING: 3, PONG: 4 };
const MAX_FRAME_BYTES = 1024 * 1024;

function encodeFrame(opcode, payload, maxFrameBytes = MAX_FRAME_BYTES) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  if (body.length > maxFrameBytes) throw new RangeError('IPC frame exceeds configured limit');
  const frame = Buffer.allocUnsafe(8 + body.length);
  frame.writeInt32LE(opcode, 0);
  frame.writeInt32LE(body.length, 4);
  body.copy(frame, 8);
  return frame;
}

class FrameDecoder {
  constructor(maxFrameBytes = MAX_FRAME_BYTES) {
    this.maxFrameBytes = maxFrameBytes;
    this.buffer = Buffer.alloc(0);
  }

  push(chunk) {
    if (!Buffer.isBuffer(chunk)) throw new TypeError('IPC data must be a Buffer');
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : Buffer.from(chunk);
    const frames = [];
    let offset = 0;
    while (this.buffer.length - offset >= 8) {
      const opcode = this.buffer.readInt32LE(offset);
      const length = this.buffer.readInt32LE(offset + 4);
      if (length < 0 || length > this.maxFrameBytes) {
        this.reset();
        throw new RangeError('Invalid IPC frame length');
      }
      if (this.buffer.length - offset < 8 + length) break;
      const bytes = this.buffer.subarray(offset + 8, offset + 8 + length);
      let data;
      try {
        data = JSON.parse(bytes.toString('utf8'));
      } catch {
        this.reset();
        throw new SyntaxError('Malformed IPC JSON frame');
      }
      frames.push({ opcode, data });
      offset += 8 + length;
    }
    if (offset) this.buffer = Buffer.from(this.buffer.subarray(offset));
    if (this.buffer.length > this.maxFrameBytes + 8) {
      this.reset();
      throw new RangeError('IPC receive buffer exceeds configured limit');
    }
    return frames;
  }

  reset() {
    this.buffer = Buffer.alloc(0);
  }
}

function pipePaths(platform, env = process.env) {
  if (platform === 'win32') return Array.from({ length: 10 }, (_, index) => '\\\\?\\pipe\\discord-ipc-' + index);
  const prefix = env.XDG_RUNTIME_DIR || env.TMPDIR || env.TMP || env.TEMP || '/tmp';
  return Array.from({ length: 10 }, (_, index) => prefix.replace(/\/$/, '') + '/discord-ipc-' + index);
}

class IpcTransport extends EventEmitter {
  constructor({ clientId, socketFactory = (path) => net.createConnection(path), platform = process.platform,
    env = process.env, clock = { setTimeout, clearTimeout }, connectTimeoutMs = 5000,
    requestTimeoutMs = 5000, maxPending = 16, maxFrameBytes = MAX_FRAME_BYTES, reconnectBaseMs = 1000, reconnectMaxMs = 30000 } = {}) {
    super();
    this.clientId = clientId;
    this.socketFactory = socketFactory;
    this.paths = pipePaths(platform, env);
    this.clock = clock;
    this.connectTimeoutMs = connectTimeoutMs;
    this.requestTimeoutMs = requestTimeoutMs;
    this.maxPending = maxPending;
    this.maxFrameBytes = maxFrameBytes;
    this.state = 'disconnected';
    this.socket = null;
    this.decoder = null;
    this.pending = new Map();
    this.generation = 0;
    this.connectPromise = null;
    this.closed = false;
    this.pathIndex = 0;
    this.readyWaiter = null;
    this.connectTimer = null;
    this.closePromise = null;
    this.reconnectBaseMs = reconnectBaseMs;
    this.reconnectMaxMs = reconnectMaxMs;
    this.reconnectDelayMs = Math.min(reconnectBaseMs, reconnectMaxMs);
    this.reconnectTimer = null;
  }

  clearConnectTimer() {
    if (this.connectTimer !== null) {
      this.clock.clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
  }

  clearReconnectTimer() {
    if (this.reconnectTimer !== null) {
      this.clock.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  connect() {
    if (this.closed) return Promise.reject(new Error('IPC transport is closed'));
    if (this.state === 'ready') return Promise.resolve();
    if (this.connectPromise) return this.connectPromise;
    this.clearReconnectTimer();
    this.state = 'connecting';
    const generation = ++this.generation;
    this.pathIndex = 0;
    this.decoder = new FrameDecoder(this.maxFrameBytes);
    this.connectPromise = new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error) => {
        if (settled || generation !== this.generation) return;
        settled = true;
        this.clearConnectTimer();
        this.connectPromise = null;
        this.readyWaiter = null;
        if (error) {
          this.generation += 1;
          this.state = 'disconnected';
          if (this.decoder) this.decoder.reset();
          this.cleanupSocket();
          reject(error);
          this.scheduleReconnect();
        } else {
          this.state = 'ready';
          this.reconnectDelayMs = Math.min(this.reconnectBaseMs, this.reconnectMaxMs);
          this.clearReconnectTimer();
          resolve();
          this.emit('ready');
        }
      };
      this.readyWaiter = {
        generation,
        resolve: () => finish(),
        reject: (error) => {
          if (settled) return;
          settled = true;
          reject(error);
        },
      };
      const tryPath = () => {
        if (settled || generation !== this.generation || this.closed) return;
        if (this.pathIndex >= this.paths.length) return finish(new Error('Discord IPC connection failed'));
        this.cleanupSocket();
        let socket;
        try {
          socket = this.socketFactory(this.paths[this.pathIndex++]);
        } catch {
          this.emit('diagnostic', 'Discord IPC pipe open failed');
          tryPath();
          return;
        }
        if (settled || generation !== this.generation || this.closed) {
          if (socket && !socket.destroyed) socket.destroy();
          return;
        }
        this.socket = socket;
        let connected = false;
        let pathFailed = false;
        const failPath = () => {
          if (pathFailed || settled || generation !== this.generation || socket !== this.socket) return;
          pathFailed = true;
          this.cleanupSocket();
          tryPath();
        };
        const onConnect = () => {
          if (settled || generation !== this.generation || this.closed || socket !== this.socket) {
            if (socket && !socket.destroyed) socket.destroy();
            return;
          }
          connected = true;
          try {
            socket.write(encodeFrame(OPCODE.HANDSHAKE, { v: 1, client_id: this.clientId }, this.maxFrameBytes));
          } catch (error) {
            finish(error);
            this.emit('diagnostic', 'Discord IPC handshake write failed');
            return;
          }
          if (settled || generation !== this.generation || this.closed || socket !== this.socket) return;
          this.clearConnectTimer();
          this.connectTimer = this.clock.setTimeout(() => {
            this.connectTimer = null;
            finish(new Error('Discord IPC READY timeout'));
          }, this.connectTimeoutMs);
        };
        socket.once('connect', onConnect);
        socket.on('data', (chunk) => {
          if (generation !== this.generation || socket !== this.socket) return;
          let frames;
          try {
            frames = this.decoder.push(chunk);
          } catch (error) {
            if (!settled) finish(error);
            else this.disconnect(new Error('Malformed Discord IPC frame received'));
            this.emit('diagnostic', 'Malformed Discord IPC frame received');
            return;
          }
          for (const frame of frames) this.onFrame(frame, generation);
        });
        socket.on('error', () => {
          if (generation !== this.generation || socket !== this.socket) return;
          if (!connected) failPath();
          else this.disconnect(new Error('Discord IPC socket error'));
        });
        socket.on('close', () => {
          if (generation !== this.generation || socket !== this.socket) return;
          if (!settled) {
            if (!connected) failPath();
            else this.disconnect(new Error('Discord IPC handshake closed'));
          } else {
            this.disconnect(new Error('Discord IPC closed'));
          }
        });
        if (this.connectTimer === null) {
          this.connectTimer = this.clock.setTimeout(() => {
            this.connectTimer = null;
            finish(new Error('Discord IPC connect timeout'));
          }, this.connectTimeoutMs);
        }
      };
      tryPath();
    });
    return this.connectPromise;
  }

  scheduleReconnect() {
    if (this.closed || this.reconnectTimer !== null || this.state !== 'disconnected' || this.connectPromise) return;
    const delay = Math.min(this.reconnectMaxMs, this.reconnectDelayMs);
    this.reconnectDelayMs = Math.min(this.reconnectMaxMs, delay * 2);
    this.reconnectTimer = this.clock.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.closed && this.state === 'disconnected' && !this.connectPromise) void this.connect().catch(() => {});
    }, delay);
  }

  onFrame(frame, generation) {
    if (generation !== this.generation) return;
    if (frame.opcode === OPCODE.PING) {
      if (!this.socket) return;
      try {
        this.socket.write(encodeFrame(OPCODE.PONG, frame.data, this.maxFrameBytes));
      } catch {
        this.disconnect(new Error('Discord IPC socket write failed'));
      }
      return;
    }
    if (frame.opcode === OPCODE.CLOSE) {
      this.disconnect(new Error('Discord requested IPC close'));
      return;
    }
    if (frame.opcode !== OPCODE.FRAME || !frame.data || typeof frame.data !== 'object') return;
    if (frame.data.cmd === 'DISPATCH' && frame.data.evt === 'READY') {
      if (this.readyWaiter && this.readyWaiter.generation === generation) this.readyWaiter.resolve(frame.data.data);
      return;
    }
    const request = frame.data.nonce && this.pending.get(frame.data.nonce);
    if (!request || request.generation !== generation) return;
    this.pending.delete(frame.data.nonce);
    this.clock.clearTimeout(request.timer);
    if (frame.data.evt === 'ERROR') {
      const raw = frame.data.data && typeof frame.data.data.message === 'string'
        ? frame.data.data.message
        : 'Discord rejected IPC request';
      const sanitized = raw
        .replace(/(password|token|secret|authorization)\s*[:=]\s*[^\s,;]+/gi, '$1=[redacted]')
        .replace(/[\r\n\t]+/g, ' ')
        .slice(0, 160);
      request.reject(new Error(sanitized || 'Discord rejected IPC request'));
    } else request.resolve(frame.data.data);
  }

  request(command, args = {}) {
    if (this.state !== 'ready' || !this.socket) return Promise.reject(new Error('Discord IPC is disconnected'));
    if (this.pending.size >= this.maxPending) return Promise.reject(new Error('Discord IPC pending request limit reached'));
    const nonce = crypto.randomUUID();
    const generation = this.generation;
    return new Promise((resolve, reject) => {
      const timer = this.clock.setTimeout(() => {
        const request = this.pending.get(nonce);
        if (request && request.generation === generation) {
          this.pending.delete(nonce);
          reject(new Error('Discord IPC acknowledgement timed out'));
        }
      }, this.requestTimeoutMs);
      this.pending.set(nonce, { resolve, reject, timer, generation });
      try {
        this.socket.write(encodeFrame(OPCODE.FRAME, { cmd: command, args, nonce }, this.maxFrameBytes));
      } catch (error) {
        this.pending.delete(nonce);
        this.clock.clearTimeout(timer);
        reject(error);
      }
    });
  }

  disconnect(error = new Error('Discord IPC disconnected')) {
    if (this.state === 'disconnected' && !this.socket && !this.readyWaiter) return;
    const readyWaiter = this.readyWaiter;
    this.generation += 1;
    this.state = 'disconnected';
    this.clearConnectTimer();
    this.connectPromise = null;
    this.readyWaiter = null;
    if (this.decoder) this.decoder.reset();
    for (const request of this.pending.values()) {
      this.clock.clearTimeout(request.timer);
      request.reject(error);
    }
    this.pending.clear();
    this.cleanupSocket();
    if (readyWaiter) readyWaiter.reject(error);
    this.emit('disconnect', error);
    this.scheduleReconnect();
  }

  cleanupSocket() {
    const socket = this.socket;
    this.socket = null;
    if (socket && !socket.destroyed) socket.destroy();
  }

  close(timeoutMs = 1000) {
    if (this.closePromise) return this.closePromise;
    this.closed = true;
    this.clearReconnectTimer();
    this.closePromise = new Promise((resolve) => {
      const socket = this.socket;
      const shouldWaitForClose = this.state === 'ready' && socket && !socket.destroyed;
      if (!shouldWaitForClose) {
        this.disconnect(new Error('Discord IPC shutdown'));
        resolve();
        return;
      }
      let finished = false;
      let timer = null;
      const finalize = () => {
        if (finished) return;
        finished = true;
        if (timer !== null) {
          this.clock.clearTimeout(timer);
          timer = null;
        }
        socket.removeListener('close', finalize);
        this.disconnect(new Error('Discord IPC shutdown'));
        resolve();
      };
      socket.once('close', finalize);
      try { socket.write(encodeFrame(OPCODE.CLOSE, {}, this.maxFrameBytes)); } catch {}
      if (finished) return;
      timer = this.clock.setTimeout(finalize, Math.max(0, timeoutMs));
    });
    return this.closePromise;
  }
}

module.exports = { IpcTransport, FrameDecoder, encodeFrame, pipePaths, OPCODE };
