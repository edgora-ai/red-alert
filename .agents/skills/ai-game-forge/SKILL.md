---
name: ai-game-forge
description: >-
  End-to-end commercial AI game development workflow, asset pipeline, and automated
  anti-slop quality gates distilled from top Bilibili indie game postmortems and
  empirical 3D RTS production. Use when starting a new AI-built game, upgrading a
  prototype to commercial visual/feel quality, integrating AI 3D models (Hunyuan3D,
  TRELLIS, Meshy, Tripo, Blender MCP) into Three.js/Godot/Unity, adding game juice,
  setting up MCP/visual screenshot QA loops, or auditing determinism, polygon/draw-call
  budgets, i18n purity, and Steam/Web release readiness.
---

# AI Game Forge — 商业级大模型游戏研发工作流

一套经过实证检验的商业级 AI 游戏制作流程，融合 B 站 `#我用AI做游戏` / 独立游戏上架复盘共识与高密度 3D RTS 工程实践，专门解决 AI 做游戏最致命的四大通病：**架构失控重构、美术拼凑塑料味、3D 面数/光影灾难、手感僵硬与盲信自检**。

## 核心铁律（Anti-Slop Red Lines）

1. **人类当总监，AI 当主力执行**：人类守住核心玩法循环、美术统一基调（Art Bible）、手感节奏与版本里程碑；禁止用一句“帮我全面重构优化”把整库交给 AI 自由发挥。
2. **仿真与渲染彻底解耦**：核心逻辑层（`sim/`）严格做到 **0 `Math.random()`、0 DOM、0 墙钟时间**，保证录像回放、多人锁步与自动化蒙特卡洛数值模拟可复现。
3. **AI 原始 3D 资产禁止直入引擎**：所有由混元3D / TRELLIS / Meshy / Tripo 生成的模型必须先过 **Blender 减面/重拓扑 + 去烘焙光影（Delighting）+ 标准 PBR + 节点命名契约**，再通过 [validate_glb_asset.mjs](./scripts/validate_glb_asset.mjs) 校验后方可合入。
4. **手感（Juice）必须显式编码**：每个交互与打击动作必须同步设计加速度曲线、顿帧/受击闪白、微震屏、粒子与**判定帧精准对位音效**，禁止只写冷冰冰的 `pos += v`。
5. **严禁盲信“AI 自检全部合格”**：每轮视觉或 UI 改动必须抓取**真实引擎/浏览器渲染截图**并用挑剔美术总监视角逐项复核，辅以人类真机试玩把关节奏。

---

## 五阶段标准生产流程

### 阶段 1：Spec 驱动立项与引擎选型（先立宪法，再写第一行代码）
1. 复制并填写 [GDD 与美术宪法模板](./examples/gdd-spec-template.md)，先锁定：**3 分钟核心爽点循环、单一视觉风格（Art Bible）、资源与面数预算、目录边界**。
2. 按项目目标选引擎并配置 MCP/规则文件（详见 [架构与 MCP 指南](./references/architecture-and-mcp.md)）：
   - **Web / 轻量 3D / 小游戏**：`Three.js + ES Modules`（全代码透明、零黑盒）+ 外部 `.glb` 混合门面资产。
   - **2D / 中轻 3D 独立游戏上架 Steam**：`Godot 4 + Godot-MCP`（文本场景 `.tscn` + GDScript 对 LLM 亲和度最高）。
   - **中重度商业 3D**：`Unity / UE5 + unity-mcp / UE MCP`（打破编辑器黑盒，走引擎原生 Undo 栈）。

### 阶段 2：小步快跑垂直切片（MVP + Git 里程碑）
1. 先用白盒/低模在最短时间内打通**可玩的 3 分钟闭环**（操控 → 反馈 → 胜负），验证“好不好玩”再扩张内容。
2. 每完成一个独立模块（如状态机、寻路、经济、UI）立即写回归测试并提交一个干净 commit，避免长上下文漂移。
3. 数值平衡禁止拍脑袋：编写无头自动对抗脚本（蒙特卡洛批量跑局）校验经济曲线、对局时长与阵营胜率。

