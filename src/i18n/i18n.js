// PR #17/#18 全量双语国际化系统（中文 ZH / English EN）：覆盖大厅、机库、勋章墙、局内建造/提示/指挥坞/剧情/战报/手册与语音同步

import {
  EN_ITEMS, EN_UPGRADE_DESC, EN_POWERS, EN_HERO_SKILLS, EN_MODULES, EN_MODES,
  EN_SURVIVAL_PERKS, EN_BOSS_LINES, EN_STANCES, EN_ARMOR, EN_RANKS, translateZhToEn, helpManualHtml,
} from './i18nCatalog.js';
import { renderStructuredManualHtml, bindManualTabs } from '../engine/manualRenderer.js';
import { RED_ALERT_MANUAL } from '../data/manualData.js';

export const SUPPORTED_LANGS = ['zh', 'en'];

export const I18N = {
  zh: {
    langBtn: '中 / EN',
    langTitle: '切换界面与语音语言（当前：中文）',
    replayBtn: '🎬 录像',
    arenaBtn: '🤖 Agent 对战',
    arenaTitle: 'Agent 对战与模型观战',
    arenaTabRooms: '⚔ 房间与快速开局',
    arenaTabApi: '🔌 MCP / REST API 接入指南',
    arenaOfflineText: '本地启动 Agent 对战服后即可支持外部 MCP / API 模型实时对战与 3D 观战：',
    arenaCopyCmd: '📋 复制命令',
    arenaPresetTitle: '一键开战（人机对抗 / 模型对决 / 2v2 混编）',
    arenaPresets: {
      human_vs_agent: ['⚔ 人类 vs Agent', '你指挥蓝军对抗外部模型'],
      agent_vs_agent: ['👁 模型观战 · Agent vs Agent', '双方 AI 自主博弈 3D 直播'],
      agent_vs_ai: ['🤖 Agent vs 内置 AI', '评测外部模型实战水平'],
      coop_2v2: ['🛡 2v2 人类 + Agent', '与模型搭档迎战双红军 AI'],
      ffa_4p: ['🔥 4 席大逃杀 · 4P FFA', '四方 AI 混战 3D 直播吃鸡'],
      human_ffa_4p: ['👑 人类 4 席混战', '你迎战三路独立 AI 模型'],
    },
    arenaModeOpts: { classic: '经典歼灭', apex: '机甲决战', blitz: '闪电突袭', rift: '星核争夺' },
    arenaDemoBots: '自动挂载示例 API Agent',
    arenaDoctrines: '启用子阵营将军',
    arenaChaosWatch: '🎲 随机盲盒 · 3D 观战乱斗',
    arenaChaosPlay: '🎲 随机盲盒 · 亲自参战',
    arenaShowdowns: {
      royale_heroes: '🔥 四方英雄大逃杀',
      doomsday_storm: '☢ 末日超武天灾',
      ace_prototypes: '🛸 王牌原型乱战',
    },
    arenaRoomsTitle: '当前活跃 Agent 对局',
    arenaMcpHttpTitle: '① Streamable HTTP MCP 直连（Claude / Cursor / Codex / Antigravity）',
    arenaMcpStdioTitle: '② Stdio MCP 本地进程（scripts/mcp-server.mjs）',
    arenaRestTitle: '③ REST API 与外部示例脚本（任意语言 / LLM / RL）',
    arenaCopy: '📋 复制',
    lanBtn: '🌐 多人联机',
    lanTitle: '多人联机与人机对战',
    lanTabP2p: '⚡ 零服务器 P2P 直连（浏览器直玩）',
    lanTabWs: '🌐 局域网 / 中继服（2–8 席）',
    p2pTip: '无需搭建服务器或运行终端！房主生成 ?p2p= 邀请链接发给好友，好友打开后回传应答码即可浏览器点对点直连 1v1 / 2v2 打电脑。',
    p2pPresetLbl: '对局配置',
    p2pMapLbl: '战场地图',
    p2pModeLbl: '作战模式',
    p2pStatusLbl: '连接状态',
    p2pHostCardTitle: '① 房主开房（生成邀请链接）',
    p2pJoinCardTitle: '② 好友加入（打开链接或粘贴邀请码）',
    p2pHostBtn: '⚡ 生成 P2P 邀请链接',
    p2pCopyLinkBtn: '📋 复制邀请链接',
    p2pOfferOutPh: '点击上方按钮生成 FWP1:... 邀请码',
    p2pAnswerInPh: '粘贴好友回传的 FWA1:... 应答码',
    p2pConnectAnswerBtn: '🔗 完成握手',
    p2pOfferInPh: '粘贴房主链接或 FWP1:... 邀请码',
    p2pJoinBtn: '接受邀请',
    p2pAnswerOutPh: '接受后自动生成 FWA1:... 应答码，复制发给房主',
    p2pCopyAnswerBtn: '📋 复制应答码发给房主',
    p2pResetBtn: '重置直连',
    p2pStartBtn: '⚔ 开始 P2P 联机对战',
    p2pPresetOpts: { coop2v2: '2v2 双人打电脑', duel: '1v1 正面对决', skirmish4: '4 方人机混战' },
    p2pMapOpts: { urban: '废墟都市', arctic: '雪原要塞', standard: '工业矿区', river: '晨雾河谷', maze: '玄武峡谷', plains: '战火草原' },
    p2pModeOpts: { classic: '经典歼灭', apex: '机甲决战', blitz: '闪电战', fast: '闪电战', rift: '星核争夺' },
    lanConnect: '连接',
    lanNick: '指挥官昵称',
    lanJoinPlaceholder: '输入 4 位房号',
    lanJoin: '加入房间',
    lanPresetTitle: '快速创建局域网房间（支持真人 + 机器人混编）',
    lanRoomsTitle: '当前局域网活跃房间',
    lanRefresh: '↻ 刷新',
    lanCopyUrl: '📋 复制局域网邀请链接',
    lanLeave: '离开房间',
    lanAddBot: '+ 添加 AI 机器人',
    lanAddOpen: '+ 添加真人空位',
    lanChatPlaceholder: '战前战术沟通（按 Enter 发送）',
    lanSend: '发送',
    lanStart: '开始联机对战',
    lanPresets: {
      duel: ['⚔ 1v1 局域网对决', '2 真人正面对抗'],
      coop2v2: ['🛡 2v2 双人打电脑', '2 真人联手 vs 2 机器人'],
      skirmish4: ['🔥 四方人机混战', '2 真人 + 2 AI 混战'],
      war8: ['💥 4v4 史诗大战', '2 真人 + 6 机器人'],
    },
    replayTitle: '战局录像回放库',
    importReplayBtn: '播放分享码',
    replayCodePlaceholder: '粘贴 FW1:... 战局录像分享码',
    watchReplayBtn: '🎬 观看本局回放',
    rewindTurnBtn: '⚡ 回到转折点重战',
    copyReplayBtn: '📋 复制录像码',
    exportPosterBtn: '📸 导出战报图',
    glBannerTitle: '⚠ 图形上下文已中断，正在恢复 3D 渲染…',
    glBannerDesc: '已自动暂停战局防止丢帧。若数秒后未恢复，可点击重新加载。',
    glReloadBtn: '重新加载战区',
    rpActionBtn: '⚔ 跳至激战',
    rpTakeoverBtn: '⚡ 接管实战',
    rpCopyBtn: '📋 分享码',
    rpExitBtn: '退出回放',
    nextWaveBtn: '⚡ 立即召波 +$250',
    careerSurvivalTitle: '无尽生存最高波次纪录',
    manualBtn: '指挥官手册',
    careerLabel: (n, total, wins, merit = 0) => `★ 天赋·勋章 ${n}/${total}${merit > 0 ? ` · ⚡${merit}` : wins ? ` · ${wins} 胜` : ''}`,
    secMode: '作战模式',
    moreModesLabel: '更多模式 · 星渊裂隙 / 机甲 / 闪电',
    secCampaign: '战役行动简报',
    secMap: '选择战场',
    secFaction: '指挥阵营',
    secDiff: '电脑难度',
    rosterBtn: '席位与组队',
    rulesSummary: '高级设置',
    fundLabel: '初始资金',
    graceLabel: '首波进攻',
    graceOpts: { '0': '立即', '1': '标准', '1.6': '延迟' },
    rivalLabel: '宿敌流派',
    rivalOpts: {
      auto: ['🎲 随机宿敌', '按战局种子自动指派敌军将军流派'],
      iron: ['🛡 铁血装甲', '重装坦克海与高血量正面碾压'],
      guerrilla: ['🗡 诡诈游击', '高频偷矿、两栖登陆与抢占地堡'],
      tech: ['💎 科技控场', '速攀雷达核电、光棱/导弹与超武'],
      air: ['✈ 空天霸权', '高频无人机、基洛夫飞艇与空天航母编队'],
    },
    mutatorsLabel: '战局规则',
    seedLabel: '战局种子',
    seedPlaceholder: '随机种子',
    rollSeedBtn: '🎲 随机',
    copySeedBtn: '🔗 复制战局链接',
    mutatorOpts: {
      rich_ore: ['⛏ 富矿×1.5', '全图矿车采矿收益 ×1.50，节奏全面提速'],
      fast_build: ['⚡ 极速军工', '建筑建造、兵营与工厂产速 ×1.60'],
      lethal: ['💥 高杀伤', '全部武器伤害 ×1.35，操作与站位决胜瞬间'],
      no_super: ['🚫 禁超武', '禁用天基离子炮与战术核弹，纯粹装甲博弈'],
      double_funds: ['💰 双倍资金', '开局全员启动资金翻倍，直奔中后期重装对抗'],
      no_fog: ['👁 全图透视', '移除战争迷雾，全场透明博弈与战术推演'],
      crate_rain: ['📦 补给狂潮', '中场空投补给箱 2.5 倍高频投放（同屏最多 5 箱），抢箱肉搏爽度翻倍'],
      hero_brawl: ['👑 英雄开局', '开局各方直接部署阵营传奇特种英雄（光棱指挥官 / 沃尔科夫），首分钟即享英雄大招对抗'],
      sudden_tech: ['🚀 全科技快攻', '开局赠 +$3,000 且预建兵营与雷达站，跳过慢热直奔高科重装大决战'],
      super_frenzy: ['☢ 超武狂欢', '全员开局解锁离子炮/核弹且冷却缩减至 60s，45 秒后迎来终极轨道对轰！'],
      proto_war: ['🛸 原型机乱战', '开局各方缴获 1 台敌阵营试验旗舰（天启/基洛夫 或 泰坦/晨曦炮艇），跨阵营混编激战！'],
      storm_front: ['🌪 极端天象', '任意地图每 50 秒交替爆发离子风暴（能量火力 +15% + 雷暴充能）与极地暴风雪（视野 -2 格）！'],
      ace_mania: ['★ 王牌狂潮', '所有战斗单位出厂直晋 ★Lv1 老兵且经验获取 ×2，极速蜕变为脱战自修的金色 ★Lv3 精英王牌！'],
    },
    chaosSkirmishTitle: '🎲 盲盒乱斗',
    chaosSkirmishSub: '随机地图 + 趣味变异一键开战',
    modes: {
      classic: ['经典遭遇战', '基地对抗'],
      rift: ['星核争夺', '占点竞技'],
      campaign: ['剧情战役', '史诗行动'],
      survival: ['无尽生存', '肉鸽守城'],
      apex: '机甲',
      blitz: '闪电',
      standoff: '重装',
      neutral: '中立',
    },
    missions: {
      first_contact: ['序章', '破晓突围', '3 分钟 · 先锋热战'],
      bridge_hold: ['第 I 幕', '晨雾桥头', '河谷 · 晨雾转雷暴'],
      obsidian_core: ['第 II 幕', '黑曜石核灾', '峡谷 · 雷暴夜袭'],
      urban_purge: ['第 III 幕', '废墟清剿', '都市 · 暴雨巷战'],
      orbital_endgame: ['第 IV 幕', '天基破晓', '平原 · 夜战破晓'],
      arctic_citadel: ['第 V 幕', '极地决战', '雪原 · 冰湖要塞'],
    },
    maps: { standard: '矿区', river: '河谷', maze: '迷宫', plains: '平原', urban: '都市', arctic: '雪原' },
    factions: { player: '蓝军 · 精确科技', enemy: '红军 · 重装磁暴' },
    diffs: { easy: '简单', normal: '普通', hard: '困难' },
    startDeploy: '开始行动',
    startSpectate: '开始观战',
    prologueSpotTag: '⚡ 新兵推荐',
    prologueSpotTitle: '3 分钟序章《破晓突围》',
    prologueSpotGo: '立即体验 →',
    startAct: act => `出击 · ${act}`,
    resumeLabel: '↻ 继续上次战局',
    preloadLoading: (d, tot) => `加载战场 PBR 贴图 ${d}/${tot}`,
    preloadReady: '战场 PBR 资产就绪 · 离线可玩',
    dragHint: '↻ 拖拽 360° 检视',
    statLabels: ['装甲', '火力', '机动', '射程'],
    showcaseTabs: { falcon: '白隼', prism: '光棱坦克', titan: '泰坦机甲', gunship: '晨曦炮艇', apoc: '天启重坦', kirov: '基洛夫', carrier: '陨星航母' },
    showcase: {
      falcon: f => f === 'enemy'
        ? ['XF–01R  /  CRIMSON FALCON', '赤隼指挥机', '折跃回溯　/　相位力场　/　星穹裂变', [74, 82, 96, 78]]
        : ['XF–01  /  FALCON', '白隼指挥机', '折跃回溯　/　相位力场　/　星穹裂变', [74, 82, 96, 78]],
      prism: () => ['PT–12  /  PRISM LANCE', '光棱折射坦克', '聚焦棱镜折射束　/　建筑高伤克星　/　Lv3 三螺旋激光', [58, 92, 66, 94]],
      titan: () => ['MK–IV  /  AEGIS TITAN', '泰坦重型机甲', '四翼等离子光刃　/　全息前臂盾　/　主动技[W] 电磁贯穿炮', [96, 95, 52, 88]],
      gunship: () => ['GS–09  /  DAWN GUNSHIP', '浮空炮艇「晨曦」', '220 偏导护盾　/　空地等离子炮　/　主动技[W] 等离子裂空齐射', [82, 92, 86, 84]],
      apoc: () => ['HV–09  /  APOCALYPSE', '天启四履带重坦', '热能激光瞄准　/　180mm 助推双炮　/　主动技[W] 聚变冲锋', [100, 94, 46, 82]],
      kirov: () => ['KZ–77  /  KIROV DREADNOUGHT', '基洛夫重型飞艇', '铁甲鲨鱼嘴　/　磁暴背脊　/　高空地毯式航弹轰炸', [98, 98, 34, 60]],
      carrier: () => ['CVN–X  /  METEOR CARRIER', '空天航母「陨星」', '力场机库峡谷　/　6 隐身光尾无人机　/　主动技[W] 蜂群突袭', [88, 92, 58, 100]],
    },
    careerTitle: '指挥官天赋与荣誉馆',
    careerTalentsTitle: '指挥官天赋工坊（单人战役 / 遭遇战 / 生存生效 · 免费洗点）',
    careerMeritLabel: '可用军功点',
    resetTalentsBtn: '↺ 免费重置返还',
    dailyBadge: '📅 每日战区挑战',
    dailyLaunch: '立即挑战 →',
    careerActsTitle: '六幕剧情战役通关评级',
    careerMedalsTitle: '战区成就勋章',
    careerBackupTitle: '指挥官档案代码备份（勋章 / 天赋 / 六幕战役）',
    exportProfileBtn: '📋 导出档案备份码',
    importProfileBtn: '📂 导入恢复',
    profileCodePlaceholder: '粘贴 FWP_PROF1:... 恢复档案',
    careerStats: ['总场次', '总胜场', '综合胜率', '最高连杀'],
    careerCleared: '已通关',
    careerPending: '待出击',
    medals: {
      first_win: ['首战告捷', '赢得任意一场战斗胜利'],
      ace_rank: ['百战王牌', '单局内任意单位晋升至 Lv3 精英王牌'],
      combo_king: ['连杀战神', '单局达成 5 连杀「钢铁洪流」'],
      prologue_clear: ['破晓先锋', '通关序章《破晓突围》'],
      act1_clear: ['桥头堡垒', '通关第 I 幕《晨雾桥头》'],
      act2_clear: ['核灾终结者', '通关第 II 幕《黑曜石核灾》'],
      campaign_all: ['未来统帅', '通关经典三幕战役（第 I–III 幕）'],
      urban_clear: ['废墟清道夫', '通关第 III 幕《废墟清剿》'],
      arctic_clear: ['极地破冰者', '通关第 V 幕《极地决战》'],
      grand_campaign: ['全战区传奇', '通关全部六幕史诗战役（序章 + I–V 幕）'],
      s_legend: ['S 级传奇', '任意战局斩获 S 级统帅评级'],
      survival_5: ['铁壁守望者', '无尽生存模式成功守过第 5 波'],
      prism_architect: ['光棱大师', '建造蓝军光棱防御塔并赢下战局'],
      tesla_master: ['磁暴统帅', '指挥红军或磁暴步兵 / 恐怖蜘蛛赢下战局'],
      storm_commander: ['天象主宰', '在雪原要塞或玄武峡谷动态天象战区赢下遭遇战'],
      sandbox_architect: ['规则造物主', '启用至少 1 项自定义变异规则并赢下遭遇战'],
    },
    brand: '未来战争',
    topScore: '战况',
    topHome: '基地',
    topTechTree: '科技树',
    tabs: { buildings: '建筑', infantry: '步兵', vehicles: '载具', tech: '科技' },
    setQuality: '画质预设',
    qualityBtns: { high: '高画质', medium: '中画质', low: '流畅' },
    setFps: '显示帧率 / 画质',
    setColorblind: '色弱友好 / 高对比阵营色',
    setTod: '天时光线',
    todBtns: { dawn: '晨光', day: '晴昼', dusk: '暮色', night: '夜战' },
    setWeather: '战场天气',
    weatherBtns: { clear: '晴朗', mist: '晨雾', rain: '雷雨', snow: '飘雪' },
    setSfx: '音效',
    setMusic: '音乐',
    setVoice: 'EVA 与部队无线电语音',
    setMute: '静音（M）',
    setLang: '界面与语音',
    setOps: '操作与存档',
    setEdgeScroll: '屏幕边缘滚屏',
    setCamSpeed: '镜速',
    saveBtn: '💾 保存战局',
    loadBtn: '📂 读取战局',
    keybindsBtn: '⌨ 自定义快捷键',
    reopenOnboard: '🎓 重开新手 90 秒引导',
    leaveBtn: '结束本局，返回部署',
    keybindTitle: '自定义快捷键',
    keybindHint: '点击任意按键后按下新字母键即可改键（冲突键自动对调；1–9 保留给战术编队）',
    keybindReset: '恢复默认',
    keybindPresetStd: '未来战争标准',
    keybindPresetClassic: '经典 RTS 预设',
    keybindPress: '请按键…',
    onboardHeader: (i, tot) => `新手特训 · ${i} / ${tot}`,
    onboardSkip: '跳过',
    onboardDone: '完成特训 · 领取 $300',
    onboardSteps: {
      select_move: ['① 移屏、框选与调兵', '用方向键 / 鼠标中键拖动 / 屏幕边缘移动视角；左键框选部队，右键地面移动或攻击敌军。', '提示：按 A 攻击移动 · 滚轮缩放视角 · 空格跳转最新警报'],
      produce_build: ['② 建造设施与扩军', '点击右侧建造栏建造电厂/兵营或生产坦克，建筑就绪后点空地或按 L 部署。', '快捷键：B/N/C/K 切建造页 · Shift ×5 · 顶栏「⚙ 副官」自动补电补矿'],
      cast_skill: ['③ 释放指挥官技能', '点击底部技能槽或按 F2 / Z / W 释放一次卫星扫描、空降或英雄大招。', '技能冷却免费循环，团战前先手收益极高'],
      surge_finish: ['④ 击杀连破与战术狂热', '击毁敌军触发连杀悬赏并充能「战术狂热」，满格后按 T 激活全军 10 秒超频爆发！', '特训完成奖励：+$300 战区启动经费'],
    },
    restartBtn: '再来一局',
    backBtn: '返回部署',
    nextMissionBtn: '进入下一幕 →',
    surgeName: '战术狂热',
  },
  en: {
    langBtn: 'EN / 中',
    langTitle: 'Switch UI & Voice Language (Current: English)',
    replayBtn: '🎬 REPLAYS',
    arenaBtn: '🤖 AGENT ARENA',
    arenaTitle: 'AGENT ARENA · MCP & REST API',
    arenaTabRooms: '⚔ Rooms & Quick Launch',
    arenaTabApi: '🔌 MCP / REST API Guide',
    arenaOfflineText: 'Start the local Arena server to connect MCP / API agents and watch live in 3D:',
    arenaCopyCmd: '📋 Copy Cmd',
    arenaPresetTitle: 'Quick Launch (Human vs Agent / Model Duel / 2v2 Co-op)',
    arenaPresets: {
      human_vs_agent: ['⚔ Human vs Agent', 'Command Blue against an MCP/API Agent'],
      agent_vs_agent: ['👁 Spectate · Agent vs Agent', 'Watch two AI Agents battle live in 3D'],
      agent_vs_ai: ['🤖 Agent vs Built-in AI', 'Benchmark an external Agent vs Game AI'],
      coop_2v2: ['🛡 2v2 Human + Agent', 'Team up with an AI Agent vs 2 Red AIs'],
      ffa_4p: ['🔥 4P Agent Battle Royale', '4 independent AI Agents clash in 3D FFA'],
      human_ffa_4p: ['👑 Human 4P FFA Chaos', 'Outlast 3 rival AI Agents in a 4-way brawl'],
    },
    arenaModeOpts: { classic: 'Classic', apex: 'Apex Mechs', blitz: 'Blitz', rift: 'Star Rift' },
    arenaDemoBots: 'Auto-attach Demo API Bots',
    arenaDoctrines: 'Enable Sub-Faction Generals',
    arenaChaosWatch: '🎲 Surprise Chaos · 3D Spectate',
    arenaChaosPlay: '🎲 Surprise Chaos · Play Live',
    arenaShowdowns: {
      royale_heroes: '🔥 4P Hero Royale',
      doomsday_storm: '☢ Doomsday Superstorm',
      ace_prototypes: '🛸 Ace Prototype Clash',
    },
    arenaRoomsTitle: 'Active Arena Matches',
    arenaMcpHttpTitle: '① Streamable HTTP MCP (Claude / Cursor / Codex / Antigravity)',
    arenaMcpStdioTitle: '② Stdio MCP Local Process (scripts/mcp-server.mjs)',
    arenaRestTitle: '③ REST API & Standalone Demo Bot (Any Language / LLM / RL)',
    arenaCopy: '📋 Copy',
    lanBtn: '🌐 MULTIPLAYER',
    lanTitle: 'MULTIPLAYER · P2P & LAN',
    lanTabP2p: '⚡ Serverless WebRTC P2P (Direct Browser)',
    lanTabWs: '🌐 LAN / Relay Server (2–8 Seats)',
    p2pTip: 'Zero server or CLI required! Host generates a ?p2p= invite link; friend opens it and sends back the FWA1 answer code for direct browser 1v1 / 2v2 co-op.',
    p2pPresetLbl: 'Match Setup',
    p2pMapLbl: 'Map',
    p2pModeLbl: 'Mode',
    p2pStatusLbl: 'Status',
    p2pHostCardTitle: '① Host Room (Generate Invite Link)',
    p2pJoinCardTitle: '② Join Friend (Open Link or Paste Code)',
    p2pHostBtn: '⚡ Create P2P Invite',
    p2pCopyLinkBtn: '📋 Copy Invite Link',
    p2pOfferOutPh: 'Click above to generate an FWP1:... invite code',
    p2pAnswerInPh: 'Paste your friend\'s FWA1:... answer code',
    p2pConnectAnswerBtn: '🔗 Complete Handshake',
    p2pOfferInPh: 'Paste host link or FWP1:... invite code',
    p2pJoinBtn: 'Accept Invite',
    p2pAnswerOutPh: 'FWA1:... answer code appears here—copy and send to Host',
    p2pCopyAnswerBtn: '📋 Copy Answer Code for Host',
    p2pResetBtn: 'Reset Link',
    p2pStartBtn: '⚔ Launch P2P Match',
    p2pPresetOpts: { coop2v2: '2v2 Co-op vs Bots', duel: '1v1 Direct Duel', skirmish4: '4-Way Mixed FFA' },
    p2pMapOpts: { urban: 'Urban Ruins', arctic: 'Arctic Citadel', standard: 'Mining Basin', river: 'River Valley', maze: 'Basalt Canyon', plains: 'War Plains' },
    p2pModeOpts: { classic: 'Classic', apex: 'Apex Mechs', blitz: 'Blitz', fast: 'Blitz', rift: 'Star Rift' },
    lanConnect: 'Connect',
    lanNick: 'Callsign',
    lanJoinPlaceholder: '4-char Room Code',
    lanJoin: 'Join Room',
    lanPresetTitle: 'Quick-Create LAN Room (Mix Humans & AI Bots)',
    lanRoomsTitle: 'Active LAN Rooms',
    lanRefresh: '↻ Refresh',
    lanCopyUrl: '📋 Copy LAN Invite Link',
    lanLeave: 'Leave Room',
    lanAddBot: '+ Add AI Bot',
    lanAddOpen: '+ Add Open Slot',
    lanChatPlaceholder: 'Pre-match tactical chat (Enter to send)',
    lanSend: 'Send',
    lanStart: 'Launch LAN Match',
    lanPresets: {
      duel: ['⚔ 1v1 LAN Duel', '2 Humans head-to-head'],
      coop2v2: ['🛡 2v2 Co-op vs Bots', '2 Humans vs 2 AI Bots'],
      skirmish4: ['🔥 4-Way Mixed FFA', '2 Humans + 2 AI Bots'],
      war8: ['💥 4v4 Epic LAN War', '2 Humans + 6 AI Bots'],
    },
    replayTitle: 'TACTICAL REPLAY ARCHIVE',
    importReplayBtn: 'LOAD CODE',
    replayCodePlaceholder: 'Paste FW1:... replay share code',
    watchReplayBtn: '🎬 WATCH REPLAY',
    rewindTurnBtn: '⚡ REWIND TURNING POINT',
    copyReplayBtn: '📋 COPY CODE',
    exportPosterBtn: '📸 EXPORT PNG',
    glBannerTitle: '⚠ WebGL Context Interrupted — Recovering 3D Renderer…',
    glBannerDesc: 'Match automatically paused to protect state. Reload if recovery does not finish shortly.',
    glReloadBtn: 'RELOAD THEATER',
    rpActionBtn: '⚔ ACTION',
    rpTakeoverBtn: '⚡ TAKE COMMAND',
    rpCopyBtn: '📋 SHARE',
    rpExitBtn: 'EXIT',
    nextWaveBtn: '⚡ NEXT WAVE +$250',
    careerSurvivalTitle: 'ENDLESS SURVIVAL HIGH SCORES',
    manualBtn: 'FIELD MANUAL',
    careerLabel: (n, total, wins, merit = 0) => `★ TALENTS ${n}/${total}${merit > 0 ? ` · ⚡${merit}` : wins ? ` · ${wins}W` : ''}`,
    secMode: 'OPERATION MODE',
    moreModesLabel: 'MORE MODES · STAR RIFT / APEX / BLITZ',
    secCampaign: 'CAMPAIGN BRIEFING',
    secMap: 'THEATER OF WAR',
    secFaction: 'COMMAND FACTION',
    secDiff: 'AI DIFFICULTY',
    rosterBtn: 'ROSTER & TEAMS',
    rulesSummary: 'ADVANCED RULES',
    fundLabel: 'STARTING FUNDS',
    graceLabel: 'FIRST WAVE',
    graceOpts: { '0': 'INSTANT', '1': 'STANDARD', '1.6': 'DELAYED' },
    rivalLabel: 'RIVAL AI',
    rivalOpts: {
      auto: ['🎲 Random', 'Assign rival AI general deterministically from seed'],
      iron: ['🛡 Iron', 'Heavy tank columns & relentless frontal armor pushes'],
      guerrilla: ['🗡 Raider', 'Harvester raids, amphibious landings & bunker rush'],
      tech: ['💎 Tech', 'Fast radar/reactor tech rush, artillery & superweapons'],
      air: ['✈ Sky', 'Drone wings, Kirov dreadnoughts & aerial supremacy'],
    },
    mutatorsLabel: 'MUTATORS',
    seedLabel: 'MAP SEED',
    seedPlaceholder: 'Random Seed',
    rollSeedBtn: '🎲 ROLL',
    copySeedBtn: '🔗 COPY SEED LINK',
    mutatorOpts: {
      rich_ore: ['⛏ Rich Ore ×1.5', 'All ore harvest yield ×1.50 for faster economy'],
      fast_build: ['⚡ Turbo Build', 'Structure & unit production speed ×1.60'],
      lethal: ['💥 Lethal ×1.35', 'All weapon damage ×1.35 — sharp micro decides fights'],
      no_super: ['🚫 No Superweapons', 'Disable Ion Cannon & Nuke — pure tactical combat'],
      double_funds: ['💰 2× Funds', 'Double starting credits for every commander'],
      no_fog: ['👁 Reveal Map', 'Remove Fog of War for open-map tactics & sandbox testing'],
      crate_rain: ['📦 Crate Rain', '2.5× faster tactical crate drops (up to 5 active) — frantic midfield brawls'],
      hero_brawl: ['👑 Hero Vanguard', 'Every commander starts with their faction Legendary Hero (Vanguard / Volkov) on the field'],
      sudden_tech: ['🚀 Tech Rush', '+$3,000 bonus & pre-built Barracks + Radar — jump straight into high-tech warfare'],
      super_frenzy: ['☢ Superweapon Chaos', 'Ion Cannon & Nuke unlocked at start with 60s cooldown (first strike ready at 45s)'],
      proto_war: ['🛸 Prototype War', 'Every commander starts with a stolen cross-faction flagship prototype for wild mixed-tech battles!'],
      storm_front: ['🌪 Storm Front', 'Alternating Ion Storms (+15% energy DMG) & Polar Blizzards (-2 vision) strike any map every 50s!'],
      ace_mania: ['★ Ace Mania ×2 XP', 'All combat units spawn at ★Lv1 Veteran with 2× XP gain — rapid Lv3 Ace promotions & auto-repair!'],
    },
    chaosSkirmishTitle: '🎲 CHAOS SKIRMISH',
    chaosSkirmishSub: 'Random Map + Fun Mutators 1-Click Launch',
    modes: {
      classic: ['CLASSIC RTS', 'BASE WARFARE'],
      rift: ['STAR RIFT', 'DOMINATION'],
      campaign: ['CAMPAIGN', 'STORY OPS'],
      survival: ['SURVIVAL', 'ROGUELIKE'],
      apex: 'APEX',
      blitz: 'BLITZ',
      standoff: 'HEAVY',
      neutral: 'OUTPOSTS',
    },
    missions: {
      first_contact: ['PROLOGUE', 'FIRST CONTACT', '3-Min · Hot Drop', 'Fast 3-minute opening blitz: lead Prism Vanguard, Flamers & Engineer to torch bunkers, salvage wrecks, and crush the Soviet outpost!'],
      bridge_hold: ['ACT I', 'MISTY BRIDGE', 'Valley · Mist → Storm', 'Hold the twin valley bridges, push across with orbital reinforcements, and destroy the Soviet command base.'],
      obsidian_core: ['ACT II', 'OBSIDIAN CORE', 'Canyon · Night Raid', 'Strike the volcanic canyon nuclear grid to shut down Tesla defenses and shatter Marshal Volkov\'s siege.'],
      urban_purge: ['ACT III', 'URBAN PURGE', 'Ruins · Storm Siege', 'Storm rain-drenched downtown ruins with Flamers & Snipers to clear Soviet garrisoned crossroads bunkers.'],
      orbital_endgame: ['ACT IV', 'ORBITAL DAWN', 'Plains · Night → Dawn', 'Break the Kirov & Carrier blockade in a night-to-dawn clash with Lv3 Ace Titans and orbital superweapons.'],
      arctic_citadel: ['ACT V', 'ARCTIC CITADEL', 'Glacier · Snow Finale', 'Assail Marshal Volkov\'s snow-bound glacier fortress with Ace Carriers, Titans, and Orbital Ion Strikes.'],
    },
    modeDescs: {
      rift: 'Control shifting Star Rifts with ground forces (+1 pt/s, first to 75 wins). Pilot the Falcon hero commander with Blink, Aegis Field, and Star Nova.',
      campaign: 'Six-mission playable story campaign (Prologue + Acts I–V) with live weather shifts, orbital drops, tactical choices, and boss counterattacks.',
      survival: 'Defend your base against endless escalating waves & Boss dreadnoughts. Clear each wave to draft permanent roguelike perks!',
      apex: 'Flagship showdown: start with orbital-dropped Titans, Apocalypses, Carriers & superweapons unlocked at 45s.',
      classic: 'Classic base-building RTS: harvest ore, climb the tech tree, and wipe out all enemy structures.',
      blitz: 'High-tempo skirmish with accelerated production and early pressure waves.',
      standoff: 'Heavy armor warfare with generous funding and fortified defenses.',
      neutral: 'Contest neutral tech outposts and supply depots across the map for economic dominance.',
    },
    maps: { standard: 'MINING BASIN', river: 'RIVER VALLEY', maze: 'VOLCANIC MAZE', plains: 'OPEN PLAINS', urban: 'URBAN RUINS', arctic: 'ARCTIC CITADEL' },
    factions: { player: 'ALLIES · PRECISION TECH', enemy: 'SOVIET · HEAVY TESLA' },
    diffs: { easy: 'EASY', normal: 'NORMAL', hard: 'HARD' },
    startDeploy: 'DEPLOY NOW',
    startSpectate: 'SPECTATE',
    prologueSpotTag: '⚡ NEW COMMANDER',
    prologueSpotTitle: '3-Min Prologue "First Contact"',
    prologueSpotGo: 'PLAY NOW →',
    startAct: act => `LAUNCH · ${act}`,
    resumeLabel: '↻ RESUME SAVED MATCH',
    preloadLoading: (d, tot) => `LOADING PBR ASSETS ${d}/${tot}`,
    preloadReady: 'PBR ASSETS READY · OFFLINE PLAYABLE',
    dragHint: '↻ DRAG 360° INSPECT',
    statLabels: ['ARMOR', 'FIREPOWER', 'MOBILITY', 'RANGE'],
    showcaseTabs: { falcon: 'FALCON', prism: 'PRISM', titan: 'TITAN', gunship: 'GUNSHIP', apoc: 'APOCALYPSE', kirov: 'KIROV', carrier: 'CARRIER' },
    showcase: {
      falcon: f => f === 'enemy'
        ? ['XF–01R  /  CRIMSON FALCON', 'CRIMSON FALCON', 'PHASE BLINK  /  AEGIS FIELD  /  STAR NOVA', [74, 82, 96, 78]]
        : ['XF–01  /  FALCON', 'FALCON COMMANDER', 'PHASE BLINK  /  AEGIS FIELD  /  STAR NOVA', [74, 82, 96, 78]],
      prism: () => ['PT–12  /  PRISM LANCE', 'PRISM REFRACTION TANK', 'FOCUSED LENS BEAM  /  SIEGE BREAKER  /  LV3 TRIPLE HELIX', [58, 92, 66, 94]],
      titan: () => ['MK–IV  /  AEGIS TITAN', 'AEGIS TITAN MECH', 'PLASMA BLADES  /  HOLO SHIELD  /  [W] RAIL PIERCE', [96, 95, 52, 88]],
      gunship: () => ['GS–09  /  DAWN GUNSHIP', 'DAWN PLASMA GUNSHIP', '220 DEFLECTOR SHIELD  /  AIR & GROUND  /  [W] PLASMA BROADSIDE', [82, 92, 86, 84]],
      apoc: () => ['HV–09  /  APOCALYPSE', 'APOCALYPSE QUAD-TANK', 'THERMAL LOCK  /  180MM TWIN CANNON  /  [W] FUSION RUSH', [100, 94, 46, 82]],
      kirov: () => ['KZ–77  /  KIROV DREADNOUGHT', 'KIROV AIRSHIP', 'SHARK HULL  /  TESLA SPINE  /  CARPET BOMBING', [98, 98, 34, 60]],
      carrier: () => ['CVN–X  /  METEOR CARRIER', 'METEOR SKY CARRIER', 'FORCE HANGAR  /  6 STEALTH DRONES  /  [W] SWARM STRIKE', [88, 92, 58, 100]],
    },
    careerTitle: 'TALENT WORKSHOP & MEDALS',
    careerTalentsTitle: 'COMMANDER TALENT TREE (SOLO / CAMPAIGN / SURVIVAL · FREE RESET)',
    careerMeritLabel: 'WAR MERIT',
    resetTalentsBtn: '↺ FREE RESET',
    dailyBadge: '📅 DAILY CHALLENGE',
    dailyLaunch: 'DEPLOY →',
    careerActsTitle: '6-OP CAMPAIGN CLEAR RANKS',
    careerMedalsTitle: 'THEATER ACHIEVEMENTS',
    careerBackupTitle: 'COMMANDER ARCHIVE BACKUP (MEDALS / TALENTS / CAMPAIGN)',
    exportProfileBtn: '📋 EXPORT BACKUP CODE',
    importProfileBtn: '📂 RESTORE',
    profileCodePlaceholder: 'Paste FWP_PROF1:... backup code',
    careerStats: ['MATCHES', 'VICTORIES', 'WIN RATE', 'BEST COMBO'],
    careerCleared: 'CLEARED',
    careerPending: 'READY',
    medals: {
      first_win: ['FIRST VICTORY', 'Win any skirmish or campaign battle'],
      ace_rank: ['BATTLE ACE', 'Promote any unit to Lv3 Elite Ace in a match'],
      combo_king: ['STEEL TIDE', 'Reach a ×5 Kill Combo streak in one battle'],
      prologue_clear: ['FIRST CONTACT', 'Clear Prologue: First Contact'],
      act1_clear: ['BRIDGEHEAD', 'Clear Campaign Act I: Misty Bridge'],
      act2_clear: ['CORE BREAKER', 'Clear Campaign Act II: Obsidian Core'],
      campaign_all: ['TRILOGY MARSHAL', 'Clear Classic Campaign Acts I–III'],
      urban_clear: ['URBAN BREACHER', 'Clear Campaign Act III: Urban Purge'],
      arctic_clear: ['ICEBREAKER', 'Clear Campaign Act V: Arctic Citadel'],
      grand_campaign: ['GRAND MARSHAL', 'Clear all 6 Campaign Operations'],
      s_legend: ['S-RANK LEGEND', 'Earn an S-Rank Commander Rating'],
      survival_5: ['BASTION WARDEN', 'Survive 5 waves in Endless Survival'],
      prism_architect: ['PRISM ARCHITECT', 'Win a match constructing Allied Prism Towers'],
      tesla_master: ['TESLA OVERLORD', 'Win a match commanding Soviet forces or Tesla units'],
      storm_commander: ['STORM COMMANDER', 'Win a skirmish in Arctic Citadel or Basalt Canyon dynamic weather'],
      sandbox_architect: ['SANDBOX ARCHITECT', 'Win a skirmish with at least 1 Custom Mutator active'],
    },
    brand: 'FUTURE WAR',
    topScore: 'STATUS',
    topHome: 'BASE',
    topTechTree: 'TREE',
    tabs: { buildings: 'BUILD', infantry: 'INFANTRY', vehicles: 'ARMOR', tech: 'TECH' },
    setQuality: 'GRAPHICS PRESET',
    qualityBtns: { high: 'HIGH', medium: 'MEDIUM', low: 'FAST' },
    setFps: 'Show FPS / Quality',
    setColorblind: 'Colorblind High-Contrast Mode',
    setTod: 'TIME OF DAY',
    todBtns: { dawn: 'DAWN', day: 'DAY', dusk: 'DUSK', night: 'NIGHT' },
    setWeather: 'WEATHER',
    weatherBtns: { clear: 'CLEAR', mist: 'MIST', rain: 'STORM', snow: 'SNOW' },
    setSfx: 'SFX',
    setMusic: 'BGM',
    setVoice: 'EVA & Unit Radio Voices',
    setMute: 'Mute All (M)',
    setLang: 'UI & Voice',
    setOps: 'CONTROLS & SAVE',
    setEdgeScroll: 'Edge Screen Scroll',
    setCamSpeed: 'Cam',
    saveBtn: '💾 Save Match',
    loadBtn: '📂 Load Save',
    keybindsBtn: '⌨ Custom Keybinds',
    reopenOnboard: '🎓 Replay 90s Training',
    leaveBtn: 'Abort Match · Return to Lobby',
    keybindTitle: 'CUSTOM KEYBINDS',
    keybindHint: 'Click any binding and press a letter key to remap (conflicts auto-swap; 1–9 reserved for control groups).',
    keybindReset: 'Reset Defaults',
    keybindPresetStd: 'Standard Layout',
    keybindPresetClassic: 'Classic RTS Layout',
    keybindPress: 'Press key…',
    onboardHeader: (i, tot) => `TACTICAL DRILL · ${i} / ${tot}`,
    onboardSkip: 'SKIP',
    onboardDone: 'COMPLETE DRILL · +$300',
    onboardSteps: {
      select_move: ['① Pan, Select & Command', 'Pan camera with Arrow keys / Middle-drag / Screen edges; drag-select units & right-click to move or attack.', 'Tips: [A] Attack-Move · Scroll to zoom · [Space] jump to alert'],
      produce_build: ['② Construct & Expand', 'Use the right build panel to construct buildings or tanks; click ground or press [L] to place.', 'Hotkeys: [B/N/C/K] Tabs · Shift ×5 · Top [⚙ AUTO] Logistics'],
      cast_skill: ['③ Cast Tactical Powers', 'Trigger a Commander Power or Hero Ultimate via the bottom dock or [F2 / Z / W].', 'Free cooldown abilities swing early skirmishes'],
      surge_finish: ['④ Kill Streaks & Surge', 'Destroy enemies for combo bounties and charge Tactical Surge — press [T] at 100%!', 'Completion Bonus: +$300 War Funds'],
    },
    restartBtn: 'REMATCH',
    backBtn: 'LOBBY',
    nextMissionBtn: 'NEXT ACT →',
    surgeName: 'TACTICAL SURGE',
  },
};

