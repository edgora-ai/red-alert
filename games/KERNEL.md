# 系统内核：game_cartridges

> **由 `kernel.yaml` 生成（内核元模型 v2），不要手改。** 改内核就改 `kernel.yaml`，再运行 `python3 .kernel-map/bin/kernel_model.py render --write`。
> **状态：** 草案 · 2027-01-02 · 元素 33 · 待决问题 0 · 未经人确认 0
> **给 AI：** 紧凑版：每一行都是硬约束，用编号引用；肉体可自由实现，其余只能提议修改；代码要和锚点配对。

## 0. 维度

| 维度 | 状态 | | 维度 | 状态 |
| --- | --- | --- | --- | --- |
| K1 术语 | 已定 | | K8 失败语义 | 已定 |
| K2 实体与数据 | 已定 | | K9 对外契约 | 已定 |
| K3 边界 | 已定 | | K10 外部依赖 | 已定 |
| K4 状态与迁移 | 不适用：卡带层仅封装无状态注册与适配器绑定，房间状态机归属 live_arena | | K11 数据生命周期 | 已定 |
| K5 不变量 | 已定 | | K12 质量约束 | 已定 |
| K6 权限与归属 | 已定 | | K13 验收例子 | 已定 |
| K7 一致性与并发 | 不适用：确定性单步仿真与纯只读注册表无并发事务 | |  |  |

## 1. 系统做什么

严格隔离的多游戏卡带注册层：分别封装《未来战争·红警》《星渊裂隙》《沙丘：香料边境》三款独立卡带与 Arena 适配器，并通过唯一注册中心 GAME_REGISTRY 向演播室与各渠道壳暴露调度契约。

**刻意不做（边界）：** 严禁任意两款游戏卡带（red-alert / star-rift / dune-rts）之间互相直接引用；严禁独立非红警系卡带（如 dune-rts）引用红警业务仿真、数据或渲染目录；不包含 HTTP/WS/MCP 服务器或浏览器主壳页面（分别归属 live_arena 与 channel_apps）

### 核心场景（用户旅程）

- **S1 多游戏卡带统一发现与按 ID 安全调度**（arena_host）：`listGameCartridges` → `getGameCartridge` ⇒ 返回全部 3 款合法卡带清单，未知卡带返回 null 而非越界加载
- **S2 三款隔离卡带各自执行确定性对局与白名单指令**（arena_host）：`runRedAlertCartridge` → `runStarRiftCartridge` → `runDuneCartridge` ⇒ 每款游戏在自身规则与指令域内确定性演进，非法或跨游戏指令被拦截

## 2. 名词：系统是什么

### K1 术语

_（无）_

### K2 对象

| 对象 | 属性（键加粗） | 模块 | 持久化 | 锚点 |
| --- | --- | --- | --- | --- |
| `CartridgeCatalog` | **id: string** · title: string | registry | 否 | `registry.js::GAME_REGISTRY` |
| `RedAlertSession` | **gameId: string** | red_alert | 否 | `red-alert/cartridge.js::RED_ALERT_CARTRIDGE` |
| `StarRiftSession` | **gameId: string** | star_rift | 否 | `star-rift/cartridge.js::STAR_RIFT_CARTRIDGE` |
| `DuneSession` | **gameId: string** | dune_rts | 否 | `dune-rts/cartridge.js::DUNE_RTS_CARTRIDGE` |

### K3 边界

| 模块 | 层 | 负责 | 路径 | 可以依赖（白名单） |
| --- | --- | --- | --- | --- |
| `red_alert` | 树枝 | 经典红警 RTS 卡带与 Arena 适配器 | `red-alert/` | （不依赖任何模块） |
| `star_rift` | 树枝 | 星渊裂隙英雄机甲占点竞技卡带与 Arena 适配器 | `star-rift/` | （不依赖任何模块） |
| `dune_rts` | 树枝 | 零红警依赖的独立沙丘 3D RTS 卡带与 Arena 适配器 | `dune-rts/` | （不依赖任何模块） |
| `registry` | 内核 | 全平台唯一游戏卡带注册与分发中心 | `registry.js` | red_alert, star_rift, dune_rts |

## 3. 动词：系统怎么变

### K4 状态与迁移

不适用：卡带层仅封装无状态注册与适配器绑定，房间状态机归属 live_arena

### 动作

| 动作 | 做什么 | 作用于 | 效果 | 前置 | 调用 | 模块 | 锚点 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `listGameCartridges()` | 枚举所有已注册游戏卡带的公开摘要元数据 | CartridgeCatalog | [只读] | — | platform_contracts_dep | registry | `registry.js::listGameCartridges` |
| `getGameCartridge()` | 按 gameId 查找并返回已校验的游戏卡带契约 | CartridgeCatalog | [只读] | I1 | platform_contracts_dep | registry | `registry.js::getGameCartridge` |
| `runRedAlertCartridge()` | 通过红警 Arena 适配器建房、观测与执行标准红警指令 | RedAlertSession | [编排] | — | rts_sim_dep | red_alert | `red-alert/cartridge.js::RED_ALERT_ARENA_ADAPTER` |
| `runStarRiftCartridge()` | 通过星渊裂隙适配器建房、观测星核状态并执行英雄折跃/力场/裂变指令 | StarRiftSession | [编排] | I2 | — | star_rift | `star-rift/cartridge.js::STAR_RIFT_ARENA_ADAPTER` |
| `runDuneCartridge()` | 通过沙丘适配器在零红警依赖下建房、采矿、训练单位并校验白名单指令 | DuneSession | [编排] | I3 | — | dune_rts | `dune-rts/cartridge.js::DUNE_ARENA_ADAPTER` |

### K5 规则

