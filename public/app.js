import { generateQRSvg } from './qr.js';

// ============================================================================
// State
// ============================================================================
const state = {
  info: null,
  dir: '',
  tab: 'all', // all | media | snippets
  view: localStorage.getItem('airshelf_view') || 'grid',
  // Default to Apple Spatial Porcelain (Light) unless user explicitly chose dark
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
// Formatting & Clean Hardware / File Icons
// ============================================================================
function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const v = bytes / Math.pow(1024, i);
  return `${v >= 100 || i === 0 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)} ${units[i]}`;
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
  if (os === 'ios') {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="2" width="12" height="20" rx="3"/><line x1="11" y1="18" x2="13" y2="18"/></svg>`;
  }
  if (os === 'ipad') {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="2" width="16" height="20" rx="2.5"/><line x1="11" y1="18" x2="13" y2="18"/></svg>`;
  }
  if (os === 'windows') {
    return `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 5.5 10.5 4.4v7.1H3V5.5Zm8.5-1.2L21 3v8.5h-9.5V4.3ZM3 12.5h7.5v7.1L3 18.5v-6Zm8.5 0H21V21l-9.5-1.3v-7.2Z"/></svg>`;
  }
  if (os === 'macos') {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="12" rx="2.2"/><path d="M2 20h20"/></svg>`;
  }
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>`;
}

function catIcon(cat) {
  switch (cat) {
    case 'folder':
      return `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 6.5A2.5 2.5 0 0 1 5.5 4h4.1c.66 0 1.3.26 1.77.73l1.1 1.1c.28.28.66.44 1.06.44H18.5A2.5 2.5 0 0 1 21 8.77V17.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-11Z"/></svg>`;
    case 'video':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="15" height="14" rx="2.5"/><path d="m17 10 5-3v10l-5-3z"/></svg>`;
    case 'audio':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`;
    case 'pdf':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M9 15h6M9 11h2"/></svg>`;
    case 'archive':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M5 9v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4"/></svg>`;
    case 'code':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`;
    case 'app':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m12 2 9 4.9V17L12 22l-9-4.9V7z"/><path d="m12 22V12M21 7l-9 5-9-5"/></svg>`;
    default:
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>`;
  }
}

function playChime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(740, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1046, ctx.currentTime + 0.13);
    gain.gain.setValueAtTime(0.05, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.27);
  } catch {
    // ignore
  }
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
// Dynamic Island Choreography (Single Unified Live Activity Hub)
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

function setIslandExpanded(expanded) {
  state.islandExpanded = expanded;
  const el = $('dynamicIsland');
  el.classList.toggle('expanded', expanded);
  el.setAttribute('aria-expanded', String(expanded));
}

function updateIsland() {
  const el = $('dynamicIsland');
  const pulse = $('islandPulse');
  const ring = $('islandRing');
  const ringFill = $('islandRingFill');
  const statusEl = $('islandStatus');
  const chipEl = $('islandRightChip');

  const transfers = Array.from(state.transfers.values());
  el.classList.toggle('transferring', transfers.length > 0);
  pulse.classList.toggle('offline', !state.wsConnected);

  if (transfers.length > 0) {
    const totalSize = transfers.reduce((s, t) => s + (t.size || 0), 0);
    const totalRecv = transfers.reduce((s, t) => s + (t.received || 0), 0);
    const totalSpeed = transfers.reduce((s, t) => s + (t.speed || 0), 0);
    const pct = totalSize > 0 ? Math.min(100, Math.round((totalRecv / totalSize) * 100)) : 0;

    pulse.style.display = 'none';
    ring.style.display = 'block';
    const circumference = 59.7;
    ringFill.style.strokeDashoffset = String(circumference - (circumference * pct) / 100);

    statusEl.textContent =
      transfers.length === 1 ? `正在传送 ${transfers[0].name}` : `正在并行传送 ${transfers.length} 个文件`;
    chipEl.className = 'island-chip accent mono';
    chipEl.textContent = totalSpeed > 0 ? `${formatBytes(totalSpeed)}/s · ${pct}%` : `${pct}%`;
    return;
  }

  pulse.style.display = 'block';
  ring.style.display = 'none';
  chipEl.className = 'island-chip num';

  if (state.islandFlashMsg) {
    statusEl.textContent = state.islandFlashMsg;
    chipEl.textContent = `${state.peers.length || 1} 台在线`;
  } else if (!state.wsConnected) {
    statusEl.textContent = '正在重新连接局域网...';
    chipEl.textContent = '离线';
  } else {
    statusEl.textContent = state.info ? state.info.primaryUrl.replace(/^https?:\/\//, '') : 'AirShelf 已就绪';
    chipEl.textContent = `${state.peers.length || 1} 台在线`;
  }
}

// ============================================================================
// Theme, View & Sliding Segmented Pill Thumb
// ============================================================================
function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('airshelf_theme', theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = theme === 'dark' ? '#0c0c0e' : '#f5f5f7';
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
      ? '<path stroke-linecap="round" d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>'
      : '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>';
  renderContent();
}

function positionSpaceThumb() {
  const switcher = $('spaceSwitcher');
  const thumb = $('spaceThumb');
  const active = switcher?.querySelector('.space-btn.active');
  if (!active || !thumb) return;
  thumb.style.width = `${active.offsetWidth}px`;
  thumb.style.transform = `translateX(${active.offsetLeft - 4}px)`;
}

// ============================================================================
// API & Data Loading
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
  $('islandStorageText').textContent = `共享空间 ${formatBytes(info.stats.totalBytes)} · ${info.stats.fileCount} 项`;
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
  $('countMedia').textContent = state.files.filter((f) => f.category === 'image' || f.category === 'video' || f.category === 'audio').length;
  $('countSnippets').textContent = state.snippets.length;
  requestAnimationFrame(positionSpaceThumb);
}

// ============================================================================
// WebSocket Real-Time Peer & Transfer Sync
// ============================================================================
let wsTimer = null;
function connectWS() {
  clearTimeout(wsTimer);
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const q = state.deviceName ? `?name=${encodeURIComponent(state.deviceName)}` : '';
  const ws = new WebSocket(`${proto}//${location.host}/ws${q}`);
  state.ws = ws;

  ws.onopen = () => {
    state.wsConnected = true;
    updateIsland();
  };

  ws.onclose = () => {
    state.wsConnected = false;
    updateIsland();
    wsTimer = setTimeout(connectWS, 2000);
  };

  ws.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }

    if (msg.type === 'welcome') {
      state.selfId = msg.selfId;
      if (!state.deviceName && msg.self?.name) state.deviceName = msg.self.name;
      state.peers = msg.peers || [];
      renderPeersOrbit();
      if (Array.isArray(msg.transfers)) {
        for (const t of msg.transfers) state.transfers.set(t.id, t);
        renderTransfers();
      }
      updateIsland();
    } else if (msg.type === 'peers') {
      state.peers = msg.peers || [];
      renderPeersOrbit();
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
        t.received = msg.received;
        t.size = msg.size;
        t.speed = msg.speed;
        renderTransfers();
        updateIsland();
      }
    } else if (msg.type === 'transfer_done') {
      state.transfers.delete(msg.id);
      renderTransfers();
      loadFiles(state.dir).catch(() => {});
      loadInfo().catch(() => {});
      flashIsland(`已收到「${msg.item.name}」`);
    } else if (msg.type === 'transfer_abort') {
      state.transfers.delete(msg.id);
      renderTransfers();
      updateIsland();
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
// Streaming Upload Queue (Parallel + Nested Folders + Cancel)
// ============================================================================
const uploadQueue = [];
let activeUploads = 0;
const MAX_CONCURRENT = 3;

function enqueueFiles(entries, targetPeerId = null) {
  for (const entry of entries) {
    const file = entry.file || entry;
    const relativePath = entry.relativePath || file.webkitRelativePath || '';
    uploadQueue.push({
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      file,
      relativePath,
      dir: state.dir,
      targetPeerId,
    });
  }
  drainQueue();
}

function drainQueue() {
  while (activeUploads < MAX_CONCURRENT && uploadQueue.length > 0) {
    const job = uploadQueue.shift();
    activeUploads++;
    runUpload(job).finally(() => {
      activeUploads--;
      drainQueue();
    });
  }
}

function runUpload(job) {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    let lastLoaded = 0;
    let lastTime = Date.now();

    const rec = {
      id: job.id,
      name: job.relativePath || job.file.name,
      size: job.file.size,
      received: 0,
      speed: 0,
      sender: state.deviceName || '本机',
      local: true,
      xhr,
    };
    state.transfers.set(job.id, rec);
    renderTransfers();
    updateIsland();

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
      const dt = Math.max(80, now - lastTime) / 1000;
      if (now - lastTime >= 100 || ev.loaded === ev.total) {
        rec.speed = Math.round((ev.loaded - lastLoaded) / dt);
        lastLoaded = ev.loaded;
        lastTime = now;
      }
      rec.received = ev.loaded;
      rec.size = ev.total;
      renderTransfers();
      updateIsland();
    };

    xhr.onload = () => {
      state.transfers.delete(job.id);
      renderTransfers();
      if (xhr.status >= 200 && xhr.status < 300) {
        loadFiles(state.dir).catch(() => {});
        loadInfo().catch(() => {});
        flashIsland(`✓ 已传送「${job.file.name}」`);
      } else {
        flashIsland(`传送失败 (${xhr.status})`);
      }
      resolve();
    };

    xhr.onerror = () => {
      state.transfers.delete(job.id);
      renderTransfers();
      flashIsland(`网络中断：${job.file.name}`);
      resolve();
    };

    xhr.onabort = () => {
      state.transfers.delete(job.id);
      renderTransfers();
      flashIsland(`已取消传送`);
      resolve();
    };

    xhr.send(job.file);
  });
}

