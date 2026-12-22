import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { createAirShelfServer } from '../src/server.mjs';
import { generateQRMatrix, generateQRSvg } from '../public/qr.js';

function createTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'airshelf-test-'));
}

test('AirShelf core API: streaming upload, nested folders, Range preview, ZIP, snippets & path guard', async (t) => {
  const dir = createTempDir();
  const instance = createAirShelfServer({ port: 0, host: '127.0.0.1', dir, mdns: false });
  const info = await instance.start();
  const base = info.localUrl;

  t.after(async () => {
    await instance.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // 1. Server info & low memory check + PWA Service Worker
  const infoRes = await fetch(`${base}/api/info`).then((r) => r.json());
  assert.equal(infoRes.version, '2.0.0');
  assert.equal(infoRes.isHost, true);
  assert.ok(infoRes.memoryMB > 0 && infoRes.memoryMB < 200, `Unexpected RSS: ${infoRes.memoryMB}MB`);
  const swRes = await fetch(`${base}/sw.js`);
  assert.equal(swRes.status, 200);

  // 2. Streaming raw binary upload with Chinese filename
  const payload = Buffer.from('Hello AirShelf 局域网文件窗测试内容 0123456789'.repeat(120), 'utf8');
  const upRes = await fetch(`${base}/api/upload`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent('测试文档.txt'),
      'X-Sender-Name': encodeURIComponent('客厅 Mac'),
    },
    body: payload,
  });
  assert.equal(upRes.status, 200);
  const upJson = await upRes.json();
  assert.equal(upJson.ok, true);
  assert.equal(upJson.item.name, '测试文档.txt');
  assert.equal(upJson.item.size, payload.length);

  // 3. Nested folder upload via X-Relative-Path
  const nestedRes = await fetch(`${base}/api/upload`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent('photo.txt'),
      'X-Relative-Path': encodeURIComponent('相册备份/2026/photo.txt'),
    },
    body: Buffer.from('nested-ok'),
  });
  assert.equal(nestedRes.status, 200);

  // 4. List root directory
  const listRes = await fetch(`${base}/api/files`).then((r) => r.json());
  assert.ok(listRes.items.some((i) => i.name === '测试文档.txt'));
  assert.ok(listRes.items.some((i) => i.name === '相册备份' && i.isDir));

  // 5. HTTP 206 Range streaming preview
  const rangeRes = await fetch(`${base}/api/preview?path=${encodeURIComponent('测试文档.txt')}`, {
    headers: { Range: 'bytes=0-19' },
  });
  assert.equal(rangeRes.status, 206);
  const chunk = Buffer.from(await rangeRes.arrayBuffer());
  assert.equal(chunk.length, 20);
  assert.deepEqual(chunk, payload.subarray(0, 20));

  // 6. Streaming ZIP download (multiple items including nested folder)
  const zipRes = await fetch(`${base}/api/zip`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paths: ['测试文档.txt', '相册备份'] }),
  });
  assert.equal(zipRes.status, 200);
  assert.equal(zipRes.headers.get('content-type'), 'application/zip');
  const zipBuf = Buffer.from(await zipRes.arrayBuffer());
  // Local file header signature PK\x03\x04 and End of Central Directory PK\x05\x06
  assert.equal(zipBuf.readUInt32LE(0), 0x04034b50);
  assert.ok(zipBuf.includes(Buffer.from([0x50, 0x4b, 0x05, 0x06])));
  assert.ok(zipBuf.includes(Buffer.from('测试文档.txt', 'utf8')));

  // 7. Path traversal protection
  const escapeRes = await fetch(`${base}/api/download?path=${encodeURIComponent('../../etc/passwd')}`);
  assert.equal(escapeRes.status, 404);

  // 8. Snippets / Shared clipboard sync
  const snipPost = await fetch(`${base}/api/snippets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'https://github.com/airshelf', sender: 'iPhone 16 Pro' }),
  }).then((r) => r.json());
  assert.equal(snipPost.ok, true);
  const snipList = await fetch(`${base}/api/snippets`).then((r) => r.json());
  assert.equal(snipList.snippets.length, 1);
  assert.equal(snipList.snippets[0].text, 'https://github.com/airshelf');

  // 9. Delete item
  const delRes = await fetch(`${base}/api/delete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paths: ['测试文档.txt'] }),
  }).then((r) => r.json());
  assert.equal(delRes.deleted, 1);
});

test('Zero-dependency RFC 6455 WebSocket handshake & welcome message', async (t) => {
  const dir = createTempDir();
  const instance = createAirShelfServer({ port: 0, host: '127.0.0.1', dir, mdns: false });
  const info = await instance.start();

  t.after(async () => {
    await instance.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const received = await new Promise((resolve, reject) => {
    const sock = net.connect(info.port, '127.0.0.1', () => {
      const key = crypto.randomBytes(16).toString('base64');
      sock.write(
        `GET /ws?name=TestWinPC HTTP/1.1\r\n` +
          `Host: 127.0.0.1:${info.port}\r\n` +
          `Upgrade: websocket\r\n` +
          `Connection: Upgrade\r\n` +
          `Sec-WebSocket-Key: ${key}\r\n` +
          `Sec-WebSocket-Version: 13\r\n\r\n`
      );
    });
    let acc = Buffer.alloc(0);
    sock.on('data', (chunk) => {
      acc = Buffer.concat([acc, chunk]);
      const str = acc.toString('utf8');
      if (str.includes('101 Switching Protocols') && str.includes('"type":"welcome"')) {
        sock.end();
        resolve(str);
      }
    });
    sock.on('error', reject);
    setTimeout(() => reject(new Error('WS timeout')), 3000);
  });

  assert.ok(received.includes('TestWinPC'));
});

test('Offline QR code generator produces valid square matrix & SVG', () => {
  const { size, grid, version } = generateQRMatrix('http://192.168.1.108:3721');
  assert.ok(version >= 1 && version <= 8);
  assert.equal(size, version * 4 + 17);
  assert.equal(grid.length, size);
  // Top-left finder corner must be dark (1)
  assert.equal(grid[0][0], 1);
  assert.equal(grid[0][6], 1);
  assert.equal(grid[6][0], 1);
  const svg = generateQRSvg('http://192.168.1.108:3721');
  assert.ok(svg.startsWith('<svg ') && svg.includes('</svg>'));
});
