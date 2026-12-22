import { generateQRSvg } from './qr.js';

// ============================================================================
// State
// ============================================================================
const state = {
  info: null,
  dir: '',
  tab: 'all',
  view: localStorage.getItem('airshelf_view') || 'grid',
  theme: localStorage.getItem('airshelf_theme') || 'light',
  deviceName: localStorage.getItem('airshelf_device_name') || '',
  search: '',
  files: [],
  snippets: [],
  peers: [],
  selfId: null,
  selected: new Set(),
  transfers: new Map(),
  ws: null,
  wsConnected: false,
  dragDepth: 0,
  islandExpanded: false,
  islandFlashTimer: null,
  islandFlashMsg: '',
  deferredInstallPrompt: null,
};

const $ = (id) => document.getElementById(id);

// ============================================================================
// Formatters & Minimal Architectural Stroke Icons
// ============================================================================
function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const v = bytes / Math.pow(1024, i);
  return `${v >= 100 || i === 0 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)} ${u[i]}`;
}

function formatTime(ms) {
  const diff = Math.max(0, Date.now() - ms);
  if (diff < 60_000) return '刚刚';
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86400_000) return `${Math.floor(diff / 3600_000)} 小时前`;
  const d = new Date(ms);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function linkify(text) {
  return escHtml(text).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
}

function osIcon(os) {
  if (os === 'ios') return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><rect x="6" y="2.5" width="12" height="19" rx="3"/><line x1="11" y1="18" x2="13" y2="18"/></svg>`;
  if (os === 'ipad') return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><rect x="4" y="2.5" width="16" height="19" rx="2.5"/><line x1="11" y1="18" x2="13" y2="18"/></svg>`;
  if (os === 'windows') return `<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M3.5 5.8 10.7 4.7v6.8H3.5V5.8Zm8.2-1.2L20.5 3.4v8.1h-8.8V4.6ZM3.5 12.5h7.2v6.8l-7.2-1.1v-5.7Zm8.2 0h8.8v8.1l-8.8-1.2v-6.9Z"/></svg>`;
  if (os === 'macos') return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><rect x="3" y="4.5" width="18" height="12" rx="2.2"/><path d="M2 19.5h20"/></svg>`;
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 20.5h8M12 17v3.5"/></svg>`;
}

function minimalCatGlyph(cat) {
  switch (cat) {
    case 'folder': return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>`;
    case 'video': return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>`;
    case 'audio': return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`;
    case 'code': return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`;
    case 'archive': return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M5 9v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4"/></svg>`;
    case 'app': return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="m12 2 9 4.9V17L12 22l-9-4.9V7z"/></svg>`;
    default: return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>`;
  }
}

/**
 * Renders tactile, category-specific animated Liquid Glass micro-widgets!
 * - Folder: 3D translucent folder with 3 inner sheets fanning out on hover
 * - Audio: Translucent glass vinyl disc + live animated 4-bar equalizer on hover
 * - Archive: Frosted zipper capsule with animated gliding pull-tab on hover
 * - Code/JSON: Frosted mini editor card with syntax shimmer lines on hover
 * - Document/PDF: Folded dog-ear translucent sheet with animated lines
 */
function renderSculpturalVisual(f) {
  if (f.isDir) {
    return `
      <div class="folder-widget">
        <div class="folder-tab"></div>
        <div class="folder-back"></div>
        <div class="folder-sheet p1"></div>
        <div class="folder-sheet p2"></div>
        <div class="folder-sheet p3"></div>
        <div class="folder-front">
          <span class="folder-count-chip num">${f.childCount ?? 0}</span>
        </div>
      </div>
    `;
  }

  const showImg = f.category === 'image' && f.size < 25 * 1024 * 1024 && !f.name.toLowerCase().endsWith('.heic');
  if (showImg) {
    return `<img src="/api/preview?path=${encodeURIComponent(f.path)}" alt="${escHtml(f.name)}" loading="lazy">`;
  }

  const badge = f.ext || f.category.toUpperCase().slice(0, 4);

  if (f.category === 'audio') {
    return `
      <div class="audio-widget">
        <div class="audio-disc">
          <div class="audio-disc-ring"></div>
          <div class="audio-eq"><i></i><i></i><i></i><i></i></div>
        </div>
        <span class="doc-ext mono" style="align-self:center;">${escHtml(badge)}</span>
      </div>
    `;
  }

  if (f.category === 'archive') {
    return `
      <div class="zip-widget">
        <div class="zip-track"></div>
        <div class="zip-pull"></div>
        <span class="doc-ext mono" style="align-self:center;">${escHtml(badge)}</span>
      </div>
    `;
  }

  if (f.category === 'code') {
    return `
      <div class="code-widget">
        <div class="code-dots"><i></i><i></i><i></i></div>
        <div class="code-lines"><span></span><span></span><span></span></div>
        <span class="doc-ext mono">${escHtml(badge)}</span>
      </div>
    `;
  }

  const middle =
    f.category === 'video' || f.category === 'app'
      ? `<div class="doc-glyph">${minimalCatGlyph(f.category)}</div>`
      : `<div class="doc-lines"><i></i><i></i><i></i></div>`;

  return `
    <div class="doc-widget">
      ${middle}
      <span class="doc-ext mono">${escHtml(badge)}</span>
    </div>
  `;
}

function playChime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(740, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1046, ctx.currentTime + 0.13);
    gain.gain.setValueAtTime(0.045, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
  } catch { /* ignore */ }
}

async function copyText(text, msg = '已复制') {
  try {
    await navigator.clipboard.writeText(text);
    flashIsland(msg);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    flashIsland(msg);
  }
}

// ============================================================================
// Dynamic Island
// ============================================================================
function flashIsland(message, duration = 2600) {
  state.islandFlashMsg = message;
  updateIsland();
  clearTimeout(state.islandFlashTimer);
  state.islandFlashTimer = setTimeout(() => {
    state.islandFlashMsg = '';
    updateIsland();
  }, duration);
}