async function extractDroppedItems(dataTransfer) {
  const results = [];
  const items = Array.from(dataTransfer.items || []);

  async function traverse(entry, prefix = '') {
    if (entry.isFile) {
      const file = await new Promise((res, rej) => entry.file(res, rej));
      results.push({ file, relativePath: prefix ? `${prefix}/${file.name}` : '' });
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
      let batch;
      do {
        batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        for (const child of batch) await traverse(child, nextPrefix);
      } while (batch.length > 0);
    }
  }

  const entries = items
    .map((it) => (typeof it.webkitGetAsEntry === 'function' ? it.webkitGetAsEntry() : null))
    .filter(Boolean);

  if (entries.length) {
    for (const e of entries) await traverse(e, '');
    return results;
  }
  return Array.from(dataTransfer.files || []).map((file) => ({
    file,
    relativePath: file.webkitRelativePath || '',
  }));
}

// ============================================================================
// Rendering
// ============================================================================
function renderPeersOrbit() {
  const mount = $('peersOrbit');
  const pills = state.peers
    .map((p) => {
      const isSelf = p.id === state.selfId;
      return `
        <div class="device-pill" data-peer-id="${escHtml(p.id)}" title="${isSelf ? '点击修改本机名称' : '拖拽文件到此设备直接定向发送，或点击轻推提醒'}">
          <div class="device-icon os-${escHtml(p.os)}">
            ${osIcon(p.os)}
            <span class="device-dot"></span>
          </div>
          <div class="device-info">
            <div class="device-name">
              <span>${escHtml(p.name)}</span>
              ${isSelf ? '<span class="self-chip">本机</span>' : ''}
            </div>
            <span class="device-sub mono">${escHtml(p.ip || 'LAN')}</span>
          </div>
        </div>
      `;
    })
    .join('');

  const addBtn = `
    <button class="add-device-pill" id="btnAddDevice">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
      <span>连接 Windows / iPhone / iPad</span>
    </button>
  `;

  mount.innerHTML = pills + addBtn;

  $('btnAddDevice').onclick = () => openConnectSheet('qr');

  for (const el of mount.querySelectorAll('.device-pill')) {
    const pid = el.dataset.peerId;
    el.addEventListener('click', () => {
      if (pid === state.selfId) {
        openSettings();
      } else if (state.wsConnected) {
        state.ws.send(JSON.stringify({ type: 'ping_peer', targetId: pid }));
        flashIsland('已向该设备发送轻推提醒');
      }
    });

    el.addEventListener('dragover', (e) => {
      if (pid === state.selfId) return;
      e.preventDefault();
      e.stopPropagation();
      el.classList.add('drop-target');
    });

    el.addEventListener('dragleave', () => el.classList.remove('drop-target'));

    el.addEventListener('drop', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.remove('drop-target');
      hideDropVeil();
      const dropped = await extractDroppedItems(e.dataTransfer);
      if (dropped.length) enqueueFiles(dropped, pid === state.selfId ? null : pid);
    });
  }
}

