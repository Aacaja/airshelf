import { generateQRSvg } from './qr.js';

// ============================================================================
// State
// ============================================================================
const state = {
  info: null,
  dir: '',
  tab: 'all', // all | media | docs | snippets
  view: localStorage.getItem('airshelf_view') || 'grid',
  theme: localStorage.getItem('airshelf_theme') || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'),
  deviceName: localStorage.getItem('airshelf_device_name') || '',
  search: '',
  files: [],
  snippets: [],
  peers: [],
  selfId: null,
  selected: new Set(),
  transfers: new Map(), // id -> { id, name, size, received, speed, sender, xhr?, local? }
  ws: null,
  wsConnected: false,
  dragDepth: 0,
  targetPeerId: null,
};

const $ = (id) => document.getElementById(id);

// ============================================================================
// Formatting & Icon Helpers
// ============================================================================
function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const v = bytes / Math.pow(1024, i);
  return `${v >= 100 || i === 0 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)} ${units[i]}`;
}

function formatRelativeTime(ms) {
  const diff = Math.max(0, Date.now() - ms);
  if (diff < 60_000) return '刚刚';
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86400_000) return `${Math.floor(diff / 3600_000)} 小时前`;
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function linkify(text) {
  const escaped = escHtml(text);
  return escaped.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
}

function osIconSvg(os) {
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
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M2 20h20"/></svg>`;
  }
  if (os === 'android') {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="3" width="12" height="18" rx="2.5"/><circle cx="12" cy="17" r="1"/></svg>`;
  }
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>`;
}

function fileCategorySvg(cat) {
  switch (cat) {
    case 'folder':
      return `<svg viewBox="0 0 24 24" fill="currentColor" opacity="0.9"><path d="M3 6.5A2.5 2.5 0 0 1 5.5 4h4.1c.66 0 1.3.26 1.77.73l1.1 1.1c.28.28.66.44 1.06.44H18.5A2.5 2.5 0 0 1 21 8.77V17.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-11Z"/></svg>`;
    case 'video':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="15" height="14" rx="2.5"/><path d="m17 10 5-3v10l-5-3z"/></svg>`;
    case 'audio':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`;
    case 'pdf':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M9 15h6M9 11h2"/></svg>`;
    case 'archive':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M5 9v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4"/></svg>`;
    case 'code':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`;
    case 'app':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m12 2 9 4.9V17L12 22l-9-4.9V7z"/><path d="m12 22V12M21 7l-9 5-9-5"/></svg>`;
    default:
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>`;
  }
}

function toast(message, type = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<span class="toast-dot"></span><span>${escHtml(message)}</span>`;
  $('toastStack').appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    el.style.transition = 'all 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, 3200);
}

async function copyText(text, successMsg = '已复制到剪贴板') {
  try {
    await navigator.clipboard.writeText(text);
    toast(successMsg, 'success');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    toast(successMsg, 'success');
  }
}

function playGentleChime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(990, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.3);
  } catch {
    // ignore if autoplay blocked
  }
}

// ============================================================================
// Theme & View Setup
// ============================================================================
function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('airshelf_theme', theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = theme === 'light' ? '#eef2f7' : '#090b10';
  $('themeIcon').innerHTML =
    theme === 'light'
      ? '<circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/>'
      : '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>';
}

function applyView(view) {
  state.view = view;
  localStorage.setItem('airshelf_view', view);
  $('btnViewGrid').classList.toggle('active', view === 'grid');
  $('btnViewList').classList.toggle('active', view === 'list');
  renderContent();
}

