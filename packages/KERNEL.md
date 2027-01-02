# 系统内核：platform_layer

> **由 `kernel.yaml` 生成（内核元模型 v2），不要手改。** 改内核就改 `kernel.yaml`，再运行 `python3 .kernel-map/bin/kernel_model.py render --write`。
> **状态：** 草案 · 2027-01-02 · 元素 26 · 待决问题 0 · 未经人确认 0
> **给 AI：** 紧凑版：每一行都是硬约束，用编号引用；肉体可自由实现，其余只能提议修改；代码要和锚点配对。

## 0. 维度

| 维度 | 状态 | | 维度 | 状态 |
| --- | --- | --- | --- | --- |
| K1 术语 | 已定 | | K8 失败语义 | 已定 |
| K2 实体与数据 | 已定 | | K9 对外契约 | 已定 |
| K3 边界 | 已定 | | K10 外部依赖 | 不适用：零外部网络或第三方服务依赖 |
| K4 状态与迁移 | 不适用：平台契约与移动 UI 均为无持久化状态机工具原语，房间状态机归属 live_arena | | K11 数据生命周期 | 已定 |
| K5 不变量 | 已定 | | K12 质量约束 | 已定 |
| K6 权限与归属 | 已定 | | K13 验收例子 | 已定 |
| K7 一致性与并发 | 不适用：纯同步内存契约与单线程 DOM 控件，无并发事务 | |  |  |

## 1. 系统做什么

跨游戏可复用平台核心契约与移动 UI 基础设施：定义 GameCartridge 与 ArenaGameAdapter 正式接口、校验玩家指令防越权白名单，并提供与具体游戏解耦的 Android 返回键弹窗栈与冷却技能条组件。

**刻意不做（边界）：** 不允许反向依赖任何具体游戏卡带（games/）、渠道壳（apps/）、演播室服务端（server/）或红警业务代码；除显式 3D 工具桶 platform-core/render3d.js 外，其余平台模块绝不引入 vendor/three；不持有任何持久化数据库或远程网络状态

### 核心场景（用户旅程）

- **S1 注册并校验新游戏卡带与 Arena 适配器契约**（game_author）：`defineGameCartridge` → `validateGameCartridge` → `defineArenaAdapter` ⇒ 合法卡带进入全局注册表并可被多游戏 Arena 托管，含服务端特权指令的非法卡带在注册期即被阻断
- **S2 移动端共享返回键栈与技能冷却栏驱动**（mobile_shell）：`handleMobileBack` → `renderMobilePowerBar` ⇒ 返回键优先关闭弹窗/抽屉并在最后一层自动暂停或恢复，冷却中技能按钮禁用且不触发误触

## 2. 名词：系统是什么

### K1 术语

_（无）_

### K2 值类型

| 值类型 | 语义 | 说明 | 锚点 |
| --- | --- | --- | --- |
| `CartridgeId` | string | 小写字母与连字符组成的唯一游戏卡带编号（如 red-alert、star-rift、dune-rts） | `platform-core/cartridgeContract.js::validateGameCartridge` |

### K2 对象

| 对象 | 属性（键加粗） | 模块 | 持久化 | 锚点 |
| --- | --- | --- | --- | --- |
| `GameCartridge` | **id: CartridgeId** [immutable] · title: string · version: string | platform_core | 否 | `platform-core/cartridgeContract.js::defineGameCartridge` |
| `ArenaAdapter` | **gameId: CartridgeId** [immutable] · tickRate: int | platform_core | 否 | `platform-core/arenaAdapterContract.js::defineArenaAdapter` |
| `MobileModalState` | **pausedByBack: bool** | platform_ui | 否 | `platform-ui/mobileModalStack.js::createMobileModalStack` |

### K3 边界

| 模块 | 层 | 负责 | 路径 | 可以依赖（白名单） |
| --- | --- | --- | --- | --- |
| `platform_core` | 内核 | 无头跨游戏契约与引擎导出桶（GameCartridge、ArenaGameAdapter、ModePlugin 导出及显式 3D 工具桶） | `platform-core/` | （不依赖任何模块） |
| `platform_ui` | 内核 | 游戏无关的移动端通用壳 UI 控件（返回键弹窗栈、技能冷却栏） | `platform-ui/` | （不依赖任何模块） |

## 3. 动词：系统怎么变

### K4 状态与迁移

不适用：平台契约与移动 UI 均为无持久化状态机工具原语，房间状态机归属 live_arena

### 动作

