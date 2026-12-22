import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { MiniWSServer } from './ws.mjs';
import { collectZipEntries, streamZipToResponse } from './zip.mjs';
import { startMdnsResponder } from './mdns.mjs';
import {
  getLanAddresses,
  safeResolvePath,
  sanitizeSegment,
  uniqueFilePath,
  contentDisposition,
  getMimeType,
  classifyFile,
  parseDeviceInfo,
  signToken,
  verifyToken,
  parseCookies,
  isLocalRequest,
  getClientIp,
} from './utils.mjs';

const __dirname = typeof import.meta?.url === 'string'
  ? path.dirname(fileURLToPath(import.meta.url))
  : process.cwd();
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const AUTH_COOKIE = 'airshelf_auth';

function readJsonBody(req, limitBytes = 512 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total > limitBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJSON(res, status, data, extraHeaders = {}) {
  const body = Buffer.from(JSON.stringify(data), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

/**
 * Recursively calculate total file count and byte size inside shelf directory.
 */
async function computeShelfStats(rootDir) {
  let fileCount = 0;
  let folderCount = 0;
  let totalBytes = 0;

  async function walk(dir) {
    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.name.startsWith('.airshelf') || ent.name.endsWith('.airshelf.part')) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        folderCount++;
        await walk(full);
      } else if (ent.isFile()) {
        try {
          const st = await fs.promises.stat(full);
          fileCount++;
          totalBytes += st.size;
        } catch {
          // ignore transient
        }
      }
    }
  }

  await walk(rootDir);
  return { fileCount, folderCount, totalBytes };
}