function renderTransfers() {
  const strip = $('transfersStrip');
  const list = Array.from(state.transfers.values());
  strip.classList.toggle('visible', list.length > 0);
  if (!list.length) {
    strip.innerHTML = '';
    return;
  }

  strip.innerHTML = list
    .map((t) => {
      const pct = t.size > 0 ? Math.min(100, Math.round((t.received / t.size) * 100)) : 0;
      const eta = t.speed > 0 && t.size > t.received ? `${Math.ceil((t.size - t.received) / t.speed)}s` : '';
      return `
        <div class="transfer-pill-card">
          <div class="transfer-row">
            <span class="transfer-name">${escHtml(t.name)}</span>
            <div class="transfer-stats num">
              <span>${formatBytes(t.received)} / ${formatBytes(t.size)}</span>
              ${t.speed > 0 ? `<span class="speed-badge mono">${formatBytes(t.speed)}/s</span>` : ''}
              ${eta ? `<span class="mono">剩 ${eta}</span>` : ''}
              <strong class="mono">${pct}%</strong>
              ${t.local ? `<button class="close-circle" style="width:24px;height:24px;font-size:11px;" data-cancel-up="${escHtml(t.id)}" title="取消">✕</button>` : ''}
            </div>
          </div>
          <div class="apple-progress"><div class="apple-progress-bar" style="width:${pct}%"></div></div>
        </div>
      `;
    })
    .join('');

  for (const btn of strip.querySelectorAll('[data-cancel-up]')) {
    btn.onclick = () => {
      const rec = state.transfers.get(btn.dataset.cancelUp);
      if (rec?.xhr) rec.xhr.abort();
    };
  }
}

function renderBreadcrumbs() {
  const nav = $('breadcrumbs');
  const actions = $('shelfActions');
  if (state.tab === 'snippets') {
    nav.innerHTML = `<span class="crumb-btn current">共享剪贴板</span>`;
    actions.style.display = 'none';
    return;
  }
  actions.style.display = 'flex';

  const rootTitle = state.tab === 'media' ? '相册与视频' : '局域网文件窗';
  const parts = state.dir ? state.dir.split('/') : [];
  let html = `<button class="crumb-btn ${parts.length === 0 ? 'current' : ''}" data-dir="">${rootTitle}</button>`;
  let acc = '';
  parts.forEach((p, idx) => {
    acc = acc ? `${acc}/${p}` : p;
    html += `<span class="crumb-slash">/</span><button class="crumb-btn ${idx === parts.length - 1 ? 'current' : ''}" data-dir="${escHtml(acc)}">${escHtml(p)}</button>`;
  });
  nav.innerHTML = html;

  for (const btn of nav.querySelectorAll('[data-dir]')) {
    btn.onclick = () => loadFiles(btn.dataset.dir);
  }
}

