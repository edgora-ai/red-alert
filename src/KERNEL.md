# 系统内核：rts_core

> **由 `kernel.yaml` 生成（内核元模型 v2），不要手改。** 改内核就改 `kernel.yaml`，再运行 `python3 .kernel-map/bin/kernel_model.py render --write`。
> **状态：** 草案 · 2026-12-31 · 元素 40 · 待决问题 0 · 未经人确认 0
> **给 AI：** 紧凑版：每一行都是硬约束，用编号引用；肉体可自由实现，其余只能提议修改；代码要和锚点配对。

## 0. 维度

| 维度 | 状态 | | 维度 | 状态 |
| --- | --- | --- | --- | --- |
| K1 术语 | 已定 | | K8 失败语义 | 已定 |
| K2 实体与数据 | 已定 | | K9 对外契约 | 已定 |
| K3 边界 | 已定 | | K10 外部依赖 | 不适用：纯离线浏览器引擎，无外部云端强依赖 |
| K4 状态与迁移 | 不适用：战局核心为连续 30Hz 确定性帧仿真，房间与播控状态机建模于 live_arena 内核 | | K11 数据生命周期 | 已定 |
| K5 不变量 | 已定 | | K12 质量约束 | 已定 |
| K6 权限与归属 | 已定 | | K13 验收例子 | 已定 |
| K7 一致性与并发 | 已定 | |  |  |

## 1. 系统做什么

提供 5 层可复用 3D RTS 引擎（L0 平台/联机、L1/L2 确定性仿真与 3D 工具箱）与《未来战争》红警风格确定性战局仿真、Agent 迷雾协议及浏览器客户端。

**刻意不做（边界）：** 不包含服务端 HTTP/MCP/WebSocket 房间调度、弹幕平台连接器或 AI 主播语音推流（归属 live_arena）；不允许非 3D 模块（platform/net/sim/data/ui/input/audio/i18n/app）直接或传递引用 vendor/three；仿真层（sim/）与无头引擎（engine/）绝不调用非确定性随机数或时钟

### 核心场景（用户旅程）

- **S1 本地或联机开战并执行确定性推进**（commander）：`createMatch` → `observeFog` → `executeAgentActions` → `stepWorld` ⇒ 所有客户端与权威服对同一指令序列产生 bit-exact 相同的 FNV-1a 世界校验和
- **S2 直播观众空投注入确定性战局**（arena_bridge）：`applyAudienceDrop` → `stepWorld` ⇒ 空投单位按阵营适配落点，所有观战端与权威服同步生成一致实体与哈希

## 2. 名词：系统是什么

### K1 术语

_（无）_

### K2 值类型

| 值类型 | 语义 | 说明 | 锚点 |
| --- | --- | --- | --- |
| `TickRate` | int；**常量 = 30**；单位 Hz；范围 10..60 | 确定性仿真固定步进频率（30 tick/秒） | `data/gameConstants.js::TICK_RATE` |
| `WorldHash` | int | 对所有存活实体坐标、血量、资金与 tick 计算的确定性 FNV-1a 32 位哈希 | `engine/lockstepCore.js::computeWorldHash` |
| `SideId` | string | 对局中的参战席位编号（player / enemy / seat3 / seat4 等） | `sim/roster.js::PAINTS` |

### K2 对象

| 对象 | 属性（键加粗） | 模块 | 持久化 | 锚点 |
| --- | --- | --- | --- | --- |
| `MatchWorld` | **seed: int** [immutable] · tickCount: int · mapType: string · winner: string? · hash: WorldHash（派生：computeWorldHash(this)） | sim | 是 | `sim/worldCore.js::World` |
| `ViewerProfile` | **viewerId: string** [immutable] · name: string · followed: bool · loyaltyLevel: int · predictionStreak: int | sim | 是 | `sim/viewerMemory.js::createViewerMemoryStore` |

### K3 边界