// ============================================================================
// API Layer
// ============================================================================
async function apiFetch(url, options = {}) {
  const res = await fetch(url, options);
  if (res.status === 401) {
    openModal('pinModal');
    throw new Error('需要输入 PIN 码');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
  return data;
}

async function loadInfo() {
  const info = await apiFetch('/api/info');
  state.info = info;
  $('lanAddressText').textContent = info.primaryUrl.replace(/^https?:\/\//, '');
  $('storageUsedText').textContent = `${formatBytes(info.stats.totalBytes)} · ${info.stats.fileCount} 项`;
  $('ramBadge').textContent = `${info.memoryMB} MB`;

  if (info.isHost) {
    $('hostPinGroup').style.display = 'flex';
    $('hostDirGroup').style.display = 'flex';
    $('hostDirDisplay').textContent = info.rootDir;
  }
}

async function loadFiles(dir = state.dir) {
  const data = await apiFetch(`/api/files?dir=${encodeURIComponent(dir)}`);
  state.dir = data.dir;
  state.files = data.items;
  // Prune stale selections
  const existing = new Set(state.files.map((f) => f.path));
  for (const p of state.selected) {
    if (!existing.has(p)) state.selected.delete(p);
  }
  updateBadges();
  renderBreadcrumbs();
  renderSelectionBar();
  renderContent();
}

async function loadSnippets() {
  const data = await apiFetch('/api/snippets');
  state.snippets = data.snippets || [];
  $('badgeSnippets').textContent = state.snippets.length;
  if (state.tab === 'snippets') renderContent();
}

function updateBadges() {
  const files = state.files;
  $('badgeAll').textContent = files.length;
  $('badgeMedia').textContent = files.filter((f) => f.category === 'image' || f.category === 'video' || f.category === 'audio').length;
  $('badgeDocs').textContent = files.filter((f) => ['document', 'pdf', 'archive', 'code'].includes(f.category)).length;
  $('badgeSnippets').textContent = state.snippets.length;
}

// ============================================================================
// WebSocket Real-Time Sync
// ============================================================================
let wsReconnectTimer = null;
function connectWS() {
  clearTimeout(wsReconnectTimer);
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const nameParam = state.deviceName ? `?name=${encodeURIComponent(state.deviceName)}` : '';
  const ws = new WebSocket(`${proto}//${location.host}/ws${nameParam}`);
  state.ws = ws;

  ws.onopen = () => {
    state.wsConnected = true;
    $('wsDot').classList.remove('offline');
  };

  ws.onclose = () => {
    state.wsConnected = false;
    $('wsDot').classList.add('offline');
    wsReconnectTimer = setTimeout(connectWS, 2000);
  };

  ws.onmessage = (ev) => {
    let msg;
    try {
      msg = JSON.parse(ev.data);
    } catch {
      return;
    }

    if (msg.type === 'welcome') {
      state.selfId = msg.selfId;
      if (!state.deviceName && msg.self?.name) {
        state.deviceName = msg.self.name;
      }
      state.peers = msg.peers || [];
      renderPeers();
      if (Array.isArray(msg.transfers)) {
        for (const t of msg.transfers) state.transfers.set(t.id, t);
        renderTransfers();
      }
    } else if (msg.type === 'peers') {
      state.peers = msg.peers || [];
      renderPeers();
    } else if (msg.type === 'transfer_start') {
      if (!state.transfers.has(msg.transfer.id)) {
        state.transfers.set(msg.transfer.id, msg.transfer);
        renderTransfers();
      }
    } else if (msg.type === 'transfer_progress') {
      const t = state.transfers.get(msg.id);
      if (t && !t.local) {
        t.received = msg.received;
        t.size = msg.size;
        t.speed = msg.speed;
        renderTransfers();
      }
    } else if (msg.type === 'transfer_done') {
      state.transfers.delete(msg.id);
      renderTransfers();
      loadFiles(state.dir).catch(() => {});
      loadInfo().catch(() => {});
    } else if (msg.type === 'transfer_abort') {
      state.transfers.delete(msg.id);
      renderTransfers();
    } else if (msg.type === 'beam_received') {
      playGentleChime();
      toast(`${msg.fromName} 向你发送了「${msg.item.name}」`, 'success');
    } else if (msg.type === 'peer_nudge') {
      playGentleChime();
      toast(`${msg.fromName} 呼叫了你${msg.message ? '：' + msg.message : ''}`, 'info');
    } else if (msg.type === 'files_changed') {
      loadFiles(state.dir).catch(() => {});
      loadInfo().catch(() => {});
    } else if (msg.type === 'snippet_added') {
      if (!state.snippets.some((s) => s.id === msg.snippet.id)) {
        state.snippets.unshift(msg.snippet);
        updateBadges();
        if (state.tab === 'snippets') renderContent();
        if (msg.snippet.sender !== state.deviceName) {
          toast(`收到来自 ${msg.snippet.sender} 的剪贴板内容`, 'info');
        }
      }
    } else if (msg.type === 'snippet_deleted') {
      state.snippets = state.snippets.filter((s) => s.id !== msg.id);
      updateBadges();
      if (state.tab === 'snippets') renderContent();
    }
  };
}

// ============================================================================
// Streaming Upload Queue (Zero RAM Bloat, Supports Nested Folders & Cancel)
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
    runUploadJob(job).finally(() => {
      activeUploads--;
      drainQueue();
    });
  }
}

function runUploadJob(job) {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    const startedAt = Date.now();
    let lastLoaded = 0;
    let lastTime = startedAt;

    const record = {
      id: job.id,
      name: job.relativePath || job.file.name,
      size: job.file.size,
      received: 0,
      speed: 0,
      sender: state.deviceName || '本设备',
      local: true,
      xhr,
    };
    state.transfers.set(job.id, record);
    renderTransfers();

    xhr.open('PUT', '/api/upload', true);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(job.file.name));
    xhr.setRequestHeader('X-File-Dir', encodeURIComponent(job.dir || ''));
    if (job.relativePath) {
      xhr.setRequestHeader('X-Relative-Path', encodeURIComponent(job.relativePath));
    }
    xhr.setRequestHeader('X-Upload-Id', job.id);
    if (state.deviceName) {
      xhr.setRequestHeader('X-Sender-Name', encodeURIComponent(state.deviceName));
    }
    if (job.targetPeerId) {
      xhr.setRequestHeader('X-Target-Peer', job.targetPeerId);
    }

    xhr.upload.onprogress = (ev) => {
      if (!ev.lengthComputable) return;
      const now = Date.now();
      const dt = Math.max(80, now - lastTime) / 1000;
      if (now - lastTime >= 100 || ev.loaded === ev.total) {
        record.speed = Math.round((ev.loaded - lastLoaded) / dt);
        lastLoaded = ev.loaded;
        lastTime = now;
      }
      record.received = ev.loaded;
      record.size = ev.total;
      renderTransfers();
    };

    xhr.onload = () => {
      state.transfers.delete(job.id);
      renderTransfers();
      if (xhr.status >= 200 && xhr.status < 300) {
        loadFiles(state.dir).catch(() => {});
        loadInfo().catch(() => {});
        if (job.targetPeerId) {
          toast(`已定向发送「${job.file.name}」`, 'success');
        }
      } else {
        toast(`上传「${job.file.name}」失败 (${xhr.status})`, 'error');
      }
      resolve();
    };

    xhr.onerror = () => {
      state.transfers.delete(job.id);
      renderTransfers();
      toast(`网络中断：「${job.file.name}」上传失败`, 'error');
      resolve();
    };

    xhr.onabort = () => {
      state.transfers.delete(job.id);
      renderTransfers();
      toast(`已取消上传「${job.file.name}」`, 'info');
      resolve();
    };

    xhr.send(job.file);
  });
}