function renderSelectionDock() {
  const dock = $('selectionDock');
  const n = state.selected.size;
  dock.classList.toggle('visible', n > 0 && state.tab !== 'snippets');
  $('dockCount').textContent = `已选 ${n} 项`;
}

function getFilteredFiles() {
  let list = state.files;
  if (state.tab === 'media') {
    list = list.filter((f) => f.isDir || ['image', 'video', 'audio'].includes(f.category));
  }
  if (state.search) {
    const q = state.search.toLowerCase();
    list = list.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        (f.sender && f.sender.toLowerCase().includes(q)) ||
        (f.ext && f.ext.toLowerCase().includes(q))
    );
  }
  return list;
}

function renderContent() {
  const mount = $('contentMount');
  if (state.tab === 'snippets') {
    renderSnippets(mount);
    return;
  }

  const files = getFilteredFiles();
  if (files.length === 0 && !state.search) {
    mount.innerHTML = `
      <div class="hero-dropzone" id="heroDrop">
        <div class="paper-stack" id="paperStack">
          <div class="stack-sheet s1"></div>
          <div class="stack-sheet s2"></div>
          <div class="stack-sheet s3">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
          </div>
        </div>
        <h2>把文件直接拖进这里</h2>
        <p>Windows、Mac、iPhone、iPad 在同一 Wi-Fi 下原速无损互传。支持整包文件夹拖拽，支持 ⌘V / Ctrl+V 粘贴截图与文本。</p>
        <div class="hero-cta-row">
          <button class="pill-primary" id="heroPickFile">选择文件传送</button>
          <button class="pill-secondary" id="heroPickFolder">选择文件夹</button>
          <button class="pill-secondary" id="heroConnect">扫码 / 安装本地 App</button>
        </div>
        <div class="hero-tips">
          <span>✦ 原图原视频零压缩</span>
          <span>✦ 多设备实时同步</span>
          <span>✦ 极简低占用 ~20MB</span>
        </div>
      </div>
    `;
    $('paperStack').onclick = () => $('fileInput').click();
    $('heroPickFile').onclick = () => $('fileInput').click();
    $('heroPickFolder').onclick = () => $('folderInput').click();
    $('heroConnect').onclick = () => openConnectSheet('qr');
    return;
  }

  if (files.length === 0) {
    mount.innerHTML = `<div style="text-align:center;padding:80px 20px;color:var(--ink-3);font-size:15px;">没有找到包含「${escHtml(state.search)}」的文件</div>`;
    return;
  }

  mount.innerHTML =
    state.view === 'grid'
      ? `<div class="bento-grid">${files.map(renderTile).join('')}</div>`
      : `<div class="finder-list">${files.map(renderRow).join('')}</div>`;

  bindFileEvents(mount);
}

function renderTile(f, idx) {
  const selected = state.selected.has(f.path);
  const previewUrl = `/api/preview?path=${encodeURIComponent(f.path)}`;
  const downloadUrl = `/api/download?path=${encodeURIComponent(f.path)}`;
  const showThumb = f.category === 'image' && f.size < 25 * 1024 * 1024 && !f.name.toLowerCase().endsWith('.heic');
  const sizeText = f.isDir ? `${f.childCount ?? 0} 项` : formatBytes(f.size);

  return `
    <article class="file-tile ${selected ? 'selected' : ''}" style="--i:${Math.min(idx, 14)}" data-path="${escHtml(f.path)}" data-dir="${f.isDir ? '1' : '0'}">
      <div class="tile-stage">
        <button class="select-ring" data-select="${escHtml(f.path)}" title="选择">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>
        </button>
        ${
          showThumb
            ? `<img src="${previewUrl}" alt="${escHtml(f.name)}" loading="lazy">`
            : `<div class="tile-emblem cat-${f.category}">${catIcon(f.category)}</div>`
        }
        ${f.ext ? `<span class="ext-tag mono">${escHtml(f.ext)}</span>` : ''}
        <div class="tile-actions">
          ${!f.isDir ? `<button class="tile-act" data-preview="${escHtml(f.path)}" title="快速预览"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg></button>` : ''}
          <a class="tile-act" href="${downloadUrl}" download title="${f.isDir ? '打包下载 ZIP' : '下载'}" onclick="event.stopPropagation()">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          </a>
          <button class="tile-act del" data-delete="${escHtml(f.path)}" title="删除">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
          </button>
        </div>
      </div>
      <div class="tile-meta">
        <div class="tile-name" title="${escHtml(f.name)}">${escHtml(f.name)}</div>
        <div class="tile-sub num">
          <span>${sizeText} · ${formatTime(f.mtime)}</span>
          ${f.sender ? `<span class="sender-pill">${escHtml(f.sender)}</span>` : ''}
        </div>
      </div>
    </article>
  `;
}