let currentLang = 'zh';

export function normalizeLang(lang) {
  return lang === 'en' ? 'en' : 'zh';
}

export function getLang() {
  return currentLang;
}

export function setLang(lang) {
  currentLang = normalizeLang(lang);
  return currentLang;
}

export function dict(lang = currentLang) {
  return I18N[normalizeLang(lang)] || I18N.zh;
}

export function isEn(lang = currentLang) {
  return normalizeLang(lang) === 'en';
}

export function locItemName(id, fallback = '', en = isEn()) {
  if (!en) return fallback || id;
  return EN_ITEMS[id] || fallback || id;
}

export function locUpgradeDesc(id, fallback = '', en = isEn()) {
  if (!en) return fallback;
  return EN_UPGRADE_DESC[id] || fallback;
}

export function locPower(power, en = isEn()) {
  if (!power || !en) return power;
  const loc = EN_POWERS[power.id];
  return loc ? { ...power, name: loc.name, desc: loc.desc } : power;
}

export function locHeroSkill(unitType, spec, en = isEn()) {
  if (!spec || !en) return spec;
  const loc = EN_HERO_SKILLS[unitType];
  return loc ? { ...spec, name: loc.name, desc: loc.desc } : spec;
}

export function locModule(id, mod) {
  if (!mod || !isEn()) return mod;
  const en = EN_MODULES[id];
  return en ? { ...mod, name: en.name, tag: en.tag, desc: en.desc } : mod;
}