| 动作 | 做什么 | 作用于 | 效果 | 前置 | 调用 | 模块 | 锚点 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `defineGameCartridge()` | 校验并冻结一份 GameCartridge 契约对象 | GameCartridge | 创建 GameCartridge | I1 | — | platform_core | `platform-core/cartridgeContract.js::defineGameCartridge` |
| `validateGameCartridge()` | 只读校验游戏卡带字段完整性与玩家指令白名单安全性 | GameCartridge | [只读] | I1 | — | platform_core | `platform-core/cartridgeContract.js::validateGameCartridge` |
| `defineArenaAdapter()` | 校验并冻结一份面向多游戏 Arena 宿主的 ArenaAdapter 契约 | ArenaAdapter | 创建 ArenaAdapter | — | — | platform_core | `platform-core/arenaAdapterContract.js::defineArenaAdapter` |
| `handleMobileBack()` | 按优先级逐层关闭移动端对话框、浮层、建造抽屉与设置并协调自动暂停/恢复 | MobileModalState | [编排] | — | — | platform_ui | `platform-ui/mobileModalStack.js::createMobileModalStack` |
| `renderMobilePowerBar()` | 按纯数据描述符渲染移动端技能冷却胶囊条并路由点击与冷却提示事件 | MobileModalState | [只读] | — | — | platform_ui | `platform-ui/mobilePowerBar.js::createMobilePowerBar` |

### K5 规则

| 编号 | 类型 | 规则 | 约束 | 为什么 | 由什么强制 |
| --- | --- | --- | --- | --- | --- |
| I1 | 前置 | 玩家指令白名单防越权：allowedPlayerCommands 必须非空，且严禁暴露 audienceDrop、audienceMutator、audienceSupport、suddenDeath、onboardBonus 等服务端特权指令 | GameCartridge | 从平台契约层根除玩家或外部 Agent 伪造系统特权指令的越权风险 | `platform-core/cartridgeContract.js::validateGameCartridge` |

### K6 权限与归属

| 角色 | 类型 | 是谁 | 能触发的动作 |
| --- | --- | --- | --- |
| `game_author` | human | 接入平台契约定义与校验游戏卡带的开发者或卡带模块 | defineGameCartridge, validateGameCartridge, defineArenaAdapter |
| `mobile_shell` | external | 挂载移动端返回键栈与技能冷却栏的外部客户端壳 | handleMobileBack, renderMobilePowerBar |

### K7 一致性与并发

不适用：纯同步内存契约与单线程 DOM 控件，无并发事务

### K8 失败语义

| 编号 | 动作 | 原因 | 系统行为 | 对象停在 | 用户看到 | 错误类型 |
| --- | --- | --- | --- | --- | --- | --- |
| F1 | defineGameCartridge, validateGameCartridge | rejected（违反 I1） | fail | — | 抛出明确契约错误，阻止非法卡带注册到平台 | `platform-core/cartridgeContract.js::validateGameCartridge` |

## 4. 承诺：对外承诺了什么（不可逆）

### K9 对外契约

| 契约 | 形式 | 暴露 | 唯一来源 | 兼容策略 | 谁在依赖 |
| --- | --- | --- | --- | --- | --- |
| `cartridge_contract_api` | lib | defineGameCartridge, validateGameCartridge, defineArenaAdapter | `platform-core/cartridgeContract.js` | 只增不改 | game_cartridges, live_arena |
| `mobile_ui_api` | lib | handleMobileBack, renderMobilePowerBar | `platform-ui/mobileModalStack.js` | 只增不改 | rts_core, channel_apps |

### K10 外部依赖

不适用：零外部网络或第三方服务依赖

### K11 数据生命周期

已定

### K12 质量约束

| 编号 | 指标 | 阈值 | 约束谁 | 怎么测 |
| --- | --- | --- | --- | --- |
| N1 | 单向平台纯净度与体积预算 | packages/ 零游戏/服务端依赖，除 render3d.js 外零 Three.js，静态产物体积 <= 32 KB | cartridge_contract_api, mobile_ui_api | `platform-core/cartridgeContract.js` |

## 5. 证据：怎么知道它是对的

### K13 验收例子（测试在 `tests/acceptance/`，测试名或注释里带编号）

**主场景用例**

- **E1** [S1] 给定一份包含合法玩家指令集的自定义游戏卡带配置，当 `defineGameCartridge`，则返回冻结的 GameCartridge 实例并通过契约校验。（验证 I1）
- **E2** [S1] 给定一份在 allowedPlayerCommands 中误暴露 audienceDrop 的卡带配置，当 `validateGameCartridge`，则触发 I1 校验失败并拒绝注册。（验证 I1）
- **E3** [S1] 给定合法的自定义 RTS Arena 适配器配置，当 `defineArenaAdapter`，则返回冻结的 ArenaAdapter 对象并保留 tickRate 与标准方法。
- **E4** [S2] 给定移动端对局进行中用户连续触发返回键打开设置、打开科技树并逐层返回，当 `handleMobileBack`，则逐层关闭科技树与设置并在阻断浮层清空后自动恢复对局。
- **E5** [S2] 给定含冷却中与就绪两类胶囊描述符的技能栏列表，当 `renderMobilePowerBar`，则冷却胶囊标记 aria-disabled 且分别路由 onCoolingTap 与 onActivate。

**边缘与异常用例**

- **E6** 给定一份仅含合法玩家指令集的游戏卡带对象，当 `validateGameCartridge`，则原样返回已通过校验的卡带对象且不抛出任何异常。（验证 I1）

## 6. 肉体（可以整块重新生成）

只要满足以上各节，下面这些模块的内部实现由 AI 决定；验收看行为，不审实现：（无）。

## 7. 与“平均项目”不同的决定

_（无）_

## 8. 决定

### 待决问题

_（无）_