/**
 * Recursively extract files + nested folder paths from Drag & Drop DataTransfer.
 */
async function extractDroppedItems(dataTransfer) {
  const results = [];
  const items = Array.from(dataTransfer.items || []);

  async function traverseEntry(entry, prefix = '') {
    if (entry.isFile) {
      const file = await new Promise((res, rej) => entry.file(res, rej));
      const rel = prefix ? `${prefix}/${file.name}` : file.name;
      results.push({ file, relativePath: prefix ? rel : '' });
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
      const readBatch = () =>
        new Promise((res, rej) => reader.readEntries(res, rej));
      let entries;
      do {
        entries = await readBatch();
        for (const child of entries) {
          await traverseEntry(child, nextPrefix);
        }
      } while (entries.length > 0);
    }
  }

  const webkitEntries = items
    .map((it) => (typeof it.webkitGetAsEntry === 'function' ? it.webkitGetAsEntry() : null))
    .filter(Boolean);

  if (webkitEntries.length > 0) {
    for (const entry of webkitEntries) {
      await traverseEntry(entry, '');
    }
    return results;
  }

  // Fallback for browsers without webkitGetAsEntry
  for (const file of Array.from(dataTransfer.files || [])) {
    results.push({ file, relativePath: file.webkitRelativePath || '' });
  }
  return results;
}

// ============================================================================
// Rendering
// ============================================================================
function renderPeers() {
  const container = $('peersList');
  $('peerCountLabel').textContent = state.peers.length;

  container.innerHTML = state.peers
    .map((p) => {
      const isSelf = p.id === state.selfId;
      return `
        <div class="peer-card" data-peer-id="${escHtml(p.id)}" title="${isSelf ? '点击修改本设备名称' : '拖动文件到此设备直接发送，或点击轻推提醒'}">
          <div class="peer-avatar os-${escHtml(p.os)}">
            ${osIconSvg(p.os)}
            <span class="peer-online-dot"></span>
          </div>
          <div class="peer-meta">
            <div class="peer-name">
              <span>${escHtml(p.name)}</span>
              ${isSelf ? '<span class="peer-tag">本机</span>' : ''}
            </div>
            <div class="peer-sub mono">${escHtml(p.ip || 'LAN')}</div>
          </div>
        </div>
      `;
    })
    .join('');

  // Bind click & drag-onto-peer targeting
  for (const el of container.querySelectorAll('.peer-card')) {
    const pid = el.dataset.peerId;
    el.addEventListener('click', () => {
      if (pid === state.selfId) {
        openSettings();
      } else if (state.wsConnected) {
        state.ws.send(JSON.stringify({ type: 'ping_peer', targetId: pid, message: '来看看文件窗里的文件' }));
        toast('已向该设备发送轻推提醒', 'success');
      }
    });

    el.addEventListener('dragover', (e) => {
      if (pid === state.selfId) return;
      e.preventDefault();
      e.stopPropagation();
      el.classList.add('drop-target');
      state.targetPeerId = pid;
    });

    el.addEventListener('dragleave', () => {
      el.classList.remove('drop-target');
      if (state.targetPeerId === pid) state.targetPeerId = null;
    });

    el.addEventListener('drop', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.remove('drop-target');
      hideDropOverlay();
      const dropped = await extractDroppedItems(e.dataTransfer);
      if (dropped.length) {
        enqueueFiles(dropped, pid === state.selfId ? null : pid);
      }
      state.targetPeerId = null;
    });
  }
}

function renderTransfers() {
  const panel = $('transfersPanel');
  const list = Array.from(state.transfers.values());
  panel.classList.toggle('visible', list.length > 0);
  if (!list.length) {
    panel.innerHTML = '';
    return;
  }

  panel.innerHTML = list
    .map((t) => {
      const pct = t.size > 0 ? Math.min(100, Math.round((t.received / t.size) * 100)) : 0;
      const eta = t.speed > 0 && t.size > t.received ? `${Math.ceil((t.size - t.received) / t.speed)}s` : '';
      return `
        <div class="transfer-card">
          <div class="transfer-top">
            <div class="transfer-title">
              <span class="status-dot"></span>
              <span>${escHtml(t.name)}</span>
              <span class="sender-tag">${escHtml(t.sender || '传输中')}</span>
            </div>
            <div class="transfer-metrics num">
              <span>${formatBytes(t.received)} / ${formatBytes(t.size)}</span>
              ${t.speed > 0 ? `<span class="speed-pill mono">${formatBytes(t.speed)}/s</span>` : ''}
              ${eta ? `<span class="mono">剩 ${eta}</span>` : ''}
              <span class="mono" style="font-weight:700;color:var(--text-primary);">${pct}%</span>
              ${t.local ? `<button class="row-act-btn del" data-cancel-upload="${escHtml(t.id)}" title="取消传输">✕</button>` : ''}
            </div>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${pct}%"></div>
          </div>
        </div>
      `;
    })
    .join('');

  for (const btn of panel.querySelectorAll('[data-cancel-upload]')) {
    btn.addEventListener('click', () => {
      const rec = state.transfers.get(btn.dataset.cancelUpload);
      if (rec?.xhr) rec.xhr.abort();
    });
  }
}