export function locModeName(modeKey, fallback = '', en = isEn()) {
  if (!en) return fallback;
  return EN_MODES[modeKey] || fallback;
}

export function locMapName(mapKey, fallback = '', en = isEn()) {
  if (!mapKey) return fallback || '';
  const d = dict(en ? 'en' : 'zh');
  return d.p2pMapOpts?.[mapKey] || d.maps?.[mapKey] || fallback || mapKey;
}

export function locDiffName(diffKey, fallback = '') {
  if (!isEn()) return fallback;
  return I18N.en.diffs[diffKey] || fallback;
}

export function locArmor(armor, en = isEn()) {
  if (!en) return { light: '轻甲', heavy: '重甲', air: '空中', building: '建筑' }[armor] || armor;
  return EN_ARMOR[armor] || armor;
}

export function locStance(stance) {
  if (!isEn()) {
    return { hold: '固守', guard: '警戒', patrol: '巡逻', escort: '护航', forceFire: '💣 强制炮击', reverse: '⏪ 倒车', hijack: '⚡ 劫车', attackmove: '攻击移动', attack: '攻击', attackBridge: '轰炸大桥', garrison: '进驻堡垒', embark: '登艇', fieldRepair: '战地焊修', move: '移动', harvest: '采矿', capture: '占领' }[stance] || stance;
  }
  return EN_STANCES[stance] || stance;
}