| 编号 | 类型 | 规则 | 约束 | 为什么 | 由什么强制 |
| --- | --- | --- | --- | --- | --- |
| I1 | 前置 | 注册卡带必合法：GAME_REGISTRY 仅接收通过 validateGameCartridge 校验的唯一 ID 卡带 | CartridgeCatalog | 保证多游戏注册表不存在非法或重复卡带 | `registry.js::GAME_REGISTRY` |
| I2 | 前置 | 星渊指令域隔离：星渊卡带仅允许 STAR_RIFT_ALLOWED_COMMANDS 内指令，拒绝 audienceDrop 等越权命令 | StarRiftSession | 防止星渊竞技场遭受非法指令注入 | `star-rift/cartridge.js::STAR_RIFT_ALLOWED_COMMANDS` |
| I3 | 前置 | 沙丘指令域与代码隔离：沙丘卡带零红警依赖且仅允许 DUNE_ALLOWED_COMMANDS 内指令 | DuneSession | 证明独立 RTS 卡带在平台层完全隔离运行 | `dune-rts/cartridge.js::DUNE_ALLOWED_COMMANDS` |

### K6 权限与归属

| 角色 | 类型 | 是谁 | 能触发的动作 |
| --- | --- | --- | --- |
| `arena_host` | external | 托管多游戏房间并调用卡带适配器的权威 Arena 系统 | listGameCartridges, getGameCartridge, runRedAlertCartridge, runStarRiftCartridge, runDuneCartridge |
| `web_launcher` | external | 渲染多游戏启动卡片的外部前端渠道壳 | listGameCartridges, getGameCartridge |

### K7 一致性与并发

不适用：确定性单步仿真与纯只读注册表无并发事务

### K8 失败语义

| 编号 | 动作 | 原因 | 系统行为 | 对象停在 | 用户看到 | 错误类型 |
| --- | --- | --- | --- | --- | --- | --- |
| F1 | listGameCartridges, getGameCartridge | invalid（platform_contracts_dep） | fail | — | 未知卡带返回 null 或抛出契约校验错误 | `registry.js::getGameCartridge` |
| F2 | runRedAlertCartridge | invalid（rts_sim_dep） | fail | — | 非法参数或指令返回 ok=false 与错误说明 | `red-alert/cartridge.js::RED_ALERT_ARENA_ADAPTER` |
| F3 | runStarRiftCartridge | rejected（违反 I2） | fail | — | 非星渊白名单指令返回 ok=false | `star-rift/cartridge.js::STAR_RIFT_ARENA_ADAPTER` |
| F4 | runDuneCartridge | rejected（违反 I3） | fail | — | 非沙丘白名单指令返回 ok=false | `dune-rts/cartridge.js::DUNE_ARENA_ADAPTER` |

## 4. 承诺：对外承诺了什么（不可逆）

### K9 对外契约

| 契约 | 形式 | 暴露 | 唯一来源 | 兼容策略 | 谁在依赖 |
| --- | --- | --- | --- | --- | --- |
| `cartridge_registry_api` | lib | listGameCartridges, getGameCartridge, runRedAlertCartridge, runStarRiftCartridge, runDuneCartridge | `registry.js` | 只增不改 | live_arena, channel_apps |

### K10 外部依赖

| 依赖 | 用途 | 我们的假设 | 端口（只许在这里用） | 包 | 失效时 | 可替换 |
| --- | --- | --- | --- | --- | --- | --- |
| `platform_contracts_dep` | 调用 platform_layer 的卡带与适配器契约定义库 | 纯同步契约冻结与白名单校验 | `registry.js` | — | F1 | 困难 |
| `rts_sim_dep` | 调用 rts_core 确定性仿真内核（仅红警与星渊卡带使用） | 30Hz 确定性锁步与迷雾观测 | `red-alert/` | — | F2 | 困难 |

### K11 数据生命周期

已定

### K12 质量约束

| 编号 | 指标 | 阈值 | 约束谁 | 怎么测 |
| --- | --- | --- | --- | --- |
| N1 | 跨游戏卡带零互引隔离 | 任意 games/<A> 零引用 games/<B>，dune-rts 零红警 L3/L4 依赖 | cartridge_registry_api | `registry.js` |

## 5. 证据：怎么知道它是对的

### K13 验收例子（测试在 `tests/acceptance/`，测试名或注释里带编号）

**主场景用例**

- **E1** [S1] 给定平台完成初始化加载注册表，当 `listGameCartridges`，则返回包含 red-alert、star-rift、dune-rts 的三款卡带摘要。
- **E2** [S1] 给定宿主按 id 查询已注册卡带与未知卡带，当 `getGameCartridge`，则已知 id 返回合法冻结卡带，未知 id 返回 null。（验证 I1）
- **E3** [S2] 给定红警适配器以固定种子创建双人遭遇战，当 `runRedAlertCartridge`，则生成确定性 WorldHash 并可观测当前方经济与视野。
- **E4** [S2] 给定星渊裂隙适配器创建星核占点对局并提交折跃指令与非法 audienceDrop，当 `runStarRiftCartridge`，则折跃执行成功、audienceDrop 被 I2 拒绝且返回星核坐标观测。（验证 I2）
- **E5** [S2] 给定沙丘适配器创建阿拉基斯对局并提交 train sonic_tank 与非法红警 produce 指令，当 `runDuneCartridge`，则沙丘单位训练执行成功、红警指令被 I3 拒绝且返回确定性哈希。（验证 I3）

## 6. 肉体（可以整块重新生成）

只要满足以上各节，下面这些模块的内部实现由 AI 决定；验收看行为，不审实现：`red_alert`（red-alert/）、`star_rift`（star-rift/）、`dune_rts`（dune-rts/）。

## 7. 与“平均项目”不同的决定

_（无）_

## 8. 决定

### 待决问题

_（无）_