function setIslandExpanded(exp) {
  state.islandExpanded = exp;
  $('dynamicIsland').classList.toggle('expanded', exp);
  $('dynamicIsland').setAttribute('aria-expanded', String(exp));
}

function updateIsland() {
  const pulse = $('islandPulse');
  const ring = $('islandRing');
  const ringFill = $('islandRingFill');
  const msg = $('islandStatus');
  const chip = $('islandRightChip');

  const transfers = Array.from(state.transfers.values());
  pulse.classList.toggle('off', !state.wsConnected);

  if (transfers.length > 0) {
    const totalSize = transfers.reduce((s, t) => s + (t.size || 0), 0);
    const totalRecv = transfers.reduce((s, t) => s + (t.received || 0), 0);
    const totalSpeed = transfers.reduce((s, t) => s + (t.speed || 0), 0);
    const pct = totalSize > 0 ? Math.min(100, Math.round((totalRecv / totalSize) * 100)) : 0;

    pulse.style.display = 'none';
    ring.style.display = 'block';
    ringFill.style.strokeDashoffset = String(59.7 - (59.7 * pct) / 100);
    msg.textContent = transfers.length === 1 ? `传送 ${transfers[0].name}` : `传送 ${transfers.length} 个文件`;
    chip.textContent = totalSpeed > 0 ? `${formatBytes(totalSpeed)}/s · ${pct}%` : `${pct}%`;
    return;
  }

  pulse.style.display = 'block';
  ring.style.display = 'none';
  if (state.islandFlashMsg) {
    msg.textContent = state.islandFlashMsg;
    chip.textContent = `${state.peers.length || 1} 台在线`;
  } else if (!state.wsConnected) {
    msg.textContent = '正在重连局域网...';
    chip.textContent = '离线';
  } else {
    msg.textContent = state.info ? state.info.primaryUrl.replace(/^https?:\/\//, '') : 'AirShelf 已就绪';
    chip.textContent = `${state.peers.length || 1} 台在线`;
  }
}

// ============================================================================
// Theme, View & Segmented Sliding Thumb
// ============================================================================
function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('airshelf_theme', theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = theme === 'dark' ? '#0a0b0f' : '#e7ebf2';
  $('themeIcon').innerHTML =
    theme === 'dark'
      ? '<circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/>'
      : '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>';
}

function applyView(view) {
  state.view = view;
  localStorage.setItem('airshelf_view', view);
  $('viewToggleIcon').innerHTML =
    view === 'grid'
      ? '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>'
      : '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>';
  renderContent();
}

function positionThumb() {
  const sw = $('spaceSwitcher');
  const thumb = $('spaceThumb');
  const act = sw?.querySelector('.seg-btn.active');
  if (!act || !thumb) return;
  thumb.style.width = `${act.offsetWidth}px`;
  thumb.style.transform = `translateX(${act.offsetLeft - 4}px)`;
}

// ============================================================================
// API & WebSocket
// ============================================================================
async function apiFetch(url, options = {}) {
  const res = await fetch(url, options);
  if (res.status === 401) {
    openSheet('pinSheet');
    throw new Error('需要输入 PIN 码');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
  return data;
}

async function loadInfo() {
  const info = await apiFetch('/api/info');
  state.info = info;
  $('islandUrlText').textContent = info.primaryUrl;
  $('islandStorageText').textContent = `空间 ${formatBytes(info.stats.totalBytes)} · ${info.stats.fileCount} 项`;
  $('islandRamText').textContent = `内存 ${info.memoryMB} MB`;
  if (info.isHost) {
    $('hostPinField').style.display = 'flex';
    $('hostDirField').style.display = 'flex';
    $('hostDirText').textContent = info.rootDir;
  }
  updateIsland();
}

async function loadFiles(dir = state.dir) {
  const data = await apiFetch(`/api/files?dir=${encodeURIComponent(dir)}`);
  state.dir = data.dir;
  state.files = data.items;
  const keep = new Set(state.files.map((f) => f.path));
  for (const p of state.selected) if (!keep.has(p)) state.selected.delete(p);
  updateCounts();
  renderBreadcrumbs();
  renderSelectionDock();
  renderContent();
}

async function loadSnippets() {
  const data = await apiFetch('/api/snippets');
  state.snippets = data.snippets || [];
  updateCounts();
  if (state.tab === 'snippets') renderContent();
}

function updateCounts() {
  $('countAll').textContent = state.files.length;
  $('countMedia').textContent = state.files.filter((f) => ['image', 'video', 'audio'].includes(f.category)).length;
  $('countSnippets').textContent = state.snippets.length;
  requestAnimationFrame(positionThumb);
}

let wsTimer = null;
function connectWS() {
  clearTimeout(wsTimer);
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const q = state.deviceName ? `?name=${encodeURIComponent(state.deviceName)}` : '';
  const ws = new WebSocket(`${proto}//${location.host}/ws${q}`);
  state.ws = ws;

  ws.onopen = () => { state.wsConnected = true; updateIsland(); };
  ws.onclose = () => { state.wsConnected = false; updateIsland(); wsTimer = setTimeout(connectWS, 2000); };

  ws.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }

    if (msg.type === 'welcome') {
      state.selfId = msg.selfId;
      if (!state.deviceName && msg.self?.name) state.deviceName = msg.self.name;
      state.peers = msg.peers || [];
      renderPeers();
      for (const t of msg.transfers || []) state.transfers.set(t.id, t);
      renderTransfers();
      updateIsland();
    } else if (msg.type === 'peers') {
      state.peers = msg.peers || [];
      renderPeers();
      updateIsland();
    } else if (msg.type === 'transfer_start') {
      if (!state.transfers.has(msg.transfer.id)) {
        state.transfers.set(msg.transfer.id, msg.transfer);
        renderTransfers();
        updateIsland();
      }
    } else if (msg.type === 'transfer_progress') {
      const t = state.transfers.get(msg.id);
      if (t && !t.local) {
        t.received = msg.received; t.size = msg.size; t.speed = msg.speed;
        renderTransfers(); updateIsland();
      }
    } else if (msg.type === 'transfer_done') {
      state.transfers.delete(msg.id);
      renderTransfers();
      loadFiles(state.dir).catch(() => {});
      loadInfo().catch(() => {});
      flashIsland(`已收到「${msg.item.name}」`);
    } else if (msg.type === 'transfer_abort') {
      state.transfers.delete(msg.id);
      renderTransfers(); updateIsland();
    } else if (msg.type === 'beam_received') {
      playChime();
      flashIsland(`✦ ${msg.fromName} 发来「${msg.item.name}」`, 4000);
    } else if (msg.type === 'peer_nudge') {
      playChime();
      flashIsland(`✦ ${msg.fromName} 呼叫你查看文件窗`, 3600);
    } else if (msg.type === 'files_changed') {
      loadFiles(state.dir).catch(() => {});
      loadInfo().catch(() => {});
    } else if (msg.type === 'snippet_added') {
      if (!state.snippets.some((s) => s.id === msg.snippet.id)) {
        state.snippets.unshift(msg.snippet);
        updateCounts();
        if (state.tab === 'snippets') renderContent();
        if (msg.snippet.sender !== state.deviceName) {
          playChime();
          flashIsland(`收到 ${msg.snippet.sender} 的剪贴板`);
        }
      }
    } else if (msg.type === 'snippet_deleted') {
      state.snippets = state.snippets.filter((s) => s.id !== msg.id);
      updateCounts();
      if (state.tab === 'snippets') renderContent();
    }
  };
}

