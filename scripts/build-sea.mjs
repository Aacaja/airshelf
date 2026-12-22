#!/usr/bin/env node
/**
 * Generates an embedded-assets entry file for Node.js Single Executable Application (SEA)
 * so AirShelf-Windows-x64.exe / macOS / Linux binaries run completely standalone
 * without needing Node.js or an external public/ folder.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'public');
const distDir = path.join(rootDir, 'dist');
fs.mkdirSync(distDir, { recursive: true });

const assets = {};
for (const name of fs.readdirSync(publicDir)) {
  const full = path.join(publicDir, name);
  if (fs.statSync(full).isFile()) {
    assets[`/${name}`] = fs.readFileSync(full).toString('base64');
  }
}

const entrySource = `
import { createAirShelfServer } from '../src/server.mjs';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const EMBEDDED_ASSETS = ${JSON.stringify(assets)};

function parseArgs(argv) {
  const args = { port: 3721, host: '0.0.0.0', dir: path.join(os.homedir(), 'AirShelf'), pin: '', open: true, mdns: true, mdnsName: 'airshelf' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--no-open') args.open = false;
    else if (a === '--open' || a === '-o') args.open = true;
    else if (a === '--no-mdns') args.mdns = false;
    else if ((a === '-p' || a === '--port') && argv[i + 1]) args.port = Number(argv[++i]);
    else if ((a === '-d' || a === '--dir') && argv[i + 1]) args.dir = argv[++i];
    else if (a === '--pin' && argv[i + 1]) args.pin = argv[++i];
    else if (a === '--name' && argv[i + 1]) args.mdnsName = argv[++i];
  }
  return args;
}

function openAppWindow(url) {
  const trySpawn = (cmd, cmdArgs) => {
    try { const c = spawn(cmd, cmdArgs, { detached: true, stdio: 'ignore' }); c.unref(); return true; } catch { return false; }
  };
  if (process.platform === 'win32') {
    const pf = process.env.PROGRAMFILES || 'C:\\\\Program Files';
    const pf86 = process.env['PROGRAMFILES(X86)'] || 'C:\\\\Program Files (x86)';
    const la = process.env.LOCALAPPDATA || '';
    for (const bin of [
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(la, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ]) {
      if (fs.existsSync(bin) && trySpawn(bin, [\`--app=\${url}\`, '--window-size=1140,780'])) return;
    }
    trySpawn('cmd', ['/c', 'start', '', url]);
    return;
  }
  if (process.platform === 'darwin') {
    for (const bin of [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Arc.app/Contents/MacOS/Arc',
    ]) {
      if (fs.existsSync(bin) && trySpawn(bin, [\`--app=\${url}\`, '--window-size=1140,780'])) return;
    }
    trySpawn('open', [url]);
    return;
  }
  trySpawn('xdg-open', [url]);
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  const instance = createAirShelfServer({ ...args, embeddedAssets: EMBEDDED_ASSETS });
  const info = await instance.start();
  console.log('');
  console.log('  ✦ AirShelf 2.0 局域网文件窗已启动');
  console.log('  本机窗口:   ' + info.localUrl);
  console.log('  局域网地址: ' + info.primaryUrl);
  if (info.mdnsUrl) console.log('  快捷域名:   ' + info.mdnsUrl);
  console.log('  共享目录:   ' + info.rootDir);
  console.log('');
  if (args.open) openAppWindow(info.localUrl);
  process.on('SIGINT', async () => { await instance.close(); process.exit(0); });
  process.on('SIGTERM', async () => { await instance.close(); process.exit(0); });
}

run().catch((e) => { console.error(e); process.exit(1); });
`;

const outEntry = path.join(distDir, 'sea-entry.mjs');
fs.writeFileSync(outEntry, entrySource, 'utf8');
console.log(`Generated SEA entry with ${Object.keys(assets).length} embedded assets -> ${outEntry}`);