function renderRow(f) {
  const selected = state.selected.has(f.path);
  const previewUrl = `/api/preview?path=${encodeURIComponent(f.path)}`;
  const downloadUrl = `/api/download?path=${encodeURIComponent(f.path)}`;
  const showThumb = f.category === 'image' && f.size < 25 * 1024 * 1024 && !f.name.toLowerCase().endsWith('.heic');
  const sizeText = f.isDir ? `${f.childCount ?? 0} 项` : formatBytes(f.size);

  return `
    <div class="list-row ${selected ? 'selected' : ''}" data-path="${escHtml(f.path)}" data-dir="${f.isDir ? '1' : '0'}">
      <button class="select-ring" data-select="${escHtml(f.path)}" title="选择">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>
      </button>
      <div class="list-thumb cat-${f.category}">
        ${showThumb ? `<img src="${previewUrl}" alt="" loading="lazy">` : catIcon(f.category)}
      </div>
      <div style="min-width:0;display:flex;align-items:center;gap:8px;">
        <span class="tile-name" title="${escHtml(f.name)}">${escHtml(f.name)}</span>
        ${f.sender ? `<span class="sender-pill">${escHtml(f.sender)}</span>` : ''}
      </div>
      <div class="list-col num">${sizeText}</div>
      <div class="list-col num hide-mobile">${formatTime(f.mtime)}</div>
      <div class="list-acts">
        ${!f.isDir ? `<button class="tile-act" data-preview="${escHtml(f.path)}" title="预览"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg></button>` : ''}
        <a class="tile-act" href="${downloadUrl}" download title="下载" onclick="event.stopPropagation()">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        </a>
        <button class="tile-act del" data-delete="${escHtml(f.path)}" title="删除">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
        </button>
      </div>
    </div>
  `;
}

function bindFileEvents(mount) {
  // Subtle cursor-tracking specular sheen on cards
  for (const tile of mount.querySelectorAll('.file-tile')) {
    tile.addEventListener('pointermove', (e) => {
      const r = tile.getBoundingClientRect();
      tile.style.setProperty('--mx', `${e.clientX - r.left}px`);
      tile.style.setProperty('--my', `${e.clientY - r.top}px`);
    });
  }

  for (const btn of mount.querySelectorAll('[data-select]')) {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const p = btn.dataset.select;
      if (state.selected.has(p)) state.selected.delete(p);
      else state.selected.add(p);
      renderSelectionDock();
      renderContent();
    });
  }

  for (const btn of mount.querySelectorAll('[data-preview]')) {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const item = state.files.find((f) => f.path === btn.dataset.preview);
      if (item) openPreview(item);
    });
  }

  for (const btn of mount.querySelectorAll('[data-delete]')) {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const p = btn.dataset.delete;
      if (!confirm(`确定删除「${p.split('/').pop()}」吗？`)) return;
      await apiFetch('/api/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths: [p] }),
      });
      flashIsland('已删除');
      await loadFiles(state.dir);
      loadInfo().catch(() => {});
    });
  }

  for (const el of mount.querySelectorAll('.file-tile, .list-row')) {
    el.addEventListener('click', (e) => {
      if (e.target.closest('button, a')) return;
      const p = el.dataset.path;
      const isDir = el.dataset.dir === '1';
      if (e.metaKey || e.ctrlKey) {
        if (state.selected.has(p)) state.selected.delete(p);
        else state.selected.add(p);
        renderSelectionDock();
        renderContent();
        return;
      }
      if (isDir) loadFiles(p);
      else {
        const item = state.files.find((f) => f.path === p);
        if (item) openPreview(item);
      }
    });
  }
}

function renderSnippets(mount) {
  mount.innerHTML = `
    <div class="clip-composer">
      <textarea id="snippetInput" placeholder="输入或粘贴文字、网址、验证码或代码片段，所有在线设备立刻同步..."></textarea>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
        <span style="font-size:12.5px;color:var(--ink-3);">在任意页面按 ⌘V / Ctrl+V 也可直接粘贴截图或文字</span>
        <button class="pill-primary pill-sm" id="btnSendSnippet">同步到全部设备</button>
      </div>
    </div>
    ${
      state.snippets.length === 0
        ? `<div style="text-align:center;padding:56px 20px;color:var(--ink-3);">还没有共享剪贴板内容</div>`
        : `<div class="clip-grid">${state.snippets
            .map(
              (s) => `
          <article class="clip-card">
            <div class="clip-card-head">
              <span><strong>${escHtml(s.sender)}</strong> · ${formatTime(s.createdAt)}</span>
              <div style="display:flex;gap:6px;">
                <button class="pill-secondary pill-sm" style="height:28px;padding:0 11px;font-size:12px;" data-copy-s="${escHtml(s.id)}">复制</button>
                <button class="pill-secondary danger pill-sm" style="height:28px;padding:0 11px;font-size:12px;" data-del-s="${escHtml(s.id)}">删除</button>
              </div>
            </div>
            <p class="clip-body">${linkify(s.text)}</p>
          </article>
        `
            )
            .join('')}</div>`
    }
  `;

  $('btnSendSnippet').onclick = async () => {
    const val = $('snippetInput').value.trim();
    if (!val) return;
    await addSnippet(val);
    $('snippetInput').value = '';
  };

  $('snippetInput').addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') $('btnSendSnippet').click();
  });

  for (const btn of mount.querySelectorAll('[data-copy-s]')) {
    btn.onclick = () => {
      const s = state.snippets.find((x) => x.id === btn.dataset.copyS);
      if (s) copyText(s.text, '已复制剪贴板文本');
    };
  }

  for (const btn of mount.querySelectorAll('[data-del-s]')) {
    btn.onclick = async () => {
      await apiFetch(`/api/snippets/${encodeURIComponent(btn.dataset.delS)}`, { method: 'DELETE' });
      state.snippets = state.snippets.filter((x) => x.id !== btn.dataset.delS);
      updateCounts();
      renderContent();
    };
  }
}