// ============================================================================
// Streaming Upload Queue
// ============================================================================
const uploadQueue = [];
let activeUploads = 0;

function enqueueFiles(entries, targetPeerId = null) {
  for (const e of entries) {
    const file = e.file || e;
    uploadQueue.push({
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      file,
      relativePath: e.relativePath || file.webkitRelativePath || '',
      dir: state.dir,
      targetPeerId,
    });
  }
  drainQueue();
}

function drainQueue() {
  while (activeUploads < 3 && uploadQueue.length > 0) {
    const job = uploadQueue.shift();
    activeUploads++;
    runUpload(job).finally(() => { activeUploads--; drainQueue(); });
  }
}

function runUpload(job) {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    let lastLoaded = 0, lastTime = Date.now();
    const rec = { id: job.id, name: job.relativePath || job.file.name, size: job.file.size, received: 0, speed: 0, sender: state.deviceName || '本机', local: true, xhr };
    state.transfers.set(job.id, rec);
    renderTransfers(); updateIsland();

    xhr.open('PUT', '/api/upload', true);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(job.file.name));
    xhr.setRequestHeader('X-File-Dir', encodeURIComponent(job.dir || ''));
    if (job.relativePath) xhr.setRequestHeader('X-Relative-Path', encodeURIComponent(job.relativePath));
    xhr.setRequestHeader('X-Upload-Id', job.id);
    if (state.deviceName) xhr.setRequestHeader('X-Sender-Name', encodeURIComponent(state.deviceName));
    if (job.targetPeerId) xhr.setRequestHeader('X-Target-Peer', job.targetPeerId);

    xhr.upload.onprogress = (ev) => {
      if (!ev.lengthComputable) return;
      const now = Date.now();
      if (now - lastTime >= 100 || ev.loaded === ev.total) {
        rec.speed = Math.round((ev.loaded - lastLoaded) / (Math.max(80, now - lastTime) / 1000));
        lastLoaded = ev.loaded; lastTime = now;
      }
      rec.received = ev.loaded; rec.size = ev.total;
      renderTransfers(); updateIsland();
    };

    xhr.onload = () => {
      state.transfers.delete(job.id);
      renderTransfers();
      if (xhr.status >= 200 && xhr.status < 300) {
        loadFiles(state.dir).catch(() => {});
        loadInfo().catch(() => {});
        flashIsland(`✓ 已传送「${job.file.name}」`);
      } else flashIsland(`传送失败 (${xhr.status})`);
      resolve();
    };
    xhr.onerror = () => { state.transfers.delete(job.id); renderTransfers(); flashIsland(`网络中断`); resolve(); };
    xhr.onabort = () => { state.transfers.delete(job.id); renderTransfers(); flashIsland(`已取消传送`); resolve(); };
    xhr.send(job.file);
  });
}

async function extractDropped(dt) {
  const out = [];
  async function walk(entry, prefix = '') {
    if (entry.isFile) {
      const file = await new Promise((res, rej) => entry.file(res, rej));
      out.push({ file, relativePath: prefix ? `${prefix}/${file.name}` : '' });
    } else if (entry.isDirectory) {
      const r = entry.createReader();
      const next = prefix ? `${prefix}/${entry.name}` : entry.name;
      let batch;
      do {
        batch = await new Promise((res, rej) => r.readEntries(res, rej));
        for (const c of batch) await walk(c, next);
      } while (batch.length > 0);
    }
  }
  const entries = Array.from(dt.items || []).map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (entries.length) {
    for (const e of entries) await walk(e);
    return out;
  }
  return Array.from(dt.files || []).map((file) => ({ file, relativePath: file.webkitRelativePath || '' }));
}

