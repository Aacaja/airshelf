import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';

/**
 * Resolve ranked IPv4 LAN addresses on the current machine.
 * Prioritizes real private LAN subnets (192.168.x.x, 10.x.x.x, 172.16-31.x.x)
 * and deprioritizes virtual/tunnel adapters.
 */
export function getLanAddresses() {
  const ifaces = os.networkInterfaces();
  const candidates = [];

  const publicIp = String(process.env.AIRSHELF_PUBLIC_IP || '').trim();
  if (publicIp) {
    candidates.push({ name: 'LAN', address: publicIp, score: 1000 });
  }

  for (const [name, entries] of Object.entries(ifaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family !== 'IPv4' || info.internal) continue;
      const addr = info.address;
      if (addr === publicIp) continue;
      if (addr.startsWith('169.254.')) continue; // link-local

      const lower = name.toLowerCase();
      let score = 0;

      // Prefer standard private LANs
      if (addr.startsWith('192.168.')) score += 100;
      else if (addr.startsWith('10.')) score += 80;
      else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(addr)) score += 60;
      else score += 20;

      // Prefer common physical Wi-Fi / Ethernet interface names
      if (/^(en0|en1|wi-fi|wlan|eth0|ethernet)/.test(lower)) score += 40;
      // Penalize virtual / VPN / docker / bridge interfaces
      if (/(docker|veth|br-|utun|tun|tap|vmnet|vbox|wsl|tailscale|zt|wg|loopback|awdl|llw|bridge)/.test(lower)) {
        score -= 70;
      }

      candidates.push({ name, address: addr, score });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}

/**
 * Safely resolve a relative path inside the root shelf directory.
 * Prevents path traversal (../, null bytes, symlink escapes).
 */
export function safeResolvePath(rootDir, relPath = '') {
  const normalizedRoot = path.resolve(rootDir);
  const cleaned = String(relPath || '')
    .replace(/\0/g, '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');

  const segments = cleaned
    .split('/')
    .filter((s) => s.length > 0 && s !== '.' && s !== '..');

  const resolved = path.resolve(normalizedRoot, ...segments);
  if (resolved !== normalizedRoot && !resolved.startsWith(normalizedRoot + path.sep)) {
    throw new Error('Invalid path: outside shared directory');
  }

  return {
    absPath: resolved,
    relPath: segments.join('/'),
    segments,
  };
}

/**
 * Sanitize a single filename or folder segment across Windows/macOS/Linux.
 */
