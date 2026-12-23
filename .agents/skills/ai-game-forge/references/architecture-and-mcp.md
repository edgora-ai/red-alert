# 架构、引擎选型与 MCP 编辑器联动指南

本指南总结 B 站硬核独立开发者与多轮 3D RTS 迭代中验证有效的工程架构方法，确保项目在 AI 持续参与几十轮迭代后依然稳定可控。

---

## 1. 引擎与 AI 适配选型矩阵

| 维度 | Godot 4 (GDScript/C#) | Three.js / WebGL (JS/TS) | Unity (C# / URP) | UE5 (C++ / Blueprint) |
| :--- | :--- | :--- | :--- | :--- |
| **LLM 一次写对率** | ⭐⭐⭐⭐⭐ 最高（类 Python + 纯文本 `.tscn`） | ⭐⭐⭐⭐⭐ 极高（纯代码、零黑盒） | ⭐⭐⭐⭐ 高（注意版本 API 漂移） | ⭐⭐⭐ 中（蓝图非文本、编译重） |
| **MCP 自动化成熟度** | `Godot-MCP`（节点/输入/截图/Undo） | 原生脚本 + Headless Chromium / Playwright MCP | `CoplayDev/unity-mcp`（组件/Profiler/URP） | UE5 MCP（资产/关卡/VFX） |
| **发布与变现路径** | Steam / PC / Web / Android | 网页直玩 / 微信小游戏 / Electron-Tauri 上 Steam | Steam / 全平台 / 小游戏生态最强 | PC/主机中重度 3D |
| **核心短板与对策** | 复杂 3D 商城资产少 → 用混元3D/Meshy + Blender 补齐 | 无内置物理/编辑器 → 仿真与渲染分离 + 外部 GLB 资产 | 场景 YAML 冗长易冲突 → 严格走 ScriptableObject + MCP | 体积与硬件门槛高 → 仅用于写实 3D 重度项目 |

---

## 2. 防“屎山化”的三大工程契约

### 契约 A：仿真层（Sim）与表现层（Render/UI）硬隔离
- **仿真层 (`src/sim/`) 禁令**：
  - 严禁 `Math.random()` → 必须使用可播种 PRNG（如 Mulberry32 / SFC32）。
  - 严禁 `Date.now()` / `performance.now()` 参与战斗或寻路逻辑 → 一律基于固定步长 `tickCount`（如 30Hz）。
  - 严禁访问 `document` / `window` / `localStorage` → 保证仿真可在纯 Node.js 中高速无头运行（每秒跑完一场 10 分钟对局）。
- **收益**：一次写好即可同时解锁 **确定性录像回放、局域网/WebRTC 锁步联机、百场蒙特卡洛 AI 数值平衡测试**。

### 契约 B：规则文件与小步 PR 纪律
- 仓库根目录维护项目规则（`AGENTS.md` / `GEMINI.md` / `.cursorrules`），写死：引擎版本、禁止触碰的不变量、测试命令与包体上限。
- **拒绝“大重构” Prompt**：每次任务限定 1–3 个高内聚目标，按功能拆分独立 commit；每次改动必跑语法检查 + 单元测试 + E2E，坏了立刻回退。
- **纯函数 UI 数据层**：将复杂 HUD（如产线队列、火控计数、播报栏、悬浮卡片）的组装逻辑抽成无 DOM 依赖的纯函数（如 `collectProductionQueues(world, en)`），直接在 Node 单测里校验逻辑与双语零中文残留。

### 契约 C：数据驱动而非硬编码
- 单位属性、武器克制矩阵、建造耗时、波次成长公式统一收口到单一配置表（`config.js` / `ScriptableObject` / Godot `.tres`），手册 UI、悬浮提示与战斗仿真共用同一数据源，杜绝“界面写 +20%，代码算 +15%”的文档漂移。

---

## 3. MCP（Model Context Protocol）闭环工作流

通过 MCP 打破“AI 只能盲写文本”的限制，让 AI 真正拥有编辑器的手和眼：

1. **Blender MCP（`ahujasid/blender-model-context-protocol`）**
   - 场景：硬表面建筑/载具白模生成、自动减面（Decimate）、批量检查 UV 与原点接地、一键导出 Draco `.glb`。
   - 铁律：AI 调完 Python 建模脚本后必须抓视口多角度渲染图检查轮廓与穿插，禁止盲导出。
2. **Godot MCP（`yanhuifair/Godot-MCP` / `IvanMurzak/Godot-MCP`）**
   - 场景：创建节点树、绑定信号、检查脚本错误、启动运行态注入输入并截取视口画面。
   - 铁律：所有编辑器修改走 `EditorUndoRedoManager`，便于人类一键 `Ctrl+Z`。
3. **Unity MCP（`CoplayDev/unity-mcp`）**
   - 场景：场景层级检查、组件挂载、Shader/URP 材质 slot 绑定、控制台报错闭环修复。
4. **Web / Three.js 视觉闭环（Headless Chromium / Playwright MCP）**
   - 场景：为每个视觉特性编写确定性场景脚本（固定随机种子 + 预设镜头角度 + 暂停帧），渲染真实 WebGL 画面输出 JPG/PNG，同时捕获 `console.error` 与 `404` 网络请求。
   - **关键提醒**：截图必须交由视觉模型/人类逐像素审图，不能只看“脚本退出码为 0”。
