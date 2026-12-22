import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

/**
 * Encode a WebSocket frame (RFC 6455, server-to-client unmasked).
 */
function encodeFrame(opcode, payloadBuffer = Buffer.alloc(0)) {
  const len = payloadBuffer.length;
  let header;

  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }

  return Buffer.concat([header, payloadBuffer]);
}

export class WSClient extends EventEmitter {
  constructor(socket, meta = {}) {
    super();
    this.id = crypto.randomBytes(6).toString('hex');
    this.socket = socket;
    this.meta = meta;
    this.closed = false;
    this.isAlive = true;
    this._buffer = Buffer.alloc(0);
    this._fragments = [];
    this._fragOpcode = 0;

    socket.setNoDelay(true);
    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('close', () => this._handleClose());
    socket.on('error', () => this._handleClose());
  }

  sendJSON(obj) {
    if (this.closed) return;
    try {
      const payload = Buffer.from(JSON.stringify(obj), 'utf8');
      this.socket.write(encodeFrame(0x1, payload));
    } catch {
      this._handleClose();
    }
  }

  ping() {
    if (this.closed) return;
    try {
      this.socket.write(encodeFrame(0x9, Buffer.alloc(0)));
    } catch {
      this._handleClose();
    }
  }

  close(code = 1000) {
    if (this.closed) return;
    try {
      const buf = Buffer.allocUnsafe(2);
      buf.writeUInt16BE(code, 0);
      this.socket.write(encodeFrame(0x8, buf));
      this.socket.end();
    } catch {
      // ignore
    }
    this._handleClose();
  }

  _handleClose() {
    if (this.closed) return;
    this.closed = true;
    this.emit('close');
  }

  _onData(chunk) {
    this._buffer = this._buffer.length ? Buffer.concat([this._buffer, chunk]) : chunk;

    // Guard against absurdly large single frames (> 1MB control message)
    if (this._buffer.length > 2 * 1024 * 1024) {
      this.close(1009);
      return;
    }

    while (this._buffer.length >= 2) {
      const firstByte = this._buffer[0];
      const secondByte = this._buffer[1];
      const fin = (firstByte & 0x80) !== 0;
      const opcode = firstByte & 0x0f;
      const masked = (secondByte & 0x80) !== 0;
      let payloadLen = secondByte & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this._buffer.length < 4) return;
        payloadLen = this._buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this._buffer.length < 10) return;
        const bigLen = this._buffer.readBigUInt64BE(2);
        if (bigLen > 1024n * 1024n) {
          this.close(1009);
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      const totalLen = offset + maskLen + payloadLen;
      if (this._buffer.length < totalLen) return;

      const payload = Buffer.allocUnsafe(payloadLen);
      if (masked) {
        const maskKey = this._buffer.subarray(offset, offset + 4);
        const raw = this._buffer.subarray(offset + 4, totalLen);
        for (let i = 0; i < payloadLen; i++) {
          payload[i] = raw[i] ^ maskKey[i & 3];
        }
      } else {
        this._buffer.copy(payload, 0, offset, totalLen);
      }

      this._buffer = this._buffer.subarray(totalLen);
      this._handleFrame(fin, opcode, payload);
    }
  }

  _handleFrame(fin, opcode, payload) {
    if (opcode === 0x8) {
      // Close
      this.close(1000);
      return;
    }
    if (opcode === 0x9) {
      // Ping -> Pong
      if (!this.closed) {
        try {
          this.socket.write(encodeFrame(0xa, payload));
        } catch {
          this._handleClose();
        }
      }
      return;
    }
    if (opcode === 0xa) {
      // Pong
      this.isAlive = true;
      return;
    }

    if (opcode === 0x0) {
      // Continuation frame
      this._fragments.push(payload);
      if (fin) {
        const full = Buffer.concat(this._fragments);
        const origOpcode = this._fragOpcode;
        this._fragments = [];
        this._fragOpcode = 0;
        this._dispatchMessage(origOpcode, full);
      }
    } else if (opcode === 0x1 || opcode === 0x2) {
      if (fin) {
        this._dispatchMessage(opcode, payload);
      } else {
        this._fragOpcode = opcode;
        this._fragments = [payload];
      }
    }
  }

  _dispatchMessage(opcode, payload) {
    if (opcode !== 0x1) return;
    try {
      const msg = JSON.parse(payload.toString('utf8'));
      this.emit('message', msg);
    } catch {
      // Ignore malformed JSON frames
    }
  }
}

export class MiniWSServer extends EventEmitter {
  constructor() {
    super();
    this.clients = new Map();
    this._heartbeat = setInterval(() => {
      for (const client of this.clients.values()) {
        if (!client.isAlive) {
          client.close(1001);
          continue;
        }
        client.isAlive = false;
        client.ping();
      }
    }, 25000);
    this._heartbeat.unref();
  }

  handleUpgrade(req, socket, meta = {}) {
    const key = req.headers['sec-websocket-key'];
    if (!key) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return null;
    }

    const accept = crypto
      .createHash('sha1')
      .update(key + WS_GUID)
      .digest('base64');

    const headers = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '\r\n',
    ].join('\r\n');

    socket.write(headers);

    const client = new WSClient(socket, meta);
    this.clients.set(client.id, client);

    client.on('close', () => {
      this.clients.delete(client.id);
      this.emit('disconnect', client);
    });

    this.emit('connection', client);
    return client;
  }

  broadcast(obj, excludeId = null) {
    for (const client of this.clients.values()) {
      if (excludeId && client.id === excludeId) continue;
      client.sendJSON(obj);
    }
  }

  sendTo(clientId, obj) {
    const client = this.clients.get(clientId);
    if (client) client.sendJSON(obj);
  }

  closeAll() {
    clearInterval(this._heartbeat);
    for (const client of this.clients.values()) {
      client.close(1001);
    }
    this.clients.clear();
  }
}