export function sanitizeSegment(name) {
  return String(name || 'untitled')
    .replace(/\0/g, '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/^\.+$/, '_')
    .trim()
    .slice(0, 220) || 'untitled';
}

/**
 * Generate a non-colliding file path if the destination already exists.
 */
export function uniqueFilePath(dirPath, rawName) {
  const safeName = sanitizeSegment(rawName);
  const ext = path.extname(safeName);
  const base = ext ? safeName.slice(0, -ext.length) : safeName;

  let candidate = safeName;
  let counter = 1;
  while (fs.existsSync(path.join(dirPath, candidate))) {
    candidate = `${base} (${counter})${ext}`;
    counter += 1;
  }
  return {
    fileName: candidate,
    absPath: path.join(dirPath, candidate),
  };
}

/**
 * RFC 5987 Content-Disposition header supporting UTF-8 / CJK filenames on iOS, macOS, Windows.
 */
export function contentDisposition(disposition, filename) {
  const asciiFallback = filename
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(filename)
    .replace(/['()]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
    .replace(/\*/g, '%2A');
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

const MIME_MAP = {
  // Web & text
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.yaml': 'text/plain; charset=utf-8',
  '.yml': 'text/plain; charset=utf-8',
  '.toml': 'text/plain; charset=utf-8',
  '.ini': 'text/plain; charset=utf-8',
  '.env': 'text/plain; charset=utf-8',
  '.sh': 'text/plain; charset=utf-8',
  '.py': 'text/plain; charset=utf-8',
  '.rs': 'text/plain; charset=utf-8',
  '.go': 'text/plain; charset=utf-8',
  '.ts': 'text/plain; charset=utf-8',
  '.tsx': 'text/plain; charset=utf-8',
  '.jsx': 'text/plain; charset=utf-8',
  '.c': 'text/plain; charset=utf-8',
  '.cpp': 'text/plain; charset=utf-8',
  '.h': 'text/plain; charset=utf-8',
  '.java': 'text/plain; charset=utf-8',
  '.swift': 'text/plain; charset=utf-8',
  '.sql': 'text/plain; charset=utf-8',

  // Images
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',

  // Video
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',

  // Audio
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.aac': 'audio/aac',

  // Documents & Archives
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
  '.gz': 'application/gzip',
  '.tar': 'application/x-tar',
  '.7z': 'application/x-7z-compressed',
  '.rar': 'application/vnd.rar',
  '.dmg': 'application/x-apple-diskimage',
  '.exe': 'application/vnd.microsoft.portable-executable',
  '.apk': 'application/vnd.android.package-archive',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

export function getMimeType(filename) {
  const ext = path.extname(filename).toLowerCase();
  return MIME_MAP[ext] || 'application/octet-stream';
}

export function classifyFile(filename, isDir = false) {
  if (isDir) return 'folder';
  const ext = path.extname(filename).toLowerCase();
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.avif', '.heic', '.heif', '.ico'].includes(ext)) return 'image';
  if (['.mp4', '.m4v', '.mov', '.webm', '.mkv', '.avi'].includes(ext)) return 'video';
  if (['.mp3', '.m4a', '.wav', '.ogg', '.flac', '.aac'].includes(ext)) return 'audio';
  if (['.pdf'].includes(ext)) return 'pdf';
  if (['.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.xz'].includes(ext)) return 'archive';
  if (['.js', '.mjs', '.ts', '.tsx', '.jsx', '.py', '.rs', '.go', '.java', '.c', '.cpp', '.h', '.swift', '.json', '.yaml', '.yml', '.toml', '.html', '.css', '.sh', '.sql', '.xml'].includes(ext)) return 'code';
  if (['.txt', '.md', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.csv', '.rtf', '.pages', '.numbers', '.key', '.log'].includes(ext)) return 'document';
  if (['.exe', '.msi', '.dmg', '.pkg', '.apk', '.ipa', '.appimage', '.deb'].includes(ext)) return 'app';
  return 'file';
}

/**
 * Parse User-Agent to detect device OS and friendly default name.
 */
export function parseDeviceInfo(ua = '') {
  const s = String(ua);
  if (/iPad/i.test(s) || (/Macintosh/i.test(s) && /Mobile/i.test(s))) {
    return { os: 'ipad', label: 'iPad' };
  }
  if (/iPhone/i.test(s)) {
    return { os: 'ios', label: 'iPhone' };
  }
  if (/Macintosh|Mac OS X/i.test(s)) {
    return { os: 'macos', label: 'Mac' };
  }
  if (/Windows/i.test(s)) {
    return { os: 'windows', label: 'Windows PC' };
  }
  if (/Android/i.test(s)) {
    return { os: 'android', label: 'Android' };
  }
  if (/Linux/i.test(s)) {
    return { os: 'linux', label: 'Linux' };
  }
  return { os: 'unknown', label: 'Device' };
}

/**
 * HMAC cookie signer for optional PIN access control.
 */
export function signToken(value, secret) {
  const sig = crypto.createHmac('sha256', secret).update(value).digest('base64url');
  return `${value}.${sig}`;
}

export function verifyToken(token, secret) {
  if (!token || typeof token !== 'string') return false;
  const idx = token.lastIndexOf('.');
  if (idx < 0) return false;
  const value = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expected = crypto.createHmac('sha256', secret).update(value).digest('base64url');
  if (sig.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

export function parseCookies(cookieHeader = '') {
  const out = {};
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      out[k] = decodeURIComponent(v);
    }
  }
  return out;
}

export function isLocalRequest(req) {
  const remote = req.socket?.remoteAddress || '';
  return remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
}

export function getClientIp(req) {
  const raw = req.socket?.remoteAddress || '';
  return raw.replace(/^::ffff:/, '');
}