async function addSnippet(text) {
  const data = await apiFetch('/api/snippets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, sender: state.deviceName }),
  });
  if (!state.snippets.some((s) => s.id === data.snippet.id)) state.snippets.unshift(data.snippet);
  updateCounts();
  if (state.tab === 'snippets') renderContent();
  flashIsland('✓ 已同步到共享剪贴板');
}

// ============================================================================
// Sheets & Modals
// ============================================================================
function openSheet(id) {
  setIslandExpanded(false);
  $(id).classList.add('open');
}

function closeSheet(id) {
  $(id).classList.remove('open');
  if (id === 'previewSheet') $('previewBody').innerHTML = '';
}

function openConnectSheet(tab = 'qr') {
  if (state.info) {
    $('qrBox').innerHTML = generateQRSvg(state.info.primaryUrl);
    const rows = [];
    if (state.info.mdnsUrl) rows.push({ label: '局域网快捷域名 (mDNS)', url: state.info.mdnsUrl });
    for (const a of (state.info.addresses || []).slice(0, 3)) {
      rows.push({ label: `局域网网卡 (${a.iface})`, url: a.url });
    }
    if (!rows.length) rows.push({ label: '当前地址', url: location.origin });

    $('addrStack').innerHTML = rows
      .map(
        (r) => `
      <div class="addr-item">
        <div style="min-width:0;">
          <small>${escHtml(r.label)}</small>
          <strong class="mono">${escHtml(r.url)}</strong>
        </div>
        <button class="pill-secondary pill-sm" data-copy-addr="${escHtml(r.url)}">复制</button>
      </div>
    `
      )
      .join('');

    for (const b of $('addrStack').querySelectorAll('[data-copy-addr]')) {
      b.onclick = () => copyText(b.dataset.copyAddr, '已复制局域网地址');
    }
  }
  switchConnectTab(tab);
  openSheet('connectSheet');
}

function switchConnectTab(tab) {
  document.querySelectorAll('#connectTabs .sheet-tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.ctab === tab);
  });
  ['qr', 'win', 'ios'].forEach((k) => {
    $(`ctab-${k}`).style.display = k === tab ? 'block' : 'none';
  });
}

async function openPreview(item) {
  $('previewTitle').textContent = `${item.name} · ${formatBytes(item.size)}`;
  const pUrl = `/api/preview?path=${encodeURIComponent(item.path)}`;
  $('previewDownloadBtn').href = `/api/download?path=${encodeURIComponent(item.path)}`;
  const body = $('previewBody');
  body.innerHTML = `<span style="color:var(--ink-2);">正在加载...</span>`;
  openSheet('previewSheet');

  if (item.category === 'image') {
    body.innerHTML = `<img src="${pUrl}" alt="${escHtml(item.name)}">`;
  } else if (item.category === 'video') {
    body.innerHTML = `<video src="${pUrl}" controls autoplay playsinline></video>`;
  } else if (item.category === 'audio') {
    body.innerHTML = `<audio src="${pUrl}" controls autoplay style="width:min(460px,90%);"></audio>`;
  } else if (item.category === 'pdf') {
    body.innerHTML = `<iframe src="${pUrl}" title="${escHtml(item.name)}"></iframe>`;
  } else if ((item.category === 'code' || item.mime.startsWith('text/') || item.mime.includes('json')) && item.size <= 512 * 1024) {
    const txt = await fetch(pUrl).then((r) => r.text());
    body.innerHTML = `<pre class="preview-text">${escHtml(txt)}</pre>`;
  } else {
    body.innerHTML = `
      <div style="text-align:center;display:flex;flex-direction:column;align-items:center;gap:14px;color:var(--ink-2);">
        <div class="tile-emblem cat-${item.category}" style="width:78px;height:78px;border-radius:22px;">${catIcon(item.category)}</div>
        <strong style="font-size:16px;color:var(--ink-1);">${escHtml(item.name)}</strong>
        <span>${formatBytes(item.size)} · 点击右上角即可原速无损下载</span>
      </div>
    `;
  }
}

