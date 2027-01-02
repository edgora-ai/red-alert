# 系统地图：future-war-red-alert

> **由 `kernel.yaml` 生成（内核元模型 v2 · 系统地图），不要手改。** 改地图就改 `kernel.yaml`，再运行 `python3 .kernel-map/bin/kernel_model.py render --write`。
> **零依赖离线 3D 红警风格 RTS 引擎与 24/7 AI Agent 对战直播演播室平台：支持单机/局域网/P2P 锁步对战，以及外部 MCP/REST Agent 参赛、内置双人 AI 主播实时解说与观众弹幕互动。**
> **刻意不做：** 不引入重型前端构建打包器或云端强依赖后端数据库（保持离线纯静态 dist/ <= 8MB 与本地原子 JSON 持久层）；不允许 L1/L2 可复用引擎层（src/engine）耦合任何红警实体字面量或直播业务逻辑；不允许直播演播室后端代码（server/）混入浏览器 3D 渲染、UI 或 DOM 依赖
> **怎么读：** 先读这一页，再读你要改的那个系统目录里的 KERNEL.md；系统之间只经下面的契约来往，不直接引用对方的代码（exports 除外）。

## 1. 系统

| 系统 | 管什么 | 目录 | 负责 | exports | 元素 | 错误 | 缺口 | 提示 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `rts_core` | L0-L4 可复用 3D RTS 引擎、红警确定性仿真内核、数据目录与浏览器客户端 | `src/` | Core Engine | `src/config.js`、`src/sim/match.js`、`src/sim/lockstep.js`、`src/sim/mutators.js`、`src/sim/doctrines.js`、`src/sim/battleObjectives.js`、`src/sim/roster.js`、`src/sim/viewerMemory.js`、`src/sim/audienceEvents.js`、`src/sim/agentProtocol.js`、`src/audio/sfxCatalog.js`、`src/audio/voiceCatalog.js` | 40 | 0 | 0 | 0 |
| `live_arena` | 权威 Agent 对战服、MCP/REST/WS 协议、24/7 导播轮播、内置双人 AI 主播、三层安全护栏与弹幕桥接 | `server/` | Live Broadcast | `server/agentServer.mjs`、`server/lanServer.mjs`、`server/mcpServer.mjs`、`server/arena/arenaDemoBot.mjs` | 59 | 0 | 0 | 0 |

## 2. 系统之间

实线：同步调用（调用方 → 提供方，标契约）；虚线：事件（发出方 → 订阅方）。

```mermaid
flowchart LR
  n0["rts_core"]
  n1["live_arena"]
  n1 -->|"sim_kernel_api"| n0
```

## 3. 跨系统的契约

| 提供方 | 契约 | 形式 | 兼容 | 使用方 |
| --- | --- | --- | --- | --- |
| `rts_core` | `sim_kernel_api` | lib | additive | live_arena（调用） |

## 4. 地图的发现

_（无）_

## 5. 决定

### 待决问题

| 编号 | 问题 | 选项与后果 | 影响 |
| --- | --- | --- | --- |
| Q2 | 是否在 CI / git pre-commit 强制启用 kernel-map 对齐检查钩子？ | A 先与现有 ARCH-1..13 并行试跑（scope: changed），经人确认内核状态后切为 confirmed 全量拦截 · B 立即全量拦截所有改动 | — |

### 已做的决定

| 编号 | 问题 | 选择 | 理由 | 影响 | 日期 |
| --- | --- | --- | --- | --- | --- |
| Q1 | 浏览器与服务端共享的观众记忆模型（src/sim/viewerMemory.js）未来是否应独立下沉到共享包？ | A：保持现状：作为 rts_core 的显式 export 供前端 HUD 与 live_arena 复用（零打包重复） | 浏览器构建只打包 src/，当前作为显式导出既保住 dist/ 零构建工具链，又以 ARCH-13 与系统地图锁死边界 | — | 2026-12-31 |

## 6. 变更记录

| 日期 | 改了什么 | 为什么 | 受影响 |
| --- | --- | --- | --- |
| 2026-12-31 | 建立双系统内核地图（rts_core + live_arena）并完成 server/ 后端分层与 ARCH-13 护栏落地 | 将 9.2 万行单仓清晰划界为可复用 RTS 引擎系统与直播演播室系统，防止后端上帝文件与隐式状态漂移 |  |
| 2026-12-31 | 安全加固（默认 127.0.0.1 绑定、双层写鉴权、Origin-CSRF/CORS 收紧、活跃房间上限、WS 防劫持、出站 SSRF 防护与观众记忆上限）+ 自动发现测试入口 scripts/run-tests.mjs 接入全部内核验收用例；登记 K4 拆分观察名单（src/render/equipmentModels.js、server/arena/arenaManager.mjs） | 闭环多角色深审安全与测试工程发现，防止远端未授权写/跨站攻击/房间耗尽与测试漏跑，同时提前追踪接近行数红线的热文件 |  |
| 2027-01-02 | Phase 1 平台层与多游戏卡带拆分（新增 packages/platform-core、packages/platform-ui、games/red-alert、games/dune-rts、games/registry.js 与 server/arena/arenaGameHost.mjs，落地 ARCH-14 跨游戏禁引与平台单向依赖护栏） | 控制引擎/移动 UI/AI 竞技场平台跨游戏复用边界，严格隔离不同游戏卡带，为 Phase 2/3 分渠道打包与多系统内核升级奠定基础 |  |
| 2027-01-02 | Phase 2 星渊裂隙独立卡带化（ModePlugin 解耦核心仿真 + games/star-rift）、渠道应用壳拆分（apps/web-game、apps/arena-studio、apps/android-apk Gradle 多风味）、大厅入口瘦身与按卡带独立静态构建（dune-rts < 1.5MB 零红警包）及 ARCH-15 护栏 | 消除核心仿真层散落的 .rift 侵入分支，实现多游戏独立渠道构建、独立 Android applicationId 并行安装与三卡带统一 Arena 托管 |  |
