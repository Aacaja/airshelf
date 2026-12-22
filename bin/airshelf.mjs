#!/usr/bin/env node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createAirShelfServer } from '../src/server.mjs';

function parseArgs(argv) {
  const args = {
    port: 3721,
    host: '0.0.0.0',
    dir: path.join(os.homedir(), 'AirShelf'),
    pin: '',
    open: false,
    mdns: true,
    mdnsName: 'airshelf',
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') args.help = true;
    else if (a === '-o' || a === '--open') args.open = true;
    else if (a === '--no-mdns') args.mdns = false;
    else if ((a === '-p' || a === '--port') && argv[i + 1]) args.port = Number(argv[++i]);
    else if ((a === '-d' || a === '--dir') && argv[i + 1]) args.dir = argv[++i];
    else if ((a === '--pin') && argv[i + 1]) args.pin = argv[++i];
    else if ((a === '--host') && argv[i + 1]) args.host = argv[++i];
    else if ((a === '--name') && argv[i + 1]) args.mdnsName = argv[++i];
  }
  return args;
}

function printHelp() {
  console.log(`
  AirShelf — 轻量跨平台局域网文件窗 (Zero-Dependency LAN File Window)

  Usage:
    airshelf [options]

  Options:
    -p, --port <port>   监听端口 (默认: 3721)
    -d, --dir <path>    共享文件夹路径 (默认: ~/AirShelf)
    --pin <code>        启用访问 PIN 码保护 (默认不开启，本机免密)
    --name <host>       mDNS 局域网域名 (默认: airshelf -> airshelf.local)
    --no-mdns           关闭 mDNS 广播
    -o, --open          启动后自动以独立桌面文件窗口打开
    -h, --help          显示帮助信息
`);
}

/**
 * Open AirShelf as a sleek standalone desktop app window (Chrome/Edge --app mode)
 * with zero Electron overhead, falling back to default system browser.
 */
function openAppWindow(url) {
  const platform = process.platform;

  const trySpawn = (cmd, cmdArgs) => {
    try {
      const child = spawn(cmd, cmdArgs, { detached: true, stdio: 'ignore' });
      child.unref();
      return true;
    } catch {
      return false;
    }
  };

  if (platform === 'darwin') {
    const appBrowsers = [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
      '/Applications/Arc.app/Contents/MacOS/Arc',
    ];
    for (const bin of appBrowsers) {
      if (fs.existsSync(bin)) {
        if (trySpawn(bin, [`--app=${url}`, '--window-size=1120,760'])) return;
      }
    }
    trySpawn('open', [url]);
    return;
  }

  if (platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || '';
    const programFiles = process.env.PROGRAMFILES || 'C:\\Program Files';
    const programFilesX86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
    const winBrowsers = [
      path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ];
    for (const bin of winBrowsers) {
      if (fs.existsSync(bin)) {
        if (trySpawn(bin, [`--app=${url}`, '--window-size=1120,760'])) return;
      }
    }
    trySpawn('cmd', ['/c', 'start', '', url]);
    return;
  }

  // Linux
  for (const bin of ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge']) {
    if (trySpawn(bin, [`--app=${url}`, '--window-size=1120,760'])) return;
  }
  trySpawn('xdg-open', [url]);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    process.exit(0);
  }

  const instance = createAirShelfServer({
    port: args.port,
    host: args.host,
    dir: args.dir,
    pin: args.pin,
    mdns: args.mdns,
    mdnsName: args.mdnsName,
  });

  const info = await instance.start();

  const memMB = (process.memoryUsage().rss / (1024 * 1024)).toFixed(1);
  console.log('');
  console.log('  ╭──────────────────────────────────────────────────────╮');
  console.log('  │  ✦  AirShelf 局域网文件窗已启动                      │');
  console.log('  ╰──────────────────────────────────────────────────────╯');
  console.log(`  本机窗口:   ${info.localUrl}`);
  console.log(`  局域网地址: ${info.primaryUrl}`);
  if (info.mdnsUrl) {
    console.log(`  快捷域名:   ${info.mdnsUrl}`);
  }
  console.log(`  共享目录:   ${info.rootDir}`);
  console.log(`  内存占用:   ${memMB} MB (Zero-Dependency)`);
  if (args.pin) {
    console.log(`  访问 PIN:   已启用`);
  }
  console.log('');
  console.log('  提示: 在 iPhone / iPad / Mac / Windows 浏览器访问上方局域网地址，');
  console.log('        或直接点击窗口右上角「扫码连接」即可开始拖拽互传。');
  console.log('        按 Ctrl+C 退出服务。');
  console.log('');

  if (args.open) {
    openAppWindow(info.localUrl);
  }

  const shutdown = async () => {
    console.log('\n  正在关闭 AirShelf...');
    await instance.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('启动失败:', err.message || err);
  process.exit(1);
});