function openSettings() {
  $('deviceNameInput').value = state.deviceName;
  if (state.info?.isHost) {
    $('hostPinInput').value = '';
    $('hostPinInput').placeholder = state.info.pinEnabled ? '已启用 PIN（留空关闭，或输入新 PIN）' : '留空表示免密，输入数字开启保护';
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
    { label: '上传文件...', hint: '选择文件', run: () => $('fileInput').click() },
    { label: '上传整个文件夹...', hint: '保留层级', run: () => $('folderInput').click() },
    { label: '扫码连接 / Windows 客户端', hint: '互联', run: () => openConnectSheet('qr') },
    { label: '保存为本地桌面 / 手机 App', hint: 'PWA', run: () => triggerPwaInstall() },
    { label: '新建文件夹', hint: '当前目录', run: () => createFolder() },
    { label: '切换瓷白 / 钛黑外观', hint: state.theme === 'light' ? '钛黑' : '瓷白', run: () => applyTheme(state.theme === 'light' ? 'dark' : 'light') },
    { label: '切换网格 / 列表视图', hint: state.view === 'grid' ? '列表' : '网格', run: () => applyView(state.view === 'grid' ? 'list' : 'grid') },
    { label: '打开共享剪贴板', hint: '文本与链接', run: () => switchTab('snippets') },
  ];

  const fileMatches = q
    ? state.files
        .filter((f) => f.name.toLowerCase().includes(q))
        .slice(0, 6)
        .map((f) => ({
          label: `${f.isDir ? '📁' : '📄'} ${f.name}`,
          hint: f.isDir ? '打开' : formatBytes(f.size),
          run: () => (f.isDir ? loadFiles(f.path) : openPreview(f)),
        }))
    : [];

  const list = [...fileMatches, ...cmds.filter((c) => !q || c.label.toLowerCase().includes(q) || c.hint.toLowerCase().includes(q))];
  const el = $('spotlightList');
  el.innerHTML = list
    .map(
      (item, i) => `
    <button class="spotlight-row ${i === 0 ? 'active' : ''}">
      <span>${escHtml(item.label)}</span>
      <span style="font-size:12px;color:var(--ink-3);">${escHtml(item.hint)}</span>
    </button>
  `
    )
    .join('');

  el.querySelectorAll('.spotlight-row').forEach((btn, idx) => {
    btn.onclick = () => {
      closeSheet('spotlightSheet');
      list[idx].run();
    };
  });
}

// ============================================================================
// Actions & PWA Install Flow
// ============================================================================
function switchTab(tab) {
  state.tab = tab;
  document.querySelectorAll('[data-tab]').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  positionSpaceThumb();
  renderBreadcrumbs();
  renderSelectionDock();
  renderContent();
}

async function createFolder() {
  const name = prompt('输入新文件夹名称：', '新建文件夹');
  if (!name?.trim()) return;
  await apiFetch('/api/mkdir', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dir: state.dir, name: name.trim() }),
  });
  flashIsland(`已创建「${name.trim()}」`);
  await loadFiles(state.dir);
}