// ============================================================================
// Rendering
// ============================================================================
function renderPeers() {
  const mount = $('peersOrbit');
  const html = state.peers
    .map((p) => {
      const self = p.id === state.selfId;
      return `
        <div class="peer-chip" data-peer="${escHtml(p.id)}" title="${self ? '点击修改设备名称' : '拖文件到此设备直接定向发送'}">
          <div class="peer-glyph">${osIcon(p.os)}<span class="peer-dot"></span></div>
          <div class="peer-txt">
            <span class="peer-title">${escHtml(p.name)}${self ? '<span class="peer-me">本机</span>' : ''}</span>
            <span class="peer-ip mono">${escHtml(p.ip || 'LAN')}</span>
          </div>
        </div>
      `;
    })
    .join('');

  const add = `<button class="glass-pill-btn liquid-glass btn-sm" id="btnAddPeer" style="border-style:dashed;">+ 添加设备</button>`;
  mount.innerHTML = html + add;

  $('btnAddPeer').onclick = () => openConnectSheet('qr');
  for (const el of mount.querySelectorAll('.peer-chip')) {
    const pid = el.dataset.peer;
    el.onclick = () => {
      if (pid === state.selfId) openSettings();
      else if (state.wsConnected) {
        state.ws.send(JSON.stringify({ type: 'ping_peer', targetId: pid }));
        flashIsland('已向该设备发送轻推提醒');
      }
    };
    el.addEventListener('dragover', (e) => {
      if (pid === state.selfId) return;
      e.preventDefault(); e.stopPropagation();
      el.classList.add('drop-target');
    });
    el.addEventListener('dragleave', () => el.classList.remove('drop-target'));
    el.addEventListener('drop', async (e) => {
      e.preventDefault(); e.stopPropagation();
      el.classList.remove('drop-target');
      hideDrop();
      const files = await extractDropped(e.dataTransfer);
      if (files.length) enqueueFiles(files, pid === state.selfId ? null : pid);
    });
  }
}

function renderTransfers() {
  const strip = $('transfersStrip');
  const list = Array.from(state.transfers.values());
  strip.classList.toggle('visible', list.length > 0);
  if (!list.length) { strip.innerHTML = ''; return; }

  strip.innerHTML = list
    .map((t) => {
      const pct = t.size > 0 ? Math.min(100, Math.round((t.received / t.size) * 100)) : 0;
      return `
        <div class="transfer-card liquid-glass">
          <div class="transfer-head">
            <span class="transfer-file">${escHtml(t.name)}</span>
            <div class="transfer-nums num">
              <span>${formatBytes(t.received)} / ${formatBytes(t.size)}</span>
              ${t.speed > 0 ? `<span class="mono">${formatBytes(t.speed)}/s</span>` : ''}
              <strong class="mono">${pct}%</strong>
              ${t.local ? `<button class="x-btn" style="width:24px;height:24px;" data-cancel-up="${escHtml(t.id)}">✕</button>` : ''}
            </div>
          </div>
          <div class="progress-rail"><div class="progress-beam" style="width:${pct}%"></div></div>
        </div>
      `;
    })
    .join('');

  for (const b of strip.querySelectorAll('[data-cancel-up]')) {
    b.onclick = () => state.transfers.get(b.dataset.cancelUp)?.xhr?.abort();
  }
}

function renderBreadcrumbs() {
  const bar = $('crumbBar');
  const actions = $('shelfActions');
  if (state.tab === 'snippets') {
    bar.style.display = 'none';
    actions.style.display = 'none';
    return;
  }
  actions.style.display = 'flex';
  if (!state.dir) {
    bar.style.display = 'none';
    return;
  }
  bar.style.display = 'flex';
  const parts = state.dir.split('/');
  let html = `<button class="crumb-btn" data-dir="">全部文件</button>`;
  let acc = '';
  parts.forEach((p, idx) => {
    acc = acc ? `${acc}/${p}` : p;
    html += `<span class="crumb-sep">/</span><button class="crumb-btn ${idx === parts.length - 1 ? 'current' : ''}" data-dir="${escHtml(acc)}">${escHtml(p)}</button>`;
  });
  $('breadcrumbs').innerHTML = html;
  for (const b of $('breadcrumbs').querySelectorAll('[data-dir]')) b.onclick = () => loadFiles(b.dataset.dir);
}

function renderSelectionDock() {
  const n = state.selected.size;
  $('selectionDock').classList.toggle('visible', n > 0 && state.tab !== 'snippets');
  $('dockCount').textContent = `已选 ${n} 项`;
}

function getFilteredFiles() {
  let list = state.files;
  if (state.tab === 'media') list = list.filter((f) => f.isDir || ['image', 'video', 'audio'].includes(f.category));
  if (state.search) {
    const q = state.search.toLowerCase();
    list = list.filter((f) => f.name.toLowerCase().includes(q) || (f.sender && f.sender.toLowerCase().includes(q)));
  }
  return list;
}

function renderContent() {
  const mount = $('contentMount');
  if (state.tab === 'snippets') { renderSnippets(mount); return; }

  const files = getFilteredFiles();
  if (files.length === 0 && !state.search) {
    mount.innerHTML = `
      <div class="empty-vitrine liquid-glass">
        <div class="hero-folder-stage" id="heroFolderClick">
          <div class="folder-widget">
            <div class="folder-tab"></div>
            <div class="folder-back"></div>
            <div class="folder-sheet p1"></div>
            <div class="folder-sheet p2"></div>
            <div class="folder-sheet p3"></div>
            <div class="folder-front"><span class="folder-count-chip">DROP</span></div>
          </div>
        </div>
        <h2>把文件直接拖进这个玻璃窗口</h2>
        <p>Windows、Mac、iPhone 与 iPad 同一 Wi-Fi 原速无损互传。支持多层文件夹拖拽，支持 ⌘V / Ctrl+V 粘贴截图与文本。</p>
        <div class="empty-actions">
          <button class="cta-pill" id="heroPickFile">选择文件</button>
          <button class="glass-pill-btn liquid-glass" id="heroPickFolder">选择文件夹</button>
          <button class="glass-pill-btn liquid-glass" id="heroConnect">扫码 / 安装本地 App</button>
        </div>
      </div>
    `;
    $('heroFolderClick').onclick = () => $('fileInput').click();
    $('heroPickFile').onclick = () => $('fileInput').click();
    $('heroPickFolder').onclick = () => $('folderInput').click();
    $('heroConnect').onclick = () => openConnectSheet('qr');
    return;
  }

  if (files.length === 0) {
    mount.innerHTML = `<div style="text-align:center;padding:80px 20px;color:var(--ink-3);">未找到包含「${escHtml(state.search)}」的文件</div>`;
    return;
  }

  mount.innerHTML =
    state.view === 'grid'
      ? `<div class="file-grid">${files.map(renderCard).join('')}</div>`
      : `<div class="file-list liquid-glass">${files.map(renderRow).join('')}</div>`;

  bindFileInteractions(mount);
}