| 模块 | 层 | 负责 | 路径 | 可以依赖（白名单） |
| --- | --- | --- | --- | --- |
| `platform` | 内核 | L0 平台适配层（统一存储网关、画质分级、全屏与剪贴板） | `platform/` | （不依赖任何模块） |
| `net` | 共享件 | L0/L1 纯联机传输层（LAN WS、WebRTC P2P、Arena 客户端） | `net/` | （不依赖任何模块） |
| `engine` | 内核 | L1/L2 可复用 RTS 引擎底座与 render3d 3D 渲染工具箱 | `engine/` | （不依赖任何模块） |
| `data` | 内核 | L3 声明式游戏数据目录（单位/建筑/模式/能力特征/告警规则/音频规则/平台配置绑定） | `data/`, `config.js` | platform, engine |
| `i18n` | 共享件 | L4 中英双语词典与运行时本地化 | `i18n/` | engine, data |
| `sim` | 内核 | L4 确定性红警战局仿真内核、战术查询引擎与 Agent 迷雾协议 | `sim/` | platform, engine, data |
| `meta` | 树枝 | L4 生涯进度、军功天赋树与每日挑战持久化元系统（零 DOM / 零 Three.js） | `meta/` | platform, sim |
| `render` | 树枝 | L4 3D WebGL 战场渲染层（Three.js 场景/模型/特效/地形/合批） | `render/` | platform, engine, data, sim, i18n |
| `audio` | 树枝 | L4 WebAudio 混音器、合成器与离线音效/语音目录 | `audio/` | platform, engine, data |
| `input` | 树枝 | L4 键鼠触控输入、编队快捷键与热键路由 | `input/` | platform, engine, data, sim, i18n |
| `ui` | 树枝 | L4 纯 DOM 与 2D Canvas 界面层（HUD/小地图/大厅/弹幕与主播台） | `ui/` | platform, net, engine, data, sim, meta, input, i18n |
| `app` | 树枝 | L4 应用壳层控制器（Arena 同步/回放/存读档/生涯/组合根 main.js） | `app/`, `main.js` | platform, net, engine, data, sim, meta, render, audio, input, ui, i18n |

## 3. 动词：系统怎么变

### K4 状态与迁移

不适用：战局核心为连续 30Hz 确定性帧仿真，房间与播控状态机建模于 live_arena 内核

### 动作

| 动作 | 做什么 | 作用于 | 效果 | 前置 | 调用 | 模块 | 锚点 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `createMatch(seed: int, map: string)` | 以固定随机种子、地图、模式与席位配置初始化全新 MatchWorld | MatchWorld | 创建 MatchWorld | — | — | sim | `sim/match.js::createMatch` |
| `observeFog(side: SideId)` | 按指定席位严格过滤战争迷雾与隐形单位，生成供外部 Agent 决策的结构化态势观测 | MatchWorld | [只读] | I2 | — | sim | `sim/agentProtocol.js::observeWorldForSide` |
| `executeAgentActions(side: SideId)` | 校验并规范化外部 Agent/LLM 提交的战术意图数组，编译为标准确定性命令队列 | MatchWorld | 改 MatchWorld.tickCount | — | — | sim | `sim/agentProtocol.js::executeAgentActions` |
| `applyAudienceDrop(side: SideId)` | 在满足冷却、数量上限与防前期 T3 降级保护前提下，向战场注入观众冠名单位 | MatchWorld, ViewerProfile | 改 MatchWorld.tickCount | I4 | — | sim | `sim/audienceEvents.js::cmdAudienceDrop` |
| `stepWorld()` | 按固定 30Hz 步长推进所有仿真管线阶段并更新胜负状态 | MatchWorld | 改 MatchWorld.tickCount, MatchWorld.winner | — | — | sim | `sim/match.js::createMatch` |

### K5 规则

| 编号 | 类型 | 规则 | 约束 | 为什么 | 由什么强制 |
| --- | --- | --- | --- | --- | --- |
| I1 | 不变量 | 仿真层（sim/）与无头引擎（engine/）绝对确定性：零 Math.random / performance.now，同种子同指令产生一致 WorldHash | MatchWorld；常量 TickRate | 保证多端锁步联机、回放复现与服务端权威观战 0 漂移 | `engine/lockstepCore.js` |
| I2 | 前置 | 战争迷雾纯度：observeWorldForSide 绝不泄露未侦察敌方单位、建筑或未显形潜行单位 | MatchWorld | 保证外部 LLM/MCP Agent 与人类玩家处于完全公平的战争迷雾约束下 | `sim/agentProtocol.js::observeWorldForSide` |
| I3 | 不变量 | 引擎与 UI 隔离：engine/ 零红警字面量且无向上依赖，data/ 零 i18n/ 反向依赖，ui/ 传递零 vendor/three 依赖 | MatchWorld | 守住跨游戏引擎复用与低耦合可重生成边界 | `engine/contracts.js` |
| I4 | 前置 | 观众互动防破坏：前 90 秒或低额免费空投请求 T3 旗舰自动降级为 T2，单场观众单位总数受上限约束 | MatchWorld | 保持直播娱乐性与竞技公平之间的平衡 | `sim/audienceEvents.js::cmdAudienceDrop` |

不变量由谁守住：改了它约束的数据的动作，都可能让它不成立。

| 不变量 | 可能破坏它的动作 | 怎么守住 |
| --- | --- | --- |
| I1 | createMatch（创建 MatchWorld；例子 E1）；executeAgentActions（写 MatchWorld.tickCount；例子 E3）；applyAudienceDrop（写 MatchWorld.tickCount；例子 E5）；stepWorld（写 MatchWorld.tickCount、写 MatchWorld.winner；例子 E4） | 例子验证 |
| I3 | createMatch（创建 MatchWorld；例子 E1）；executeAgentActions（写 MatchWorld.tickCount；例子 E3）；applyAudienceDrop（写 MatchWorld.tickCount；例子 E5）；stepWorld（写 MatchWorld.tickCount、写 MatchWorld.winner；例子 E4） | 例子验证 |

