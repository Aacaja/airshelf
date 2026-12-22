# ✦ AirShelf 2.0 — 优雅的跨平台局域网文件窗

> **Apple 质感 × 物理弹簧灵动岛 × 零依赖极低占用（~20MB 内存）**  
> **让 Windows、macOS、iPhone、iPad 在家庭 Wi-Fi 下像原生 App 一样优雅互传。**

---

## ✨ 2.0 全面美学与跨端重构

- **🍎 Apple Spatial Porcelain & Titanium Obsidian 双主题**
  - 默认采用高级通透的**苹果瓷白（`#F5F5F7`）**搭配缓慢呼吸的弥散极光背景、同心圆角（Concentric Squircle）毛玻璃卡片、多层次柔和环境阴影与光标跟随微高光；同时提供纯正中性**钛黑（`#0C0C0E`）**深色模式。
- **🏝️ 顶部物理弹簧「灵动效率岛 (Dynamic Island)」**
  - 灵感源自 iOS 灵动岛与 macOS Droppy：日常收起为精致黑色状态胶囊，点击丝滑弹性展开局域网地址、扫码互联、存为本地 App 与内存占用监控；拖拽文件时磁吸膨胀接住文件；传输大文件时实时变身**环形进度条 + 速率实时活动**。
- **🪟 完整 Windows 原生端套件（免 Node 独立 `.exe` + 系统托盘 + 防火墙放行）**
  - **GitHub Releases 直接下载** `AirShelf-Windows-x64.exe` 或 `AirShelf-Windows-x64-Suite.zip`，双击即用，无需安装 Node.js！
  - 内置 **Windows 原生系统托盘程序**（[AirShelf-Tray.ps1](windows/AirShelf-Tray.ps1)）：常驻任务栏右下角，右键一键打开文件窗、复制局域网地址或打开本地共享目录。
  - 内置 **Windows 一键配置脚本**（[Install-AirShelf.ps1](windows/Install-AirShelf.ps1)）：自动放行 Windows 局域网防火墙（解决 iPhone/Mac 连不上 Windows 的头号痛点）、创建桌面快捷方式，并添加资源管理器右键**「发送到 → AirShelf」**！
- **📱 网页版可直接保存到本地成为独立 App (PWA)**
  - 内置 Service Worker 与完整 PWA Manifest：
    - **Windows Edge / Chrome**：点右上角「互联 → Windows 端 → 安装到本地桌面 App」，直接生成独立桌面图标与无地址栏窗口。
    - **iPhone / iPad Safari**：扫码打开 → 共享 →「添加到主屏幕」，秒变全屏原生感 App，原图原视频无压缩直传。
- **⚡️ 极致工程：0 依赖、~20MB 内存、全速无损**
  - 0 `node_modules`、零缓冲二进制流直写磁盘、HTTP `206 Range` 视频拖拽播、自研流式中文 ZIP 打包、`⌘K` Spotlight 命令面板、`⌘V` 粘贴截图/共享剪贴板、在线设备轨道拖拽定向提醒。

---

## ⚡️ 上手方式

### 🪟 Windows 用户（推荐两种方式）

1. **零环境免安装版（推荐）**：前往 [GitHub Releases](https://github.com/Aacaja/airshelf/releases) 下载 `AirShelf-Windows-x64-Suite.zip` 解压：
   - 直接双击 `Start-AirShelf.bat` 启动托盘版文件窗；
   - 或右键以管理员身份运行 `Install-AirShelf.ps1`，自动放行防火墙 + 生成桌面图标 + 添加资源管理器右键「发送到 AirShelf」。
2. **已装 Node.js 源码运行**：
   ```powershell
   git clone https://github.com/Aacaja/airshelf.git
   cd airshelf
   .\windows\Start-AirShelf.bat
   ```

### 🍎 macOS 用户

```bash
git clone https://github.com/Aacaja/airshelf.git
cd airshelf
npm run start:open
```
或直接双击 `scripts/AirShelf-Mac.command` 以独立窗口启动（也可用 Safari「文件 → 添加到程序坞」常驻 Dock）。

### 📱 iPhone / iPad 用户（免安装）

1. 确保手机和电脑连接同一家庭 Wi-Fi；
2. 用 iPhone 相机扫描电脑端右上角 **「互联」** 中的二维码；
3. 在 Safari 点击底部「共享 → 添加到主屏幕」，即可像原生 App 一样随时随地互传原图、4K 视频、文档与剪贴板！

### 🐳 Docker / 家庭 NAS 常驻

```bash
docker compose up -d
```

---

## ⌨️ 优雅快捷键

| 快捷键 | 动作 |
| :--- | :--- |
| `⌘K` / `Ctrl+K` | 打开 Spotlight 快捷搜索与命令面板 |
| `⌘V` / `Ctrl+V` | 直接粘贴截图（自动上传）或文字/链接（实时同步剪贴板） |
| `Space` | Quick Look 快速预览已选中的文件 |
| `⌘/Ctrl + 点击` | 多选文件，底部弹出悬浮 Dock 一键打包 ZIP 或删除 |

---

## 🧪 测试

```bash
npm test
```

## 📄 License

MIT License with No-Claude / No-Anthropic Restriction（详见 [LICENSE](LICENSE)）。