function renderCard(f, idx) {
  const sel = state.selected.has(f.path);
  const dl = `/api/download?path=${encodeURIComponent(f.path)}`;
  const size = f.isDir ? `${f.childCount ?? 0} 项` : formatBytes(f.size);

  const hasImg = f.category === 'image' && f.size < 25 * 1024 * 1024 && !f.name.toLowerCase().endsWith('.heic');

  return `
    <article class="file-card ${sel ? 'selected' : ''}" style="--i:${Math.min(idx, 12)}" data-path="${escHtml(f.path)}" data-dir="${f.isDir ? '1' : '0'}">
      <div class="card-well ${hasImg ? 'has-img' : ''}">
        <button class="check-dot" data-sel="${escHtml(f.path)}" title="选择">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>
        </button>
        ${renderSculpturalVisual(f)}
        <div class="card-hover-dock">
          ${!f.isDir ? `<button class="dock-icon" data-prev="${escHtml(f.path)}" title="预览"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg></button>` : ''}
          <a class="dock-icon" href="${dl}" download title="${f.isDir ? '打包下载 ZIP' : '下载'}" onclick="event.stopPropagation()">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          </a>
          <button class="dock-icon del" data-del="${escHtml(f.path)}" title="删除">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
          </button>
        </div>
      </div>
      <div class="card-info">
        <div class="card-title" title="${escHtml(f.name)}">${escHtml(f.name)}</div>
        <div class="card-sub num">
          <span>${size} · ${formatTime(f.mtime)}</span>
          ${f.sender ? `<span class="from-chip">${escHtml(f.sender)}</span>` : ''}
        </div>
      </div>
    </article>
  `;
}

function renderRow(f) {
  const sel = state.selected.has(f.path);
  const dl = `/api/download?path=${encodeURIComponent(f.path)}`;
  const img = f.category === 'image' && f.size < 25 * 1024 * 1024 && !f.name.toLowerCase().endsWith('.heic');
  const size = f.isDir ? `${f.childCount ?? 0} 项` : formatBytes(f.size);

  return `
    <div class="list-item ${sel ? 'selected' : ''}" data-path="${escHtml(f.path)}" data-dir="${f.isDir ? '1' : '0'}">
      <button class="check-dot" data-sel="${escHtml(f.path)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg></button>
      <div class="list-glyph">${img ? `<img src="/api/preview?path=${encodeURIComponent(f.path)}" alt="" loading="lazy">` : minimalCatGlyph(f.category)}</div>
      <div style="min-width:0;display:flex;align-items:center;gap:8px;">
        <span class="card-title">${escHtml(f.name)}</span>
        ${f.sender ? `<span class="from-chip">${escHtml(f.sender)}</span>` : ''}
      </div>
      <div class="list-meta num">${size}</div>
      <div class="list-meta num hide-sm">${formatTime(f.mtime)}</div>
      <div class="list-btns">
        ${!f.isDir ? `<button class="list-act" data-prev="${escHtml(f.path)}" title="预览"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg></button>` : ''}
        <a class="list-act" href="${dl}" download onclick="event.stopPropagation()"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg></a>
        <button class="list-act del" data-del="${escHtml(f.path)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg></button>
      </div>
    </div>
  `;
}