export function createAirShelfServer(options = {}) {
  const port = Number(options.port ?? process.env.AIRSHELF_PORT ?? 3721);
  const host = options.host ?? process.env.AIRSHELF_HOST ?? '0.0.0.0';
  const rootDir = path.resolve(
    options.dir ?? process.env.AIRSHELF_DIR ?? path.join(os.homedir(), 'AirShelf')
  );
  const mdnsName = options.mdnsName ?? process.env.AIRSHELF_MDNS ?? 'airshelf';
  const enableMdns = options.mdns !== false;
  const embeddedAssets = options.embeddedAssets || null;

  fs.mkdirSync(rootDir, { recursive: true });

  // Clean up any stale partial uploads on startup
  try {
    for (const name of fs.readdirSync(rootDir)) {
      if (name.endsWith('.airshelf.part')) {
        fs.rmSync(path.join(rootDir, name), { force: true });
      }
    }
  } catch {
    // ignore
  }

  const secret = crypto.randomBytes(32);
  let pinCode = String(options.pin ?? process.env.AIRSHELF_PIN ?? '').trim();

  // Lightweight in-memory state (zero DB overhead)
  const fileMeta = new Map(); // relPath -> { sender, senderOs, uploadedAt }
  const activeTransfers = new Map(); // uploadId -> transfer state
  const snippets = []; // { id, text, sender, senderOs, createdAt }
  const MAX_SNIPPETS = 60;

  // Load persisted snippets if present
  const snippetsPath = path.join(rootDir, '.airshelf-snippets.json');
  try {
    if (fs.existsSync(snippetsPath)) {
      const saved = JSON.parse(fs.readFileSync(snippetsPath, 'utf8'));
      if (Array.isArray(saved)) {
        snippets.push(...saved.slice(0, MAX_SNIPPETS));
      }
    }
  } catch {
    // ignore corrupt meta
  }

  function persistSnippets() {
    try {
      fs.promises.writeFile(snippetsPath, JSON.stringify(snippets.slice(0, MAX_SNIPPETS)), 'utf8').catch(() => {});
    } catch {
      // ignore
    }
  }

  const wss = new MiniWSServer();

  function getPeersList() {
    return Array.from(wss.clients.values()).map((c) => ({
      id: c.id,
      name: c.meta.name,
      os: c.meta.os,
      ip: c.meta.ip,
      isHost: c.meta.isHost,
      connectedAt: c.meta.connectedAt,
    }));
  }

  function broadcastPeers() {
    wss.broadcast({ type: 'peers', peers: getPeersList() });
  }

  wss.on('connection', (client) => {
    client.sendJSON({
      type: 'welcome',
      selfId: client.id,
      self: {
        id: client.id,
        name: client.meta.name,
        os: client.meta.os,
        ip: client.meta.ip,
        isHost: client.meta.isHost,
      },
      peers: getPeersList(),
      transfers: Array.from(activeTransfers.values()),
    });
    broadcastPeers();

    client.on('message', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'rename_device' && typeof msg.name === 'string') {
        const clean = msg.name.trim().slice(0, 32);
        if (clean) {
          client.meta.name = clean;
          broadcastPeers();
        }
      } else if (msg.type === 'ping_peer' && typeof msg.targetId === 'string') {
        wss.sendTo(msg.targetId, {
          type: 'peer_nudge',
          fromId: client.id,
          fromName: client.meta.name,
          fromOs: client.meta.os,
          message: typeof msg.message === 'string' ? msg.message.slice(0, 140) : '',
          at: Date.now(),
        });
      }
    });
  });

  wss.on('disconnect', () => {
    broadcastPeers();
  });

  function isAuthorized(req) {
    if (!pinCode) return true;
    if (isLocalRequest(req)) return true;
    const cookies = parseCookies(req.headers.cookie || '');
    const token = cookies[AUTH_COOKIE];
    if (token && verifyToken(token, secret)) return true;
    // Also accept X-AirShelf-Pin header for scripting/CLI
    if (req.headers['x-airshelf-pin'] === pinCode) return true;
    return false;
  }

  async function listDirectory(relDir = '') {
    const { absPath, relPath } = safeResolvePath(rootDir, relDir);
    const stat = await fs.promises.stat(absPath);
    if (!stat.isDirectory()) {
      throw Object.assign(new Error('Not a directory'), { statusCode: 400 });
    }

    const dirents = await fs.promises.readdir(absPath, { withFileTypes: true });
    const items = [];

    for (const ent of dirents) {
      if (ent.name.startsWith('.airshelf') || ent.name.endsWith('.airshelf.part')) continue;
      if (ent.name === '.DS_Store' || ent.name === 'Thumbs.db') continue;

      const full = path.join(absPath, ent.name);
      let st;
      try {
        st = await fs.promises.stat(full);
      } catch {
        continue;
      }

      const itemRel = relPath ? `${relPath}/${ent.name}` : ent.name;
      const isDir = st.isDirectory();
      let childCount = null;
      if (isDir) {
        try {
          const kids = await fs.promises.readdir(full);
          childCount = kids.filter((k) => !k.startsWith('.airshelf') && k !== '.DS_Store').length;
        } catch {
          childCount = 0;
        }
      }

      const meta = fileMeta.get(itemRel) || null;
      items.push({
        name: ent.name,
        path: itemRel,
        isDir,
        size: isDir ? 0 : st.size,
        childCount,
        mtime: st.mtimeMs,
        category: classifyFile(ent.name, isDir),
        mime: isDir ? 'inode/directory' : getMimeType(ent.name),
        ext: isDir ? '' : path.extname(ent.name).replace('.', '').toUpperCase().slice(0, 6),
        sender: meta?.sender || null,
        senderOs: meta?.senderOs || null,
      });
    }

    // Folders first, then newest modified
    items.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return b.mtime - a.mtime;
    });

    return { dir: relPath, items };
  }

  async function serveStatic(req, res, pathname) {
    let target = pathname === '/' ? '/index.html' : pathname;
    const clean = path.posix.normalize(target).replace(/^(\.\.(\/|$))+/, '');

    // Support single-executable embedded assets (AirShelf.exe / standalone binary)
    if (embeddedAssets && embeddedAssets[clean]) {
      const buf = Buffer.from(embeddedAssets[clean], 'base64');
      const mime = getMimeType(clean);
      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': buf.length,
        'Cache-Control': clean.endsWith('.html') || clean === '/sw.js' ? 'no-cache' : 'public, max-age=3600',
      });
      res.end(buf);
      return;
    }

    const filePath = path.join(PUBLIC_DIR, clean);

    if (!filePath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    try {
      const st = await fs.promises.stat(filePath);
      if (!st.isFile()) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }

      const etag = `W/"${st.size}-${Math.trunc(st.mtimeMs)}"`;
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, { ETag: etag });
        res.end();
        return;
      }

      const mime = getMimeType(filePath);
      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': st.size,
        ETag: etag,
        'Cache-Control': 'no-cache',
      });
      fs.createReadStream(filePath).pipe(res);
    } catch {
      res.writeHead(404);
      res.end('Not Found');
    }
  }

  async function handleFileServe(req, res, relPath, asDownload) {
    const { absPath } = safeResolvePath(rootDir, relPath);
    let st;
    try {
      st = await fs.promises.stat(absPath);
    } catch {
      sendJSON(res, 404, { error: 'File not found' });
      return;
    }

    if (st.isDirectory()) {
      // Stream folder directly as ZIP when downloaded
      const entries = await collectZipEntries([{ absPath, zipName: path.basename(absPath) }]);
      const zipName = `${path.basename(absPath)}.zip`;
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': contentDisposition('attachment', zipName),
        'Cache-Control': 'no-store',
      });
      await streamZipToResponse(entries, res);
      return;
    }

    const fileName = path.basename(absPath);
    const mime = getMimeType(fileName);
    const disp = asDownload
      ? contentDisposition('attachment', fileName)
      : contentDisposition('inline', fileName);

    const range = req.headers.range;
    if (range && st.size > 0) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!m) {
        res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
        res.end();
        return;
      }
      let start = m[1] ? parseInt(m[1], 10) : 0;
      let end = m[2] ? parseInt(m[2], 10) : st.size - 1;
      if (!m[1] && m[2]) {
        start = Math.max(0, st.size - parseInt(m[2], 10));
        end = st.size - 1;
      }
      if (start >= st.size || end >= st.size || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
        res.end();
        return;
      }

      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Type': mime,
        'Content-Length': chunkSize,
        'Content-Range': `bytes ${start}-${end}/${st.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Disposition': disp,
        'Cache-Control': 'private, max-age=60',
      });
      fs.createReadStream(absPath, { start, end, highWaterMark: 256 * 1024 }).pipe(res);
      return;
    }

    res.writeHead(200, {
      'Content-Type': mime,
      'Content-Length': st.size,
      'Accept-Ranges': 'bytes',
      'Content-Disposition': disp,
      'Cache-Control': 'private, max-age=60',
    });
    fs.createReadStream(absPath, { highWaterMark: 256 * 1024 }).pipe(res);
  }

  async function handleStreamingUpload(req, res, url) {
    const rawName = decodeURIComponent(req.headers['x-file-name'] || url.searchParams.get('name') || 'untitled');
    const rawDir = decodeURIComponent(req.headers['x-file-dir'] || url.searchParams.get('dir') || '');
    const rawRelPath = decodeURIComponent(req.headers['x-relative-path'] || '');
    const uploadId = String(req.headers['x-upload-id'] || crypto.randomBytes(6).toString('hex')).slice(0, 48);
    const senderName = decodeURIComponent(req.headers['x-sender-name'] || '').slice(0, 40) || parseDeviceInfo(req.headers['user-agent']).label;
    const senderOs = String(req.headers['x-sender-os'] || parseDeviceInfo(req.headers['user-agent']).os).slice(0, 20);
    const targetPeerId = String(req.headers['x-target-peer'] || '').slice(0, 48);
    const totalSize = Math.max(0, Number(req.headers['content-length'] || req.headers['x-file-size'] || 0));

    // Resolve destination directory (supporting nested folder drag-and-drop via X-Relative-Path)
    let destRelDir = rawDir;
    let fileName = rawName;
    if (rawRelPath && rawRelPath.includes('/')) {
      const parts = rawRelPath.replace(/\\/g, '/').split('/').filter((s) => s && s !== '.' && s !== '..');
      if (parts.length >= 2) {
        fileName = parts.pop();
        const subFolder = parts.map(sanitizeSegment).join('/');
        destRelDir = destRelDir ? `${destRelDir}/${subFolder}` : subFolder;
      }
    }

    const { absPath: targetDirAbs, relPath: targetDirRel } = safeResolvePath(rootDir, destRelDir);
    await fs.promises.mkdir(targetDirAbs, { recursive: true });

    const { fileName: finalName, absPath: finalAbsPath } = uniqueFilePath(targetDirAbs, fileName);
    const partAbsPath = `${finalAbsPath}.${uploadId}.airshelf.part`;
    const finalRelPath = targetDirRel ? `${targetDirRel}/${finalName}` : finalName;

    const startedAt = Date.now();
    const transferInfo = {
      id: uploadId,
      name: finalName,
      dir: targetDirRel,
      path: finalRelPath,
      size: totalSize,
      received: 0,
      speed: 0,
      sender: senderName,
      senderOs,
      targetPeerId: targetPeerId || null,
      startedAt,
    };
    activeTransfers.set(uploadId, transferInfo);
    wss.broadcast({ type: 'transfer_start', transfer: transferInfo });

    const writeStream = fs.createWriteStream(partAbsPath, { highWaterMark: 256 * 1024 });
    let received = 0;
    let lastEmit = 0;
    let lastBytes = 0;
    let lastTime = startedAt;
    let aborted = false;

    const cleanupPartial = () => {
      activeTransfers.delete(uploadId);
      fs.promises.rm(partAbsPath, { force: true }).catch(() => {});
    };

    req.on('aborted', () => {
      aborted = true;
      writeStream.destroy();
      cleanupPartial();
      wss.broadcast({ type: 'transfer_abort', id: uploadId });
    });

    req.on('data', (chunk) => {
      received += chunk.length;
      const now = Date.now();
      if (now - lastEmit >= 120) {
        const dt = Math.max(1, now - lastTime) / 1000;
        const speed = Math.round((received - lastBytes) / dt);
        transferInfo.received = received;
        transferInfo.speed = speed;
        lastEmit = now;
        lastBytes = received;
        lastTime = now;
        wss.broadcast({
          type: 'transfer_progress',
          id: uploadId,
          received,
          size: totalSize,
          speed,
        });
      }
    });

    try {
      await new Promise((resolve, reject) => {
        writeStream.on('finish', resolve);
        writeStream.on('error', reject);
        req.on('error', reject);
        req.pipe(writeStream);
      });

      if (aborted) return;

      await fs.promises.rename(partAbsPath, finalAbsPath);
      const st = await fs.promises.stat(finalAbsPath);
      activeTransfers.delete(uploadId);

      fileMeta.set(finalRelPath, {
        sender: senderName,
        senderOs,
        uploadedAt: Date.now(),
      });

      const item = {
        name: finalName,
        path: finalRelPath,
        dir: targetDirRel,
        isDir: false,
        size: st.size,
        mtime: st.mtimeMs,
        category: classifyFile(finalName, false),
        mime: getMimeType(finalName),
        ext: path.extname(finalName).replace('.', '').toUpperCase().slice(0, 6),
        sender: senderName,
        senderOs,
      };

      wss.broadcast({
        type: 'transfer_done',
        id: uploadId,
        item,
        targetPeerId: targetPeerId || null,
      });

      if (targetPeerId) {
        wss.sendTo(targetPeerId, {
          type: 'beam_received',
          fromName: senderName,
          fromOs: senderOs,
          item,
        });
      }

      sendJSON(res, 200, { ok: true, item });
    } catch (err) {
      cleanupPartial();
      wss.broadcast({ type: 'transfer_abort', id: uploadId });
      if (!res.headersSent) {
        sendJSON(res, 500, { error: err.message || 'Upload failed' });
      }
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname;

      // Public static assets & auth endpoints
      if (req.method === 'GET' && !pathname.startsWith('/api/')) {
        await serveStatic(req, res, pathname);
        return;
      }

      if (pathname === '/api/auth/status' && req.method === 'GET') {
        sendJSON(res, 200, {
          pinRequired: Boolean(pinCode),
          authorized: isAuthorized(req),
          isHost: isLocalRequest(req),
        });
        return;
      }

      if (pathname === '/api/auth/login' && req.method === 'POST') {
        const body = await readJsonBody(req);
        if (!pinCode || String(body.pin || '').trim() === pinCode) {
          const token = signToken(`ok:${Date.now()}`, secret);
          sendJSON(res, 200, { ok: true }, {
            'Set-Cookie': `${AUTH_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`,
          });
        } else {
          sendJSON(res, 401, { error: 'PIN 不正确，请重试' });
        }
        return;
      }

      if (pathname === '/api/auth/logout' && req.method === 'POST') {
        sendJSON(res, 200, { ok: true }, {
          'Set-Cookie': `${AUTH_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
        });
        return;
      }

      // Gate all other API routes if PIN is enabled
      if (!isAuthorized(req)) {
        sendJSON(res, 401, { error: 'PIN required', pinRequired: true });
        return;
      }

      // System & LAN Info
      if (pathname === '/api/info' && req.method === 'GET') {
        const lanIps = getLanAddresses();
        const actualPort = server.address()?.port || port;
        const primaryIp = lanIps[0]?.address || '127.0.0.1';
        const stats = await computeShelfStats(rootDir);
        const mem = process.memoryUsage();
        const isHost = isLocalRequest(req);

        sendJSON(res, 200, {
          version: '3.0.0',
          hostname: os.hostname(),
          platform: process.platform,
          port: actualPort,
          primaryUrl: `http://${primaryIp}:${actualPort}`,
          mdnsUrl: mdnsResponder?.active ? `http://${mdnsResponder.hostname}:${actualPort}` : null,
          addresses: lanIps.map((i) => ({
            iface: i.name,
            ip: i.address,
            url: `http://${i.address}:${actualPort}`,
          })),
          isHost,
          rootDir: isHost ? rootDir : path.basename(rootDir),
          pinEnabled: Boolean(pinCode),
          stats,
          memoryMB: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
          peersCount: wss.clients.size,
        });
        return;
      }

      // Update host settings (localhost only)
      if (pathname === '/api/settings' && req.method === 'POST') {
        if (!isLocalRequest(req)) {
          sendJSON(res, 403, { error: '仅本机宿主机可修改安全设置' });
          return;
        }
        const body = await readJsonBody(req);
        if (typeof body.pin === 'string') {
          const nextPin = body.pin.trim().slice(0, 12);
          pinCode = nextPin;
          wss.broadcast({ type: 'pin_changed', pinEnabled: Boolean(pinCode) });
        }
        sendJSON(res, 200, { ok: true, pinEnabled: Boolean(pinCode) });
        return;
      }

      // List files
      if (pathname === '/api/files' && req.method === 'GET') {
        const dir = url.searchParams.get('dir') || '';
        const result = await listDirectory(dir);
        sendJSON(res, 200, result);
        return;
      }

      // Streaming raw binary upload
      if (pathname === '/api/upload' && (req.method === 'PUT' || req.method === 'POST')) {
        await handleStreamingUpload(req, res, url);
        return;
      }

      // Download or Inline Preview (with HTTP Range streaming)
      if ((pathname === '/api/download' || pathname === '/api/preview') && req.method === 'GET') {
        const rel = url.searchParams.get('path') || '';
        await handleFileServe(req, res, rel, pathname === '/api/download');
        return;
      }

      // Create folder
      if (pathname === '/api/mkdir' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const parentDir = String(body.dir || '');
        const folderName = sanitizeSegment(body.name || '新建文件夹');
        const { absPath: parentAbs, relPath: parentRel } = safeResolvePath(rootDir, parentDir);
        const { fileName: finalName, absPath: folderAbs } = uniqueFilePath(parentAbs, folderName);
        await fs.promises.mkdir(folderAbs, { recursive: true });
        const relPath = parentRel ? `${parentRel}/${finalName}` : finalName;
        wss.broadcast({ type: 'files_changed', dir: parentRel });
        sendJSON(res, 200, { ok: true, name: finalName, path: relPath });
        return;
      }

      // Rename file or folder
      if (pathname === '/api/rename' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const { absPath: srcAbs, relPath: srcRel } = safeResolvePath(rootDir, body.path || '');
        if (!srcRel) {
          sendJSON(res, 400, { error: 'Cannot rename root' });
          return;
        }
        const newName = sanitizeSegment(body.newName || '');
        const parentAbs = path.dirname(srcAbs);
        const dstAbs = path.join(parentAbs, newName);
        if (fs.existsSync(dstAbs)) {
          sendJSON(res, 409, { error: '目标名称已存在' });
          return;
        }
        await fs.promises.rename(srcAbs, dstAbs);
        const parentRel = path.posix.dirname(srcRel);
        const nextRel = parentRel === '.' ? newName : `${parentRel}/${newName}`;
        const prevMeta = fileMeta.get(srcRel);
        if (prevMeta) {
          fileMeta.delete(srcRel);
          fileMeta.set(nextRel, prevMeta);
        }
        wss.broadcast({ type: 'files_changed', dir: parentRel === '.' ? '' : parentRel });
        sendJSON(res, 200, { ok: true, path: nextRel, name: newName });
        return;
      }

      // Delete one or many files/folders
      if (pathname === '/api/delete' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const paths = Array.isArray(body.paths) ? body.paths : body.path ? [body.path] : [];
        let deleted = 0;
        for (const p of paths) {
          const { absPath, relPath } = safeResolvePath(rootDir, p);
          if (!relPath) continue;
          await fs.promises.rm(absPath, { recursive: true, force: true });
          fileMeta.delete(relPath);
          deleted++;
        }
        wss.broadcast({ type: 'files_changed', deletedPaths: paths });
        sendJSON(res, 200, { ok: true, deleted });
        return;
      }

      // Batch streaming ZIP download
      if (pathname === '/api/zip' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const paths = Array.isArray(body.paths) ? body.paths : [];
        if (!paths.length) {
          sendJSON(res, 400, { error: 'No files selected' });
          return;
        }
        const items = [];
        for (const p of paths) {
          const { absPath, relPath } = safeResolvePath(rootDir, p);
          if (!relPath) continue;
          if (fs.existsSync(absPath)) {
            items.push({ absPath, zipName: path.basename(absPath) });
          }
        }
        if (!items.length) {
          sendJSON(res, 404, { error: 'Selected files not found' });
          return;
        }

        const entries = await collectZipEntries(items);
        const zipLabel = items.length === 1 ? `${items[0].zipName}.zip` : `AirShelf-${items.length}项.zip`;
        res.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Disposition': contentDisposition('attachment', zipLabel),
          'Cache-Control': 'no-store',
        });
        await streamZipToResponse(entries, res);
        return;
      }

      // Snippets / Shared Clipboard API
      if (pathname === '/api/snippets' && req.method === 'GET') {
        sendJSON(res, 200, { snippets });
        return;
      }

      if (pathname === '/api/snippets' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const text = String(body.text || '').trim();
        if (!text) {
          sendJSON(res, 400, { error: '内容不能为空' });
          return;
        }
        const dev = parseDeviceInfo(req.headers['user-agent']);
        const snippet = {
          id: crypto.randomBytes(6).toString('hex'),
          text: text.slice(0, 100000),
          sender: String(body.sender || dev.label).slice(0, 40),
          senderOs: String(body.senderOs || dev.os).slice(0, 20),
          createdAt: Date.now(),
        };
        snippets.unshift(snippet);
        if (snippets.length > MAX_SNIPPETS) snippets.length = MAX_SNIPPETS;
        persistSnippets();
        wss.broadcast({ type: 'snippet_added', snippet });
        sendJSON(res, 200, { ok: true, snippet });
        return;
      }

      if (pathname.startsWith('/api/snippets/') && req.method === 'DELETE') {
        const id = pathname.slice('/api/snippets/'.length);
        const idx = snippets.findIndex((s) => s.id === id);
        if (idx >= 0) {
          snippets.splice(idx, 1);
          persistSnippets();
          wss.broadcast({ type: 'snippet_deleted', id });
        }
        sendJSON(res, 200, { ok: true });
        return;
      }

      sendJSON(res, 404, { error: 'Not Found' });
    } catch (err) {
      const code = err.statusCode || (err.message?.includes('Invalid path') ? 400 : 500);
      if (!res.headersSent) {
        sendJSON(res, code, { error: err.message || 'Internal Server Error' });
      }
    }
  });

  // WebSocket upgrade handling
  server.on('upgrade', (req, socket) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }
    if (!isAuthorized(req)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    const dev = parseDeviceInfo(req.headers['user-agent']);
    const customName = (url.searchParams.get('name') || '').trim().slice(0, 32);
    const isHost = isLocalRequest(req);
    wss.handleUpgrade(req, socket, {
      name: customName || (isHost ? `${os.hostname().replace(/\.local$/, '')}` : dev.label),
      os: dev.os,
      ip: getClientIp(req),
      isHost,
      connectedAt: Date.now(),
    });
  });

  let mdnsResponder = null;

  return {
    server,
    wss,
    rootDir,
    async start() {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          server.off('error', reject);
          resolve();
        });
      });

      const actualPort = server.address().port;
      if (enableMdns) {
        mdnsResponder = startMdnsResponder(mdnsName, () => getLanAddresses()[0]?.address);
      }

      const lanIps = getLanAddresses();
      const primaryIp = lanIps[0]?.address || '127.0.0.1';

      return {
        port: actualPort,
        rootDir,
        primaryUrl: `http://${primaryIp}:${actualPort}`,
        localUrl: `http://127.0.0.1:${actualPort}`,
        mdnsUrl: mdnsResponder?.active ? `http://${mdnsResponder.hostname}:${actualPort}` : null,
        addresses: lanIps,
      };
    },
    async close() {
      mdnsResponder?.close();
      wss.closeAll();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