export function locBossLine(unitType, fallback) {
  if (!isEn()) return fallback;
  return EN_BOSS_LINES[unitType] || fallback;
}

export function locRankLabel(zhLabel, en = isEn()) {
  if (!en) return zhLabel;
  return EN_RANKS[zhLabel] || zhLabel;
}

export function locText(zhText, en = isEn()) {
  if (!en) return zhText;
  return translateZhToEn(zhText);
}

export function locSurvivalPerk(opt) {
  if (!opt || !isEn()) return opt;
  const en = EN_SURVIVAL_PERKS[opt.id];
  if (en) return { ...opt, tag: en.tag, name: en.name, desc: en.desc };
  return {
    ...opt,
    tag: opt.tagEn || locText(opt.tag || ''),
    name: opt.nameEn || locText(opt.name || ''),
    desc: opt.descEn || locText(opt.desc || ''),
  };
}

export function refreshHelpManual(lang = currentLang, keys = {}, doc = typeof document !== 'undefined' ? document : null) {
  const card = doc?.querySelector?.('#helpPanel .help-card');
  if (!card) return;
  const riftHidden = doc.getElementById('riftHelp')?.hidden;
  const norm = normalizeLang(lang);
  const manual = RED_ALERT_MANUAL[norm] || RED_ALERT_MANUAL.zh;
  const closeLabel = norm === 'en' ? 'Close [Esc / F1]' : '关闭 [Esc / F1]';
  const riftSec = norm === 'en'
    ? `<div id="riftHelp" class="help-sec" hidden><h4>Star-Core Rift Mode</h4><ul><li><kbd>Z</kbd> Blink / Recall · <kbd>W</kbd> Energy Field · <kbd>Tab</kbd> Star Nova · <kbd>U</kbd> Rally All · <kbd>J</kbd> Focus Falcon</li></ul></div>`
    : `<div id="riftHelp" class="help-sec" hidden><h4>星核争夺模式</h4><ul><li><kbd>Z</kbd> 相位折跃/回溯 · <kbd>W</kbd> 护盾力场 · <kbd>Tab</kbd> 星穹裂变 · <kbd>U</kbd> 全军集结 · <kbd>J</kbd> 选中白隼</li></ul></div>`;
  card.innerHTML = `${renderStructuredManualHtml(manual)}${riftSec}<div class="help-foot"><button id="closeHelp" type="button">${closeLabel}</button></div>`;
  bindManualTabs(card);
  const closeBtn = doc.getElementById('closeHelp');
  const panel = doc.getElementById('helpPanel');
  if (closeBtn && panel) closeBtn.onclick = () => panel.classList.add('hidden');
  const riftHelp = doc.getElementById('riftHelp');
  if (riftHelp && riftHidden !== undefined) riftHelp.hidden = riftHidden;
}