function renderBreadcrumbs() {
  const nav = $('breadcrumbs');
  if (state.tab === 'snippets') {
    nav.innerHTML = `<span class="crumb current">📋 共享剪贴板 · 跨设备文本与链接</span>`;
    $('fileToolbarActions').style.display = 'none';
    return;
  }
  $('fileToolbarActions').style.display = 'flex';

  const tabTitles = { all: '全部文件', media: '图片与视频', docs: '文档与压缩包' };
  const parts = state.dir ? state.dir.split('/') : [];
  let html = `<button class="crumb ${parts.length === 0 ? 'current' : ''}" data-nav-dir="">${tabTitles[state.tab] || '全部文件'}</button>`;
  let acc = '';
  parts.forEach((part, idx) => {
    acc = acc ? `${acc}/${part}` : part;
    const isLast = idx === parts.length - 1;
    html += `<span class="crumb-sep">/</span><button class="crumb ${isLast ? 'current' : ''}" data-nav-dir="${escHtml(acc)}">${escHtml(part)}</button>`;
  });
  nav.innerHTML = html;

  for (const btn of nav.querySelectorAll('[data-nav-dir]')) {
    btn.addEventListener('click', () => loadFiles(btn.dataset.navDir));
  }
}

function renderSelectionBar() {
  const bar = $('selectionBar');
  const count = state.selected.size;
  bar.classList.toggle('visible', count > 0 && state.tab !== 'snippets');
  $('selectionCount').textContent = `已选择 ${count} 项`;
}

function getFilteredFiles() {
  let list = state.files;
  if (state.tab === 'media') {
    list = list.filter((f) => f.isDir || f.category === 'image' || f.category === 'video' || f.category === 'audio');
  } else if (state.tab === 'docs') {
    list = list.filter((f) => f.isDir || ['document', 'pdf', 'archive', 'code'].includes(f.category));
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
    renderSnippetsView(mount);
    return;
  }

  const files = getFilteredFiles();
  if (files.length === 0 && !state.search) {
    mount.innerHTML = `
      <div class="empty-hero" id="emptyHeroDrop">
        <div class="radar-emblem">
          <span class="radar-ring"></span>
          <span class="radar-ring"></span>
          <span class="radar-ring"></span>
          <div class="radar-core">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
          </div>
        </div>
        <h2>把文件直接拖进这个窗口</h2>
        <p>Windows、Mac、iPhone、iPad 局域网无损直传。支持整包文件夹拖拽，支持 ⌘V / Ctrl+V 直接粘贴截图或文字。</p>
        <div class="hero-actions">
          <button class="primary-btn" id="heroPickFiles">选择文件</button>
          <button class="subtle-btn" id="heroPickFolder">选择文件夹</button>
          <button class="subtle-btn" id="heroShowQr">扫码连接手机 / 电脑</button>
        </div>
      </div>
    `;
    $('heroPickFiles').onclick = () => $('fileInput').click();
    $('heroPickFolder').onclick = () => $('folderInput').click();
    $('heroShowQr').onclick = () => openQrModal();
    return;
  }

  const quickDock = `
    <div class="quick-drop-strip" id="quickDropStrip">
      <div class="quick-drop-left">
        <div class="drop-badge-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
        </div>
        <div class="quick-drop-text">
          <strong>拖拽任意文件或文件夹到窗口任意位置即可秒传</strong>
          <span>支持 ⌘V / Ctrl+V 粘贴截图 · 空格键快速预览 · 点击多选可打包 ZIP</span>
        </div>
      </div>
      <div class="quick-drop-btns">
        <button class="subtle-btn" id="stripPasteBtn">粘贴剪贴板</button>
      </div>
    </div>
  `;

  if (files.length === 0) {
    mount.innerHTML = `${quickDock}<div style="text-align:center;padding:60px 20px;color:var(--text-tertiary);">未找到匹配「${escHtml(state.search)}」的文件</div>`;
    return;
  }

  const itemsHtml =
    state.view === 'grid'
      ? `<div class="files-grid">${files.map(renderFileCard).join('')}</div>`
      : `<div class="files-list">${files.map(renderFileRow).join('')}</div>`;

  mount.innerHTML = quickDock + itemsHtml;

  const strip = $('quickDropStrip');
  if (strip) {
    strip.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      $('fileInput').click();
    });
  }
  const pasteBtn = $('stripPasteBtn');
  if (pasteBtn) {
    pasteBtn.onclick = () => handleManualPaste();
  }

  bindFileInteractions(mount);
}

