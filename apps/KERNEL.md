# 系统内核：channel_apps

> **由 `kernel.yaml` 生成（内核元模型 v2），不要手改。** 改内核就改 `kernel.yaml`，再运行 `python3 .kernel-map/bin/kernel_model.py render --write`。
> **状态：** 草案 · 2027-01-02 · 元素 23 · 待决问题 0 · 未经人确认 0
> **给 AI：** 紧凑版：每一行都是硬约束，用编号引用；肉体可自由实现，其余只能提议修改；代码要和锚点配对。

## 0. 维度

| 维度 | 状态 | | 维度 | 状态 |
| --- | --- | --- | --- | --- |
| K1 术语 | 已定 | | K8 失败语义 | 已定 |
| K2 实体与数据 | 已定 | | K9 对外契约 | 已定 |
| K3 边界 | 已定 | | K10 外部依赖 | 已定 |
| K4 状态与迁移 | 不适用：渠道壳为薄启动器与声明式清单，无独立业务状态机 | | K11 数据生命周期 | 已定 |
| K5 不变量 | 已定 | | K12 质量约束 | 已定 |
| K6 权限与归属 | 已定 | | K13 验收例子 | 已定 |
| K7 一致性与并发 | 不适用：薄启动入口无跨请求并发事务 | |  |  |

## 1. 系统做什么

平台多渠道分发与产品入口层：将 Web 多游戏启动台（web-game）、AI 直播与 MCP 演播室宿主（arena-studio）以及 Android 多风味构建清单（android-apk）物理拆分为互不耦合的薄壳应用。

**刻意不做（边界）：** 不包含核心仿真规则或具体游戏玩法实现（归属 rts_core 与 game_cartridges）；web-game 渠道绝不反向依赖演播室后端（server/）；arena-studio 渠道绝不引入浏览器 3D 渲染或 DOM/UI 层

### 核心场景（用户旅程）

- **S1 Web 多游戏启动台动态展示全部已注册卡带入口**（web_player）：`renderCartridgeHub` ⇒ 无需硬编码游戏清单即可自动发现新接入卡带并跳转对应独立壳
- **S2 独立演播室宿主启动多游戏 Arena 与 MCP 服务**（studio_operator）：`createArenaStudio` ⇒ 演播室与休闲 Web/Android 客户端彻底解耦，单实例托管多款游戏对局

## 2. 名词：系统是什么

### K1 术语

_（无）_

### K2 对象

| 对象 | 属性（键加粗） | 模块 | 持久化 | 锚点 |
| --- | --- | --- | --- | --- |
| `HubListing` | **gameId: string** · entryUrl: string | web_game | 否 | `web-game/launcher.js::renderCartridgeHub` |
| `StudioHost` | **port: int** | arena_studio | 否 | `arena-studio/index.mjs::createArenaStudio` |
| `FlavorCatalog` | **defaultGame: string** | android_apk | 是 | `android-apk/flavors.json` |

### K3 边界

| 模块 | 层 | 负责 | 路径 | 可以依赖（白名单） |
| --- | --- | --- | --- | --- |
| `web_game` | 树枝 | 浏览器多游戏卡带启动台（Arcade Hub） | `web-game/` | （不依赖任何模块） |
| `arena_studio` | 树枝 | 独立多游戏 AI 直播与 MCP 演播室启动入口 | `arena-studio/` | （不依赖任何模块） |
| `android_apk` | 内核 | Android Gradle 多风味产品声明清单（applicationId / APK 名 / 体积预算真相源） | `android-apk/` | （不依赖任何模块） |

## 3. 动词：系统怎么变

### K4 状态与迁移

不适用：渠道壳为薄启动器与声明式清单，无独立业务状态机

### 动作

| 动作 | 做什么 | 作用于 | 效果 | 前置 | 调用 | 模块 | 锚点 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `renderCartridgeHub()` | 读取注册表并将全部游戏卡带渲染为带深链入口的启动台卡片 | HubListing | [只读] | I1 | cartridge_registry_dep | web_game | `web-game/launcher.js::renderCartridgeHub` |
| `createArenaStudio()` | 组合 GAME_REGISTRY 与权威 Arena 服务器构建独立演播室宿主 | StudioHost | [编排] | — | arena_server_dep | arena_studio | `arena-studio/index.mjs::createArenaStudio` |

### K5 规则