function setText(el, text) {
  if (el && text !== undefined) el.textContent = text;
}

function setLabelKeepInput(inputId, text, doc) {
  const inp = doc.getElementById(inputId);
  const label = inp?.parentElement;
  if (!label) return;
  for (const node of [...label.childNodes]) {
    if (node.nodeType === 3) node.remove();
  }
  label.appendChild(doc.createTextNode(` ${text}`));
}

export function applyDomLanguage(lang = currentLang, doc = typeof document !== 'undefined' ? document : null) {
  const L = normalizeLang(lang);
  currentLang = L;
  if (!doc) return L;
  const d = I18N[L];
  if (doc.documentElement) doc.documentElement.lang = L === 'en' ? 'en' : 'zh-CN';

  // Lobby tools
  const langBtn = doc.getElementById('langBtn');
  if (langBtn) { langBtn.textContent = d.langBtn; langBtn.title = d.langTitle; }
  const setLangBtn = doc.getElementById('setLangBtn');
  if (setLangBtn) setLangBtn.textContent = L === 'en' ? 'English ⇄ 中文' : '中文 ⇄ English';
  const manualBtn = doc.getElementById('manualBtn');
  if (manualBtn) {
    const svg = manualBtn.querySelector('svg');
    manualBtn.textContent = '';
    if (svg) manualBtn.appendChild(svg);
    manualBtn.appendChild(doc.createTextNode(d.manualBtn));
  }

  // Section headings via data-i18n
  for (const el of doc.querySelectorAll('[data-i18n]')) {
    const key = el.dataset.i18n;
    if (typeof d[key] === 'string') el.textContent = d[key];
  }

  // Mode buttons
  for (const btn of doc.querySelectorAll('.mode-btn[data-mode]')) {
    const entry = d.modes[btn.dataset.mode];
    if (Array.isArray(entry)) {
      const b = btn.querySelector('b');
      if (b) {
        setText(b, entry[0]);
        setText(btn.querySelector('small'), entry[1]);
      } else {
        btn.textContent = entry[0];
      }
    } else if (typeof entry === 'string') {
      btn.textContent = entry;
    }
  }

  // Mission cards
  for (const btn of doc.querySelectorAll('.mission-btn[data-mission]')) {
    const entry = d.missions[btn.dataset.mission];
    if (entry) {
      setText(btn.querySelector('span'), entry[0]);
      setText(btn.querySelector('b'), entry[1]);
      setText(btn.querySelector('small'), entry[2]);
    }
  }

  // Maps (preserve preview <canvas>)
  for (const btn of doc.querySelectorAll('.map-btn[data-map]')) {
    const label = d.maps[btn.dataset.map];
    if (!label) continue;
    const cv = btn.querySelector('canvas');
    btn.textContent = '';
    if (cv) btn.appendChild(cv);
    btn.appendChild(doc.createTextNode(label));
  }

  // Factions (preserve diamond <i>)
  for (const btn of doc.querySelectorAll('.faction-btn[data-faction]')) {
    const label = d.factions[btn.dataset.faction];
    if (!label) continue;
    const dot = btn.querySelector('i');
    btn.textContent = '';
    if (dot) btn.appendChild(dot);
    btn.appendChild(doc.createTextNode(label));
  }

  // Difficulty (preserve bars <i>)
  for (const btn of doc.querySelectorAll('.diff-btn[data-diff]')) {
    const label = d.diffs[btn.dataset.diff];
    if (!label) continue;
    const bars = btn.querySelector('i');
    btn.textContent = '';
    if (bars) btn.appendChild(bars);
    btn.appendChild(doc.createTextNode(label));
  }

  // Grace buttons
  for (const btn of doc.querySelectorAll('.grace-btn[data-grace]')) {
    setText(btn, d.graceOpts[btn.dataset.grace]);
  }
  // V108 Rival AI General quick-selector
  for (const btn of doc.querySelectorAll('.rival-btn[data-rival]')) {
    const entry = d.rivalOpts?.[btn.dataset.rival];
    if (entry) {
      setText(btn, entry[0]);
      btn.title = entry[1];
    }
  }
  // V98 Skirmish Mutators & Seed Share controls
  for (const btn of doc.querySelectorAll('.mut-btn[data-mut]')) {
    const entry = d.mutatorOpts?.[btn.dataset.mut];
    if (entry) {
      setText(btn, entry[0]);
      btn.title = entry[1];
    }
  }
  const seedInp = doc.getElementById('seedInput');
  if (seedInp && d.seedPlaceholder) seedInp.placeholder = d.seedPlaceholder;
  const rollSeedEl = doc.getElementById('rollSeedBtn');
  if (rollSeedEl) {
    setText(rollSeedEl, d.rollSeedBtn);
    rollSeedEl.title = isEn() ? 'Roll a fresh 6-digit deterministic map seed' : '随机生成新的 6 位战局种子';
  }
  setText(doc.getElementById('copySeedBtn'), d.copySeedBtn);
  setText(doc.getElementById('chaosSkirmishTitle'), d.chaosSkirmishTitle);
  setText(doc.getElementById('chaosSkirmishSub'), d.chaosSkirmishSub);

  // Showcase switcher tabs & drag hint
  for (const btn of doc.querySelectorAll('.sc-btn[data-showcase]')) {
    setText(btn, d.showcaseTabs[btn.dataset.showcase]);
  }
  setText(doc.querySelector('.craft-drag-hint'), d.dragHint);
  setText(doc.getElementById('resumeLabel'), d.resumeLabel);

  // Career dialog headings
  setText(doc.getElementById('careerTitle'), d.careerTitle);
  setText(doc.getElementById('careerTalentsTitle'), d.careerTalentsTitle);
  setText(doc.getElementById('resetTalentsBtn'), d.resetTalentsBtn);
  setText(doc.getElementById('exportProfileBtn'), d.exportProfileBtn);
  setText(doc.getElementById('importProfileBtn'), d.importProfileBtn);
  const pcInp = doc.getElementById('profileCodeInput');
  if (pcInp && d.profileCodePlaceholder) pcInp.placeholder = d.profileCodePlaceholder;

  // Topbar, Settings, Sidebar tabs, Debrief buttons
  setText(doc.querySelector('#topbar .brand'), d.brand);
  setText(doc.getElementById('homeBtn'), d.topHome);
  setText(doc.getElementById('techTreeBtn'), d.topTechTree);
  for (const b of doc.querySelectorAll('.q-btn[data-quality]')) setText(b, d.qualityBtns[b.dataset.quality]);
  for (const b of doc.querySelectorAll('.q-btn[data-tod]')) setText(b, d.todBtns[b.dataset.tod]);
  for (const b of doc.querySelectorAll('.q-btn[data-weather]')) setText(b, d.weatherBtns[b.dataset.weather]);
  setLabelKeepInput('fpsChk', d.setFps, doc);
  setLabelKeepInput('colorblindChk', d.setColorblind, doc);
  setLabelKeepInput('voiceChk', d.setVoice, doc);
  setLabelKeepInput('muteChk', d.setMute, doc);
  setLabelKeepInput('edgeScrollChk', d.setEdgeScroll, doc);
  setText(doc.getElementById('saveGameBtn'), d.saveBtn);
  setText(doc.getElementById('loadGameBtn'), d.loadBtn);
  setText(doc.getElementById('keybindsBtn'), d.keybindsBtn);
  setText(doc.getElementById('reopenOnboardBtn'), d.reopenOnboard);
  setText(doc.getElementById('leaveBtn'), d.leaveBtn);
  setText(doc.getElementById('keybindTitle'), d.keybindTitle);
  setText(doc.getElementById('keybindHint'), d.keybindHint);
  setText(doc.getElementById('resetKeybindsBtn'), d.keybindReset);
  setText(doc.getElementById('presetStdBtn'), d.keybindPresetStd);
  setText(doc.getElementById('presetClassicBtn'), d.keybindPresetClassic);
  setText(doc.getElementById('onboardSkip'), d.onboardSkip);
  setText(doc.getElementById('onboardDone'), d.onboardDone);
  setText(doc.getElementById('restartBtn'), d.restartBtn);
  setText(doc.getElementById('backBtn'), d.backBtn);
  setText(doc.getElementById('nextMissionBtn'), d.nextMissionBtn);
  setText(doc.getElementById('replayBtn'), d.replayBtn);
  setText(doc.getElementById('arenaBtn'), d.arenaBtn);
  setText(doc.getElementById('arenaTitle'), d.arenaTitle);
  setText(doc.getElementById('arenaTabRooms'), d.arenaTabRooms);
  setText(doc.getElementById('arenaTabApi'), d.arenaTabApi);
  setText(doc.getElementById('arenaConnectBtn'), d.lanConnect);
  setText(doc.getElementById('arenaOfflineText'), d.arenaOfflineText);
  setText(doc.getElementById('arenaCopyCmdBtn'), d.arenaCopyCmd);
  setText(doc.getElementById('arenaPresetTitle'), d.arenaPresetTitle);
  setText(doc.getElementById('arenaRoomsTitle'), d.arenaRoomsTitle);
  setText(doc.getElementById('arenaRefreshBtn'), d.lanRefresh);
  setText(doc.getElementById('arenaMcpHttpTitle'), d.arenaMcpHttpTitle);
  setText(doc.getElementById('arenaMcpStdioTitle'), d.arenaMcpStdioTitle);
  setText(doc.getElementById('arenaRestTitle'), d.arenaRestTitle);
  setText(doc.getElementById('arenaCopyMcpHttp'), d.arenaCopy);
  setText(doc.getElementById('arenaCopyMcpStdio'), d.arenaCopy);
  setText(doc.getElementById('arenaCopyRest'), d.arenaCopy);
  setLabelKeepInput('arenaDemoBotsChk', d.arenaDemoBots, doc);
  setLabelKeepInput('arenaDoctrinesChk', d.arenaDoctrines, doc);
  setText(doc.getElementById('arenaChaosWatchBtn'), d.arenaChaosWatch);
  setText(doc.getElementById('arenaChaosPlayBtn'), d.arenaChaosPlay);
  for (const btn of doc.querySelectorAll('.arena-showdown-btn[data-showdown]')) {
    const label = d.arenaShowdowns?.[btn.dataset.showdown];
    if (label) setText(btn, label);
  }
  for (const btn of doc.querySelectorAll('.arena-preset[data-arena-preset]')) {
    const pair = d.arenaPresets?.[btn.dataset.arenaPreset];
    if (!pair) continue;
    setText(btn.querySelector('b'), pair[0]);
    setText(btn.querySelector('small'), pair[1]);
  }
  setText(doc.getElementById('lanBtn'), d.lanBtn);
  setText(doc.getElementById('lanTitle'), d.lanTitle);
  setText(doc.getElementById('lanTabP2p'), d.lanTabP2p);
  setText(doc.getElementById('lanTabWs'), d.lanTabWs);
  setText(doc.getElementById('p2pTip'), d.p2pTip);
  setText(doc.getElementById('p2pPresetLbl'), d.p2pPresetLbl);
  setText(doc.getElementById('p2pMapLbl'), d.p2pMapLbl);
  setText(doc.getElementById('p2pModeLbl'), d.p2pModeLbl);
  setText(doc.getElementById('p2pStatusLbl'), d.p2pStatusLbl);
  setText(doc.getElementById('p2pHostCardTitle'), d.p2pHostCardTitle);
  setText(doc.getElementById('p2pJoinCardTitle'), d.p2pJoinCardTitle);
  setText(doc.getElementById('p2pHostBtn'), d.p2pHostBtn);
  setText(doc.getElementById('p2pCopyLinkBtn'), d.p2pCopyLinkBtn);
  setText(doc.getElementById('p2pConnectAnswerBtn'), d.p2pConnectAnswerBtn);
  setText(doc.getElementById('p2pJoinBtn'), d.p2pJoinBtn);
  setText(doc.getElementById('p2pCopyAnswerBtn'), d.p2pCopyAnswerBtn);
  setText(doc.getElementById('p2pResetBtn'), d.p2pResetBtn);
  setText(doc.getElementById('p2pStartBtn'), d.p2pStartBtn);
  const setPh = (id, ph) => { const el = doc.getElementById(id); if (el && ph) el.placeholder = ph; };
  setPh('p2pOfferOut', d.p2pOfferOutPh);
  setPh('p2pAnswerIn', d.p2pAnswerInPh);
  setPh('p2pOfferIn', d.p2pOfferInPh);
  setPh('p2pAnswerOut', d.p2pAnswerOutPh);
  const setOpts = (selId, map) => {
    const sel = doc.getElementById(selId);
    if (!sel || !map) return;
    for (const opt of sel.options) if (map[opt.value]) opt.textContent = map[opt.value];
  };
  setOpts('p2pPresetSel', d.p2pPresetOpts);
  setOpts('p2pMapSel', d.p2pMapOpts);
  setOpts('p2pModeSel', d.p2pModeOpts);
  setOpts('lanMapSel', d.p2pMapOpts);
  setOpts('lanModeSel', d.p2pModeOpts);
  setOpts('arenaMapSel', d.p2pMapOpts);
  setOpts('arenaModeSel', d.arenaModeOpts);
  setText(doc.getElementById('lanConnectBtn'), d.lanConnect);
  setText(doc.getElementById('lanNickLabel'), d.lanNick);
  const jcInp = doc.getElementById('lanJoinCode');
  if (jcInp) jcInp.placeholder = d.lanJoinPlaceholder;
  setText(doc.getElementById('lanJoinBtn'), d.lanJoin);
  setText(doc.getElementById('lanPresetTitle'), d.lanPresetTitle);
  setText(doc.getElementById('lanRoomsTitle'), d.lanRoomsTitle);
  setText(doc.getElementById('lanRefreshBtn'), d.lanRefresh);
  setText(doc.getElementById('lanCopyUrlBtn'), d.lanCopyUrl);
  setText(doc.getElementById('lanLeaveBtn'), d.lanLeave);
  setText(doc.getElementById('lanAddBotBtn'), d.lanAddBot);
  setText(doc.getElementById('lanAddOpenBtn'), d.lanAddOpen);
  const lcInp = doc.getElementById('lanChatInput');
  if (lcInp) lcInp.placeholder = d.lanChatPlaceholder;
  setText(doc.getElementById('lanChatSendBtn'), d.lanSend);
  setText(doc.getElementById('lanStartBtn'), d.lanStart);
  for (const btn of doc.querySelectorAll('.lan-preset[data-lan-preset]')) {
    const pair = d.lanPresets?.[btn.dataset.lanPreset];
    if (!pair) continue;
    setText(btn.querySelector('b'), pair[0]);
    setText(btn.querySelector('small'), pair[1]);
  }
  setText(doc.getElementById('replayTitle'), d.replayTitle);
  setText(doc.getElementById('importReplayBtn'), d.importReplayBtn);
  const rcInp = doc.getElementById('replayCodeInput');
  if (rcInp) rcInp.placeholder = d.replayCodePlaceholder;
  setText(doc.getElementById('watchReplayBtn'), d.watchReplayBtn);
  setText(doc.getElementById('rewindTurnBtn'), d.rewindTurnBtn);
  setText(doc.getElementById('copyReplayBtn'), d.copyReplayBtn);
  setText(doc.getElementById('exportPosterBtn'), d.exportPosterBtn);
  setText(doc.getElementById('glBannerTitle'), d.glBannerTitle);
  setText(doc.getElementById('glBannerDesc'), d.glBannerDesc);
  setText(doc.getElementById('glReloadBtn'), d.glReloadBtn);
  setText(doc.getElementById('prologueSpotTag'), d.prologueSpotTag);
  setText(doc.getElementById('prologueSpotTitle'), d.prologueSpotTitle);
  setText(doc.getElementById('prologueSpotGo'), d.prologueSpotGo);
  setText(doc.getElementById('rpActionBtn'), d.rpActionBtn);
  setText(doc.getElementById('rpTakeoverBtn'), d.rpTakeoverBtn);
  setText(doc.getElementById('rpCopyBtn'), d.rpCopyBtn);
  setText(doc.getElementById('rpExitBtn'), d.rpExitBtn);
  setText(doc.getElementById('nextWaveBtn'), d.nextWaveBtn);
  setText(doc.getElementById('surgeName'), d.surgeName);

  // V70 全量弹窗英文零残留补齐（席位/组队、联机 P2P/LAN、生涯、录像、快捷键与 aria-label）
  const enMode = L === 'en';
  const setAria = (id, zh, en) => { const el = doc.getElementById(id); if (el) el.setAttribute('aria-label', enMode ? en : zh); };
  setAria('cancelRoster', '取消配置', 'Cancel roster setup');
  setAria('closeLan', '关闭联机面板', 'Close multiplayer dialog');
  setAria('closeArena', '关闭 Agent 对战面板', 'Close Agent Arena dialog');
  setAria('arenaServerUrl', 'Agent 对战服务器地址', 'Agent Arena server URL');
  setAria('lanServerUrl', '局域网主机地址', 'LAN host WebSocket URL');
  setAria('closeCareer', '关闭勋章墙', 'Close commander dossier');
  setAria('closeReplay', '关闭录像库', 'Close replay archive');
  setAria('replayCodeInput', '录像分享码', 'Replay share code');
  setAria('profileCodeInput', '指挥官档案备份码', 'Commander profile backup code');
  setAria('closeKeybinds', '关闭快捷键设置', 'Close keybindings');
  setAria('seatCount', '参战席位', 'Match seat count');
  const setMt = (id, zhLbl, enLbl, zhTip, enTip) => {
    const el = doc.getElementById(id);
    if (!el) return;
    setText(el.querySelector('.mt-lbl'), enMode ? enLbl : zhLbl);
    el.title = enMode ? enTip : zhTip;
  };
  setMt('mtScreenBtn', '屏内', 'VIEW', '选中屏内全部作战部队', 'Select all combat units on screen');
  setMt('mtArmyBtn', '全军', 'ARMY', '选中全图作战部队（双击聚焦主力）', 'Select all combat units (double-tap to focus)');
  setMt('mtBoxBtn', '框选', 'BOX', '切换框选模式（双击锁定；也可直接长按 0.2s 拖动框选）', 'Toggle Box-Select (double-tap to lock; or hold 0.2s & drag)');
  setMt('mtAddBtn', '加选', '+ADD', '开启后连续点选或拉框会累加部队而不清空', 'Additive multi-select mode');
  setText(doc.getElementById('mobileFabBuildLbl'), enMode ? 'Build' : '建造');
  setText(doc.getElementById('mobileFabBase'), enMode ? '🏠 Base' : '🏠 基地');
  setText(doc.getElementById('mobileDrawerTitle'), enMode ? '🏗 Build & Train' : '🏗 建造与生产');
  setText(doc.getElementById('mobileDrawerClose'), enMode ? '✕ Hide' : '✕ 收起');
  setText(doc.getElementById('mobileModeAutoBtn'), enMode ? '⚡ Auto-Place' : '⚡ 就近自动放');
  setText(doc.getElementById('mobileModeCancelBtn'), enMode ? '✕ Cancel' : '✕ 取消');
  setText(doc.getElementById('mobileAlertJumpBtn'), enMode ? '⚠ Alert' : '⚠ 战况');
  setText(doc.getElementById('mqRosterBtn'), enMode ? '📊 Status' : '📊 战况');
  setText(doc.getElementById('mqTechBtn'), enMode ? '🌳 Tech Tree' : '🌳 科技树');
  setText(doc.getElementById('mqMacroBtn'), enMode ? '🤖 Auto' : '🤖 副官');
  setText(doc.getElementById('mqHelpBtn'), enMode ? '📖 Touch Guide' : '📖 触控指南');

  // #rosterDialog static controls
  setText(doc.getElementById('rosterTitle'), enMode ? 'Roster & Teams' : '席位与组队');
  setText(doc.querySelector('#rosterDialog [data-preset="ffa"]'), enMode ? 'FFA' : '自由混战');
  setLabelKeepInput('watchMatch', enMode ? 'AI Spectator Mode' : '纯电脑观战', doc);
  const limitOpts = enMode
    ? { auto: 'Auto', '0': 'Unlimited', '10': '10 min', '20': '20 min', '30': '30 min' }
    : { auto: '自动', '0': '不限时', '10': '10 分钟', '20': '20 分钟', '30': '30 分钟' };
  setOpts('matchLimit', limitOpts);
  setOpts('lanLimitSel', limitOpts);
  const scSel = doc.getElementById('seatCount');
  if (scSel?.parentElement?.firstChild?.nodeType === 3) scSel.parentElement.firstChild.textContent = enMode ? 'Seats ' : '参战席位 ';
  const mlSel = doc.getElementById('matchLimit');
  if (mlSel?.parentElement?.firstChild?.nodeType === 3) mlSel.parentElement.firstChild.textContent = enMode ? 'Time Limit ' : '对局时限 ';
  const headSpans = doc.querySelectorAll('#rosterDialog .seat-head span');
  const headLabels = enMode ? ['#', 'Role', 'Diff', 'General', 'Faction', 'Team', 'Color', 'Spawn'] : ['席', '控制', '难度', '流派', '阵营', '队伍', '颜色', '出生点'];
  headSpans.forEach((sp, i) => { if (headLabels[i]) sp.textContent = headLabels[i]; });
  const rHints = doc.querySelectorAll('#rosterDialog .roster-hint');
  if (rHints[0]) rHints[0].textContent = enMode
    ? 'Up to 1 local human player. Allies share vision & Star Rift points while managing independent funds. Selecting a used color or spawn swaps automatically.'
    : '本机最多一名真人。队友共享视野和星核积分，资金与指挥独立。选择已用颜色或出生点会自动互换。';
  if (rHints[1]) rHints[1].textContent = enMode
    ? 'Auto time limit: 20 min for multi-seat or Spectator, unlimited for 1v1 human duels. Tiebreakers: Star Rift score → destruction value → draw.'
    : '自动时限：多人或纯观战 20 分钟，真人单挑不限时。到时按存活队伍的星核积分、击毁价值依次决胜，同分平局。';
  setText(doc.getElementById('applyRoster'), enMode ? 'Apply Roster' : '确认配置');

  // #lanDialog remaining static labels
  const lanTip = doc.getElementById('lanServerTip');
  if (lanTip) {
    lanTip.innerHTML = enMode
      ? 'Run <code>npm run lan</code> on the host PC to start a LAN relay server; players on the same Wi-Fi open the host URL to join mixed Human + Bot rooms.'
      : '主机电脑运行 <code>npm run lan</code> 启动局域网服，同 Wi-Fi 设备打开局域网地址即可加入真人与机器人混战。';
  }
  setText(doc.getElementById('lanCodeLabel'), enMode ? 'CODE' : '房号');
  setText(doc.getElementById('lanMapLbl'), enMode ? 'Map' : '地图');
  setText(doc.getElementById('lanModeLbl'), enMode ? 'Mode' : '模式');
  setText(doc.getElementById('lanFundLbl'), enMode ? 'Funds' : '资金');
  setText(doc.getElementById('lanLimitLbl'), enMode ? 'Limit' : '时限');
  setText(doc.getElementById('arenaGameLbl'), enMode ? 'Game' : '游戏');
  const arenaGameSel = doc.getElementById('arenaGameSel');
  if (arenaGameSel) {
    const gameNames = enMode
      ? { 'red-alert': 'Red Alert', 'star-rift': 'Star Rift', 'dune-rts': 'Dune Frontier' }
      : { 'red-alert': '经典红警', 'star-rift': '星渊裂隙', 'dune-rts': '沙丘边境' };
    for (const opt of arenaGameSel.options) {
      if (gameNames[opt.value]) opt.textContent = gameNames[opt.value];
    }
  }
  setText(doc.getElementById('arenaMapLbl'), enMode ? 'Map' : '地图');
  setText(doc.getElementById('arenaModeLbl'), enMode ? 'Mode' : '模式');
  setText(doc.getElementById('arenaSpeedLbl'), enMode ? 'Speed' : '倍速');
  const p2pStat = doc.getElementById('p2pStatus');
  if (p2pStat && (p2pStat.textContent === '待建立直连' || p2pStat.textContent === 'Idle')) {
    p2pStat.textContent = enMode ? 'Idle' : '待建立直连';
  }
  const lanNick = doc.getElementById('lanNickInput');
  if (lanNick && (lanNick.value === '指挥官' || lanNick.value === 'Commander')) {
    lanNick.value = enMode ? 'Commander' : '指挥官';
  }
  const meritEl = doc.getElementById('careerMerit');
  if (meritEl) {
    const mNum = meritEl.textContent.match(/\d+/);
    const pts = mNum ? mNum[0] : '0';
    meritEl.textContent = enMode ? `⚡ ${pts} MERIT` : `⚡ ${pts} 军功点`;
  }

  for (const tab of doc.querySelectorAll('#tabs .tab[data-tab]')) {
    const label = d.tabs[tab.dataset.tab];
    if (!label) continue;
    const kbd = tab.querySelector('kbd');
    tab.textContent = label;
    if (kbd) tab.appendChild(kbd);
  }

  // 全量原生 title 工具提示中英同步（杜绝 EN 模式下悬停按钮弹出中文 tooltip）
  const setTitle = (id, zh, en) => { const el = doc.getElementById(id); if (el) el.title = enMode ? en : zh; };
  setTitle('careerBadge', '查看战区荣誉勋章墙与生涯战绩', 'View Theater Medals & Career Dossier');
  setTitle('arenaBtn', 'Agent 对战与模型观战（支持 MCP 与 REST API，人类可参战或 3D 实时观战）', 'Agent Arena & Model Spectator (MCP & REST API · Human Play or 3D Live Watch)');
  setTitle('lanBtn', '多人联机与人机混编对战（支持零服务器 WebRTC P2P 直连与局域网）', 'Multiplayer & Mixed Bot Battles (Serverless WebRTC P2P & LAN)');
  setTitle('replayBtn', '观看最近战局录像或导入分享码', 'Watch Recent Replays or Import Share Code');
  setTitle('lobbyFsBtn', '全屏切换', 'Toggle Fullscreen');
  setAria('lobbyFsBtn', '全屏切换', 'Toggle Fullscreen');
  setTitle('prologueSpotlight', '新兵指挥官推荐：3 分钟全实景序章，零门槛上手并直接体验前线装甲激战', 'Recommended for New Commanders: 3-Min Action Prologue');
  setTitle('dailyBtn', '今日全球同种子战区挑战（禁用局外天赋 · 公平冲榜 · 支持 FW1 录像分享）', 'Daily Global Seeded Challenge (No Talents · Fair Leaderboard · FW1 Replay)');
  setTitle('incomeRate', '近期净采矿速率', 'Recent Net Mining Rate');
  setTitle('killsBadge', '击毁 / 损失', 'Kills / Losses');
  setTitle('powerWrap', '电力：需求/供给', 'Power: Demand / Supply');
  setTitle('advisorPill', '动态战区反制建议（一键响应）', 'Live Tactical Counter Advice (1-Click Action)');
  setTitle('matchClock', '对局时长', 'Match Clock');
  setTitle('lanHudBadge', '局域网锁步帧同步状态', 'LAN Lockstep Sync Status');
  setTitle('fpsBadge', '实时帧率与画质档位', 'Live FPS & Quality Tier');
  setTitle('techTreeBtn', '阵营科技树与兵种定位图谱 (F6)', 'Faction Tech Tree & Unit Blueprints (F6)');
  setTitle('homeBtn', '返回基地 H', 'Center on Base (H)');
  setTitle('autoMacroBtn', '智能后勤副官：自动补电厂防断电、矿车全灭自动补线（随时开关）', 'Auto-Macro Adjutant: Auto-rebuilds Power & lost Harvesters (Toggleable)');
  setTitle('slowMoBtn', '0.25× 战术子弹时间指挥模式（慢放战局、全速下令 · 按 ` 或 Shift+Space）', '0.25× Tactical Slow-Mo Command Mode (Press ` or Shift+Space)');
  setTitle('pauseBtn', '暂停 / 继续 P', 'Pause / Resume (P)');
  setTitle('fsBtn', '全屏切换', 'Toggle Fullscreen');
  setTitle('gearBtn', '画质与音频设置', 'Graphics & Audio Settings');
  setTitle('saveGameBtn', '保存当前战局进度 (F9)', 'Save Current Match (F9)');
  setTitle('loadGameBtn', '读取上次保存的战局', 'Load Saved Match');
  setTitle('objective', '定位当前星核 · 单队独占每秒得 1 分，多队在场暂停计分', 'Focus Active Star Rift · Solo control +1 pt/s, contested pauses');
  setTitle('quickBuild', '在建造厂附近自动选址，也可以直接点地图手动放置', 'Auto-deploy ready structure near Yard, or click terrain manually');
  setTitle('rpPlayBtn', '播放 / 暂停', 'Play / Pause');
  setTitle('rpSpeedBtn', '切换回放倍速', 'Cycle Replay Speed');
  setTitle('rpPrevMark', '上一个高光时刻 ([)', 'Previous highlight ([)');
  setTitle('rpNextMark', '下一个高光时刻 (])', 'Next highlight (])');
  setTitle('rpTakeoverBtn', '从当前时间点直接接管实战指挥，改写战局结局！', 'Take live command from this exact replay timestamp and rewrite the battle!');
  setTitle('dockProToggle', '展开 / 收起高阶微操按钮（倒车 / 烟幕 / 散兵 / 炮击 / 巡逻 · 快捷键始终可用）', 'Expand / Collapse Pro Micro Buttons (Reverse / Smoke / Scatter / Bombard / Patrol)');
  setTitle('unitSkillBtn', '终极单位主动大招 (W)', 'Hero / Flagship Active Ultimate (W)');
  setTitle('powerBtn0', '指挥官支援技能 1 (F2)', 'Commander Support Power 1 (F2)');
  setTitle('powerBtn1', '指挥官支援技能 2 (F3)', 'Commander Support Power 2 (F3)');
  setTitle('powerBtn2', '指挥官支援技能 3 (F4)', 'Commander Support Power 3 (F4)');
  setTitle('surgeBtn', '战术狂热 (T)：击杀/占点/抢箱充能至 100%，激活全军 10 秒超频冲锋 + 耐久急救 + $400 补给', 'Tactical Surge (T): Charge to 100% via kills/crates for 10s Army Overdrive + Heal + $400');
  setTitle('superBtn', '阵营超级武器（V）：蓝军天基离子炮 / 红军战术核导弹', 'Faction Superweapon (V): Allied Ion Cannon / Soviet Tactical Nuke');
  const cmdTitles = {
    attackmove: ['攻击移动：沿途遇敌自动接战 (A)', 'Attack-Move: Engage hostiles along path (A)'],
    patrol: ['巡逻：两点往返警戒 (R)', 'Patrol: Guard between two points (R)'],
    hold: ['固守 / 警戒切换 (G)', 'Toggle Hold / Guard Stance (G)'],
    stop: ['停止当前命令并清空队列 (S)', 'Stop current orders & clear queue (S)'],
    idle: ['定位并选中空闲战斗单位 (F)', 'Select & focus next idle combat unit (F)'],
    reverse: ['倒车移动：装甲倒退保持厚重前甲迎敌，免疫 1.45× 侧背暴击 (U)', 'Reverse-Move: Keep front armor facing threat, avoid 1.45× flank crit (U)'],
    smoke: ['战术烟雾弹：展开 6.5s 遮蔽烟幕，隐蔽装甲、打断追踪导弹并减伤 25% (Z)', 'Tactical Smoke: 6.5s screen hides armor, breaks homing missiles & -25% dmg (Z)'],
    scatter: ['经典红警一键散兵：瞬间向四周散开躲避核弹/炮击/重坦碾压 (X)', 'Smart Scatter: Spread out to dodge AoE strikes & heavy crush (X)'],
    forceFire: ['强制炮击地面：无视视野盲炸烟雾/隐身伏兵/敌方雷场/森林 (Alt+G)', 'Force-Fire Ground: Shell fog/smoke to flush stealth, sweep mines & ignite forests (Alt+G)'],
    retreatRepair: ['一键伤撤：筛选选中残血单位倒车护前甲退回最近修理厂/医院/工程师 (Alt+R)', 'Emergency Retreat: Reverse damaged units to nearest Depot/Hospital/Engineer (Alt+R)'],
    context: ['上下文指令：火炮架设、建筑维修/变卖、基地车展开、卸载/撤离或返回基地', 'Context Command: Siege / Repair / Sell / Deploy MCV / Unload / Home'],
  };
  for (const [cmd, pair] of Object.entries(cmdTitles)) {
    const btn = doc.querySelector(`#cmdDock [data-cmd="${cmd}"]`);
    if (btn) btn.title = enMode ? pair[1] : pair[0];
  }
  const deckTitles = {
    pilot: ['选中并定位白隼指挥机', 'Select & focus Falcon Commander'],
    blink: ['选择落点，折跃冲击附近敌人。4 秒内再按可回溯并恢复期间损血的一半。力场生效时回溯，沿金色路径释放回斩。', 'Target location to Phase Blink & shock foes. Press again within 4s to Recall (+50% dmg heal; triggers Echo Slash during Field).'],
    field: ['3 秒内为周围友军吸收 55% 伤害。等力场结束释放圆形冲击，或提前回溯打出回斩。', 'Absorb 55% damage for nearby allies for 3s. Unleashes pulse on expire or Echo Slash on Recall.'],
    nova: ['终极技「星穹裂变」：满 100% 后按 Tab 选点释放，0.8 秒后引爆，造成高额伤害和 1.2 秒瘫痪，并急救友方地面部队。', 'Star Nova Ultimate: At 100%, press [Tab] to target — 0.8s blast deals heavy AoE + 1.2s stun & heals allied ground units.'],
    rally: ['全军前往当前星核。白隼停在圈外时，可按 U 重新集结。', 'Rally all forces toward the active Star Rift (U).'],
  };
  for (const [act, pair] of Object.entries(deckTitles)) {
    const btn = doc.querySelector(`#deck [data-action="${act}"]`);
    if (btn) btn.title = enMode ? pair[1] : pair[0];
  }

  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent('fw:lang-change', { detail: { lang: currentLang } }));
  }
  return L;
}