function renderFileCard(f) {
  const isSelected = state.selected.has(f.path);
  const previewUrl = `/api/preview?path=${encodeURIComponent(f.path)}`;
  const downloadUrl = `/api/download?path=${encodeURIComponent(f.path)}`;
  const isImageThumb = f.category === 'image' && f.size < 25 * 1024 * 1024 && !f.name.toLowerCase().endsWith('.heic');

  const thumbInner = isImageThumb
    ? `<img src="${previewUrl}" alt="${escHtml(f.name)}" loading="lazy">`
    : `<div class="file-type-glyph cat-${f.category}">${fileCategorySvg(f.category)}</div>`;

  const subLabel = f.isDir ? `${f.childCount ?? 0} 项` : formatBytes(f.size);

  return `
    <article class="file-card ${isSelected ? 'selected' : ''}" data-path="${escHtml(f.path)}" data-dir="${f.isDir ? '1' : '0'}">
      <button class="file-check" data-toggle-select="${escHtml(f.path)}" title="选择">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>
      </button>
      <div class="file-hover-bar">
        ${!f.isDir ? `<button class="mini-action" data-preview="${escHtml(f.path)}" title="预览 (Space)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg></button>` : ''}
        <a class="mini-action" href="${downloadUrl}" download title="${f.isDir ? '打包下载 ZIP' : '下载'}" onclick="event.stopPropagation()">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        </a>
        <button class="mini-action del" data-delete="${escHtml(f.path)}" title="删除">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/></svg>
        </button>
      </div>
      <div class="file-thumb">
        ${thumbInner}
        ${f.ext ? `<span class="ext-pill mono">${escHtml(f.ext)}</span>` : ''}
      </div>
      <div class="file-body">
        <div class="file-name" title="${escHtml(f.name)}">${escHtml(f.name)}</div>
        <div class="file-meta-row num">
          <span>${subLabel} · ${formatRelativeTime(f.mtime)}</span>
          ${f.sender ? `<span class="sender-tag">${escHtml(f.sender)}</span>` : ''}
        </div>
      </div>
    </article>
  `;
}

function renderFileRow(f) {
  const isSelected = state.selected.has(f.path);
  const previewUrl = `/api/preview?path=${encodeURIComponent(f.path)}`;
  const downloadUrl = `/api/download?path=${encodeURIComponent(f.path)}`;
  const isImageThumb = f.category === 'image' && f.size < 25 * 1024 * 1024 && !f.name.toLowerCase().endsWith('.heic');
  const subLabel = f.isDir ? `${f.childCount ?? 0} 项` : formatBytes(f.size);

  return `
    <div class="file-row ${isSelected ? 'selected' : ''}" data-path="${escHtml(f.path)}" data-dir="${f.isDir ? '1' : '0'}">
      <button class="file-check" data-toggle-select="${escHtml(f.path)}" title="选择">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>
      </button>
      <div class="row-icon cat-${f.category}">
        ${isImageThumb ? `<img src="${previewUrl}" alt="" loading="lazy">` : fileCategorySvg(f.category)}
      </div>
      <div class="row-name-wrap">
        <span class="file-name" title="${escHtml(f.name)}">${escHtml(f.name)}</span>
        ${f.sender ? `<span class="sender-tag">${escHtml(f.sender)}</span>` : ''}
      </div>
      <div class="row-size num">${subLabel}</div>
      <div class="row-time num">${formatRelativeTime(f.mtime)}</div>
      <div class="row-actions">
        ${!f.isDir ? `<button class="row-act-btn" data-preview="${escHtml(f.path)}" title="预览"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg></button>` : ''}
        <a class="row-act-btn" href="${downloadUrl}" download title="下载" onclick="event.stopPropagation()">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        </a>
        <button class="row-act-btn del" data-delete="${escHtml(f.path)}" title="删除">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
        </button>
      </div>
    </div>
  `;
}

function bindFileInteractions(mount) {
  for (const el of mount.querySelectorAll('[data-toggle-select]')) {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const p = el.dataset.toggleSelect;
      if (state.selected.has(p)) state.selected.delete(p);
      else state.selected.add(p);
      renderSelectionBar();
      renderContent();
    });
  }

  for (const el of mount.querySelectorAll('[data-preview]')) {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const item = state.files.find((f) => f.path === el.dataset.preview);
      if (item) openPreview(item);
    });
  }

  for (const el of mount.querySelectorAll('[data-delete]')) {
    el.addEventListener('click', async (e) => {
      e.stopPropagation();
      const p = el.dataset.delete;
      if (!confirm(`确定删除「${p.split('/').pop()}」吗？`)) return;
      try {
        await apiFetch('/api/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ paths: [p] }),
        });
        toast('已删除', 'success');
        await loadFiles(state.dir);
        loadInfo().catch(() => {});
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  for (const card of mount.querySelectorAll('.file-card, .file-row')) {
    card.addEventListener('click', (e) => {
      if (e.target.closest('button, a')) return;
      const p = card.dataset.path;
      const isDir = card.dataset.dir === '1';

      if (e.metaKey || e.ctrlKey) {
        if (state.selected.has(p)) state.selected.delete(p);
        else state.selected.add(p);
        renderSelectionBar();
        renderContent();
        return;
      }

      if (isDir) {
        loadFiles(p);
      } else {
        const item = state.files.find((f) => f.path === p);
        if (item) openPreview(item);
      }
    });
  }
}

function renderSnippetsView(mount) {
  mount.innerHTML = `
    <div class="snippets-composer">
      <textarea id="snippetInput" placeholder="输入或粘贴文字、网址、代码片段，点击发送后所有局域网设备即时同步..."></textarea>
      <div class="composer-footer">
        <span>提示：在页面任意位置按 ⌘V / Ctrl+V 也可直接发送文字或截图</span>
        <button class="primary-btn" id="btnSendSnippet">同步到全部设备</button>
      </div>
    </div>
    <div class="snippets-list">
      ${
        state.snippets.length === 0
          ? `<div style="text-align:center;padding:48px 20px;color:var(--text-tertiary);">还没有共享剪贴板内容，发一条链接或文字试试吧</div>`
          : state.snippets
              .map(
                (s) => `
        <article class="snippet-card">
          <div class="snippet-header">
            <span><strong>${escHtml(s.sender)}</strong> · ${formatRelativeTime(s.createdAt)}</span>
            <div style="display:flex;gap:6px;">
              <button class="subtle-btn" data-copy-snippet="${escHtml(s.id)}">复制</button>
              <button class="subtle-btn danger" data-del-snippet="${escHtml(s.id)}">删除</button>
            </div>
          </div>
          <p class="snippet-text">${linkify(s.text)}</p>
        </article>
      `
              )
              .join('')
      }
    </div>
  `;

  $('btnSendSnippet').onclick = async () => {
    const val = $('snippetInput').value.trim();
    if (!val) return;
    await addSnippet(val);
    $('snippetInput').value = '';
  };

  $('snippetInput').addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      $('btnSendSnippet').click();
    }
  });

  for (const btn of mount.querySelectorAll('[data-copy-snippet]')) {
    btn.onclick = () => {
      const s = state.snippets.find((x) => x.id === btn.dataset.copySnippet);
      if (s) copyText(s.text, '已复制剪贴板文本');
    };
  }

  for (const btn of mount.querySelectorAll('[data-del-snippet]')) {
    btn.onclick = async () => {
      await apiFetch(`/api/snippets/${encodeURIComponent(btn.dataset.delSnippet)}`, { method: 'DELETE' });
      state.snippets = state.snippets.filter((x) => x.id !== btn.dataset.delSnippet);
      updateBadges();
      renderContent();
    };
  }
}

async function addSnippet(text) {
  try {
    const data = await apiFetch('/api/snippets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, sender: state.deviceName }),
    });
    if (!state.snippets.some((s) => s.id === data.snippet.id)) {
      state.snippets.unshift(data.snippet);
    }
    updateBadges();
    if (state.tab === 'snippets') renderContent();
    toast('已同步到共享剪贴板', 'success');
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ============================================================================
// Modals: QR Connect, Quick Look, Command Palette, Settings, PIN
// ============================================================================
function openModal(id) {
  $(id).classList.add('open');
}

function closeModal(id) {
  $(id).classList.remove('open');
  if (id === 'previewModal') {
    $('previewStage').innerHTML = ''; // stop video/audio playback
  }
}

function openQrModal() {
  if (!state.info) return;
  const primary = state.info.primaryUrl;
  $('qrContainer').innerHTML = generateQRSvg(primary);

  const rows = [];
  if (state.info.mdnsUrl) {
    rows.push({ label: '局域网快捷域名 (mDNS / Bonjour)', url: state.info.mdnsUrl });
  }
  for (const addr of state.info.addresses || []) {
    rows.push({ label: `局域网网卡 (${addr.iface})`, url: addr.url });
  }
  if (!rows.length) {
    rows.push({ label: '当前地址', url: location.origin });
  }

  $('qrUrlList').innerHTML = rows
    .map(
      (r) => `
    <div class="url-row">
      <div class="url-row-info">
        <div class="url-row-label">${escHtml(r.label)}</div>
        <div class="url-row-val mono">${escHtml(r.url)}</div>
      </div>
      <button class="subtle-btn" data-copy-url="${escHtml(r.url)}">复制</button>
    </div>
  `
    )
    .join('');

  for (const btn of $('qrUrlList').querySelectorAll('[data-copy-url]')) {
    btn.onclick = () => copyText(btn.dataset.copyUrl, '已复制局域网地址');
  }

  openModal('qrModal');
}

async function openPreview(item) {
  $('previewTitle').textContent = `${item.name} (${formatBytes(item.size)})`;
  const previewUrl = `/api/preview?path=${encodeURIComponent(item.path)}`;
  const downloadUrl = `/api/download?path=${encodeURIComponent(item.path)}`;
  $('previewDownloadBtn').href = downloadUrl;

  const stage = $('previewStage');
  stage.innerHTML = `<span style="color:var(--text-secondary);">加载预览中...</span>`;
  openModal('previewModal');

  if (item.category === 'image') {
    stage.innerHTML = `<img src="${previewUrl}" alt="${escHtml(item.name)}">`;
  } else if (item.category === 'video') {
    stage.innerHTML = `<video src="${previewUrl}" controls autoplay playsinline></video>`;
  } else if (item.category === 'audio') {
    stage.innerHTML = `<audio src="${previewUrl}" controls autoplay style="width:min(480px,90%);"></audio>`;
  } else if (item.category === 'pdf') {
    stage.innerHTML = `<iframe src="${previewUrl}" title="${escHtml(item.name)}"></iframe>`;
  } else if ((item.category === 'code' || item.mime.startsWith('text/') || item.mime.includes('json')) && item.size <= 512 * 1024) {
    try {
      const text = await fetch(previewUrl).then((r) => r.text());
      stage.innerHTML = `<pre class="preview-code">${escHtml(text)}</pre>`;
    } catch {
      stage.innerHTML = `<div style="color:var(--text-secondary);">无法预览此文本文件，请点击右上角下载原文件</div>`;
    }
  } else {
    stage.innerHTML = `
      <div style="text-align:center;color:var(--text-secondary);display:flex;flex-direction:column;align-items:center;gap:14px;">
        <div class="file-type-glyph cat-${item.category}" style="width:72px;height:72px;border-radius:20px;">${fileCategorySvg(item.category)}</div>
        <div>
          <div style="font-size:15px;font-weight:600;color:var(--text-primary);margin-bottom:4px;">${escHtml(item.name)}</div>
          <div>${formatBytes(item.size)} · 该格式不支持在线预览，点击右上角即可全速无损下载</div>
        </div>
      </div>
    `;
  }
}

function openSettings() {
  $('deviceNameInput').value = state.deviceName;
  if (state.info?.isHost) {
    $('hostPinInput').value = '';
    $('hostPinInput').placeholder = state.info.pinEnabled ? '已启用 PIN（留空则关闭，或输入新 PIN）' : '留空表示免密，输入数字开启保护';
  }
  openModal('settingsModal');
  setTimeout(() => $('deviceNameInput').focus(), 40);
}

// Command Palette
function openCmdPalette() {
  $('cmdInput').value = '';
  renderCmdList('');
  openModal('cmdModal');
  setTimeout(() => $('cmdInput').focus(), 40);
}

function renderCmdList(query) {
  const q = query.trim().toLowerCase();
  const commands = [
    { label: '上传文件...', hint: '选择文件', run: () => $('fileInput').click() },
    { label: '上传整个文件夹...', hint: '保留目录结构', run: () => $('folderInput').click() },
    { label: '扫码连接手机 / 电脑', hint: '显示 QR 码', run: () => openQrModal() },
    { label: '新建文件夹', hint: '当前目录', run: () => createNewFolder() },
    { label: '切换深色 / 浅色主题', hint: state.theme === 'dark' ? '切至浅色' : '切至深色', run: () => applyTheme(state.theme === 'dark' ? 'light' : 'dark') },
    { label: '切换网格 / 列表视图', hint: state.view === 'grid' ? '列表' : '网格', run: () => applyView(state.view === 'grid' ? 'list' : 'grid') },
    { label: '打开共享剪贴板', hint: '文字与链接', run: () => switchTab('snippets') },
    { label: '修改设备名称与安全 PIN', hint: '设置', run: () => openSettings() },
  ];

  const matchingFiles = q
    ? state.files
        .filter((f) => f.name.toLowerCase().includes(q))
        .slice(0, 6)
        .map((f) => ({
          label: `${f.isDir ? '📁' : '📄'} ${f.name}`,
          hint: f.isDir ? '打开目录' : formatBytes(f.size),
          run: () => (f.isDir ? loadFiles(f.path) : openPreview(f)),
        }))
    : [];

  const matchedCmds = commands.filter((c) => !q || c.label.toLowerCase().includes(q) || c.hint.toLowerCase().includes(q));
  const all = [...matchingFiles, ...matchedCmds];

  const listEl = $('cmdList');
  listEl.innerHTML = all
    .map(
      (c, i) => `
    <button class="cmd-item ${i === 0 ? 'active' : ''}" data-cmd-idx="${i}">
      <span>${escHtml(c.label)}</span>
      <span style="font-size:11.5px;color:var(--text-tertiary);">${escHtml(c.hint)}</span>
    </button>
  `
    )
    .join('');

  listEl.querySelectorAll('.cmd-item').forEach((btn, idx) => {
    btn.onclick = () => {
      closeModal('cmdModal');
      all[idx].run();
    };
  });
}

// ============================================================================
// Actions
// ============================================================================
function switchTab(tab) {
  state.tab = tab;
  document.querySelectorAll('[data-tab]').forEach((el) => {
    el.classList.toggle('active', el.dataset.tab === tab);
  });
  renderBreadcrumbs();
  renderSelectionBar();
  renderContent();
}

async function createNewFolder() {
  const name = prompt('输入新文件夹名称：', '新建文件夹');
  if (!name || !name.trim()) return;
  try {
    await apiFetch('/api/mkdir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dir: state.dir, name: name.trim() }),
    });
    toast(`已创建文件夹「${name.trim()}」`, 'success');
    await loadFiles(state.dir);
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function batchDownloadZip() {
  const paths = Array.from(state.selected);
  if (!paths.length) return;
  toast(`正在流式打包 ${paths.length} 项为 ZIP...`, 'info');
  try {
    const res = await fetch('/api/zip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paths }),
    });
    if (!res.ok) throw new Error('打包失败');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = paths.length === 1 ? `${paths[0].split('/').pop()}.zip` : `AirShelf-${paths.length}项.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function handleManualPaste() {
  try {
    const text = await navigator.clipboard.readText();
    if (text && text.trim()) {
      await addSnippet(text.trim());
      switchTab('snippets');
    } else {
      toast('剪贴板为空，可直接按 Ctrl+V / ⌘V 粘贴文件或截图', 'info');
    }
  } catch {
    toast('请直接按 Ctrl+V / ⌘V 粘贴截图或文字', 'info');
  }
}

// ============================================================================
// Drag & Drop Global Listeners
// ============================================================================
function showDropOverlay() {
  $('dropOverlay').classList.add('active');
}

function hideDropOverlay() {
  state.dragDepth = 0;
  $('dropOverlay').classList.remove('active');
}

window.addEventListener('dragenter', (e) => {
  if (!e.dataTransfer?.types?.includes('Files')) return;
  e.preventDefault();
  state.dragDepth++;
  showDropOverlay();
});

window.addEventListener('dragover', (e) => {
  if (!e.dataTransfer?.types?.includes('Files')) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
});

window.addEventListener('dragleave', (e) => {
  if (e.relatedTarget === null) {
    hideDropOverlay();
    return;
  }
  state.dragDepth = Math.max(0, state.dragDepth - 1);
  if (state.dragDepth === 0) hideDropOverlay();
});

window.addEventListener('drop', async (e) => {
  if (!e.dataTransfer?.types?.includes('Files')) return;
  e.preventDefault();
  hideDropOverlay();
  const dropped = await extractDroppedItems(e.dataTransfer);
  if (dropped.length) {
    if (state.tab === 'snippets') switchTab('all');
    enqueueFiles(dropped, null);
    toast(`开始传输 ${dropped.length} 个文件`, 'info');
  }
});

// Global Paste (Ctrl+V / ⌘V): Screenshots/Files -> Upload, Text -> Snippets
window.addEventListener('paste', async (e) => {
  const activeTag = document.activeElement?.tagName;
  if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;

  const items = Array.from(e.clipboardData?.items || []);
  const files = [];
  for (const it of items) {
    if (it.kind === 'file') {
      const f = it.getAsFile();
      if (f) {
        const named =
          f.name && f.name !== 'image.png'
            ? f
            : new File([f], `剪贴板截图-${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}.png`, { type: f.type || 'image/png' });
        files.push({ file: named, relativePath: '' });
      }
    }
  }

  if (files.length) {
    e.preventDefault();
    enqueueFiles(files);
    toast(`正在上传剪贴板中的 ${files.length} 个文件`, 'success');
    return;
  }

  const text = e.clipboardData?.getData('text/plain')?.trim();
  if (text) {
    e.preventDefault();
    await addSnippet(text);
  }
});

// Keyboard Shortcuts
window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openCmdPalette();
    return;
  }
  if (e.key === 'Escape') {
    ['qrModal', 'previewModal', 'cmdModal', 'settingsModal'].forEach(closeModal);
    if (state.selected.size > 0) {
      state.selected.clear();
      renderSelectionBar();
      renderContent();
    }
    return;
  }
  if (e.key === ' ' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
    if (state.selected.size === 1) {
      e.preventDefault();
      const [only] = state.selected;
      const item = state.files.find((f) => f.path === only);
      if (item && !item.isDir) openPreview(item);
    }
  }
});

