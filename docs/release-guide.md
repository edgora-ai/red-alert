# Web 发布与后续 Steam 桌面端封装指南

本项目核心仿真层（`src/sim/`）与渲染层零桌面端耦合，所有存储、全屏与画质策略均通过 L0 平台层 [src/platform/](../src/platform/) 与应用设置桥接 [src/app/platformSettings.js](../src/app/platformSettings.js) 隔离。同一份静态产物 `dist/` 可直接发布 Web，并在后续阶段无缝封装为 Steam 桌面端。

## 1. Web 生产构建与本地验收

```bash
npm run build         # 生成纯静态 dist/（自动校验体积 ≤ 8 MB、零外链、资源完整性与 SW 缓存版本哈希）
npm run preview:dist  # 启动 http://127.0.0.1:4173/ 本地验收生产包
```

### 产物规范
- 仅包含运行必需文件：`index.html`、`manifest.webmanifest`、`sw.js`、`build-info.json`、`css/`、`src/`、`vendor/`、`assets/`（自动剔除 `test/`、`docs/`、`server.py` 等开发文件）。
- 总体积约 **2.9 MB**（远低于 8 MB 首屏预算），离线字体与 Poly Haven CC0 PBR 贴图全部本地打包，零外部 CDN 依赖。
- 内置 PWA 离线缓存（`sw.js`）：`assets/` 与 `vendor/` 走缓存优先，HTML/JS/CSS 走网络优先并在离线时回退缓存；每次 `npm run build` 自动写入内容哈希刷新旧缓存。

### 静态平台部署
- **Cloudflare Pages / Netlify / GitHub Pages**：构建命令 `npm run build`，输出目录 `dist`。
- **itch.io（HTML5）**：将 `dist/` 内所有文件直接打包为 `.zip`（`index.html` 在根目录）上传，勾选 `SharedArrayBuffer` 无需开启，启用全屏按钮即可。
- **自建 Nginx / CDN 推荐缓存头**：
  - `/assets/*`、`/vendor/*`：`Cache-Control: public, max-age=31536000, immutable`
  - `/index.html`、`/sw.js`、`/src/*`、`/css/*`：`Cache-Control: no-cache`

## 2. 画质预设与兼容参数

游戏内右上角 **⚙ 设置面板**支持运行时无刷新切换三档画质并自动持久化：

| 档位 | 目标设备 | 渲染配置 |
|---|---|---|
| `high`（高画质） | 桌面独显 / Apple Silicon | HDR 泛光 · 2048 柔影 · 4×MSAA · DPR ≤ 2 · 全量粒子 |
| `medium`（中画质） | 核显笔记本 / 平板手机 | HDR 泛光 · 1024 阴影 · 2×MSAA · DPR ≤ 1.5 · 72% 粒子 |
| `low`（流畅） | 弱机 / 软渲染环境 | 关闭后处理与实时阴影 · 1×DPR · 42% 粒子 |

URL 覆盖参数：`?quality=high|medium|low` 或 `?lowfx`（等同 `low`）。

## 3. 后续 Steam 封装路径（Tauri v2 推荐）

当需要上架 Steam（Windows / macOS / Linux）时，无需重写任何游戏逻辑，仅在独立 `desktop/` 目录初始化 Tauri v2 壳：

1. 将 Tauri 配置中的 `build.frontendDist` 指向 `../dist`，`build.beforeBuildCommand` 设为 `npm run build`。
2. 默认窗口配置为 `fullscreen: false`、`width: 1440`、`height: 900`、`resizable: true`，游戏内全屏按钮（[src/platform/runtime.js](../src/platform/runtime.js) / [src/app/platformSettings.js](../src/app/platformSettings.js)）已预留桌面桥接检测（`detectPlatform()` 自动识别 Tauri / Electron）。
3. Steamworks SDK（成就、云存档、Deck 键位）通过 Rust 侧 Tauri Command 暴露到 `window.__TAURI__`，由 `src/platform/` 统一对接即可，不污染 Web 逻辑。
