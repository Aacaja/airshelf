# ✦ AirShelf — 轻量跨平台局域网文件窗

> **像拖拽进桌面文件夹一样，在 Windows、macOS、iPhone、iPad、Android 之间全速无损互传。**  
> **零依赖 (`0` `node_modules`) · ~30MB 极低内存 · Liquid Glass × Linear 现代毛玻璃界面 · 手机/平板免安装扫码即用**

---

## ✨ 为什么做 AirShelf？

家里同时用 **Windows 电脑 + Mac / iPhone / iPad** 时，跨系统传文件一直很折磨：
- 微信/QQ 传输要压缩画质、限大小、还要先走云端再绕回来；
- 传统 AirDrop 只能在苹果生态内部用；
- 不少桌面工具基于 Electron，动辄 300MB–500MB 内存占用，且另一台设备还要安装对应客户端。

**AirShelf** 吸收了 LocalSend、PairDrop、AirDrop 与 Linear / macOS Liquid Glass 的设计精华，只做一件事并做到极致：
**在局域网里打开一个极其美观的“共享文件窗口”，任何设备把文件/文件夹直接拖进去，其他设备立刻看到、直接预览或原速下载。**

---

## 🚀 核心特性

- **🧲 全窗口磁吸拖拽**：支持从 Windows 资源管理器 / macOS 访达直接拖入任意大文件或**多层嵌套文件夹**。
- **⚡️ 零缓冲流式传输**：采用原始二进制流直写磁盘，传 10GB 视频也仅占 **~30MB 内存**，跑满千兆内网 / Wi-Fi 6 带宽，**原图原视频零压缩**。
- **📱 iOS / iPadOS 免安装 PWA**：手机/平板相机扫右上角二维码即可打开，支持“添加到主屏幕”获得类原生 App 体验，直接调用相册、文件与原画质保存。
- **👀 Quick Look 极速预览 (`Space`)**：图片高清缩放、视频/音频 HTTP `206 Range` 流畅拖动进度条在线播、PDF 与代码/文本直接查看。
- **📦 多选 / 整文件夹流式打包 ZIP**：自研零依赖流式 ZIP 引擎（原生支持中文 UTF-8 文件名），不写临时文件、不吃内存。
- **📋 跨设备实时剪贴板 (`⌘V` / `Ctrl+V`)**：在窗口任意处粘贴截图自动变文件上传，粘贴文字/链接实时同步到所有设备的「共享剪贴板」。
- **🎯 在线设备雷达 & 定向拖拽提醒**：实时显示局域网在线设备（自动识别 Windows / Mac / iPhone / iPad / Android），支持把文件直接拖到某台设备上发送定向提醒。
- **🎨 双主题 Liquid Glass UI + `⌘K` 命令面板**：内置 **深邃黑曜 (Obsidian Glass)** 与 **通透瓷白 (Porcelain Frost)** 两套高质感主题，支持 Raycast 风格 `⌘K` 全局搜索与快捷命令。
- **🔒 可选局域网 PIN 保护 + mDNS**：支持 `http://airshelf.local:3721` 快捷域名，宿主机可随时一键开启/关闭 PIN 码访问保护。
- **🪶 真正轻量低占用**：**0 个第三方依赖**，原生 Node.js 标准库驱动；通过系统浏览器 `--app` 模式启动为独立干净的桌面文件窗口，告别 Electron 臃肿。

---

## ⚡️ 快速开始

> 仅需 **Node.js 18+**（无需 `npm install`！）

### 方式一：终端一键启动（推荐）

```bash
git clone https://github.com/Aacaja/airshelf.git
cd airshelf
npm run start:open
```

### 方式二：双击桌面脚本启动（以独立文件窗口打开）

- **macOS**：双击 `scripts/AirShelf-Mac.command`
- **Windows**：双击 `scripts/AirShelf-Windows.bat`（或双击 `scripts/AirShelf-Windows-Silent.vbs` 无黑框静默启动）

### 方式三：Docker / 家庭 NAS 常驻部署

```bash
docker compose up -d
```

启动后，在 **iPhone / iPad / 另一台 Windows 或 Mac** 上扫描右上角二维码，或浏览器访问终端显示的 `http://192.168.x.x:3721`（或 `http://airshelf.local:3721`）即可无缝互传！

---

## 🛠️ 命令行参数

```bash
node bin/airshelf.mjs [options]

Options:
  -p, --port <port>   监听端口 (默认: 3721)
  -d, --dir <path>    共享文件夹存储目录 (默认: ~/AirShelf)
  --pin <code>        启用局域网访问 PIN 码保护 (默认不开启，本机宿主机免密)
  --name <host>       mDNS 快捷域名 (默认: airshelf -> airshelf.local)
  --no-mdns           关闭 mDNS 局域网域名广播
  -o, --open          启动后自动以独立桌面文件窗口打开
```

---

## ⌨️ 快捷键

| 快捷键 | 功能 |
| :--- | :--- |
| `⌘K` / `Ctrl+K` | 打开 Raycast 风格快捷命令面板 |
| `⌘V` / `Ctrl+V` | 粘贴剪贴板截图（自动上传）或文字/链接（同步到共享剪贴板） |
| `Space` | 快速预览已选中的文件 |
| `⌘/Ctrl + 点击` | 多选文件以便批量打包 ZIP 或删除 |
| `Esc` | 关闭弹窗或清空多选 |

---

## 🧪 运行测试

```bash
npm test
```

## 📄 License

MIT
