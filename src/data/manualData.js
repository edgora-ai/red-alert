// L3 Red Alert Game Data — Clean Structured Tabbed Field Manual
// Replaces the unreadable 25,972-char single-line manual wall with 4 concise, scannable tabs.

export const RED_ALERT_MANUAL = {
  en: {
    title: 'COMMANDER FIELD MANUAL · V300 GOLD ENGINE',
    subtitle: 'Modular RTS Engine Foundation · Clean Tactical Reference',
    tabs: [
      {
        id: 'controls',
        label: 'Controls & Combat',
        groups: [
          {
            heading: 'Core Selection & Movement',
            items: [
              { key: 'LMB / Drag', text: 'Select unit, double-click selects all on screen; Shift adds/removes' },
              { key: 'RMB / Shift+RMB', text: 'Context move/attack/repair/capture; Shift queues multi-step waypoints' },
              { key: 'A / X / G / S', text: 'Attack-Move · Scatter evade (units) / 2× Confirm Sell (buildings) · Hold/Guard · Stop' },
              { key: 'U / Alt+H / D / Z', text: 'Reverse-Move (or Power-Off building) · Hold-Fire stealth · Siege/Deploy · Armored Smoke' },
              { key: '1–9 / Tab', text: 'Control groups (Ctrl+1–9 bind, Alt+1–9 steal) · Tab cycles unit subgroups' },
            ],
          },
          {
            heading: 'Camera & Production',
            items: [
              { key: 'Arrows / MMB / Edge', text: 'Pan camera · Wheel zoom · Q/E rotate · O Strategic Zoom · ` 0.25× Slow-Mo · Space alert' },
              { key: 'B / N / C / K', text: 'Jump to Buildings / Infantry / Vehicles / Tech tabs · Right-click cancels queue' },
              { key: 'V / W / T', text: 'Superweapon (Ion / Nuke) · Hero Ultimate · Tactical Surge (100% momentum)' },
              { key: 'F2–F4 / Alt+Q', text: 'Commander Support Powers · Sub-Faction Field Protocol' },
            ],
          },
        ],
      },
      {
        id: 'tactics',
        label: 'Tactical Depth',
        groups: [
          {
            heading: 'Armor, Positioning & Terrain',
            items: [
              { key: 'Flank 1.45×', text: 'Rear strikes on heavy armor deal +45% critical damage and apply Armor Shred' },
              { key: 'High Ground', text: 'Plateaus grant +15% range, +12% damage, and +2 sight radius' },
              { key: 'Urban Bunkers', text: 'Garrison infantry for +2.2 range and -35% damage; clear enemy bunkers with Flamers or Snipers' },
              { key: 'Fuel Depots', text: 'Shoot neutral fuel depots to trigger chain explosions and burn hostile formations' },
            ],
          },
          {
            heading: 'Engineers & Support',
            items: [
              { key: 'Auto-Support', text: 'Idle Engineers autonomously weld nearby damaged turrets, disarm detected mines, and restore broken bridges' },
              { key: 'Hijack & Capture', text: 'Engineers can capture Oil Derricks, Tech Uplinks, Field Hospitals, or hijack EMP-stunned / <35% HP vehicles' },
              { key: 'Turret Overcharge', text: 'Vanguard boosts Laser/Prism Towers; Volkov & Tesla Troopers overcharge Tesla Coils (+35% DMG, blackout-immune)' },
            ],
          },
        ],
      },
      {
        id: 'macros',
        label: 'Pro Macros',
        groups: [
          {
            heading: 'High-Value Tactical Hotkeys',
            items: [
              { key: 'Alt+A / Alt+I', text: 'Select all combat units / cycle idle combat units (Shift+Alt+I selects all idle)' },
              { key: 'Alt+H / Alt+B', text: 'Cycle Harvesters / Yards & MCVs (Shift+Alt+B selects all bases)' },
              { key: 'Alt+N / Alt+E', text: 'Scramble Anti-Air / Select Air Wing (Shift+Alt+E selects idle aircraft)' },
              { key: 'Alt+S / Alt+K', text: 'Select Siege Artillery / Select Apex & Hero units' },
              { key: 'Alt+V / Alt+J', text: 'Cycle Engineers / Triage wounded units to Repair Bay or Hospital' },
              { key: 'Alt+C / Alt+P', text: 'Focus & repair damaged buildings / Toggle Emergency Power Load-Shed' },
            ],
          },
          {
            heading: 'One-Click Alert Pills',
            items: [
              { key: 'Alert Strip', text: 'Click tactical alert pills to instantly Evade incoming strikes, Arm Superweapons, Trigger Surge, Cast Protocol, or Dispatch Idle Harvesters' },
            ],
          },
        ],
      },
      {
        id: 'modes',
        label: 'Modes & Factions',
        groups: [
          {
            heading: 'Asymmetric Factions & Sub-Factions',
            items: [
              { key: 'Blue · Allies', text: 'Prism Chains, Mirage Stealth, Aurora Beam, Vanguard Hero, Orbital Ion Cannon' },
              { key: 'Red · Soviets', text: 'Apocalypse & Kirov heavy armor, Tesla Coils, Terror Drones, Volkov Hero, Tactical Nuke' },
            ],
          },
          {
            heading: 'Game Modes',
            items: [
              { key: 'Skirmish & 2v2', text: '6 maps (Standard, River, Oasis, Plains, Urban, Arctic) · Classic, Blitz, Apex, Neutral, Standoff' },
              { key: 'Campaign & Survival', text: '6-Act scripted Campaign with carry-over aces · Endless Survival with roguelike upgrades' },
              { key: 'Rift & Multiplayer', text: 'Fast Star-Core hero capture mode · LAN / WebRTC P2P Lockstep & Replay Viewer' },
            ],
          },
        ],
      },
    ],
  },
  zh: {
    title: '指挥官战地手册 · V300 引擎底座版',
    subtitle: '分层数据驱动 RTS 底座 · 精简实战速查',
    tabs: [
      {
        id: 'controls',
        label: '基础操控',
        groups: [
          {
            heading: '选择与战斗指令',
            items: [
              { key: '左键 / 框选', text: '单选或框选部队，双击全选同屏同兵种，按住 Shift 增减编队' },
              { key: '右键 / Shift+右键', text: '智能执行移动/攻击/维修/占领/护航；Shift 串联多段路径点' },
              { key: 'A / X / G / S', text: '攻击移动 · 紧急散兵（部队）/ 2 次确认变卖（建筑）· 固守/警戒 · 停止' },
              { key: 'U / Alt+H / D / Z', text: '倒车护前甲（或建筑断电）· 静默停火伏击 · 重炮架设/展开 · 装甲烟雾弹' },
              { key: '1–9 / Tab', text: '数字编队（Ctrl 编组，Alt 抽调）· Tab 在多兵种编队间切换子编组' },
            ],
          },
          {
            heading: '镜头、生产与大招',
            items: [
              { key: '方向键 / 中键 / 边缘', text: '平移镜头 · 滚轮缩放 · Q/E 旋转 · O 战略高空 · ` 0.25× 慢动作 · 空格跳警报' },
              { key: 'B / N / C / K', text: '快速切换建筑/步兵/载具/科技页签 · 右键建造卡取消队列' },
              { key: 'V / W / T', text: '阵营超武（离子炮 / 核弹）· 英雄大招 · 战术狂热（满 100% 士气）' },
              { key: 'F2–F4 / Alt+Q', text: '指挥官支援技能 · 子阵营战地协议' },
            ],
          },
        ],
      },
      {
        id: 'tactics',
        label: '战术机制',
        groups: [
          {
            heading: '地形、克制与环境陷阱',
            items: [
              { key: '绕后 1.45×', text: '攻击重甲载具侧背触发 1.45 倍暴击并叠加破甲易伤（满 3 层可引爆）' },
              { key: '战略高地', text: '占据高地台地享受 +15% 射程、+12% 俯射伤害与 +2 视野' },
              { key: '城市堡垒', text: '步兵进驻享 +2.2 射程与 -35% 减伤；敌军堡垒用喷火兵或狙击手清楼' },
              { key: '易爆油料堆', text: '点射中立油料堆可引爆连锁热压陷阱，重创敌方集群' },
            ],
          },
          {
            heading: '工程兵与基地协同',
            items: [
              { key: '智能自主作业', text: '闲置工程兵会自动焊修周边受损防御塔、安全拆除已侦测地雷并抢修安全断桥' },
              { key: '占领与劫车', text: '可占领油井/卫星站/野战医院，并劫持 EMP 瘫痪或残血（<35%）敌方载具' },
              { key: '炮塔超频', text: '光棱指挥官可超频激光/光棱塔；沃尔科夫与磁暴步兵可超频磁暴线圈（停电照常开火）' },
            ],
          },
        ],
      },
      {
        id: 'macros',
        label: '高频快捷键',
        groups: [
          {
            heading: '精选实战运营宏',
            items: [
              { key: 'Alt+A / Alt+I', text: '全军作战单位 / 轮切闲置战兵（Shift+Alt+I 全选闲置战兵）' },
              { key: 'Alt+H / Alt+B', text: '轮切采矿车 / 建造厂与基地车（Shift+Alt+B 全选基地）' },
              { key: 'Alt+N / Alt+E', text: '全防空截击部队 / 空军编队（Shift+Alt+E 仅选闲置空军）' },
              { key: 'Alt+S / Alt+K', text: '远程攻城炮兵 / 旗舰机甲与英雄编队' },
              { key: 'Alt+V / Alt+J', text: '轮切工程兵 / 一键调度伤兵前往修理厂或野战医院' },
              { key: 'Alt+C / Alt+P', text: '聚焦并修复受损建筑 / 紧急停电保核心防御' },
            ],
          },
          {
            heading: '顶部告警一键行动',
            items: [
              { key: '告警药丸', text: '直接点击顶部告警按钮即可一键径向散兵躲超武、武装超武、触发狂热、释放协议或派闲置矿车采矿' },
            ],
          },
        ],
      },
      {
        id: 'modes',
        label: '阵营与模式',
        groups: [
          {
            heading: '双阵营特色',
            items: [
              { key: '蓝军 · 盟军', text: '光棱串联、幻影隐身伏击、极光破甲、光棱指挥官、天基离子炮' },
              { key: '红军 · 苏军', text: '天启重坦、基洛夫飞艇、磁暴线圈、恐怖蜘蛛、磁暴英雄、战术核导弹' },
            ],
          },
          {
            heading: '核心模式',
            items: [
              { key: '遭遇战 & 2v2', text: '6 张生态地图（标准/河流/绿洲/平原/废墟都市/雪原）· 经典/闪电/机甲/重装/中立模式' },
              { key: '战役 & 生存', text: '六幕剧情战役（含精锐继承）· 无尽生存波次肉鸽强化' },
              { key: '星核 & 联机', text: '快节奏星核英雄争夺 · 局域网 / WebRTC 帧同步联机与录像复盘' },
            ],
          },
        ],
      },
    ],
  },
};