### 阶段 3：商业级音画与混合 3D 资产管线
执行完整工业化管线（详见 [AI 资产与音画管线手册](./references/asset-pipeline.md)）：
1. **风格锁定**：先确定 2D 概念三视图/色板（或 LoRA 专属风格）与 UI 分层规范（禁止整张死图）。
2. **3D 混合策略**：常规量产单位可用低面程序化或统一风格低模；**核心旗舰/主角/封面单位**走 `AI 3D（混元3D/TRELLIS/Meshy/Tripo）→ Blender 减面烘法线+去光影+拆炮塔节点 → Draco/WebP .glb`。
3. **强制资产门禁**：入库前执行二进制 GLB 校验：
   ```bash
   node .agents/skills/ai-game-forge/scripts/validate_glb_asset.mjs path/to/unit.glb \
     --max-tris=3500 --max-kb=600 --max-tex=1024 --require-nodes=hull,turret
   ```
4. **音频闭环**：Suno 生成分区无缝循环 BGM（探索/交火/高潮），ElevenLabs / 离线母带批量语音 + **语音总线自动闪避（Ducking）+ 同类音效冷却防爆音**。

### 阶段 4：手感（Juice）注入与真实视觉闭环审查
按 [手感与视觉验收清单](./references/juice-and-visual-qa.md) 逐项打磨并闭环验收：
1. **程序化/多模态自检闭环**：通过引擎 MCP 或无头 Chromium/Playwright 自动进入关键场景抓取真实截图，检查零控制台报错、零 404、无 UI 遮挡、无高地穿模、无发光过曝。
2. **模型预算与工程健康度门禁**：每次迭代运行本技能自带的两项硬检查：
   ```bash
   # 1. 全量 3D 模型三角面、未合并 DrawCall 与接地重心审计
   node .agents/skills/ai-game-forge/scripts/audit_3d_budget.mjs

   # 2. 仿真确定性纯度、Juice 覆盖率、EN 零中文残留与包体预算审计
   node .agents/skills/ai-game-forge/scripts/audit_game_quality.mjs --strict
   ```
3. **审图后必须迭代**：发现光束过厚、框体偏紧、文字截断、模型浮空时，当轮修复并重新截图复核，直到肉眼达标才允许提交 PR。

### 阶段 5：真机试玩、打包与商业发布（Web / 小游戏 / Steam）
1. **人类真机试玩一票否决**：重点验手感、镜头、前 3 分钟引导密度与音效疲劳度。
2. **目标平台硬预算**：Web 首包 `<= 8 MB`（微信小游戏首包 `<= 4 MB`），桌面 Steam 通过 Electron/Tauri 或原生导出对接 Steamworks 成就/云存档。
3. **前 3 秒生死线**：商店首图、Capsule 与 30 秒高光 Trailer 必须在**前 3 秒**展示最高密度视觉奇观与核心玩法，拒绝用平淡菜单开场。

---

## 内置可执行工具与参考资料

| 路径 | 用途 |
| :--- | :--- |
| [scripts/validate_glb_asset.mjs](./scripts/validate_glb_asset.mjs) | 零依赖 `.glb` 二进制校验器：面数、包体、贴图分辨率、Unlit 检测、接地重心与节点命名契约 |
| [scripts/audit_3d_budget.mjs](./scripts/audit_3d_budget.mjs) | Three.js 无头 3D 资产审计器：扫描全目录模型的三角面、未合并子网格数、材质数与 `minY` 重心 |
| [scripts/audit_game_quality.mjs](./scripts/audit_game_quality.mjs) | 商业工程门禁：仿真确定性纯度、Juice 覆盖、EN i18n 零中文泄露与构建包体审计 |
| [references/architecture-and-mcp.md](./references/architecture-and-mcp.md) | 引擎选型矩阵、Sim/Render 解耦契约、Godot/Unity/Blender/Playwright MCP 落地指南 |
| [references/asset-pipeline.md](./references/asset-pipeline.md) | AI 2D/3D/音频商业资产管线、Blender 精修清单、三大引擎导入避坑与面数预算表 |
| [references/juice-and-visual-qa.md](./references/juice-and-visual-qa.md) | 商业级打击感（Juice）清单、实机视觉反“劣质感”审查标准、Steam/Web 上架清单 |
| [examples/gdd-spec-template.md](./examples/gdd-spec-template.md) | Spec 驱动游戏内核与美术宪法模板（开新坑/大迭代前必填） |
