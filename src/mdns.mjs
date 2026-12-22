import dgram from 'node:dgram';

const MDNS_ADDR = '224.0.0.251';
const MDNS_PORT = 5353;

function encodeDnsName(name) {
  const parts = name.replace(/\.$/, '').split('.');
  const bufs = [];
  for (const part of parts) {
    const b = Buffer.from(part, 'utf8');
    bufs.push(Buffer.from([b.length]), b);
  }
  bufs.push(Buffer.from([0]));
  return Buffer.concat(bufs);
}

function decodeDnsName(msg, offset) {
  const labels = [];
  let pos = offset;
  let jumped = false;
  let nextPos = offset;
  let guard = 0;

  while (pos < msg.length && guard++ < 64) {
    const len = msg[pos];
    if (len === 0) {
      if (!jumped) nextPos = pos + 1;
      break;
    }
    if ((len & 0xc0) === 0xc0) {
      if (pos + 1 >= msg.length) break;
      const ptr = ((len & 0x3f) << 8) | msg[pos + 1];
      if (!jumped) nextPos = pos + 2;
      pos = ptr;
      jumped = true;
      continue;
    }
    pos += 1;
    if (pos + len > msg.length) break;
    labels.push(msg.subarray(pos, pos + len).toString('utf8'));
    pos += len;
  }

  return { name: labels.join('.').toLowerCase(), nextPos };
}

function buildAResponse(hostname, ipv4) {
  const ipParts = ipv4.split('.').map((n) => Number(n) & 0xff);
  if (ipParts.length !== 4) return null;

  const header = Buffer.alloc(12);
  header.writeUInt16BE(0, 0);      // ID = 0 for mDNS
  header.writeUInt16BE(0x8400, 2); // Response + Authoritative
  header.writeUInt16BE(0, 4);      // QDCOUNT
  header.writeUInt16BE(1, 6);      // ANCOUNT = 1
  header.writeUInt16BE(0, 8);      // NSCOUNT
  header.writeUInt16BE(0, 10);     // ARCOUNT

  const nameBuf = encodeDnsName(hostname);
  const rr = Buffer.alloc(10 + 4);
  rr.writeUInt16BE(1, 0);          // TYPE A
  rr.writeUInt16BE(0x8001, 2);     // CLASS IN + cache flush
  rr.writeUInt32BE(120, 4);        // TTL 120s
  rr.writeUInt16BE(4, 8);          // RDLENGTH 4
  rr[10] = ipParts[0];
  rr[11] = ipParts[1];
  rr[12] = ipParts[2];
  rr[13] = ipParts[3];

  return Buffer.concat([header, nameBuf, rr]);
}

/**
 * Start a zero-dependency lightweight mDNS A-record responder for `<name>.local`.
 * Allows macOS, iOS, iPadOS, and Windows 10/11 devices to visit `http://airshelf.local:<port>`.
 * Fails gracefully if port 5353 multicast is blocked by OS/sandbox.
 */
export function startMdnsResponder(hostname, getIp) {
  const targetName = hostname.toLowerCase().endsWith('.local')
    ? hostname.toLowerCase()
    : `${hostname.toLowerCase()}.local`;

  let socket;
  let active = false;

  try {
    socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  } catch {
    return { active: false, hostname: targetName, close() {} };
  }

  socket.on('error', () => {
    active = false;
    try {
      socket.close();
    } catch {
      // ignore
    }
  });

  socket.on('message', (msg) => {
    if (msg.length < 12) return;
    const flags = msg.readUInt16BE(2);
    const isQuery = (flags & 0x8000) === 0;
    if (!isQuery) return;

    const qdCount = msg.readUInt16BE(4);
    let offset = 12;

    for (let i = 0; i < qdCount && offset < msg.length; i++) {
      const { name, nextPos } = decodeDnsName(msg, offset);
      if (nextPos + 4 > msg.length) break;
      const qtype = msg.readUInt16BE(nextPos);
      offset = nextPos + 4;

      if (name === targetName && (qtype === 1 || qtype === 255)) {
        const ip = typeof getIp === 'function' ? getIp() : getIp;
        if (!ip) return;
        const packet = buildAResponse(targetName, ip);
        if (packet) {
          socket.send(packet, 0, packet.length, MDNS_PORT, MDNS_ADDR, () => {});
        }
        return;
      }
    }
  });

  try {
    socket.bind(MDNS_PORT, () => {
      try {
        socket.addMembership(MDNS_ADDR);
        socket.setMulticastTTL(255);
        socket.setMulticastLoopback(true);
        active = true;
      } catch {
        active = false;
      }
    });
  } catch {
    active = false;
  }

  return {
    get active() {
      return active;
    },
    hostname: targetName,
    close() {
      try {
        socket?.close();
      } catch {
        // ignore
      }
    },
  };
}