// ============================================================================
// Wire Up Controls & Bootstrap
// ============================================================================
function bindEvents() {
  $('btnTheme').onclick = () => applyTheme(state.theme === 'dark' ? 'light' : 'dark');
  $('btnViewGrid').onclick = () => applyView('grid');
  $('btnViewList').onclick = () => applyView('list');
  $('btnQrConnect').onclick = () => openQrModal();
  $('mobileQrBtn').onclick = () => openQrModal();
  $('btnSettings').onclick = () => openSettings();
  $('btnNewFolder').onclick = () => createNewFolder();
  $('btnPickFiles').onclick = () => $('fileInput').click();
  $('mobileUploadBtn').onclick = () => $('fileInput').click();
  $('btnPickFolder').onclick = () => $('folderInput').click();

  $('lanPill').onclick = () => {
    if (state.info?.primaryUrl) copyText(state.info.primaryUrl, '已复制局域网访问地址');
  };

  $('searchInput').addEventListener('input', (e) => {
    state.search = e.target.value.trim();
    renderContent();
  });

  $('cmdInput').addEventListener('input', (e) => renderCmdList(e.target.value));
  $('cmdInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const first = $('cmdList').querySelector('.cmd-item');
      if (first) first.click();
    }
  });

  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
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
    renderSelectionBar();
    renderContent();
  };

  $('btnClearSelection').onclick = () => {
    state.selected.clear();
    renderSelectionBar();
    renderContent();
  };

  $('btnBatchZip').onclick = () => batchDownloadZip();

  $('btnBatchDelete').onclick = async () => {
    const paths = Array.from(state.selected);
    if (!paths.length) return;
    if (!confirm(`确定删除已选中的 ${paths.length} 项吗？`)) return;
    try {
      await apiFetch('/api/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths }),
      });
      state.selected.clear();
      toast(`已删除 ${paths.length} 项`, 'success');
      await loadFiles(state.dir);
      loadInfo().catch(() => {});
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  $('btnSaveSettings').onclick = async () => {
    const name = $('deviceNameInput').value.trim();
    if (name) {
      state.deviceName = name;
      localStorage.setItem('airshelf_device_name', name);
      if (state.wsConnected) {
        state.ws.send(JSON.stringify({ type: 'rename_device', name }));
      }
    }
    if (state.info?.isHost) {
      const pinVal = $('hostPinInput').value.trim();
      await apiFetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pinVal }),
      });
      await loadInfo();
    }
    closeModal('settingsModal');
    toast('设置已保存', 'success');
  };

  $('btnPinUnlock').onclick = async () => {
    const pin = $('pinUnlockInput').value.trim();
    try {
      await apiFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      });
      closeModal('pinModal');
      await bootstrapData();
      toast('已解锁进入 AirShelf', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  $('pinUnlockInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('btnPinUnlock').click();
  });

  // Close modal triggers
  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });
  document.querySelectorAll('.modal-backdrop').forEach((bd) => {
    bd.addEventListener('click', (e) => {
      if (e.target === bd && bd.id !== 'pinModal') closeModal(bd.id);
    });
  });
}

async function bootstrapData() {
  await Promise.all([loadInfo(), loadFiles(''), loadSnippets()]);
  connectWS();
}

async function init() {
  applyTheme(state.theme);
  applyView(state.view);
  bindEvents();

  try {
    const auth = await fetch('/api/auth/status').then((r) => r.json());
    if (auth.pinRequired && !auth.authorized) {
      openModal('pinModal');
      setTimeout(() => $('pinUnlockInput').focus(), 60);
      return;
    }
    await bootstrapData();
  } catch (err) {
    toast(`初始化失败：${err.message}`, 'error');
  }
}

init();