async function batchZip() {
  const paths = Array.from(state.selected);
  if (!paths.length) return;
  flashIsland(`正在打包 ${paths.length} 项...`, 4000);
  const res = await fetch('/api/zip', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paths }),
  });
  if (!res.ok) return flashIsland('打包失败');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = paths.length === 1 ? `${paths[0].split('/').pop()}.zip` : `AirShelf-${paths.length}项.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function triggerPwaInstall() {
  if (state.deferredInstallPrompt) {
    state.deferredInstallPrompt.prompt();
    const res = await state.deferredInstallPrompt.userChoice;
    state.deferredInstallPrompt = null;
    if (res.outcome === 'accepted') flashIsland('✦ 已安装为本地桌面 App');
    return;
  }
  const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
  openConnectSheet(isIOS ? 'ios' : 'win');
}

// ============================================================================
// Drag & Drop, Paste & Keyboard Shortcuts
// ============================================================================
function showDropVeil() {
  $('dropVeil').classList.add('active');
  $('dynamicIsland').classList.add('dragging');
}

function hideDropVeil() {
  state.dragDepth = 0;
  $('dropVeil').classList.remove('active');
  $('dynamicIsland').classList.remove('dragging');
}

window.addEventListener('dragenter', (e) => {
  if (!e.dataTransfer?.types?.includes('Files')) return;
  e.preventDefault();
  state.dragDepth++;
  showDropVeil();
});

window.addEventListener('dragover', (e) => {
  if (!e.dataTransfer?.types?.includes('Files')) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
});

window.addEventListener('dragleave', (e) => {
  if (e.relatedTarget === null) return hideDropVeil();
  state.dragDepth = Math.max(0, state.dragDepth - 1);
  if (state.dragDepth === 0) hideDropVeil();
});

window.addEventListener('drop', async (e) => {
  if (!e.dataTransfer?.types?.includes('Files')) return;
  e.preventDefault();
  hideDropVeil();
  const dropped = await extractDroppedItems(e.dataTransfer);
  if (dropped.length) {
    if (state.tab === 'snippets') switchTab('all');
    enqueueFiles(dropped, null);
  }
});

window.addEventListener('paste', async (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  const files = [];
  for (const it of Array.from(e.clipboardData?.items || [])) {
    if (it.kind === 'file') {
      const f = it.getAsFile();
      if (f) {
        const named =
          f.name && f.name !== 'image.png'
            ? f
            : new File([f], `截图-${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}.png`, { type: f.type || 'image/png' });
        files.push({ file: named, relativePath: '' });
      }
    }
  }
  if (files.length) {
    e.preventDefault();
    enqueueFiles(files);
    return;
  }
  const text = e.clipboardData?.getData('text/plain')?.trim();
  if (text) {
    e.preventDefault();
    await addSnippet(text);
  }
});

window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openSpotlight();
  } else if (e.key === 'Escape') {
    setIslandExpanded(false);
    ['connectSheet', 'previewSheet', 'spotlightSheet', 'settingsSheet'].forEach(closeSheet);
    if (state.selected.size > 0) {
      state.selected.clear();
      renderSelectionDock();
      renderContent();
    }
  } else if (e.key === ' ' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
    if (state.selected.size === 1) {
      e.preventDefault();
      const [p] = state.selected;
      const item = state.files.find((f) => f.path === p);
      if (item && !item.isDir) openPreview(item);
    }
  }
});

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  state.deferredInstallPrompt = e;
});

window.addEventListener('resize', positionSpaceThumb);

// ============================================================================
// Wire Up Events & Bootstrap
// ============================================================================
function bindEvents() {
  $('islandBar').addEventListener('click', (e) => {
    e.stopPropagation();
    setIslandExpanded(!state.islandExpanded);
  });
  document.addEventListener('click', (e) => {
    if (state.islandExpanded && !$('dynamicIsland').contains(e.target)) {
      setIslandExpanded(false);
    }
  });

  $('islandCopyBtn').onclick = () => state.info && copyText(state.info.primaryUrl, '已复制局域网地址');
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

  $('searchInput').addEventListener('input', (e) => {
    state.search = e.target.value.trim();
    renderContent();
  });

  $('spotlightInput').addEventListener('input', (e) => renderSpotlight(e.target.value));
  $('spotlightInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('spotlightList').querySelector('.spotlight-row')?.click();
  });

  document.querySelectorAll('[data-tab]').forEach((b) => {
    b.addEventListener('click', () => switchTab(b.dataset.tab));
  });

  document.querySelectorAll('#connectTabs .sheet-tab').forEach((b) => {
    b.addEventListener('click', () => switchConnectTab(b.dataset.ctab));
  });

  $('fileInput').addEventListener('change', (e) => {
    const files = Array.from(e.target.files || []).map((f) => ({ file: f, relativePath: '' }));
    if (files.length) enqueueFiles(files);
    e.target.value = '';
  });

  $('folderInput').addEventListener('change', (e) => {
    const files = Array.from(e.target.files || []).map((f) => ({ file: f, relativePath: f.webkitRelativePath || f.name }));
    if (files.length) enqueueFiles(files);
    e.target.value = '';
  });

  $('btnSelectAll').onclick = () => {
    for (const f of getFilteredFiles()) state.selected.add(f.path);
    renderSelectionDock();
    renderContent();
  };
  $('btnClearSel').onclick = () => {
    state.selected.clear();
    renderSelectionDock();
    renderContent();
  };
  $('btnBatchZip').onclick = () => batchZip();
  $('btnBatchDelete').onclick = async () => {
    const paths = Array.from(state.selected);
    if (!paths.length || !confirm(`确定删除已选中的 ${paths.length} 项吗？`)) return;
    await apiFetch('/api/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paths }),
    });
    state.selected.clear();
    flashIsland(`已删除 ${paths.length} 项`);
    await loadFiles(state.dir);
    loadInfo().catch(() => {});
  };

  $('btnSaveSettings').onclick = async () => {
    const name = $('deviceNameInput').value.trim();
    if (name) {
      state.deviceName = name;
      localStorage.setItem('airshelf_device_name', name);
      if (state.wsConnected) state.ws.send(JSON.stringify({ type: 'rename_device', name }));
    }
    if (state.info?.isHost) {
      await apiFetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: $('hostPinInput').value.trim() }),
      });
      await loadInfo();
    }
    closeSheet('settingsSheet');
    flashIsland('✓ 设置已保存');
  };

  $('btnPinUnlock').onclick = async () => {
    try {
      await apiFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: $('pinUnlockInput').value.trim() }),
      });
      closeSheet('pinSheet');
      await bootstrap();
      flashIsland('✓ 已解锁进入');
    } catch (err) {
      flashIsland(err.message);
    }
  };
  $('pinUnlockInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('btnPinUnlock').click();
  });

  document.querySelectorAll('[data-close]').forEach((b) => {
    b.addEventListener('click', () => closeSheet(b.dataset.close));
  });
  document.querySelectorAll('.sheet-backdrop').forEach((bd) => {
    bd.addEventListener('click', (e) => {
      if (e.target === bd && bd.id !== 'pinSheet') closeSheet(bd.id);
    });
  });
}

async function bootstrap() {
  await Promise.all([loadInfo(), loadFiles(''), loadSnippets()]);
  connectWS();
}

async function init() {
  applyTheme(state.theme);
  applyView(state.view);
  bindEvents();
  requestAnimationFrame(positionSpaceThumb);

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  try {
    const auth = await fetch('/api/auth/status').then((r) => r.json());
    if (auth.pinRequired && !auth.authorized) {
      openSheet('pinSheet');
      return;
    }
    await bootstrap();
  } catch (err) {
    flashIsland(`初始化失败：${err.message}`);
  }
}

init();