### K6 权限与归属

| 角色 | 类型 | 是谁 | 能触发的动作 |
| --- | --- | --- | --- |
| `commander` | human | 真人玩家、内置 AI 或通过 MCP/REST 接入的外部 LLM Agent | createMatch, observeFog, executeAgentActions, stepWorld |
| `arena_bridge` | external | 将直播间观众事件安全转译为确定性仿真命令的外部演播室系统 | createMatch, applyAudienceDrop, stepWorld |

### K7 一致性与并发

| 动作 | 原子 | 幂等键 | 并发控制 |
| --- | --- | --- | --- |
| `createMatch` | 是 | seed | — |
| `executeAgentActions` | 否 | none | — |
| `applyAudienceDrop` | 是 | none | — |
| `stepWorld` | 是 | natural | — |

### K8 失败语义

| 编号 | 动作 | 原因 | 系统行为 | 对象停在 | 用户看到 | 错误类型 |
| --- | --- | --- | --- | --- | --- | --- |
| F1 | observeFog | rejected（违反 I2） | fail | — | 非法席位或隐藏单位不会出现在观测载荷中 | `sim/agentProtocol.js::observeWorldForSide` |
| F2 | applyAudienceDrop | rejected（违反 I4） | fail | — | 触发防破坏保护时降级空投或提示冷却中 | `sim/audienceEvents.js::cmdAudienceDrop` |

## 4. 承诺：对外承诺了什么（不可逆）

### K9 对外契约

| 契约 | 形式 | 暴露 | 唯一来源 | 兼容策略 | 谁在依赖 |
| --- | --- | --- | --- | --- | --- |
| `sim_kernel_api` | lib | createMatch, observeFog, executeAgentActions, applyAudienceDrop, stepWorld | `sim/agentProtocol.js` | 只增不改 | live_arena, Browser Client |
| `viewer_memory_schema` | db | ViewerProfile | `sim/viewerMemory.js` | 只增不改 | — |

### K10 外部依赖

不适用：纯离线浏览器引擎，无外部云端强依赖

### K11 数据生命周期

| 对象 | 保留 | 删除 | 迁移 | 存量体检 |
| --- | --- | --- | --- | --- |
| `MatchWorld` | 按本地存档或录像槽位保留 | hard | 存档快照含版本号 | — |
| `ViewerProfile` | 跨场次持久化于 arena-viewers.json | anonymize | 同平台 UID 自动合并旧昵称档案 | — |

### K12 质量约束

| 编号 | 指标 | 阈值 | 约束谁 | 怎么测 |
| --- | --- | --- | --- | --- |
| N1 | 纯静态离线包体积与确定性门禁 | dist/ <= 8 MB，EN 0 CJK 泄漏，0 仿真确定性违规 | sim_kernel_api | `engine/contracts.js` |

## 5. 证据：怎么知道它是对的

### K13 验收例子（测试在 `tests/acceptance/`，测试名或注释里带编号）

**主场景用例**

- **E1** [S1] 给定固定种子与标准双人遭遇战配置，当 `createMatch`，则生成完整 MatchWorld 且初始 tickCount 为 0。（验证 I1, I3）
- **E2** [S1] 给定敌方处于战争迷雾或光学迷彩潜行状态，当 `observeFog`，则返回的 visibleEnemies 中不包含该隐蔽单位。（验证 I2）
- **E3** [S1] 给定外部 Agent 提交混合别名指令（produce / attackMove / chooseReward），当 `executeAgentActions`，则全部规范化执行且重放产生完全一致的 WorldHash。（验证 I1, I3）
- **E4** [S1] 给定双方锁步同种子推进 60 tick，当 `stepWorld`，则双端 computeWorldHash 完全一致。（验证 I1, I3）
- **E5** [S2] 给定开局 0 秒低额观众空投请求 T3 空天航母，当 `applyAudienceDrop`，则触发防破坏规则自动降级为阵营 T2 特色单位落地。（验证 I1, I3, I4）

## 6. 肉体（可以整块重新生成）

只要满足以上各节，下面这些模块的内部实现由 AI 决定；验收看行为，不审实现：`meta`（meta/）、`render`（render/）、`audio`（audio/）、`input`（input/）、`ui`（ui/）、`app`（app/, main.js）。

共享件，可以重写，但影响面大，改接口要先提议：`net`、`i18n`。

## 7. 与“平均项目”不同的决定

_（无）_

## 8. 决定

### 待决问题

_（无）_