function bindFileInteractions(mount) {
  for (const card of mount.querySelectorAll('.file-card')) {
    card.addEventListener('pointermove', (e) => {
      const r = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${e.clientX - r.left}px`);
      card.style.setProperty('--my', `${e.clientY - r.top}px`);
    });
  }
  for (const b of mount.querySelectorAll('[data-sel]')) {
    b.onclick = (e) => {
      e.stopPropagation();
      const p = b.dataset.sel;
      state.selected.has(p) ? state.selected.delete(p) : state.selected.add(p);
      renderSelectionDock(); renderContent();
    };
  }
  for (const b of mount.querySelectorAll('[data-prev]')) {
    b.onclick = (e) => {
      e.stopPropagation();
      const it = state.files.find((f) => f.path === b.dataset.prev);
      if (it) openPreview(it);
    };
  }
  for (const b of mount.querySelectorAll('[data-del]')) {
    b.onclick = async (e) => {
      e.stopPropagation();
      const p = b.dataset.del;
      if (!confirm(`确定删除「${p.split('/').pop()}」？`)) return;
      await apiFetch('/api/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paths: [p] }) });
      flashIsland('已删除');
      await loadFiles(state.dir); loadInfo().catch(() => {});
    };
  }
  for (const el of mount.querySelectorAll('.file-card, .list-item')) {
    el.onclick = (e) => {
      if (e.target.closest('button, a')) return;
      const p = el.dataset.path;
      if (e.metaKey || e.ctrlKey) {
        state.selected.has(p) ? state.selected.delete(p) : state.selected.add(p);
        renderSelectionDock(); renderContent(); return;
      }
      if (el.dataset.dir === '1') loadFiles(p);
      else {
        const it = state.files.find((f) => f.path === p);
        if (it) openPreview(it);
      }
    };
  }
}

function renderSnippets(mount) {
  mount.innerHTML = `
    <div class="clip-box liquid-glass">
      <textarea id="snippetInput" placeholder="输入或粘贴文字、网址、验证码，点击同步后局域网所有设备立刻可见..."></textarea>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
        <span style="font-size:12px;color:var(--ink-3);">在任意页面按 ⌘V / Ctrl+V 也可直接粘贴截图或文字</span>
        <button class="cta-pill btn-sm" id="btnSendSnippet">同步到全部设备</button>
      </div>
    </div>
    ${
      state.snippets.length === 0
        ? `<div style="text-align:center;padding:56px 20px;color:var(--ink-3);">暂无共享剪贴板记录</div>`
        : `<div class="clip-cards">${state.snippets
            .map(
              (s) => `
          <article class="clip-item liquid-glass">
            <div class="clip-top">
              <span><strong>${escHtml(s.sender)}</strong> · ${formatTime(s.createdAt)}</span>
              <div style="display:flex;gap:6px;">
                <button class="glass-pill-btn liquid-glass btn-sm" style="height:28px;padding:0 11px;font-size:11.5px;" data-cp="${escHtml(s.id)}">复制</button>
                <button class="glass-pill-btn liquid-glass danger btn-sm" style="height:28px;padding:0 11px;font-size:11.5px;" data-ds="${escHtml(s.id)}">删除</button>
              </div>
            </div>
            <p class="clip-text">${linkify(s.text)}</p>
          </article>
        `
            )
            .join('')}</div>`
    }
  `;
  $('btnSendSnippet').onclick = async () => {
    const v = $('snippetInput').value.trim();
    if (!v) return;
    await addSnippet(v);
    $('snippetInput').value = '';
  };
  $('snippetInput').addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') $('btnSendSnippet').click(); });
  for (const b of mount.querySelectorAll('[data-cp]')) {
    b.onclick = () => { const s = state.snippets.find((x) => x.id === b.dataset.cp); if (s) copyText(s.text, '已复制剪贴板'); };
  }
  for (const b of mount.querySelectorAll('[data-ds]')) {
    b.onclick = async () => {
      await apiFetch(`/api/snippets/${encodeURIComponent(b.dataset.ds)}`, { method: 'DELETE' });
      state.snippets = state.snippets.filter((x) => x.id !== b.dataset.ds);
      updateCounts(); renderContent();
    };
  }
}

async function addSnippet(text) {
  const d = await apiFetch('/api/snippets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, sender: state.deviceName }) });
  if (!state.snippets.some((s) => s.id === d.snippet.id)) state.snippets.unshift(d.snippet);
  updateCounts();
  if (state.tab === 'snippets') renderContent();
  flashIsland('✓ 已同步到剪贴板');
}

// ============================================================================
// Sheets & Actions
// ============================================================================
function openSheet(id) { setIslandExpanded(false); $(id).classList.add('open'); }
function closeSheet(id) { $(id).classList.remove('open'); if (id === 'previewSheet') $('previewBody').innerHTML = ''; }

function openConnectSheet(tab = 'qr') {
  if (state.info) {
    $('qrBox').innerHTML = generateQRSvg(state.info.primaryUrl);
    const rows = [];
    if (state.info.mdnsUrl) rows.push({ label: '局域网快捷域名', url: state.info.mdnsUrl });
    for (const a of (state.info.addresses || []).slice(0, 3)) rows.push({ label: `局域网网卡 (${a.iface})`, url: a.url });
    if (!rows.length) rows.push({ label: '当前地址', url: location.origin });
    $('addrStack').innerHTML = rows
      .map((r) => `<div class="addr-row"><div style="min-width:0;"><small>${escHtml(r.label)}</small><strong class="mono">${escHtml(r.url)}</strong></div><button class="glass-pill-btn liquid-glass btn-sm" data-caddr="${escHtml(r.url)}">复制</button></div>`)
      .join('');
    for (const b of $('addrStack').querySelectorAll('[data-caddr]')) b.onclick = () => copyText(b.dataset.caddr, '已复制地址');
  }
  switchConnectTab(tab);
  openSheet('connectSheet');
}

function switchConnectTab(tab) {
  document.querySelectorAll('#connectTabs .s-tab').forEach((b) => b.classList.toggle('active', b.dataset.ctab === tab));
  ['qr', 'win', 'ios'].forEach((k) => { $(`ctab-${k}`).style.display = k === tab ? 'block' : 'none'; });
}

async function openPreview(item) {
  $('previewTitle').textContent = `${item.name} · ${formatBytes(item.size)}`;
  const p = `/api/preview?path=${encodeURIComponent(item.path)}`;
  $('previewDownloadBtn').href = `/api/download?path=${encodeURIComponent(item.path)}`;
  const body = $('previewBody');
  body.innerHTML = `<span style="color:var(--ink-2);">加载中...</span>`;
  openSheet('previewSheet');

  if (item.category === 'image') body.innerHTML = `<img src="${p}" alt="${escHtml(item.name)}">`;
  else if (item.category === 'video') body.innerHTML = `<video src="${p}" controls autoplay playsinline></video>`;
  else if (item.category === 'audio') body.innerHTML = `<audio src="${p}" controls autoplay style="width:min(460px,90%);"></audio>`;
  else if (item.category === 'pdf') body.innerHTML = `<iframe src="${p}"></iframe>`;
  else if ((item.category === 'code' || item.mime.startsWith('text/') || item.mime.includes('json')) && item.size <= 512 * 1024) {
    const txt = await fetch(p).then((r) => r.text());
    body.innerHTML = `<pre class="preview-pre">${escHtml(txt)}</pre>`;
  } else {
    body.innerHTML = `<div style="text-align:center;display:flex;flex-direction:column;align-items:center;gap:14px;color:var(--ink-2);">${renderSculpturalVisual(item)}<strong style="color:var(--ink-1);">${escHtml(item.name)}</strong><span>${formatBytes(item.size)} · 点击右上角下载原文件</span></div>`;
  }
}

function openSettings() {
  $('deviceNameInput').value = state.deviceName;
  if (state.info?.isHost) {
    $('hostPinInput').value = '';
    $('hostPinInput').placeholder = state.info.pinEnabled ? '已启用（留空关闭，或输入新 PIN）' : '留空免密，输入数字开启保护';
  }
  openSheet('settingsSheet');
}

function openSpotlight() {
  $('spotlightInput').value = '';
  renderSpotlight('');
  openSheet('spotlightSheet');
  setTimeout(() => $('spotlightInput').focus(), 40);
}

function renderSpotlight(query) {
  const q = query.trim().toLowerCase();
  const cmds = [
    { label: '上传文件...', hint: '选择', run: () => $('fileInput').click() },
    { label: '上传整个文件夹...', hint: '保留层级', run: () => $('folderInput').click() },
    { label: '跨设备互联 / Windows 端', hint: '二维码', run: () => openConnectSheet('qr') },
    { label: '保存为本地桌面 App', hint: 'PWA', run: () => triggerPwaInstall() },
    { label: '新建文件夹', hint: '目录', run: () => createFolder() },
    { label: '切换晨雾 / 曜黑外观', hint: state.theme === 'light' ? '曜黑' : '晨雾', run: () => applyTheme(state.theme === 'light' ? 'dark' : 'light') },
    { label: '切换网格 / 列表', hint: state.view === 'grid' ? '列表' : '网格', run: () => applyView(state.view === 'grid' ? 'list' : 'grid') },
    { label: '共享剪贴板', hint: '文本', run: () => switchTab('snippets') },
  ];
  const matches = q
    ? state.files.filter((f) => f.name.toLowerCase().includes(q)).slice(0, 6).map((f) => ({
        label: f.name, hint: f.isDir ? '文件夹' : formatBytes(f.size), run: () => (f.isDir ? loadFiles(f.path) : openPreview(f)),
      }))
    : [];
  const all = [...matches, ...cmds.filter((c) => !q || c.label.toLowerCase().includes(q))];
  const el = $('spotlightList');
  el.innerHTML = all.map((c, i) => `<button class="spot-row ${i === 0 ? 'active' : ''}"><span>${escHtml(c.label)}</span><span style="font-size:12px;color:var(--ink-3);">${escHtml(c.hint)}</span></button>`).join('');
  el.querySelectorAll('.spot-row').forEach((b, idx) => { b.onclick = () => { closeSheet('spotlightSheet'); all[idx].run(); }; });
}

function switchTab(tab) {
  state.tab = tab;
  document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  positionThumb(); renderBreadcrumbs(); renderSelectionDock(); renderContent();
}

async function createFolder() {
  const name = prompt('新文件夹名称：', '新建文件夹');
  if (!name?.trim()) return;
  await apiFetch('/api/mkdir', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dir: state.dir, name: name.trim() }) });
  flashIsland(`已创建「${name.trim()}」`);
  await loadFiles(state.dir);
}

async function batchZip() {
  const paths = Array.from(state.selected);
  if (!paths.length) return;
  flashIsland(`正在打包 ${paths.length} 项...`, 4000);
  const res = await fetch('/api/zip', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paths }) });
  if (!res.ok) return flashIsland('打包失败');
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url; a.download = paths.length === 1 ? `${paths[0].split('/').pop()}.zip` : `AirShelf-${paths.length}项.zip`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function triggerPwaInstall() {
  if (state.deferredInstallPrompt) {
    state.deferredInstallPrompt.prompt();
    const res = await state.deferredInstallPrompt.userChoice;
    state.deferredInstallPrompt = null;
    if (res.outcome === 'accepted') flashIsland('✦ 已保存为本地 App');
    return;
  }
  openConnectSheet(/iPhone|iPad|iPod/i.test(navigator.userAgent) ? 'ios' : 'win');
}

// ============================================================================
// Global Drag / Paste / Keys
// ============================================================================
function showDrop() { $('dropVeil').classList.add('active'); $('dynamicIsland').classList.add('dragging'); }
function hideDrop() { state.dragDepth = 0; $('dropVeil').classList.remove('active'); $('dynamicIsland').classList.remove('dragging'); }

window.addEventListener('dragenter', (e) => { if (!e.dataTransfer?.types?.includes('Files')) return; e.preventDefault(); state.dragDepth++; showDrop(); });
window.addEventListener('dragover', (e) => { if (!e.dataTransfer?.types?.includes('Files')) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
window.addEventListener('dragleave', (e) => { if (e.relatedTarget === null) return hideDrop(); state.dragDepth = Math.max(0, state.dragDepth - 1); if (state.dragDepth === 0) hideDrop(); });
window.addEventListener('drop', async (e) => {
  if (!e.dataTransfer?.types?.includes('Files')) return;
  e.preventDefault(); hideDrop();
  const files = await extractDropped(e.dataTransfer);
  if (files.length) { if (state.tab === 'snippets') switchTab('all'); enqueueFiles(files); }
});

window.addEventListener('paste', async (e) => {
  if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
  const files = [];
  for (const it of Array.from(e.clipboardData?.items || [])) {
    if (it.kind === 'file') {
      const f = it.getAsFile();
      if (f) files.push({ file: f.name && f.name !== 'image.png' ? f : new File([f], `截图-${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}.png`, { type: f.type || 'image/png' }), relativePath: '' });
    }
  }
  if (files.length) { e.preventDefault(); enqueueFiles(files); return; }
  const txt = e.clipboardData?.getData('text/plain')?.trim();
  if (txt) { e.preventDefault(); await addSnippet(txt); }
});

window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSpotlight(); }
  else if (e.key === 'Escape') {
    setIslandExpanded(false);
    ['connectSheet', 'previewSheet', 'spotlightSheet', 'settingsSheet'].forEach(closeSheet);
    if (state.selected.size) { state.selected.clear(); renderSelectionDock(); renderContent(); }
  } else if (e.key === ' ' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName) && state.selected.size === 1) {
    e.preventDefault();
    const [p] = state.selected;
    const it = state.files.find((f) => f.path === p);
    if (it && !it.isDir) openPreview(it);
  }
});

window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); state.deferredInstallPrompt = e; });
window.addEventListener('resize', positionThumb);

function bindMagnetic(el, strength = 0.22) {
  if (!el || matchMedia('(pointer: coarse)').matches) return;
  el.addEventListener('pointermove', (e) => {
    const r = el.getBoundingClientRect();
    const dx = (e.clientX - (r.left + r.width / 2)) * strength;
    const dy = (e.clientY - (r.top + r.height / 2)) * strength;
    el.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
  });
  el.addEventListener('pointerleave', () => {
    el.style.transform = '';
  });
}

function bindEvents() {
  bindMagnetic($('btnConnect'), 0.16);
  bindMagnetic($('btnPickFiles'), 0.16);
  ['btnSpotlight', 'btnViewToggle', 'btnTheme', 'btnSettings'].forEach((id) => bindMagnetic($(id), 0.24));
  $('islandBar').onclick = (e) => { e.stopPropagation(); setIslandExpanded(!state.islandExpanded); };
  document.addEventListener('click', (e) => { if (state.islandExpanded && !$('dynamicIsland').contains(e.target)) setIslandExpanded(false); });
  $('islandCopyBtn').onclick = () => state.info && copyText(state.info.primaryUrl, '已复制地址');
  $('islandQrBtn').onclick = () => openConnectSheet('qr');
  $('islandInstallBtn').onclick = () => triggerPwaInstall();
  $('islandUploadBtn').onclick = () => { setIslandExpanded(false); $('fileInput').click(); };

  $('btnTheme').onclick = () => applyTheme(state.theme === 'light' ? 'dark' : 'light');
  $('btnViewToggle').onclick = () => applyView(state.view === 'grid' ? 'list' : 'grid');
  $('btnSpotlight').onclick = () => openSpotlight();
  $('btnSettings').onclick = () => openSettings();
  $('btnConnect').onclick = () => openConnectSheet('qr');
  $('mobileConnectBtn').onclick = () => openConnectSheet('qr');
  $('btnPwaInstallWin').onclick = () => triggerPwaInstall();
  $('btnNewFolder').onclick = () => createFolder();
  $('btnPickFiles').onclick = () => $('fileInput').click();
  $('mobileUploadBtn').onclick = () => $('fileInput').click();
  $('btnPickFolder').onclick = () => $('folderInput').click();

  $('searchInput').addEventListener('input', (e) => { state.search = e.target.value.trim(); renderContent(); });
  $('spotlightInput').addEventListener('input', (e) => renderSpotlight(e.target.value));
  $('spotlightInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('spotlightList').querySelector('.spot-row')?.click(); });

  document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
  document.querySelectorAll('#connectTabs .s-tab').forEach((b) => b.addEventListener('click', () => switchConnectTab(b.dataset.ctab)));

  $('fileInput').onchange = (e) => { const fs = Array.from(e.target.files || []).map((f) => ({ file: f, relativePath: '' })); if (fs.length) enqueueFiles(fs); e.target.value = ''; };
  $('folderInput').onchange = (e) => { const fs = Array.from(e.target.files || []).map((f) => ({ file: f, relativePath: f.webkitRelativePath || f.name })); if (fs.length) enqueueFiles(fs); e.target.value = ''; };

  $('btnSelectAll').onclick = () => { for (const f of getFilteredFiles()) state.selected.add(f.path); renderSelectionDock(); renderContent(); };
  $('btnClearSel').onclick = () => { state.selected.clear(); renderSelectionDock(); renderContent(); };
  $('btnBatchZip').onclick = () => batchZip();
  $('btnBatchDelete').onclick = async () => {
    const paths = Array.from(state.selected);
    if (!paths.length || !confirm(`确定删除选中的 ${paths.length} 项？`)) return;
    await apiFetch('/api/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paths }) });
    state.selected.clear(); flashIsland(`已删除 ${paths.length} 项`);
    await loadFiles(state.dir); loadInfo().catch(() => {});
  };

  $('btnSaveSettings').onclick = async () => {
    const name = $('deviceNameInput').value.trim();
    if (name) {
      state.deviceName = name;
      localStorage.setItem('airshelf_device_name', name);
      if (state.wsConnected) state.ws.send(JSON.stringify({ type: 'rename_device', name }));
    }
    if (state.info?.isHost) {
      await apiFetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: $('hostPinInput').value.trim() }) });
      await loadInfo();
    }
    closeSheet('settingsSheet'); flashIsland('✓ 设置已保存');
  };

  $('btnPinUnlock').onclick = async () => {
    try {
      await apiFetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: $('pinUnlockInput').value.trim() }) });
      closeSheet('pinSheet'); await bootstrap(); flashIsland('✓ 已解锁');
    } catch (err) { flashIsland(err.message); }
  };
  $('pinUnlockInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnPinUnlock').click(); });

  document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => closeSheet(b.dataset.close); });
  document.querySelectorAll('.sheet-bg').forEach((bd) => { bd.onclick = (e) => { if (e.target === bd && bd.id !== 'pinSheet') closeSheet(bd.id); }; });
}

async function bootstrap() {
  await Promise.all([loadInfo(), loadFiles(''), loadSnippets()]);
  connectWS();
}

async function init() {
  applyTheme(state.theme);
  applyView(state.view);
  bindEvents();
  requestAnimationFrame(positionThumb);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  try {
    const auth = await fetch('/api/auth/status').then((r) => r.json());
    if (auth.pinRequired && !auth.authorized) { openSheet('pinSheet'); return; }
    await bootstrap();
  } catch (err) { flashIsland(`初始化失败：${err.message}`); }
}

init();