| 编号 | 类型 | 规则 | 约束 | 为什么 | 由什么强制 |
| --- | --- | --- | --- | --- | --- |
| I1 | 前置 | 卡带深链与 HTML 转义安全：启动台仅渲染 GAME_REGISTRY 合法卡带且全部文本字段经 HTML 转义 | HubListing | 防止启动台硬编码漂移或标题字段引发 XSS 注入 | `web-game/launcher.js::renderCartridgeHub` |

### K6 权限与归属

| 角色 | 类型 | 是谁 | 能触发的动作 |
| --- | --- | --- | --- |
| `web_player` | human | 通过浏览器打开多游戏启动台选择卡带的玩家 | renderCartridgeHub |
| `studio_operator` | human | 启动和管理多游戏 AI 直播演播室的主播或运维人员 | createArenaStudio |

### K7 一致性与并发

不适用：薄启动入口无跨请求并发事务

### K8 失败语义

| 编号 | 动作 | 原因 | 系统行为 | 对象停在 | 用户看到 | 错误类型 |
| --- | --- | --- | --- | --- | --- | --- |
| F1 | renderCartridgeHub | invalid（cartridge_registry_dep） | fail | — | 空容器直接安全返回空数组，未知卡带回退默认入口 | `web-game/launcher.js::getCartridgeEntryUrl` |
| F2 | createArenaStudio | unavailable（arena_server_dep） | fail | — | 端口占用或启动失败时打印错误并以非零退出码终止 | `arena-studio/index.mjs::createArenaStudio` |

## 4. 承诺：对外承诺了什么（不可逆）

### K9 对外契约

| 契约 | 形式 | 暴露 | 唯一来源 | 兼容策略 | 谁在依赖 |
| --- | --- | --- | --- | --- | --- |
| `web_hub_api` | lib | renderCartridgeHub | `web-game/launcher.js` | 只增不改 | Browser Web Launcher |
| `studio_cli_api` | cli | createArenaStudio | `arena-studio/index.mjs` | 只增不改 | Broadcast Operators, CI |
| `android_flavors_db` | db | FlavorCatalog | `android-apk/flavors.json` | 只增不改 | — |

### K10 外部依赖

| 依赖 | 用途 | 我们的假设 | 端口（只许在这里用） | 包 | 失效时 | 可替换 |
| --- | --- | --- | --- | --- | --- | --- |
| `cartridge_registry_dep` | 调用 game_cartridges 系统枚举已注册游戏卡带 | 返回已校验的只读卡带列表 | `web-game/` | — | F1 | 困难 |
| `arena_server_dep` | 调用 live_arena 系统创建权威多游戏 Arena 服务实例 | 提供标准 start/close 生命周期与默认 127.0.0.1 绑定 | `arena-studio/` | — | F2 | 困难 |

### K11 数据生命周期

| 对象 | 保留 | 删除 | 迁移 | 存量体检 |
| --- | --- | --- | --- | --- |
| `FlavorCatalog` | 随源码版本管理于 apps/android-apk/flavors.json | never | schemaVersion 向后兼容演进 | — |

### K12 质量约束

| 编号 | 指标 | 阈值 | 约束谁 | 怎么测 |
| --- | --- | --- | --- | --- |
| N1 | 渠道隔离与多风味 Android APK 体积门禁 | web-game 零 server/ 引用，arena-studio 零浏览器渲染引用，duneRts APK <= 1.5 MB、redAlert APK <= 8 MB | web_hub_api, studio_cli_api, android_flavors_db | `android-apk/flavors.json` |

## 5. 证据：怎么知道它是对的

### K13 验收例子（测试在 `tests/acceptance/`，测试名或注释里带编号）

**主场景用例**

- **E1** [S1] 给定传入挂载容器并调用多游戏启动台渲染器，当 `renderCartridgeHub`，则渲染出 red-alert、star-rift、dune-rts 三张带安全深链的卡带卡片。（验证 I1）
- **E2** [S2] 给定以 port=0 初始化独立多游戏演播室宿主，当 `createArenaStudio`，则返回含 3 款卡带元数据与标准 start/close 生命周期的 Arena 服务器句柄。

## 6. 肉体（可以整块重新生成）

只要满足以上各节，下面这些模块的内部实现由 AI 决定；验收看行为，不审实现：`web_game`（web-game/）、`arena_studio`（arena-studio/）。

## 7. 与“平均项目”不同的决定

_（无）_

## 8. 决定

### 待决问题

_（无）_
