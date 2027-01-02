// PR #18 完整局内双语词库（全 22 单位 / 13 建筑 / 8 科技 / 指挥官技能 / 英雄大招 / 星核模组 / 三幕剧情 / 战报 / 手册）
// 纯数据模块，无 DOM 依赖，严格保证英文模式全链路零中文残留。
import { UNITS, BUILDINGS, UPGRADES } from '../config.js';

export const EN_ITEMS = {
  // 22 Units
  rifle: 'Assault Rifleman',
  rocket: 'Rocket Trooper',
  sniper: 'Ghost Sniper',
  engineer: 'Combat Engineer',
  harvester: 'Ore Harvester',
  cheetah: 'Cheetah II MBT',
  tyrant: 'Tyrant Heavy Tank',
  hunter: 'Hunter AA Guntruck',
  mlrs: 'Thunder MLRS',
  longsword: 'Longsword Cruise',
  aurora: 'Aurora Particle Tank',
  reaper: 'Reaper UCAV',
  ghost: 'Phantom Drone',
  mcv: 'Mobile Constr. Vehicle',
  titan: 'Aegis Titan Mech',
  prism: 'Prism Tank',
  mirage: 'Mirage Tank',
  kirov: 'Kirov Airship',
  apoc: 'Apocalypse Tank',
  falcon: 'Falcon Commander',
  gunship: 'Dawn Plasma Gunship',
  carrier: 'Meteor Sky Carrier',
  vanguard: 'Prism Commander',
  volkov: 'Tesla Commando',
  flamer: 'Flame Trooper',
  hovercraft: 'Amphibious Hovercraft',
  tesla_trooper: 'Tesla Trooper',
  terror_drone: 'Terror Drone',
  // 13 Buildings
  yard: 'Construction Yard',
  power: 'Power Plant',
  npower: 'Nuclear Reactor',
  refinery: 'Ore Refinery',
  barracks: 'Barracks',
  factory: 'War Factory',
  radar: 'Radar Spire',
  laser: 'Laser Turret',
  sam: 'SAM Battery',
  railgun: 'Railgun Tower',
  repair: 'Repair Bay',
  prism_tower: 'Prism Tower',
  tesla: 'Tesla Coil',
  outpost: 'Supply Outpost',
  derrick: 'Tech Oil Derrick',
  uplink: 'Tech Satellite Uplink',
  bridge_hut: 'Bridge Repair Hut',
  bunker_civ: 'Urban Garrison Bunker',
  fuel_depot: 'Explosive Fuel Depot',
  hospital: 'Tech Field Hospital',
  // 8 Upgrades
  ap: 'AP Munitions',
  composite: 'Composite Armor',
  engine: 'Turbo Engines',
  mining: 'Ore Extraction',
  bunker: 'Fortified Concrete',
  super: 'Orbital Strike Auth',
  lens: 'Prism Focusing Lens',
  overload: 'Tesla Overcharge',
};

export const EN_UPGRADE_DESC = {
  ap: 'All units weapon damage +20%',
  composite: 'All units incoming damage -17%',
  engine: 'All units movement speed +25%',
  mining: 'Ore harvesting income +30%',
  bunker: 'All buildings incoming damage -23%',
  super: 'Unlocks Faction Superweapon (Ion Cannon / Tactical Nuke, 180s CD)',
  lens: 'Prism, Particle Beam, Mirage & Prism Commander damage +25%',
  overload: 'Tesla Coil & Tesla Commando arc damage +25%',
};

export const EN_POWERS = {
  scan: { name: 'Sat Scan', desc: 'Reveal a 10-tile area and detect stealth anywhere for 12s' },
  emp: { name: 'EMP Blast', desc: 'Disable enemy vehicles & turrets in 4.5 tiles for 3.5s and strip shields' },
  airstrike: { name: 'Airstrike', desc: 'Twin supersonic strike jets drop 4 precision cluster bombs along target line' },
  paradrop: { name: 'Front Drop', desc: 'Paradrop 4 Riflemen and 2 Rocket Troopers into target zone' },
  ironcurtain: { name: 'Iron Curtain', desc: 'Grant 70% damage reduction to allied vehicles in 4.2 tiles for 4s' },
  barrage: { name: 'Rocket Barrage', desc: 'Unleash 8 heavy Katyusha incendiary rockets across a 4.6-tile target area' },
};

export const EN_HERO_SKILLS = {
  titan: { name: 'Rail Pierce', desc: 'Fire an 11.5-tile piercing electromagnetic beam dealing 320 dmg + 1.5s stun' },
  apoc: { name: 'Fusion Rush', desc: 'For 5s: +75% speed, -55% dmg taken, and fiery ram blasts around tank' },
  carrier: { name: 'Swarm Strike', desc: 'Launch 6 interceptor drones for concentrated high-energy laser dives' },
  gunship: { name: 'Plasma Broadside', desc: 'Unleash 5 high-energy plasma AoE salvos (10-tile range) and restore full 220 deflector shield' },
  kirov: { name: 'Carpet Bomb', desc: 'Drop 5 heavy incendiary bombs along flight vector' },
  vanguard: { name: 'Prism Nova', desc: '360° prism burst (190 AoE dmg + 1.2s stun) that heals allies (+110 HP) & grants 4s overclock' },
  volkov: { name: 'Tesla Storm', desc: 'Chain lightning barrage hitting up to 6 foes (210 dmg + 1.8s stun) & granting 3s self Iron Curtain' },
};

export const EN_MODULES = {
  doubleBlink: { name: 'Twin Blink', tag: 'MOBILITY', desc: 'Blink holds 2 charges for consecutive dives or escapes' },
  fieldStun: { name: 'Shock Field', tag: 'CONTROL', desc: 'Field release or Echo Slash stuns enemies for 1.2s' },
  fieldHeal: { name: 'Nano Field', tag: 'SUSTAIN', desc: 'Converts 45% absorbed damage into area healing for allies' },
  novaBurn: { name: 'Ember Nova', tag: 'BURST', desc: 'Star Nova leaves a 5s plasma burn zone (28 DPS)' },
  fireAura: { name: 'Command Aura', tag: 'SQUAD', desc: 'Allies within 5 tiles of Falcon gain +20% attack speed' },
  overcharge: { name: 'Overcharge', tag: 'TEMPO', desc: 'Falcon basic skill cooldown -20%, Nova charge +25%' },
};

export const EN_MODES = {
  rift: 'Star Rift',
  apex: 'Apex Mechs',
  campaign: 'Campaign',
  survival: 'Survival',
  classic: 'Classic',
  blitz: 'Blitz',
  standoff: 'Standoff',
  neutral: 'Outposts',
};

export const EN_SURVIVAL_PERKS = {
  perk_fire: { tag: 'FIREPOWER', name: 'Overcharged +18%', desc: 'Permanent +18% weapon damage for all forces (stackable)' },
  perk_armor: { tag: 'NANO-ARMOR', name: 'Composite -15% Dmg', desc: 'Permanent -15% damage taken for units & buildings + 35% heal' },
  perk_turret: { tag: 'FORTRESS', name: 'Auto-Turret Drop', desc: 'Deploy 2 defense turrets near your base + $400 war funds' },
  perk_ace: { tag: 'VANGUARD', name: 'Ace Flagship Drop', desc: 'Orbital-drop a Veteran Titan (Allies) or Apocalypse (Soviet)' },
  perk_econ: { tag: 'WAR CHEST', name: 'Supply +$1,400', desc: 'Gain +$1,400 instantly and permanent +25% ore income' },
  perk_speed: { tag: 'OVERDRIVE', name: 'Speed +18% · -50% CD', desc: 'Permanent +18% army speed and -50% power/superweapon cooldowns' },
  perk_repair: { tag: 'OVERHAUL', name: 'Full Base Repair', desc: 'Restore 100% HP & shields to all buildings and units + $500' },
  perk_super: { tag: 'ORBITAL', name: 'Unlock Superweapon', desc: 'Unlock Faction Superweapon immediately with 10s cooldown' },
  // PR #22 10 Game-Changing Build Core Perks
  perk_prism_chain: { tag: '★ CORE · CHAIN', name: 'Army Prism Chain', desc: 'All energy/laser/prism weapons gain +2 chain-refraction bounces across enemies!' },
  perk_tesla_emp: { tag: '★ CORE · CHAIN', name: 'EMP Overcharge Towers', desc: 'All defense turrets deal +35% damage and inflict 0.8s EMP stun on hit!' },
  perk_napalm: { tag: '★ CORE · PYRO', name: 'Thermite Napalm Shells', desc: 'Heavy shells & missiles ignite 4.5s molten napalm fire pools scorching hostiles!' },
  perk_shrapnel: { tag: '★ CORE · PYRO', name: 'Chain Shrapnel Detonation', desc: 'Slain enemies violently detonate, dealing 45 AoE shrapnel damage in 2.4 tiles!' },
  perk_vampiric: { tag: '★ CORE · VAMP', name: 'Nano-Leech Siphon', desc: 'Allied units heal 18% of damage dealt (Titans also regenerate shields)!' },
  perk_drone_hatch: { tag: '★ CORE · SWARM', name: 'Wreckage Drone Swarm', desc: 'Every 3 enemy kills or vehicle loss deploys an autonomous Ghost/Reaper UCAV!' },
  perk_auto_reinforce: { tag: '★ CORE · SWARM', name: 'Orbital Armor Squadron', desc: 'Every incoming wave triggers an orbital drop of 2 Veteran Battle Tanks!' },
  perk_overclock_wave: { tag: '★ CORE · SURGE', name: 'Perpetual Surge Reactor', desc: 'Kills grant +8 Tactical Surge and extend active Overclock by +0.4s!' },
  perk_bounty_hunter: { tag: '★ CORE · BOUNTY', name: 'Theater Bounty Hunter', desc: 'Every kill drops +$45 war funds (+$400 bonus per Boss dreadnought)!' },
  perk_orbital_barrage: { tag: '★ CORE · ORBITAL', name: 'Orbital Barrage Matrix', desc: 'Superweapon CD -45%, plus free automatic Ion/Nuke strike on each wave vanguard!' },
  guardian_shield: { tag: '🛡 GUARDIAN', name: 'Guardian Shield · Prism & Welders', desc: 'Drop veteran Prism + Engineer, heal all forces 35% + $600 (Next acts: +$800 & +15% XP)' },
  iron_barrage: { tag: '⚔ IRON DOCTRINE', name: 'Iron Barrage · Titan Overdrive', desc: 'Drop veteran Titan + 14s army overdrive + superweapon -25s (Next acts: +8% fire & +15% flank crit)' },
  drop_elite: { tag: 'ORBITAL DROP', name: 'Veteran Armor Drop', desc: 'Orbital-drop 2 veteran main battle tanks near the frontline to spearhead the assault' },
  drop_prism: { tag: 'PRISM BREACH', name: 'Twin Veteran Prisms', desc: 'Orbital-drop 2 veteran Prism Tanks to melt heavy armor and defense grids' },
  drop_titan: { tag: 'MECH ACES', name: 'Twin Orbital Titans', desc: 'Orbital-drop 2 veteran Titan Mechs directly onto the front line' },
  surge_ammo: { tag: 'OVERCLOCK', name: 'Army Overclock + $1,000', desc: '14s army speed/fire overdrive + 35% field heal + $1,000 war funds' },
  tech_rush: { tag: 'TECH SURGE', name: 'Cooldown -60% · Citations', desc: 'Cut all power & superweapon cooldowns by 60% and promote 3 elite units' },
  fortress_drop: { tag: 'FORTRESS', name: 'Defense Drop + 40% Repair', desc: 'Deploy 2 faction defense turrets near base (with emergency power if needed) and repair all structures +40%' },
  spec_ops_drop: { tag: 'SPEC-OPS', name: 'Ambush Squad + 15s Map Reveal', desc: 'Drop 4 veteran spec-ops units (Mirage+Sniper / Tesla+Drone) and reveal the entire battlefield for 15s' },
};

export const EN_BOSS_LINES = {
  kirov: ['WARNING · KIROV AIRSHIP INBOUND', 'Soviet Kirov heavy dreadnought detected! Mobilize anti-air defenses immediately!'],
  apoc: ['WARNING · APOCALYPSE TANK DEPLOYED', 'Enemy quad-track Apocalypse heavy tank has entered the sector — avoid head-on infantry trades!'],
  carrier: ['CRITICAL ALERT · METEOR CARRIER AIRBORNE', 'Enemy Meteor Sky Carrier detected! Focus anti-air fire to neutralize its drone swarm!'],
  titan: ['WARNING · ENEMY TITAN MECH DETECTED', 'Hostile Aegis Titan walking onto the field — spread units to dodge its Rail Pierce beam!'],
  gunship: ['WARNING · DAWN GUNSHIP APPROACHING', 'Hostile plasma gunship advancing low — deploy SAM batteries immediately!'],
};

export const EN_STANCES = {
  hold: 'Hold',
  guard: 'Guard',
  patrol: 'Patrol',
  attackmove: 'Atk-Move',
  attack: 'Attack',
  move: 'Move',
  harvest: 'Harvest',
  capture: 'Capture',
  attackBridge: 'Demolish Bridge',
  garrison: 'Garrisoning',
  embark: 'Boarding',
  fieldRepair: 'Field Repair',
  escort: 'Escort',
  forceFire: '💣 Bombarding',
  reverse: '⏪ Reverse',
  hijack: '⚡ Hijacking',
  unloadAt: '🚤 Beach Landing',
};

export const EN_ARMOR = { light: 'Light', heavy: 'Heavy', air: 'Air', building: 'Structure' };

export const EN_RANKS = {
  '传奇统帅': 'LEGENDARY MARSHAL',
  '王牌指挥': 'ACE COMMANDER',
  '精锐上校': 'ELITE COLONEL',
  '浴血奋战': 'HARD FOUGHT',
  '险胜过关': 'NARROW VICTORY',
  '重整旗鼓': 'REGROUP',
  '势均力敌': 'STALEMATE',
};

// 三幕战役台词、目标与呼号精准英译表（保持模拟层确定性中文事件，在 UI/Drama 渲染层无损转译）
export const EN_TEXT_MAP = {
  '地标霸权': 'Landmark Domination',
  '⚡ 8 分钟绝杀加时 · 全图解锁 · 超武冷却减半！': '⚡ 8:00 SUDDEN DEATH · FULL MAP REVEAL · 2× SUPERWEAPON CHARGE!',
  '迷雾全开、经济暴涨 +$1,200，立刻迎来最终决战！': 'Fog lifted, +$1,200 surge & halved superweapon CD — finish it now!',
  '🚩 战略地标全控 · 90 秒霸权倒计时启动！': '🚩 ALL LANDMARKS CONTROLLED · 90s DOMINATION COUNTDOWN!',
  '夺回任意中立战略设施即可打断霸权胜利！': 'Recapture any neutral landmark to stop the domination timer!',
  '⚠ 地标霸权胜利仅剩 30 秒！': '⚠ LANDMARK DOMINATION IN 30 SECONDS!',
  '立即派遣工程师夺回任意中立据点！': 'Send an Engineer to contest any landmark immediately!',
  '电力供应已恢复': 'Power restored — defenses back online!',
  '矿车受阻，正在重新规划卸货路线': 'Harvester blocked — rerouting to Refinery.',
  '⚠ 矿车严重受阻，已就近调度并标记检查路线': '⚠ Harvester severely blocked — rerouted to nearest ore.',
  '⚠ 精炼厂全部被摧毁！矿车无法卸货，重建精炼厂恢复经济': '⚠ All Refineries destroyed! Rebuild a Refinery to resume income.',
  '序章': 'PROLOGUE',
  '破晓突围': 'First Contact',
  '序章《破晓突围》': 'PROLOGUE · FIRST CONTACT',
  '序章 · 破晓突围': 'PROLOGUE · FIRST CONTACT',
  '陈凛上校 · 破晓突击群': 'COL. CHEN · STRIKE GROUP',
  '陈凛上校 · 总攻指令': 'COL. CHEN · FINAL PUSH',
  '沃尔科夫元帅 · 前线警告': 'MARSHAL VOLKOV · WARNING',
  '支线悬赏：清除前沿敌军驻防地堡或回收战车残骸（+$800 & 战术狂热 +40%）': 'BONUS: Clear enemy frontline bunker or salvage armored wreck (+$800 & +40% Surge)',
  '✓ 支线悬赏：清除前沿敌军驻防地堡或回收战车残骸（+$800 & 战术狂热 +40%）': '✓ BONUS COMPLETE: Frontline Objective Secured',
  '率光棱指挥官与喷火队击穿前沿地堡与红军装甲先锋': 'Lead Prism Vanguard & Flamers to break the enemy bunker and armored patrol.',
  '轨道光棱增援就位！做出战术抉择，直捣红军前沿指挥所': 'Orbital Prism drop arrived! Pick a command boost and strike the Soviet outpost.',
  '摧毁红军前沿建造厂，完成 3 分钟破晓突围！': 'Destroy the Soviet forward Construction Yard to win the 3-minute blitz!',
  '3 分钟闪电突围！光棱指挥官与喷火小队已直抵前线——先烧穿敌军地堡、抢修战地残骸，轨道增援 22 秒后空降！':
    '3-minute blitz! Prism Vanguard & Flamers are on the ridge—torch that bunker, salvage the wreck, orbital drop in 22s!',
  '战地残骸成功抢修回收！': 'BATTLEFIELD WRECK SALVAGED!',
  '前沿驻防地堡成功拔除！': 'FRONTLINE BUNKER CLEARED!',
  '前沿突破赏金 $800 与 +40% 战术狂热已入账！乘胜追击红军指挥所！': '+$800 bonus & +40% Tactical Surge awarded! Press on to the Soviet outpost!',
  '破晓轨道增援降临': 'ORBITAL REINFORCEMENTS ARRIVED',
  '老兵光棱坦克与猎豹纵队已空降前线！选择强攻方案直捣敌营！': 'Veteran Prism & Cheetah column dropped at the front! Pick a strike upgrade!',
  '竟然突破了我的前沿警戒线？': 'YOU BROKE MY PERIMETER?',
  '有点意思，新人指挥官！让我看看你们挡不挡得住我的反击装甲！': 'Not bad, rookie Commander! Let us see if you survive my armored counterattack!',
  '敌军前沿基地濒临崩溃！': 'ENEMY OUTPOST COLLAPSING!',
  '红军前沿建造厂已冒烟！全军集火最后一击，赢下破晓首胜！': 'Enemy Construction Yard is burning! Focus fire to claim your first victory!',
  '第 I 幕': 'ACT I',
  '第 II 幕': 'ACT II',
  '第 III 幕': 'ACT III',
  '第 IV 幕': 'ACT IV',
  '第 V 幕': 'ACT V',
  '晨雾桥头': 'Misty Bridge',
  '黑曜石核灾': 'Obsidian Core',
  '天基终局': 'Orbital Dawn',
  '天基破晓': 'Orbital Dawn',
  '废墟清剿': 'Urban Purge',
  '极地决战': 'Arctic Citadel',
  '第 I 幕《晨雾桥头》': 'ACT I · MISTY BRIDGE',
  '第 II 幕《黑曜石核灾》': 'ACT II · OBSIDIAN CORE',
  '第 III 幕《天基终局》': 'ACT IV · ORBITAL DAWN',
  '第 IV 幕《天基破晓》': 'ACT IV · ORBITAL DAWN',
  '第 III 幕《废墟清剿》': 'ACT III · URBAN PURGE',
  '第 IV 幕《废墟清剿》': 'ACT III · URBAN PURGE',
  '第 V 幕《极地决战》': 'ACT V · ARCTIC CITADEL',
  '第 I 幕 · 晨雾桥头': 'ACT I · MISTY BRIDGE',
  '第 II 幕 · 黑曜石核灾': 'ACT II · OBSIDIAN CORE',
  '第 III 幕 · 天基终局': 'ACT IV · ORBITAL DAWN',
  '第 IV 幕 · 天基破晓': 'ACT IV · ORBITAL DAWN',
  '第 III 幕 · 废墟清剿': 'ACT III · URBAN PURGE',
  '第 IV 幕 · 废墟清剿': 'ACT III · URBAN PURGE',
  '第 V 幕 · 极地决战': 'ACT V · ARCTIC CITADEL',
  '第 V 幕 终战凯旋 · 和平重临': 'ACT V FINALE · PEACE RESTORED',
  '沃尔科夫的极地最高要塞已化为焦土！全线停火协议生效，向每一位跨幕归来的战士致敬！':
    'Volkov\'s Arctic Citadel has fallen! Theater ceasefire is in effect — salute every veteran returning home!',
  '双桥坍塌 · 两栖工兵驰援！': 'BRIDGES DOWN · AMPHIBIOUS RESCUE!',
  '河谷桥梁已中断！应急两栖登陆艇与修桥工程师已空投南岸——抢修大桥或直接气垫强渡！':
    'Valley bridges collapsed! Emergency Hovercraft & Engineer dropped on the south bank — rebuild or cross amphibiously!',
  '陈凛上校 · 城市清剿组': 'COL. CHEN · URBAN OPS',
  '陈凛上校 · 极地联合司令部': 'COL. CHEN · ARCTIC HQ',
  '沃尔科夫元帅 · 暗影游击频道': 'MARSHAL VOLKOV · SHADOW NET',
  '沃尔科夫元帅 · 极地最高要塞': 'MARSHAL VOLKOV · ARCTIC CITADEL',
  '支线悬赏：清除或夺取全部 3 座敌军市区驻防地堡（+$1,600 & 战术狂热 +40%）': 'BONUS: Clear or capture all 3 enemy downtown bunkers (+$1,600 & +40% Surge)',
  '✓ 支线悬赏：清除或夺取全部 3 座敌军市区驻防地堡（+$1,600 & 战术狂热 +40%）': '✓ BONUS COMPLETE: Downtown Bunkers Cleared',
  '支线悬赏：4 分钟内击破敌方重甲英雄沃尔科夫或天启旗舰（+$2,200 & 离子炮冷却 -30s）': 'BONUS: Defeat Hero Volkov or an Apocalypse within 4m (+$2,200 & -30s Ion CD)',
  '✓ 支线悬赏：4 分钟内击破敌方重甲英雄沃尔科夫或天启旗舰（+$2,200 & 离子炮冷却 -30s）': '✓ BONUS COMPLETE: Arctic Dreadnought Eliminated',
  '率喷火与狙击小队突破市区大道，清除敌军驻防地堡群': 'Advance along downtown boulevards with Flamers & Snipers to clear Soviet bunkers.',
  '巷战奇兵到位！做出战术抉择并击溃敌方游击装甲反扑': 'Urban drop landed! Pick a command boost and smash the guerrilla armored counter.',
  '强攻废墟都市东北红军前线指挥部': 'Storm the Soviet Urban Command Base in the northeast district.',
  '抢占雪原高地，击溃沃尔科夫极地近卫天启与英雄小队': 'Seize the Arctic ridges and shatter Volkov\'s Honor Guard Apocalypse & Hero squad.',
  '极光破雪！携手 Lv3 陨星航母与战术抉择强渡冰湖总攻': 'Aurora breakthrough! Lead the Lv3 Ace Carrier across the glacial lake.',
  '彻底摧毁红军极地最高要塞，夺取最终和平': 'Demolish the Soviet Arctic Supreme Citadel to end the war.',
  '暴雨倾盆的废墟都市！红军诡诈游击队把 3 座十字路口堡垒变成了死亡火力网——用喷火兵清楼、狙击手点杀，撕开城中大道！':
    'Storm over Urban Ruins! Soviet guerrillas fortified 3 downtown crossroads bunkers—use Flamers & Snipers to break the avenue!',
  '暴雪就是我的铁幕！欢迎来到极地冰湖要塞——我和双天启近卫队亲自在此等候你们！':
    'This blizzard is my Iron Curtain! Welcome to the Arctic Citadel—my dual Apocalypse Guard awaits you!',
  '废墟市区全堡垒肃清！': 'ALL DOWNTOWN BUNKERS CLEARED!',
  '十字路口火力网已彻底拔除！战区嘉奖 $1,600 与 +40% 战术狂热已下发！': '+$1,600 & +40% Tactical Surge awarded! Push the Soviet district!',
  '市区重装空降抵达': 'URBAN HEAVY DROP LANDED',
  '泰坦机甲与光棱支援队降临都市大道，挑选强攻指令击穿废墟防线！': 'Titan & Prism support dropped on Main Avenue—pick your strike upgrade!',
  '废墟巷战才刚刚开始！': 'URBAN WARFARE HAS JUST BEGUN!',
  '烧掉几座地堡就以为赢了？火箭炮营，把整条中心大道炸平！': 'Burned a few bunkers? MLRS battery, level the central boulevard!',
  '斩首极地重甲旗舰！': 'ARCTIC DREADNOUGHT DESTROYED!',
  '天基离子炮冷却缩短 30 秒 + $2,200 极地赏金！乘胜攻破雪原最高要塞！': '-30s Ion Cannon CD & +$2,200 bounty! Storm the Arctic Citadel!',
  '极光破雪 · Lv3 陨星航母降临': 'AURORA BREAKTHROUGH · LV3 ACE CARRIER',
  '满级王牌「陨星」航母与泰坦增援抵达冰湖！发起终极总攻！': 'A maxed Lv3 Ace Meteor Carrier & Titan joined the glacier push!',
  '极地终战 · 全军突击！': 'ARCTIC FINALE · ALL OUT ASSAULT!',
  '王牌航母已切入极地上空！选好最终增援，碾平沃尔科夫的雪原要塞！': 'Ace Carrier on station! Pick your final boost and crush Volkov\'s Citadel!',
  'EVA · 战术情报中枢': 'EVA · TACTICAL INTEL',
  'EVA · 空降指挥部': 'EVA · ORBITAL DROP',
  'EVA · 最高战术警报': 'EVA · CRITICAL ALERT',
  'EVA · 荣誉授勋频道': 'EVA · CITATION',
  '陈凛上校 · 第一装甲旅': 'COL. CHEN · 1ST ARMOR',
  '陈凛上校 · 幽灵突击队': 'COL. CHEN · GHOST OPS',
  '陈凛上校 · 战地突击': 'COL. CHEN · ASSAULT',
  '陈凛上校 · 轨道总指挥部': 'COL. CHEN · ORBITAL HQ',
  '陈凛上校 · 战地嘉奖': 'COL. CHEN · COMMENDATION',
  '陈凛上校 · 战区捷报': 'COL. CHEN · VICTORY',
  '沃尔科夫元帅 · 加密嘲讽': 'MARSHAL VOLKOV · INTERCEPT',
  '沃尔科夫元帅 · 绝境反击': 'MARSHAL VOLKOV · COUNTER',
  '沃尔科夫元帅 · 紧急指令': 'MARSHAL VOLKOV · ALERT',
  '沃尔科夫元帅 · 加密广播': 'MARSHAL VOLKOV · BROADCAST',
  '沃尔科夫元帅 · 轨道突击': 'MARSHAL VOLKOV · ORBITAL',
  '沃尔科夫元帅 · 胜利宣告': 'MARSHAL VOLKOV · DEFEAT',
  '支线悬赏：占领任意河谷中立补给站（+$1,200 & 战术狂热 +40%）': 'BONUS: Capture any river Supply Outpost (+$1,200 & +40% Surge)',
  '✓ 支线悬赏：占领任意河谷中立补给站（+$1,200 & 战术狂热 +40%）': '✓ BONUS COMPLETE: River Supply Outpost Secured',
  '支线悬赏：3 分钟内炸毁首座敌方核电站（+$1,500 闪电突袭奖）': 'BONUS: Destroy first enemy Nuclear Reactor within 3m (+$1,500)',
  '✓ 支线悬赏：3 分钟内炸毁首座敌方核电站（+$1,500 闪电突袭奖）': '✓ BONUS COMPLETE: Blitz Reactor Strike',
  '支线悬赏：击坠敌方「陨星」航母或基洛夫旗舰（+$2,000 & 离子炮冷却 -25s）': 'BONUS: Shoot down Meteor Carrier or Kirov (+$2,000 & -25s Ion CD)',
  '✓ 支线悬赏：击坠敌方「陨星」航母或基洛夫旗舰（+$2,000 & 离子炮冷却 -25s）': '✓ BONUS COMPLETE: Enemy Flagship Destroyed',
  '守住河谷双桥，击退沃尔科夫先头部队突击': 'Hold the twin valley bridges against Marshal Volkov\'s vanguard.',
  '雷暴增援已空降就位！做出战术抉择并渡桥强攻北岸指挥部': 'Storm reinforcements landed! Pick a command boost and storm the north HQ.',
  '敌方指挥部告急！击溃沃尔科夫终极天启近卫队完成收官': 'Enemy HQ critical! Destroy Volkov\'s Veteran Apocalypse Guard to win.',
  '突入玄武峡谷，摧毁敌方核电站引爆电网连锁过载': 'Breach the basalt canyon and destroy enemy Nuclear Reactors to overload their Tesla grid.',
  '电网崩塌！迎击红军紧急升空的基洛夫反扑并推进主基地': 'Power grid collapsed! Intercept emergency Kirov airships and push the HQ.',
  '荡平黑曜石峡谷红军指挥中心': 'Raze the Soviet Command Center in Obsidian Canyon.',
  '迎战红军空天旗舰舰队，击坠「陨星」航母与基洛夫编队': 'Engage the Soviet Sky Armada — bring down the Meteor Carrier and Kirovs.',
  '破晓总攻！携手满级 Lv3 王牌泰坦与天基离子炮踏平红军堡垒': 'Dawn Offensive! Lead your Lv3 Ace Titan & Ion Cannon into the Soviet fortress.',
  '彻底摧毁红军总司令部，赢下未来战争最终胜利': 'Destroy the Soviet Supreme HQ to win the Future War.',
  '指挥官！沃尔科夫的钢铁先锋正借晨雾强渡河谷双桥。顶住这波突击，轨道空降旅 35 秒后抵达桥头！':
    'Commander! Volkov\'s armored vanguard is pushing through the mist across the bridges. Hold the line — orbital drop arrives in 35s!',
  '雷暴已封锁玄武峡谷！敌方磁暴线圈全靠谷底两座核电站供能——炸毁首座核电站即可瘫痪整片电网！':
    'Thunderstorm over Basalt Canyon! Enemy Tesla Coils run on two Nuclear Reactors — blow the first one to black out their grid!',
  '「陨星」空天航母与基洛夫舰队已封锁夜空！指挥官，今夜平原将是你们的钢铁坟场！':
    'Meteor Sky Carrier and Kirov Armada own the night sky! Tonight these plains become your graveyard, Commander!',
  '东桥侧翼装甲突击！': 'EAST BRIDGE FLANK ASSAULT!',
  '光盯着西桥可不够！我的火箭炮与暴君纵队已从东桥包抄你们的后方！':
    'Watching only the West Bridge? My MLRS and Tyrant column are flanking your rear across the East Bridge!',
  '盟军援军空降到达': 'ALLIED REINFORCEMENTS DROPPED',
  '猎豹 II、光棱坦克与步兵小队已空降河谷桥头！': 'Cheetah II, Prism Tank, and infantry squads have landed at the bridgehead!',
  '援军已就位 · 战术抉择就绪': 'REINFORCEMENTS READY · COMMAND CHOICE',
  '雷暴掩护已到位！轨道空降增援已落位南岸桥头，请立即选择一项前线强化指令，渡桥反攻！':
    'Storm cover established! Orbital drop has landed on the south bank — choose your tactical upgrade and counter-attack!',
  '⚠ 沃尔科夫近卫天启出击！': '⚠ VOLKOV\'S GUARD APOCALYPSE!',
  '敌方指挥部濒临崩塌，终极老兵天启坦克已投入死守！': 'Enemy HQ is falling — a Veteran Apocalypse heavy tank has deployed!',
  '休想踏入指挥部半步！': 'NOT ONE STEP CLOSER TO MY HQ!',
  '启动近卫装甲协议！老兵「天启」重坦，碾碎这群渡桥的入侵者！':
    'Activating Imperial Guard Protocol! Veteran Apocalypse, crush these bridge-crossing invaders!',
  '连锁核爆 · 电网瘫痪！': 'CHAIN MELTDOWN · TESLA GRID OFFLINE!',
  '就是现在！核电殉爆引发了全谷过载，敌方磁暴线圈暂时停机！选好增援立刻全军突击！':
    'Now! Reactor detonation overloaded the canyon grid — enemy Tesla Coils are disabled! Pick your strike and push!',
  '基洛夫空艇紧急升空！': 'EMERGENCY KIROV LAUNCH!',
  '炸毁反应堆又怎样？让高空基洛夫把整条峡谷炸成废墟！':
    'You destroyed my reactors? Then my Kirov airship will carpet-bomb this entire canyon to rubble!',
  '重装天启空降中线！': 'APOCALYPSE DROP AT CENTER!',
  '你们的地面阵线不堪一击！天启突击群，给我碾平盟军中轴！':
    'Your ground line is paper! Apocalypse drop pod, smash right through the Allied center!',
  '破晓总攻 · Lv3 王牌泰坦空降': 'DAWN OFFENSIVE · LV3 ACE TITAN',
  '晨光划破夜空，满级王牌泰坦与浮空炮艇加入终局决战！': 'Dawn breaks! A maxed Lv3 Ace Titan and Dawn Gunship join the final assault!',
  '天基破晓 · 决胜时刻': 'ORBITAL DAWN · FINAL PUSH',
  '黎明来了！满级 Lv3 精英王牌「泰坦」已空降战区，下达最终增援命令，一举终结这场战争！':
    'Dawn is here! A Lv3 Ace Titan has dropped into the theater — issue the final command and end this war!',
  '🔥 战术狂热激活！全军超频冲锋': '🔥 TACTICAL SURGE! ALL FORCES OVERCLOCKED',
  '双杀连破': 'DOUBLE KILL',
  '三连突破': 'TRIPLE BREAKTHROUGH',
  '三杀破阵': 'TRIPLE BREAK',
  '势不可挡': 'UNSTOPPABLE',
  '四杀主宰': 'QUAD DOMINANCE',
  '钢铁洪流': 'STEEL TIDE',
  '战神降临': 'GODLIKE',
  '无双战神': 'UNSTOPPABLE',
  '毁天灭地': 'APOCALYPTIC',
  '缺少生产建筑': 'Missing Producer',
  '前置科技未解锁': 'Tech Locked',
  '资金不足': 'Insufficient Funds',
  '已研发': 'Researched',
  '研发中': 'Researching',
  '阵营限定': 'Faction Only',
  '全歼敌方建筑': 'All Enemy Buildings Destroyed',
  '全歼敌方基地': 'Enemy Base Destroyed',
  '❄ 极地暴风雪袭来！全军视野缩减 -2 格（15s），正是潜行突袭良机！': '❄ Arctic Blizzard Squall! Vision reduced by -2 tiles (15s) — ideal stealth flanking window!',
  '⚡ 峡谷离子风暴爆发！能量武器火力 +15%，空中航速 -20%（12s）！': '⚡ Canyon Ion Storm! Energy weapons +15% DMG, aircraft speed -20% (12s)!',
  '⛏ 工业矿区地层富矿井喷！中场再生高产矿脉，速派矿车抢采！': '⛏ Rich Ore Vein Surge! Fresh mineral deposits erupted across the basin center!',
  '📦 战火草原战略空投走廊开启！2 个中场空投箱落地，装甲集群速抢！': '📦 Strategic Air-Drop Convoy! 2 supply crates touching down along the center plains!',
  '敌方基地全毁': 'Enemy Base Destroyed',
  '基地失守': 'Base Destroyed',
  '歼灭': 'Annihilation',
  '星核积分达标': 'Star Rift Score Reached',
  '星核达标': 'Star Rift Domination',
  '时限结算': 'Time Limit Decision',
  '限时结算': 'Time Limit Reached',
  '星核争夺': 'Star Rift',
  '机甲决战': 'Apex Mechs',
  '剧情战役': 'Campaign',
  '经典歼灭': 'Classic',
  '闪电战': 'Blitz',
  '重装对决': 'Standoff',
  '中立争夺': 'Outposts',
  '无尽生存': 'Endless Survival',
  'EVA · 无尽守城中枢': 'EVA · SURVIVAL COMMAND',
  '无尽波次防御战启动': 'ENDLESS HORDE DEFENSE INITIATED',
  '指挥官！敌军无尽装甲潮将在 15 秒后从北/东多路逼近。每清退一波即可触发肉鸽三选一永久强化！':
    'Commander! Endless hostile armor waves arrive in 15s from multiple flanks. Clear each wave to draft a permanent roguelike perk!',
  '无尽生存模式 · 守卫基地': 'ENDLESS SURVIVAL · HOLD THE BASE',
  '第 1 波将在 15 秒后袭来 · 可随时点击「立即召波」抢先赚取 $250': 'Wave 1 arrives in 15s · Click NEXT WAVE early anytime for +$250 bonus!',
  '选择一项永久/爆发战区强化，迎接更猛烈的下一波攻势！': 'Choose a permanent or instant tactical perk before the next wave!',
  '挑选质变流派核心或战术强化，构筑清屏化学反应！': 'Draft a game-changing Core Build or Tactical Perk to snowball your defense!',
  '✦ 先手空投 · 开局肉鸽流派抉择': '✦ VANGUARD DROP · OPENING BUILD DRAFT',
  '肉鸽强化三选一已就绪！下一波将在 14 秒后到来': 'Roguelike 3-card perk draft ready! Next wave arrives in 14s.',
  '肉鸽强化三选一已就绪！挑选质变词条迎接下一波': 'Roguelike 3-card draft ready! Pick a build core before the next wave!',
  '⚡ 侧背暴击!': '⚡ FLANK CRIT!',
  '碾压!': 'CRUSH!',
  '伏击暴击!': 'AMBUSH CRIT!',
  '🌊 落水!': '🌊 DROWNED!',
  '🔧 大桥修复通车!': '🔧 BRIDGE REPAIRED!',
  '🔧 大桥已加固': '🔧 BRIDGE REINFORCED',
  '🛰 卫星站上线!': '🛰 UPLINK ONLINE!',
  '💥 河谷大桥炸毁！渡河通道已切断': '💥 BRIDGE DESTROYED! CROSSING CUT OFF',
  '派工程兵点击桥头「桥梁维修小屋」可立即重建通车': 'Send an Engineer to either Bridge Repair Hut to rebuild the span.',
  '🔧 河谷大桥修复通车！': '🔧 BRIDGE REBUILT & OPEN!',
  '工程兵已完成钢桁架重接，装甲纵队现可重新渡河': 'Engineers restored the bridge trusses — armored columns can cross again!',
  '已在场（限编 1 名）': 'Unique Hero Deployed (Max 1)',
  '训练中（限编 1 名）': 'Hero Training (Max 1)',
  '✦ 光棱超载新星!': '✦ PRISM NOVA!',
  '⚡ 高压磁暴风暴!': '⚡ TESLA STORM!',
  'EMP 冲击': 'EMP PULSE!',
  '战术铁幕': 'IRON CURTAIN!',
  '电磁贯穿炮！': 'RAIL BEAM!',
  '聚变冲锋！': 'FUSION RUSH!',
  '蜂群突袭 ×6！': 'SWARM STRIKE ×6!',
  '⚡ 等离子裂空齐射 ×5！': '⚡ PLASMA BROADSIDE ×5!',
  '地狱毯式轰炸 ×5！': 'CARPET BOMB ×5!',
  '轨道精锐抵达！': 'ORBITAL ELITES DEPLOYED!',
  '全军超频急救 +$1,000': 'ARMY OVERCLOCK HEAL +$1,000',
  '冷却 -60% · 三军授勋！': 'CD -60% · ARMY PROMOTED!',
  '🛡 铁壁防线落成 · 全基地抢修 +40%!': '🛡 FORTRESS LINE DEPLOYED · BASE REPAIRED +40%!',
  '⚡ 特种奇袭抵达 · 15s 全图透视!': '⚡ SPEC-OPS ARRIVED · 15s FULL MAP REVEAL!',
  '🔥 绝境背水一战！全军死守反击': '🔥 LAST STAND OVERDRIVE! ALL HANDS DEFEND!',
  '⚠ 敌方主基地濒危触发「绝境背水一战」：敌军部队与防御塔 10 秒全面超频死守！': '⚠ Enemy Yard critical — hostile forces triggered 10s LAST STAND OVERDRIVE!',
  '⚡ 极端天象 · 离子风暴降临！能量武器 +15%，空中航速 -20%（12s）！': '⚡ STORM FRONT · Ion Storm active! Energy +15% DMG, Air -20% Speed (12s)!',
  '❄ 极端天象 · 极地暴风雪来袭！全军视野 -2 格（12s）！': '❄ STORM FRONT · Polar Blizzard active! All vision -2 tiles (12s)!',
  '🛡 仁帅护盾 · 光棱与焊修组就位!': '🛡 GUARDIAN AEGIS · PRISM & REPAIR READY!',
  '⚔ 铁腕强攻 · 泰坦狂热空降!': '⚔ IRON ASSAULT · TITAN SURGE DROP!',
  '✦ 史诗英雄降临 · 光棱指挥官': '✦ FACTION HERO DEPLOYED · PRISM COMMANDER',
  '⚡ 史诗英雄降临 · 磁暴突击英雄': '⚡ FACTION HERO DEPLOYED · TESLA COMMANDO',
  '✦ 传奇英雄就位 · 光棱指挥官': '✦ FACTION HERO DEPLOYED · PRISM COMMANDER',
  '✦ 传奇英雄就位 · 磁暴突击英雄': '✦ FACTION HERO DEPLOYED · TESLA COMMANDO',
  '✦ 传奇英雄就位 · 光棱先锋': '✦ FACTION HERO DEPLOYED · PRISM VANGUARD',
  '✦ 传奇英雄就位 · 沃尔科夫': '✦ FACTION HERO DEPLOYED · VOLKOV',
  '战区战术增援抉择': 'TACTICAL REINFORCEMENT DRAFT',
  '点选一项立即生效的战场扭转指令（不暂停战斗）': 'Pick 1 instant battlefield protocol (live, no pause)',
  '✦ 传奇特种英雄「光棱指挥官」抵达前线！按 W 释放主动终极技！': '✦ Faction Hero Prism Commander arrived! Press [W] for Prism Nova!',
  '✦ 传奇特种英雄「磁暴突击英雄」抵达前线！按 W 释放主动终极技！': '✦ Faction Hero Tesla Commando arrived! Press [W] for Tesla Storm!',
  '被动光环：周围友军攻速 +15% · [W] 光棱超载新星': 'Aura: Allies within 5.5 tiles +15% Attack Speed · [W] Prism Nova',
  '被动光环：周围友军减伤 15% · [W] 高压磁暴风暴': 'Aura: Allies within 5.5 tiles -15% Damage Taken · [W] Tesla Storm',
  '🏰 堡垒已驻防!': '🏰 BUNKER GARRISONED!',
  '🚨 堡垒危急·紧急撤离!': '🚨 BUNKER CRITICAL · AUTO-EVAC!',
  '请驶近陆地海岸再卸载部队': 'Move closer to land shore before unloading!',
  '🚤 两栖登陆艇正自动驶向最近海岸抢滩卸载！': '🚤 Hovercraft auto-routing to nearest shore for beach landing!',
  '⚡ 超导破甲!': '⚡ SUPERCONDUCT SHATTER!',
  '💨 战术烟幕!': '💨 TACTICAL SMOKE!',
  '🔥 森林起火！烧穿开辟通路': '🔥 FOREST ABLAZE! CARVING NEW CORRIDOR',
  '⚡ 雷暴过载充能!': '⚡ STORM TESLA OVERCHARGE!',
  '🎖 绝境生还!': '🎖 MIRACLE SURVIVOR!',
  '⚡ 载具装甲完好无法强行劫车：先用 EMP/磁暴瘫痪或打残至 35% 以下！': '⚡ Target armor intact — stun with EMP/Tesla or weaken below 35% HP to hijack!',
  '经典红警骚操作达成！新接管重甲已就位，立刻掉转炮口反击！': 'Classic Red Alert maneuver! Reclaimed armor online — turn the turret and counter-fire!',
  '⚡ 敌营短路断电 8s!': '⚡ ENEMY BASE BLACKOUT 8s!',
  '⚡ 破坏电网成功！敌方全基地强制短路断电 8 秒，防御炮塔全部停摆！': '⚡ Grid sabotaged! Enemy base forced into 8s blackout — all defense turrets offline!',
  '★ 偷星老兵出厂!': '★ VETERAN BLUEPRINT DEPLOYED!',
  // V67 六幕战役全量英文补齐（任务简报、战术抉择卡、支线悬赏与结局通讯）
  '3 分钟高燃开局！率光棱指挥官、喷火突击队与工程师直扑前沿地堡与装甲纵队，瞬享清剿、抢修与空降破阵！': '3-minute adrenaline opener! Lead Prism Commander, Flamers & Engineer straight into forward bunkers and armor!',
  '晨雾弥漫的大河要冲，死守双桥抗击沃尔科夫装甲先锋，在雷暴空降增援与战术抉择后渡桥反攻！': 'Misty river chokepoint! Hold twin bridges against Volkov’s vanguard, then counterattack after storm drop-pod reinforcements!',
  '雷暴倾盆的玄武峡谷，随陈凛上校率老兵泰坦与光棱突袭核电站，引爆电网瘫痪磁暴防线！': 'Storm-lashed basalt canyon! Strike enemy Nuclear Reactors with Col. Chen’s veteran Titans & Prisms to blackout Tesla defenses!',
  '星夜决战平原！迎战沃尔科夫「陨星」航母与基洛夫空天舰队，在超武对轰与破晓总攻中撕碎红军天基封锁线！': 'Starlit plains showdown! Shatter Volkov’s Meteor Carrier & Kirov blockade in a superweapon clash at dawn!',
  '破晓总攻！携手满级 Lv3 王牌泰坦与天基离子炮踏平红军前敌司令部': 'Dawn assault! Lead your Lv3 Ace Titan and Orbital Ion strikes to crush the Soviet plains HQ.',
  '击溃红军平原指挥中枢，打通进军极地冰湖要塞的最后通道': 'Destroy the Soviet plains command center to open the final approach to the Arctic Citadel.',
  '暴雨暮色中的废墟都市！红军游击军团盘踞十字路口三座钢筋地堡，率喷火兵、狙击手与光棱纵队逐栋清剿！': 'Stormy urban ruins! Red guerrillas hold three crossroads bunkers—breach and clear block-by-block with Flamers, Snipers & Prisms!',
  '风雪呼啸的极地冰湖要塞！沃尔科夫亲率双天启与英雄重甲死守雪原堡垒，率空天舰队与王牌泰坦终结战争！': 'Blizzard-swept Arctic fortress! Volkov defends the frozen citadel with twin Apocalypses—end the war with Carrier & Ace Titan!',
  '林澈上校「光棱统帅」': 'COL. LIN · PRISM COMMANDER',
  '光棱指挥官「星穹一号」': 'COL. LIN · PRISM COMMANDER',
  '黎明来了！满级 Lv3 精英王牌「泰坦」已空降战区，下达最终增援命令，撕碎红军平原封锁线！':
    'Dawn breaks! An Lv3 Elite Ace Titan has landed — pick your strike command and shatter the Soviet blockade!',
  '✦ 第 IV 幕高潮 · 破晓路线抉择': '✦ ACT IV CLIMAX · DAWN DOCTRINE',
  '以精准护城还是全频轨道火力击穿平原封锁线？': 'Breach the plains blockade with surgical precision or total orbital fire?',
  '🛡 仁帅 · 精准破晓': '🛡 GUARDIAN · PRECISION DAWN',
  '✦ 第 III 幕高潮 · 都市路线抉择': '✦ ACT III CLIMAX · URBAN DOCTRINE',
  '破晓突击 · 武器全开': 'FIRST CONTACT · WEAPONS HOT',
  '光棱阵列已充能完毕！喷火组跟我压制前方地堡，工程师顺手回收路旁战车残骸！': 'Prism array hot! Flamers on me to clear that bunker—Engineer, salvage that armored wreck!',
  '防线失守': 'DEFENSE BREACHED',
  '这就是你们的全部实力？整顿残部再来挑战我的钢铁军团吧！': 'Is that all you have? Regroup your remnants and challenge my Iron Legion again!',
  '沃尔科夫元帅 · 宿敌加密频段': 'MARSHAL VOLKOV · RIVAL CHANNEL',
  '✦ 序章高潮 · 破晓路线抉择': '✦ PROLOGUE CLIMAX · DAWN DOCTRINE',
  '你的战略风格将载入战役档案，影响后续关卡增援与终局结局': 'Your strategic doctrine carries across acts, shaping reinforcements and final endings',
  '🛡 仁帅路线': '🛡 GUARDIAN',
  '掩护护盾 · 光棱与焊修组': 'Guardian Shield · Prism & Welders',
  '空降老兵光棱 + 工程师，全军急救 35% + $600（后续关卡 +$800 & 经验+15%）': 'Drop Vet Prism + Engineer, heal 35% + $600 (+$800 & +15% XP in later acts)',
  '⚔ 铁腕路线': '⚔ IRON FIST',
  '铁拳强攻 · 泰坦狂热空降': 'Iron Barrage · Titan Overdrive',
  '空降老兵泰坦 + 全军 14s 超频 + 超武 -25s（后续关卡全军火力+8% & 暴击+15%）': 'Drop Vet Titan + 14s Surge + Super -25s (+8% Fire & +15% Flank in later acts)',
  '均衡增援': 'BALANCED',
  '全军超频 + $1,000': 'Overclock & $1,000',
  '全军 14 秒狂热加速 + 35% 急救 + $1,000 军费': '14s army Overdrive + 35% heal + $1,000 war funds',
  '河谷补给线已掌控': 'Valley Supply Line Secured',
  '工程师成功接管河谷前哨！额外军费 $1,200 与 40% 战术狂热已注入全军！': 'Engineer captured the Valley Outpost! +$1,200 funds & +40% Tactical Surge awarded!',
  '✦ 第 I 幕高潮 · 河谷路线抉择': '✦ ACT I CLIMAX · RIVER DOCTRINE',
  '保桥护民（仁帅）或铁拳强破（铁腕）将跨幕改变后续战局与沃尔科夫应对': 'Guardian or Iron Fist choices persist across acts and reshape Volkov’s countermeasures',
  '🛡 仁帅 · 保桥护民': '🛡 GUARDIAN · PRESERVE BRIDGES',
  '护桥光棱与抢修组': 'Guardian · Preserve Bridges',
  '空降老兵光棱 + 焊修工程师 + 全军 35% 急救 + $600（仁帅路线 +1）': 'Drop Vet Prism + Welder Engineer + 35% heal + $600 (Guardian +1)',
  '⚔ 铁腕 · 铁拳碾压': '⚔ IRON · SCORCHED PUSH',
  '强攻泰坦与全军狂热': 'Iron · Scorched Breakthrough',
  '轨道空降老兵泰坦 + 全军 14s 超频狂热 + 超武 -25s（铁腕路线 +1）': 'Drop Vet Titan + 14s Surge + Super -25s (Iron Fist +1)',
  '光棱破甲': 'PRISM STRIKE',
  '空投双老兵光棱': 'Twin Veteran Prisms',
  '前线再空降 2 台老兵光棱坦克，撕碎敌方重甲与塔群': 'Drop 2 Veteran Prism Tanks at the front to melt heavy armor and turrets',
  '3 分钟闪电破核达成': '3-Min Reactor Blitz Complete',
  '高速突袭摧毁首座核电站！总部额外拨发 $1,500 闪电突袭奖金！': 'Destroyed the first Nuclear Reactor under 3 minutes! +$1,500 Blitz Bonus awarded!',
  '✦ 第 II 幕高潮 · 峡谷路线抉择': '✦ ACT II CLIMAX · CANYON DOCTRINE',
  '趁敌方电网离线，选择你的战术与路线立场': 'Strike while enemy Tesla grids are offline — choose your doctrine',
  '🛡 仁帅 · 精准控灾': '🛡 GUARDIAN · CONTAINMENT',
  '稳态光棱突击与战地抢修': 'Guardian · Precision Containment',
  '控制核辐射扩散：空降光棱+焊修组+全军急救 35%+$600（仁帅 +1）': 'Contain fallout: Drop Prism + Welders + 35% heal + $600 (Guardian +1)',
  '⚔ 铁腕 · 过载强破': '⚔ IRON · OVERLOAD PUSH',
  '铁血泰坦强攻 + 超武提速': 'Iron · Overload Assault',
  '引爆电网余能：空降老兵泰坦+14s狂热+超武冷却-25s（铁腕 +1）': 'Exploit grid surge: Drop Vet Titan + 14s Surge + Super -25s (Iron +1)',
  '科技压制': 'TECH SURGE',
  '全军技能 -60% 冷却': 'Tech Surge -60% CD',
  '全部支援技与超武冷却缩减 60%，3 台主力晋升老兵': '-60% cooldown on all Powers & Superweapons + promote 3 frontline units',
  '敌方空天旗舰陨落！': 'Enemy Aerial Flagship Down!',
  '天基轨道炮充能加速 25 秒 + $2,000 斩首赏金！把剩下的敌舰全部打下来！': 'Orbital Ion Cannon -25s CD + $2,000 Decapitation Bounty! Clear the skies!',
  '✦ 第 III 幕终局 · 破晓路线抉择': '✦ ACT III FINALE · DAWN DOCTRINE',
  '以精准护城还是全频轨道毁灭终结战争？这将直接定格你的终章结局': 'End the war with precision defense or total orbital fire? Determines your epilogue',
  '🛡 仁帅 · 精准终战': '🛡 GUARDIAN · PRECISION DAWN',
  '破晓护盾与光棱抢修组': 'Guardian · Precision Dawn',
  '保全平原城防：空降老兵光棱 + 工程师 + 全军急救 35% + $600（仁帅 +1）': 'Spare the plains: Drop Vet Prism + Engineer + 35% heal + $600 (Guardian +1)',
  '⚔ 铁腕 · 轨道毁灭': '⚔ IRON · ORBITAL FURY',
  '天基过载泰坦总攻': 'Iron · Orbital Annihilation',
  '绝不手软：空降老兵泰坦 + 14s 全军狂热 + 超武冷却 -25s（铁腕 +1）': 'No mercy: Drop Vet Titan + 14s Surge + Super -25s (Iron +1)',
  '机甲王牌': 'MECH ACES',
  '轨道双泰坦空降': 'Twin Orbital Titans',
  '在决战前线空降 2 台老兵泰坦重甲，正面碾碎敌阵': 'Drop 2 Veteran Titan Mechs directly onto the front line',
  '✦ 第 IV 幕高潮 · 都市路线抉择': '✦ ACT IV CLIMAX · URBAN DOCTRINE',
  '逐栋精准救民（仁帅）还是铁拳夷平巷道（铁腕）？': 'Clear block-by-block to spare civilians (Guardian) or raze the sector (Iron)?',
  '🛡 仁帅 · 护民清剿': '🛡 GUARDIAN · CIVILIAN SHIELD',
  '光棱精准清楼与战地急救': 'Guardian · Civilian Shield',
  '精准拔点不毁街区：空降光棱 + 焊修工程师 + 全军急救 35% + $600（仁帅 +1）': 'Surgical breach: Drop Prism + Welder Engineer + 35% heal + $600 (Guardian +1)',
  '⚔ 铁腕 · 焦土平推': '⚔ IRON · RAZE SECTOR',
  '泰坦焦土破城总攻': 'Iron · Raze the Sector',
  '重装开道：空降老兵泰坦 + 全军 14s 狂热 + 超武冷却 -25s（铁腕 +1）': 'Heavy steamroll: Drop Vet Titan + 14s Surge + Super -25s (Iron +1)',
  '巷战强冲': 'URBAN BLITZ',
  '✦ 第 V 幕终局 · 极地路线抉择': '✦ ACT V FINALE · ARCTIC DOCTRINE',
  '决定极地终战的最终信条，定格全战役史诗结局': 'Choose your final Arctic doctrine to seal the campaign epilogue',
  '🛡 仁帅 · 极光护航': '🛡 GUARDIAN · AURORA ESCORT',
  '破冰光棱与战地救援组': 'Guardian · Aurora Escort',
  '护送老兵全员凯旋：空降光棱 + 工程师 + 全军急救 35% + $600（仁帅 +1）': 'Bring every veteran home: Drop Prism + Engineer + 35% heal + $600 (Guardian +1)',
  '⚔ 铁腕 · 冰原铁幕': '⚔ IRON · ARCTIC HAMMER',
  '极地铁拳泰坦毁灭冲击': 'Iron · Arctic Hammer',
  '绝对武力终结沃尔科夫：空降老兵泰坦 + 14s 狂热 + 超武 -25s（铁腕 +1）': 'Overwhelming force: Drop Vet Titan + 14s Surge + Super -25s (Iron +1)',
  '极地超频': 'ARCTIC SURGE',
  '敌方核电殉爆 · 军费 +$2,000': 'ENEMY REACTOR DETONATED · +$2,000',
  // V68 无尽生存与每日挑战全量英文补齐（16 项词条飘字、波次简报与提示）
  '火力超载 +18%!': 'OVERLOAD +18% DMG!',
  '纳米复合甲 +15% 减伤!': 'NANO ARMOR -15% DMG TAKEN!',
  '+$1,400 · 采矿 +25%': '+$1,400 · MINING +25%',
  '涡轮增压 +18% · 冷却减半': 'TURBO +18% SPD · -50% CD',
  '超武已解禁 · 10s 就绪!': 'SUPERWEAPON UNLOCKED · READY IN 10s!',
  '★ 全军光棱折射链激活!': '★ PRISM CHAIN +2 ACTIVE!',
  '★ 防御塔高压 EMP 过载!': '★ TURRET EMP OVERLOAD ACTIVE!',
  '★ 焦土铝热燃烧弹就绪!': '★ THERMITE NAPALM SHELLS ONLINE!',
  '★ 敌军殉爆弹片连锁!': '★ SHRAPNEL CHAIN DETONATION!',
  '★ 战地纳米吸能 18%!': '★ VAMPIRIC NANITES 18% ACTIVE!',
  '★ 残骸蜂群孵化启动!': '★ WRECK DRONE SWARM ONLINE!',
  '★ 轨道常备装甲连就绪!': '★ ORBITAL GARRISON DROP READY!',
  '★ 狂热永动反应堆激活!': '★ SURGE PERPETUAL REACTOR ONLINE!',
  '★ 赏金猎人 +$45/杀!': '★ BOUNTY HUNTER +$45/KILL!',
  '★ 轨道轰炸协奏激活!': '★ ORBITAL BARRAGE SYMPHONY!',
  'EVA · 无尽守城中枢': 'EVA · ENDLESS DEFENSE CORE',
  '无尽波次防御战启动': 'ENDLESS SURVIVAL INITIATED',
  '指挥官！敌军无尽装甲潮将在 15 秒后从北/东多路逼近。每清退一波即可触发肉鸽三选一永久强化！': 'Commander! Hostile armor waves inbound in 15s from multiple flanks. Clear each wave to draft a permanent Roguelike upgrade!',
  '无尽生存模式 · 守卫基地': 'ENDLESS SURVIVAL · HOLD THE LINE',
  '第 1 波将在 15 秒后袭来 · 可随时点击「立即召波」抢先赚取 $250': 'Wave 1 inbound in 15s — click Call Wave early for +$250 bonus',
  '✦ 先手空投 · 开局肉鸽流派抉择': '✦ OPENING DROP · DRAFT YOUR BUILD',
  '挑选质变流派核心或战术强化，构筑清屏化学反应！': 'Draft a build-defining core perk or tactical boost for explosive synergies!',
  '肉鸽强化三选一已就绪！挑选质变词条迎接下一波': 'Roguelike 3-card upgrade ready! Pick a synergy perk for the next wave',
  // V69 星核争夺全量英文补齐（连杀播报 / 终极裂变 / 能量核 / 战术模组）
  '✦ 终极技「星穹裂变」充能完毕！按 Tab 选点释放': '✦ STAR NOVA 100% READY! Press [Tab] to target',
  '双杀 · DOUBLE KILL': 'DOUBLE KILL',
  '三杀 · TRIPLE KILL': 'TRIPLE KILL',
  '四杀 · QUADRA KILL': 'QUADRA KILL',
  '五杀 · PENTA KILL': 'PENTA KILL',
  '主宰战场 · UNSTOPPABLE': 'UNSTOPPABLE',
  '击坠敌方指挥机': 'ENEMY FALCON DOWN',
  '白隼冷却 -2s · 星核充能加速': 'Falcon Cooldown -2s · Nova Charge Boosted',
  '✦ 战术能量核已投放 · 抢夺获 +$300 与 30% 终极充能': '✦ TACTICAL ENERGY ORB DROPPED · Capture for +$300 & +30% Nova Charge',
  '⚠ 敌方白隼启动星穹裂变，注意规避预警圈！': '⚠ Enemy Falcon triggered Star Nova — Evacuate the blast zone!',
  '星核已转移 · 按 U 集结部队': 'Star Rift Relocated — Press [U] to rally forces',
  '本局已启用「禁用超武」变异规则': 'Superweapons disabled by active Skirmish Mutator',
  '📦 抢获战术铁幕箱：周边友军获得 5 秒铁幕减伤与护盾充能！': '📦 Iron Shield Crate secured: nearby allies gain 5s Iron Curtain & full shield!',
  '📦 抢获王牌演训箱：周边友军全员获得老兵晋升经验！': '📦 Ace Drill Crate secured: nearby allies receive veteran promotion XP!',
  '⚡ 轨道充能 · 冷却 -50%!': '⚡ ORBITAL OVERCHARGE · CD -50%!',
  '📦 抢获轨道充能核心：全部英雄大招立刻刷新，支援/超武/子阵营协议冷却减半！': '📦 Orbital Overcharge Crate secured: all Hero Ultimates reset & Power/Superweapon/Protocol cooldowns halved!',
  '敌军全灭': 'Enemy Forces Eliminated',
  '⚡ 侧背暴击!': '⚡ FLANK CRIT!',
  '⚡ 超导破甲!': '⚡ SUPERCONDUCT!',
  '🛰 卫星扫描展开：目标区域视野揭开并反隐形（12s）': '🛰 Recon Scan active: target zone revealed & stealth detected (12s)',
  '🛰 卫星扫描展开：目标区域视野揭开、反隐形且敌军易伤 +15%（12s）': '🛰 Recon Scan active: zone revealed, stealth detected & +15% enemy dmg taken (12s)',
  '⚡ 电磁脉冲已引爆': '⚡ EMP Blast detonated',
  '⚠ 我方部队遭到敌方电磁脉冲瘫痪！': '⚠ Warning: Allied forces stunned by enemy EMP!',
  '该区域地形受阻，无法空降': 'Drop zone obstructed — cannot paradrop here',
  '⚠ 敌方基地防空禁区：不可在敌主基地 12 格内直接空降': '⚠ Enemy AA perimeter: cannot paradrop within 12 tiles of hostile Construction Yard',
  '⚠ 侦测到敌方伞兵空降！': '⚠ Warning: Hostile paratroopers dropping!',
  '✈ 双机超音速精导空袭已切入航线！': '✈ Supersonic Airstrike inbound on target corridor!',
  '⚠ 警告：侦测到敌方超音速精导空袭俯冲！': '⚠ Warning: Hostile supersonic airstrike incoming!',
  '🚀 喀秋莎饱和火箭炮击齐射已锁定目标区！': '🚀 Katyusha saturation rocket barrage locked on target!',
  '⚠ 警告：敌方喀秋莎饱和炮击来袭！立即散开！': '⚠ Warning: Hostile Katyusha barrage incoming — SCATTER!',
  '🛡 战术铁幕已展开（范围内无友方载具）': '🛡 Tactical Iron Curtain deployed (no allied vehicles in radius)',
  '空天航母 10.5 格内无敌方目标': 'No hostile targets within 10.5 tiles of Meteor Carrier',
  '浮空炮艇 10 格内无敌方目标': 'No hostile targets within 10 tiles of Dawn Gunship',
  '前方地形受阻，无法布设地雷': 'Terrain obstructed — cannot deploy anti-armor mines here',
  '建筑生产中…就绪后点击地图放置（可按右键取消）': 'Structure building… click terrain to place when ready (right-click cancel)',
  '没有待放置的建筑：先在建造栏下单': 'No structure ready to place — queue one in the build bar first',
  '大桥结构完好无损，无需维修': 'Bridge structure intact — no repairs needed',
  '🔧 工程兵已修复河谷大桥，战略通路重新开放！': '🔧 Engineers rebuilt the river bridge — crossing reopened!',
  '🔧 工程兵已将河谷大桥耐久修复至 100%': '🔧 Engineers restored river bridge integrity to 100%',
  '💥 河谷大桥已炸毁！渡河通道切断，派工程兵前往桥头维修小屋即可修复': '💥 River bridge destroyed! Crossing cut — send an Engineer to the Bridge Repair Hut to rebuild.',
  '截获敌军绝密试验兵器！已归入我方序列，尽情让对手尝尝自家王牌的滋味！': 'Captured classified enemy prototype! Deployed under your command — turn their own tech against them!',
  '实时指挥权已移交！由你亲手改写这场战局的结局！': 'Live command transferred! Rewrite the outcome of this battle yourself!',
  '⚡ 决战破局时刻 · 全军总攻过载！': '⚡ OVERDRIVE PHASE · TOTAL WAR SURGE!',
  '采矿收益 +60% · 移速 +12% · 超武充能提速 1.5× · 中场空投 $1,200 决战补给箱！': 'Ore +60% · Speed +12% · Superweapon Charge 1.5× · $1,200 Midfield War Crate Dropped!',
  '目标血量过高，无法占领（需低于50%）': 'Target HP too high to capture (must be below 50%)',
  '⚡ 决战破局时刻启动！双倍节奏 + 中场 $1,200 补给箱已空投，一举终结战局！': '⚡ Sudden-Death Showdown! 2× pace + $1,200 midfield crate dropped — finish the fight!',
  '⚠ 采矿线中断：矿车全部损失！战车工厂 → 驮马采矿车（$900）补线': '⚠ Mining halted: All Harvesters lost! Train a replacement ($900) at War Factory',
  '⚠ 采矿线中断：60s 无矿石入账，检查矿车是否受阻（I 键定位矿车）': '⚠ Mining stalled: 60s with zero ore income — press [I] to inspect Harvesters',
  '📡 雷达预警：侦测到敌方部队集结来袭，做好防御！': '📡 Radar Alert: Hostile assault wave converging — prepare defenses!',
  '轨道动能炮充能完毕（V 键发射）': 'Superweapon fully charged — press [V] to fire!',
  '⚠ 河谷大桥结构受损过半！继续轰炸将切断通路！': '⚠ River bridge below 50% integrity — further strikes will collapse the crossing!',
  '⚠ 精炼厂全部被摧毁！矿车无法卸货，重建精炼厂恢复经济': '⚠ All Refineries destroyed! Rebuild a Refinery to resume ore income',
  '矿车受阻，正在重新规划卸货路线': 'Harvester obstructed — rerouting back to Refinery',
  '⚠ 矿车严重受阻，已就近调度并标记检查路线': '⚠ Harvester stuck — dispatched to nearest clear route',
  '电力供应已恢复': 'Power grid restored — defenses & full build speed online',
  '无法在此建造': 'Cannot build here — terrain blocked or out of range',
  '此处无法展开': 'Cannot deploy MCV here — clear open ground required',
  '🎯 部队正在轰炸河谷大桥！': '🎯 Forces bombarding river bridge!',
  '✦ 基洛夫重型飞艇已升空（对建筑伤害 +35%）': '✦ Kirov Airship reporting! (+35% vs structures)',
  '⚠ 警告：侦测到敌方基洛夫重型飞艇升空！速建防空火力！': '⚠ WARNING: Enemy Kirov Airship detected! Build Anti-Air immediately!',
  '🚛 建造厂已打包为机动基地车！可转移至新矿区后按 D 重新展开': '🚛 Construction Yard packed into MCV! Move to a new site and press [D] to redeploy',
  '🔇 已开启静默停火（仅响应手动右键点名，伏击潜行绝不提前破隐）': '🔇 Hold-Fire ON (manual right-click focus-fire only — stealth preserved!)',
  '🔥 已恢复自由开火（自动索敌交战）': '🔥 Weapons Free restored (auto-engaging hostiles)',
  '🔧 工程师安全拆除敌方潜伏地雷（+$50 拆弹回收）': '🔧 Engineer safely disarmed enemy stealth mine (+$50 salvage)',
  '🔧 排雷 +$50': '🔧 DISARM +$50',
  '星核模式需保留至少一座建造厂用于白隼复活': 'Star Rift mode requires keeping at least one Construction Yard for Falcon respawn',
  '无尽生存模式需保留至少一座建筑维持防线': 'Endless Survival requires keeping at least one building to hold the line',
  '🎯 防御塔已锁定集火目标': '🎯 Defense turrets locked onto priority target',
  '🔧 已暂停全基地建筑同步维修': '🔧 Paused base-wide structure repairs',
  '🔇 音频已静音（按 M 恢复）': '🔇 Audio muted (press [M] to unmute)',
  '🔊 音频已恢复': '🔊 Audio restored',
  '参战席位须为 2～8 个': 'Match requires 2–8 seats',
  '本地对局最多支持一名真人': 'Local matches support at most 1 human player',
  '请选择席位类型和电脑难度': 'Please choose seat role and AI difficulty',
  '请选择阵营': 'Please select a faction',
  '请选择 1～8 队': 'Please select Team 1–8',
  '每个席位需要不同的颜色': 'Each seat must have a distinct color',
  '请选择不同的出生点': 'Each seat must have a distinct spawn point',
  '至少需要两支不同的队伍': 'At least two opposing teams are required',
};

export function translateZhToEn(text) {
  if (!text) return text;
  if (EN_TEXT_MAP[text]) return EN_TEXT_MAP[text];
  // 常见动态模板兜底翻译
  const mBrDrown = text.match(/^💥 大桥炸毁！(\d+) 支过桥部队坠河$/);
  if (mBrDrown) return `💥 BRIDGE DESTROYED! ${mBrDrown[1]} UNITS DROWNED`;
  const mBrCollapse = text.match(/^💥 河谷大桥崩塌！(\d+) 个过桥单位坠河全灭！（派工程兵点桥头维修小屋可重建）$/);
  if (mBrCollapse) return `💥 River bridge collapsed! ${mBrCollapse[1]} crossing unit(s) lost — send an Engineer to the Bridge Repair Hut.`;
  const mNova = text.match(/^✦ 光棱超载新星 ×(\d+)$/);
  if (mNova) return `✦ PRISM NOVA ×${mNova[1]}`;
  const mTesla = text.match(/^⚡ 高压磁暴风暴 ×(\d+)$/);
  if (mTesla) return `⚡ TESLA STORM ×${mTesla[1]}`;
  const mEmpFx = text.match(/^EMP 瘫痪 ×(\d+)$/);
  if (mEmpFx) return `⚡ EMP STUN ×${mEmpFx[1]}`;
  const mParaFx = text.match(/^前沿空降 ×(\d+)$/);
  if (mParaFx) return `🪂 PARADROP ×${mParaFx[1]}`;
  const mIronFx = text.match(/^战术铁幕 ×(\d+)$/);
  if (mIronFx) return `🛡 IRON CURTAIN ×${mIronFx[1]}`;
  const mRailFx = text.match(/^电磁贯穿 ×(\d+)$/);
  if (mRailFx) return `⚡ RAIL BEAM ×${mRailFx[1]}`;
  const mCrateShield = text.match(/^🛡 铁幕护盾 ×(\d+)$/);
  if (mCrateShield) return `🛡 IRON SHIELD ×${mCrateShield[1]}`;
  const mCrateProm = text.match(/^★ 全队晋升 ×(\d+)$/);
  if (mCrateProm) return `★ SQUAD PROMOTED ×${mCrateProm[1]}`;
  const mObjSpawn = text.match(/^✦ 战略空投热点激活「(.+)」！派地面部队占领中央光圈 8 秒夺取重奖！$/);
  if (mObjSpawn) {
    const map = { '战略金库空投': 'War Vault', '轨道精锐空投': 'Orbital Drop', '战区超频信标': 'Sector Overdrive', '截获敌方试验旗舰': 'Classified Prototype', '轨道超武充能信标': 'Orbital Recharge' };
    return `✦ Drop Zone active (${map[mObjSpawn[1]] || mObjSpawn[1]})! Hold the ring for 8s to claim!`;
  }
  const mObjWin = text.match(/^🏆 成功占领战略热点！已获得「(.+)」奖励！$/);
  if (mObjWin) {
    const map = { '战略金库空投': 'War Vault', '轨道精锐空投': 'Orbital Drop', '战区超频信标': 'Sector Overdrive', '截获敌方试验旗舰': 'Classified Prototype', '轨道超武充能信标': 'Orbital Recharge' };
    return `🏆 Drop Zone captured! Claimed ${map[mObjWin[1]] || mObjWin[1]} reward!`;
  }
  const mObjFx = text.match(/^✦ 夺取「(.+)」!$/);
  if (mObjFx) {
    const map = { '战略金库空投': 'WAR VAULT', '轨道精锐空投': 'ORBITAL DROP', '战区超频信标': 'SECTOR OVERDRIVE', '截获敌方试验旗舰': 'CLASSIFIED PROTOTYPE', '轨道超武充能信标': 'ORBITAL RECHARGE' };
    return `✦ ${map[mObjFx[1]] || mObjFx[1]} CLAIMED!`;
  }
  const mObjLose = text.match(/^⚠ 敌军夺取了中场战略热点「(.+)」！$/);
  if (mObjLose) {
    const map = { '战略金库空投': 'War Vault', '轨道精锐空投': 'Orbital Drop', '战区超频信标': 'Sector Overdrive', '截获敌方试验旗舰': 'Classified Prototype', '轨道超武充能信标': 'Orbital Recharge' };
    return `⚠ Hostiles captured the midfield Drop Zone (${map[mObjLose[1]] || mObjLose[1]})!`;
  }
  const mLastStandFx = text.match(/^🔥 背水一战! \+\$(\d+)$/);
  if (mLastStandFx) return `🔥 LAST STAND! +$${mLastStandFx[1]}`;
  if (text === '🔥 5连斩狂暴!') return '🔥 5-KILL RAMPAGE!';
  if (text === '👑 10连斩战神!') return '👑 10-KILL UNSTOPPABLE!';
  const mFlagshipBounty = text.match(/^🏆 屠龙赏金 \+\$(\d+)!$/);
  if (mFlagshipBounty) return `🏆 FLAGSHIP SLAYER +$${mFlagshipBounty[1]}!`;
  const mFlagshipMsg = text.match(/^🏆 屠龙赏金 \+\$(\d+)!（额外充能战术狂热）$/);
  if (mFlagshipMsg) return `🏆 Flagship Slayer Bounty +$${mFlagshipMsg[1]}! (+Tactical Surge)`;
  const mLastStandSub = text.match(/^基地濒危激发终极斗志：全军与防御塔 10 秒超频过载 · 急救 \+25% · 紧急军费 \+\$(\d+)$/);
  if (mLastStandSub) return `Yard critical! All units & turrets overcharged 10s · +25% Heal · +$${mLastStandSub[1]} war chest`;
  const mChainFx = text.match(/^🔥 连环殉爆 ×(\d+)!$/);
  if (mChainFx) return `🔥 CHAIN BLAST ×${mChainFx[1]}!`;
  const mSurgeFx = text.match(/^🔥 战术狂热 ×(\d+)\s+\+\$(\d+)$/);
  if (mSurgeFx) return `🔥 TACTICAL SURGE ×${mSurgeFx[1]} +$${mSurgeFx[2]}`;
  const mClear = text.match(/^🔥 烈焰清楼 ×(\d+)!$/);
  if (mClear) return `🔥 GARRISON CLEARED ×${mClear[1]}!`;
  const mSnipe = text.match(/^🎯 狙杀驻军 ×(\d+)$/);
  if (mSnipe) return `🎯 GARRISON SNIPED ×${mSnipe[1]}`;
  const mLand = text.match(/^🚤 两栖抢滩 ×(\d+)!$/);
  if (mLand) return `🚤 BEACH LANDING ×${mLand[1]}!`;
  const mSink = text.match(/^🌊 (\d+) 支登艇部队沉没!$/);
  if (mSink) return `🌊 ${mSink[1]} EMBARKED UNITS SUNK!`;
  const mEvac = text.match(/^🏰 (\d+) 名驻守步兵已撤出堡垒$/);
  if (mEvac) return `🏰 ${mEvac[1]} garrisoned troops evacuated bunker`;
  const mAutoEvac = text.match(/^🚨 堡垒危损，(\d+) 名驻守步兵已自动紧急撤离保命！$/);
  if (mAutoEvac) return `🚨 Bunker critical — ${mAutoEvac[1]} garrisoned troop(s) auto-evacuated safely!`;
  const mGarIn = text.match(/^🏰 步兵已进驻「(.+)」（(\d+)\/(\d+)）：射程 \+([\d.]+) · 减伤 (\d+)%（按 D 撤离）$/);
  if (mGarIn) return `🏰 Infantry garrisoned bunker (${mGarIn[2]}/${mGarIn[3]}): +${mGarIn[4]} RNG · -${mGarIn[5]}% DMG ([D] Evacuate)`;
  const mEmbark = text.match(/^🚤 (.+)已登艇（载员 (\d+)\/(\d+)，靠岸按 D 卸载）$/);
  if (mEmbark) return `🚤 Unit embarked Hovercraft (${mEmbark[2]}/${mEmbark[3]}, press [D] near shore to unload)`;
  const mBeachDone = text.match(/^🚤 两栖登陆完成：(\d+) 支突击部队已抢滩展开！$/);
  if (mBeachDone) return `🚤 Amphibious assault complete: ${mBeachDone[1]} strike units deployed ashore!`;
  const mHijackFx = text.match(/^⚡ 劫车成功 · (.+)!$/);
  if (mHijackFx) return `⚡ VEHICLE HIJACKED!`;
  const mHijackBanner = text.match(/^⚡ 破门劫车 · 策反「(.+)」!$/);
  if (mHijackBanner) return `⚡ VEHICLE HIJACKED!`;
  const mHijackMsg = text.match(/^⚡ 工程师破门劫车！已策反接管敌方「(.+)」并紧急修复至 (\d+)% 耐久！$/);
  if (mHijackMsg) return `⚡ Engineer hijacked enemy vehicle and emergency-restored it to ${mHijackMsg[2]}% HP!`;
  const mHijackWarn = text.match(/^⚠ 警报：我方「(.+)」遭到敌军工程师劫持策反！$/);
  if (mHijackWarn) return `⚠ WARNING: Enemy Engineer hijacked one of our vehicles!`;
  const mStealFx = text.match(/^💰 窃取敌库 \+\$(\d+)!$/);
  if (mStealFx) return `💰 TREASURY HEIST +$${mStealFx[1]}!`;
  const mStealMsg = text.match(/^💰 渗透精炼厂成功！从敌方金库直接窃走 \+\$(\d+) 军费！$/);
  if (mStealMsg) return `💰 Refinery infiltrated! Stole +$${mStealMsg[1]} directly from enemy war chest!`;
  const mVetBpFx = text.match(/^★ 窃取老兵蓝图 ×(\d+)!$/);
  if (mVetBpFx) return `★ VETERAN BLUEPRINTS ×${mVetBpFx[1]}!`;
  const mPrismTower = text.match(/^✦ 光棱塔串联 ×(\d+)!$/);
  if (mPrismTower) return `✦ PRISM RELAY ×${mPrismTower[1]}!`;
  // V202: 提升通用单位/建筑/科技与指挥官技能/英雄大招英文查表器，覆盖全部 28 兵种与 6 漏译提示
  const enItemByZh = zhName => {
    for (const [k, def] of Object.entries(UNITS)) if (def?.name === zhName) return EN_ITEMS[k] || zhName;
    for (const [k, def] of Object.entries(BUILDINGS)) if (def?.name === zhName) return EN_ITEMS[k] || zhName;
    for (const [k, def] of Object.entries(UPGRADES)) if (def?.name === zhName) return EN_ITEMS[k] || zhName;
    const aliases = {
      '发电厂': 'Power Plant', '步兵': 'Assault Rifleman', '火箭兵': 'Rocket Soldier', '工程师': 'Combat Engineer',
      '猎豹坦克': 'Cheetah II MBT', '猎豹II主战坦克': 'Cheetah II MBT', '防空猎手': 'Hunter AA', '暴君重坦': 'Tyrant Heavy', '极光重坦': 'Aurora Heavy',
      '火箭炮车': 'MLRS Artillery', '长剑导弹车': 'Longsword MLRS', '两栖气垫艇': 'Amphibious Hovercraft',
      '泰坦巨神机甲': 'Aegis Titan', '天启超级重坦': 'Apocalypse Tank', '黑鹰无人机': 'Ghost Drone', '黑鹰炮艇机': 'Sunrise Gunship',
      '光棱指挥官': 'Col. Lin · Prism Cmdr', '光棱指挥官·林澈': 'Col. Lin · Prism Cmdr', '林澈上校': 'Col. Lin',
      '光棱指挥官·凌霄': 'Col. Lin · Prism Cmdr', '先锋机甲·凌霄': 'Col. Lin · Prism Cmdr',
      '磁暴突击英雄': 'Tesla Commando', '磁暴突击英雄·沃尔科夫': 'Tesla Commando', '磁暴突击·沃尔科夫': 'Tesla Commando',
      '基洛夫空艇': 'Kirov Airship', '空天航母': 'Meteor Carrier', '陨星空天航母': 'Meteor Carrier',
      '采矿车': 'Harvester', '机动基地车': 'MCV',
    };
    return aliases[zhName] || zhName;
  };
  const enPowerOrSkillZh = zhName => {
    const map = {
      '卫星扫描': 'Recon Scan', '电磁脉冲': 'EMP Blast', '前沿空降': 'Paradrop',
      '精导空袭': 'Airstrike', '战术铁幕': 'Iron Curtain', '饱和炮击': 'Katyusha Barrage', '喀秋莎齐射': 'Katyusha Barrage',
      '天基离子炮': 'Ion Cannon', '战术核导弹': 'Tactical Nuke',
      '电磁贯穿炮': 'Rail Pierce', '聚变冲锋': 'Fusion Charge', '蜂群突袭': 'Drone Swarm',
      '地狱毯式轰炸': 'Inferno Carpet Bomb', '光棱超载新星': 'Prism Nova', '光棱新星': 'Prism Nova',
      '高压磁暴风暴': 'Tesla Storm', '磁暴风暴': 'Tesla Storm',
      '光棱谐振过载': 'Prism Overdrive', '纳米战地抢修罩': 'Nanite Repair Dome',
      '空天侦察增援': 'Skyborne Wing Drop', '钢铁洪流冲锋': 'Red Steel Rush',
      '温压燃烧齐射': 'Thermobaric Salvo', '幽灵烟幕突袭': 'Phantom Smoke Raid',
    };
    return map[zhName] || null;
  };
  const mDocCast = text.match(/^(.+?) 子阵营协议启动：(.+?)！$/);
  if (mDocCast) return `${mDocCast[1]} Doctrine Protocol activated: ${enPowerOrSkillZh(mDocCast[2]) || mDocCast[2]}!`;
  const mDocFloat = text.match(/^(💎|🛡|✈|⚙|☢|⚡)\s*(光棱谐振过载|纳米战地抢修罩|空天侦察增援|钢铁洪流冲锋|温压燃烧齐射|幽灵烟幕突袭)[!！]?$/);
  if (mDocFloat) return `${mDocFloat[1]} ${enPowerOrSkillZh(mDocFloat[2]) || mDocFloat[2]}!`;
  const mComboFloat = text.match(/^(战神降临|钢铁洪流|势不可挡|三连突破|双杀连破)\s*×(\d+)\s+\+\$(\d+)$/);
  if (mComboFloat) return `${EN_TEXT_MAP[mComboFloat[1]] || mComboFloat[1]} ×${mComboFloat[2]} +$${mComboFloat[3]}`;
  if (text === '⚡ 烟幕突袭 ×1.35!') return '⚡ Smoke Ambush ×1.35!';
  const mDocEnemy = text.match(/^⚠ 敌军激活子阵营王牌协议：(.+?)！$/);
  if (mDocEnemy) return `⚠ Enemy activated Sub-Faction Protocol: ${enPowerOrSkillZh(mDocEnemy[1]) || mDocEnemy[1]}!`;
  const mDocCd = text.match(/^子阵营协议冷却中（(\d+)s）$/);
  if (mDocCd) return `Doctrine Protocol on cooldown (${mDocCd[1]}s)`;
  if (text === '暂无可读取的本地战局存档') return 'No local saved match found to load';
  if (text === '基地周围无空位，请手动选址') return 'No open space near base — click map to place manually';
  if (text === '建筑开始挂机维修（$0.5/HP）') return 'Building auto-repair started ($0.5/HP)';
  if (text === '已停止维修') return 'Building repair stopped';
  const mPowerTargetMsg = text.match(/^选择「(.+?)」目标区域（右键\/Esc 取消）$/);
  if (mPowerTargetMsg) return `Select target area for "${enPowerOrSkillZh(mPowerTargetMsg[1]) || mPowerTargetMsg[1]}" (Right-click/Esc to cancel)`;
  const mSuperAimMsg = text.match(/^选择(天基离子炮|战术核导弹)落点（右键取消）$/);
  if (mSuperAimMsg) return `Select ${mSuperAimMsg[1] === '战术核导弹' ? 'Tactical Nuke' : 'Ion Cannon'} impact point (Right-click to cancel)`;
  const mSkillCdMsg = text.match(/^(.+?)冷却中（(\d+)s）$/);
  if (mSkillCdMsg && enPowerOrSkillZh(mSkillCdMsg[1])) {
    return `${enPowerOrSkillZh(mSkillCdMsg[1])} on cooldown (${mSkillCdMsg[2]}s)`;
  }
  const mPromote = text.match(/^★ (.+) 晋升为 (?:Lv(\d+) 精英王牌|老兵（Lv(\d+)）)！$/);
  if (mPromote) {
    const mapped = enItemByZh(mPromote[1]);
    const uEn = /[\u4e00-\u9fff]/.test(mapped) ? 'Unit' : mapped;
    const rank = mPromote[2] ? `Elite Ace (Lv${mPromote[2]})` : `Veteran (Lv${mPromote[3]})`;
    return `★ ${uEn} promoted to ${rank}!`;
  }
  const mVetBpMsg = text.match(/^★ 窃取敌军(步兵|装甲)精锐蓝图！接下来生产的 (\d+) 支单位直接天生 Lv1 老兵晋升！$/);
  if (mVetBpMsg) return `★ Stole enemy ${mVetBpMsg[1] === '步兵' ? 'Infantry' : 'Armor'} blueprints! Next ${mVetBpMsg[2]} units deploy at Veteran Lv1!`;
  const mScrapUp = text.match(/^⚙ 废料改装 Lv(\d+) \+\$(\d+)$/);
  if (mScrapUp) return `⚙ SCRAP REFIT Lv${mScrapUp[1]} +$${mScrapUp[2]}`;
  const mScrapRec = text.match(/^🔧 废料回收 \+\$(\d+)$/);
  if (mScrapRec) return `🔧 SCRAP SALVAGE +$${mScrapRec[1]}`;
  const mOverChg = text.match(/^⚡ (.+)超频充能!$/);
  if (mOverChg) return `⚡ TURRET OVERCHARGED!`;
  const mBossBounty = text.match(/^👑 斩首 Boss 赏金 \+\$(\d+)!(.*)$/);
  if (mBossBounty) return `👑 BOSS BOUNTY +$${mBossBounty[1]}!${mBossBounty[2] ? ' (+Tactical Surge)' : ''}`;
  const mAceBounty = text.match(/^💰 猎杀敌方王牌 \+\$(\d+)!(.*)$/);
  if (mAceBounty) return `💰 ACE BOUNTY +$${mAceBounty[1]}!${mAceBounty[2] ? ' (+Tactical Surge)' : ''}`;
  const mPrismLink = text.match(/^✦ 光棱充能 ×(\d+)!$/);
  if (mPrismLink) return `✦ PRISM CONVERGENCE ×${mPrismLink[1]}!`;
  const mAidFloat = text.match(/^\+\$(\d+) 盟友援助$/);
  if (mAidFloat) return `+$${mAidFloat[1]} ALLY AID`;
  const enActor = s => s
    .replace('我方', 'YOU')
    .replace('AI 盟友', 'Allied AI')
    .replace('盟友', 'Ally')
    .replace('简单 AI', 'Easy AI')
    .replace('普通 AI', 'Normal AI')
    .replace('困难 AI', 'Hard AI');
  const mAidMsg = text.match(/^💰 已向「(.+)」划拨应急军费 \$(\d+)！$/);
  if (mAidMsg) return `💰 Transferred $${mAidMsg[2]} war funds to ${enActor(mAidMsg[1])}!`;
  const mSmokeCd = text.match(/^战术烟雾弹冷却中（(\d+)s）$/);
  if (mSmokeCd) return `Tactical Smoke recharging (${mSmokeCd[1]}s)`;
  const mPing = text.match(/^📡 \[(.+)\] 战术信号：(.+)$/);
  if (mPing) {
    const kMap = { '进攻集火': 'ATTACK', '紧急协防': 'DEFEND', '集结合流': 'RALLY', '敌情警告': 'DANGER' };
    return `📡 [${enActor(mPing[1])}] Tactical Ping: ${kMap[mPing[2]] || mPing[2]}`;
  }
  const mAiAck = text.match(/^🤝 \[(.+)\] 收到，(\d+) 支部队(.+)$/);
  if (mAiAck) {
    const act = mAiAck[3].includes('协防') ? 'converging to defend!' : 'mobilizing to strike your ping!';
    return `🤝 [${enActor(mAiAck[1])}] Copy! ${mAiAck[2]} allied units ${act}`;
  }
  const mSalvage = text.match(/^🔧 回收残骸 \+\$(\d+)$/);
  if (mSalvage) return `🔧 WRECK SALVAGED +$${mSalvage[1]}`;
  const mRevenge = text.match(/^🔥 替战友复仇 ×(\d+)!$/);
  if (mRevenge) return `🔥 AVENGING COMRADE ×${mRevenge[1]}!`;
  const mOil = text.match(/^🛢 油井启用 \+\$(\d+)$/);
  if (mOil) return `🛢 OIL DERRICK +$${mOil[1]}`;
  const mDailyTitle = text.match(/^📅 每日战区挑战 · (\d{4}-\d{2}-\d{2})$/);
  if (mDailyTitle) return `📅 DAILY THEATER CHALLENGE · ${mDailyTitle[1]}`;
  const mDailySub = text.match(/积分倍率 ×([\d.]+)$/);
  if (mDailySub) return `GLOBAL SEEDED MUTATORS ACTIVE · SCORE ×${mDailySub[1]}`;
  const mBonus = text.match(/^✦ 支线悬赏达成 · \+\$([\d,]+)$/);
  if (mBonus) return `✦ BONUS COMPLETE · +$${mBonus[1]}`;
  const mNuke = text.match(/^敌方核电殉爆 · 军费 \+\$([\d,]+)$/);
  if (mNuke) return `REACTOR MELTDOWN · +$${mNuke[1]}`;
  const mSurge = text.match(/^(\d+) 个作战单位攻速机动飙升 10 秒/);
  if (mSurge) return `${mSurge[1]} units overclocked for 10s · +22% Emergency Repair · +$400`;
  const mDone = text.match(/^✦ 新手战术特训完成/);
  if (mDone) return '✦ TACTICAL DRILL COMPLETE · +$300';
  const mWaveAtk = text.match(/^第 (\d+) 波敌军进攻！$/);
  if (mWaveAtk) return `WAVE ${mWaveAtk[1]} INBOUND!`;
  const mWaveBoss = text.match(/^⚠ 第 (\d+) 波 · BOSS 终极重装压境！$/);
  if (mWaveBoss) return `⚠ WAVE ${mWaveBoss[1]} · BOSS DREADNOUGHT ASSAULT!`;
  const mWaveClear = text.match(/^✦ 第 (\d+) 波击退 · 赏金 \+\$(\d+)$/);
  if (mWaveClear) return `✦ WAVE ${mWaveClear[1]} CLEARED · +$${mWaveClear[2]}`;
  const mWaveDraft = text.match(/^✦ 第 (\d+) 波清场 · 肉鸽强化三选一$/);
  if (mWaveDraft) return `✦ WAVE ${mWaveDraft[1]} CLEARED · ROGUELIKE DRAFT`;
  // V73-V74 职业编队夺取 & 动态集结提示
  const mSteal = text.match(/^✦ 已夺取编入第 (\d) 编队（已从原编队剥离）$/);
  if (mSteal) return `✦ Stolen into Group #${mSteal[1]} (detached from previous groups)`;
  const mClearRally = text.match(/^🚩 (.+?)集结点已清除$/);
  if (mClearRally) {
    const bNm = mClearRally[1] === '兵营' ? 'Barracks' : mClearRally[1] === '战车工厂' ? 'War Factory' : mClearRally[1] === '建造厂' ? 'Construction Yard' : 'Facility';
    return `🚩 ${bNm} rally point cleared`;
  }
  const mFollowRally = text.match(/^🚩 (.+?)集结点已跟随「(.+?)」（出兵自动增援并归队）$/);
  if (mFollowRally) {
    const bNm = mFollowRally[1] === '兵营' ? 'Barracks' : mFollowRally[1] === '战车工厂' ? 'War Factory' : 'Facility';
    return `🚩 ${bNm} rally locked onto frontline unit (auto-reinforce)`;
  }
  const mOreRally = text.match(/^⛏ (.+?)集结点已定向至指定矿区（新矿车自动前往）$/);
  if (mOreRally) {
    const bNm = mOreRally[1] === '战车工厂' ? 'War Factory' : 'Facility';
    return `⛏ ${bNm} ore rally set (new harvesters auto-route)`;
  }

  const mWaveLoss = text.match(/^防线失守 · 成功守过 (\d+) 波$/);
  if (mWaveLoss) return `Base Overrun · Survived ${mWaveLoss[1]} Waves`;
  const mWaveStop = text.match(/^防线失守 · 止步第 (\d+) 波$/);
  if (mWaveStop) return `Base Overrun · Fell on Wave ${mWaveStop[1]}`;
  const mFlank = text.match(/^(\d+) 个作战单位从 (\d+) 路逼近防线$/);
  if (mFlank) return `${mFlank[1]} hostile units advancing from ${mFlank[2]} flanks`;
  const mBossSub = text.match(/^(\d+) 个敌军单位多路来袭（含重型终极 Boss）· 守住基地！$/);
  if (mBossSub) return `${mBossSub[1]} hostiles converging (incl. Boss Flagship) · Hold the base!`;
  const mLoopOn = text.match(/^🔁 (.+)已开启循环造兵/);
  if (mLoopOn) {
    const nm = mLoopOn[1] === '兵营' ? 'Barracks' : mLoopOn[1] === '战车工厂' ? 'War Factory' : mLoopOn[1];
    return `🔁 ${nm}: Loop Production ON (auto-requeues while funded, press D to stop)`;
  }
  const mLoopOff = text.match(/^(.+)已关闭循环造兵$/);
  if (mLoopOff) {
    const nm = mLoopOff[1] === '兵营' ? 'Barracks' : mLoopOff[1] === '战车工厂' ? 'War Factory' : mLoopOff[1];
    return `${nm}: Loop Production OFF`;
  }
  const mAssaultRally = text.match(/^⚔ (.+)已设为「攻击移动」前线集结点！$/);
  if (mAssaultRally) {
    const nm = mAssaultRally[1] === '兵营' ? 'Barracks' : mAssaultRally[1] === '战车工厂' ? 'War Factory' : mAssaultRally[1] === '建造厂' ? 'Construction Yard' : mAssaultRally[1];
    return `⚔ ${nm}: Attack-Move Frontline Rally set!`;
  }
  const mCamSave = text.match(/^📍 已保存镜头书签 #(\d+)（按 Alt\+(\d+) 瞬移）$/);
  if (mCamSave) return `📍 Camera bookmark #${mCamSave[1]} saved (press Alt+${mCamSave[2]} to jump)`;
  const mCamEmpty = text.match(/^📍 镜头书签 #(\d+) 未设（Shift\+Alt\+(\d+) 保存当前视角）$/);
  if (mCamEmpty) return `📍 Camera bookmark #${mCamEmpty[1]} empty (press Shift+Alt+${mCamEmpty[2]} to save)`;
  // V56：通用生产/研发/遇袭/迷雾防御塔等动态顶栏消息全自动英文映射，杜绝局内切 EN 残留汉字
  const mTrained = text.match(/^(.+?)\s+训练完成$/);
  if (mTrained) return `${enItemByZh(mTrained[1])} trained`;
  const mQueuedBld = text.match(/^(.+?)已加入建造队列，(.+)$/);
  if (mQueuedBld) {
    const riftHint = /按 L/.test(mQueuedBld[2]);
    return `${enItemByZh(mQueuedBld[1])} queued — ${riftHint ? 'press [L] when ready or click map to deploy' : 'click map to deploy when ready'}`;
  }
  const mBldReady = text.match(/^(.+?)\s+已就绪，(.+)$/);
  if (mBldReady) {
    const riftHint = /按 L/.test(mBldReady[2]);
    return `${enItemByZh(mBldReady[1])} ready — ${riftHint ? 'press [L] to auto-deploy or click map' : 'click map to deploy'}`;
  }
  const mReplayTake = text.match(/^⚡ 已在 ([0-9:]+) 接管战局实时指挥权！$/);
  if (mReplayTake) return `⚡ Live command seized at ${mReplayTake[1]}!`;
  const mVetRank = text.match(/^★ (.+?) 晋升为 (.+?)！$/);
  if (mVetRank) {
    const rk = /Lv3|精英王牌/.test(mVetRank[2]) ? 'Lv3 Elite Ace' : /Lv2/.test(mVetRank[2]) ? 'Veteran (Lv2)' : 'Veteran';
    return `★ ${enItemByZh(mVetRank[1])} promoted to ${rk}!`;
  }
  const mSiegeOn = text.match(/^⚙ (.+?)已架设：射程 \+([\d.]+)、装填 -20%（再按 D 收起）$/);
  if (mSiegeOn) return `⚙ ${enItemByZh(mSiegeOn[1])} sieged: +${mSiegeOn[2]} range, -20% reload (press [D] to pack)`;
  const mSiegeOff = text.match(/^(.+?)已收起支架，恢复机动$/);
  if (mSiegeOff) return `${enItemByZh(mSiegeOff[1])} packed up — mobile again`;
  const mSuperCd = text.match(/^(天基离子炮|战术核导弹)充能中$/);
  if (mSuperCd) return `${mSuperCd[1] === '战术核导弹' ? 'Tactical Nuke' : 'Ion Cannon'} recharging`;
  const mSuperLock = text.match(/^(天基离子炮|战术核导弹)已锁定目标！$/);
  if (mSuperLock) return `${mSuperLock[1] === '战术核导弹' ? 'Tactical Nuke' : 'Ion Cannon'} target locked!`;
  const mSuperWarn = text.match(/^⚠ 侦测到敌方(天基离子炮|战术核导弹)发射！立即疏散部队！$/);
  if (mSuperWarn) return `⚠ WARNING: Enemy ${mSuperWarn[1] === '战术核导弹' ? 'Tactical Nuke' : 'Ion Cannon'} launched! Evacuate immediately!`;
  const mAutoRetreat = text.match(/^🔧 (.+?)残血，已自动返回修理厂（战斗指令可随时打断）$/);
  if (mAutoRetreat) return `🔧 ${enItemByZh(mAutoRetreat[1])} damaged — returning to Repair Bay (issue orders anytime to override)`;
  const mHeroArrive = text.match(/^✦ 传奇特种英雄「(.+?)」抵达前线！按 W 释放主动终极技！$/);
  if (mHeroArrive) return `✦ Legendary Hero "${enItemByZh(mHeroArrive[1])}" arrived! Press [W] for Ultimate!`;
  const mStealBp = text.match(/^★ 窃取敌军(步兵|装甲)精锐蓝图！接下来生产的 (\d+) 支单位直接天生 Lv1 老兵晋升！$/);
  if (mStealBp) return `★ Stole enemy ${mStealBp[1] === '步兵' ? 'Infantry' : 'Armor'} blueprints! Next ${mStealBp[2]} builds spawn as Lv1 Veterans!`;
  const mDisarmDyn = text.match(/^🔧 工程师安全拆除敌方潜伏地雷（\+\$(\d+) 拆弹回收）$/);
  if (mDisarmDyn) return `🔧 Engineer safely disarmed enemy stealth mine (+$${mDisarmDyn[1]} salvage)`;
  const mTechDone = text.match(/^(.+?)\s+研发完成(?:：(.*))?[！!]?$/);
  if (mTechDone) {
    let upKey = null;
    for (const [k, def] of Object.entries(UPGRADES)) if (def?.name === mTechDone[1]) { upKey = k; break; }
    const upNameEn = upKey ? (EN_ITEMS[upKey] || mTechDone[1]) : enItemByZh(mTechDone[1]);
    const upDescEn = upKey && EN_UPGRADE_DESC[upKey] ? `: ${EN_UPGRADE_DESC[upKey]}` : '';
    return `${upNameEn} research complete${upDescEn}!`;
  }
  const mPowerCd = text.match(/^(.+?)充能中（(\d+)s）$/);
  if (mPowerCd) {
    return `${enPowerOrSkillZh(mPowerCd[1]) || 'Support Power'} recharging (${mPowerCd[2]}s)`;
  }
  const mPowerReady = text.match(/^✦ 指挥官支援「(.+?)」充能就绪（(.+?)）$/);
  if (mPowerReady) {
    return `✦ Support Power "${enPowerOrSkillZh(mPowerReady[1]) || mPowerReady[1]}" READY (${mPowerReady[2]})`;
  }
  const mEmpHits = text.match(/^⚡ 电磁脉冲命中 (\d+) 个机械\/炮塔目标（瘫痪 ([\d.]+)s）$/);
  if (mEmpHits) return `⚡ EMP Blast disabled ${mEmpHits[1]} mechanical/turret targets (${mEmpHits[2]}s stun)`;
  const mPara = text.match(/^🪂 前沿空降已部署 (\d+) 名步兵！$/);
  if (mPara) return `🪂 Paradrop deployed ${mPara[1]} infantry squads!`;
  const mCurtain = text.match(/^🛡 战术铁幕已覆盖 (\d+) 辆载具（(\d+)s 减伤 (\d+)%）$/);
  if (mCurtain) return `🛡 Tactical Iron Curtain shielded ${mCurtain[1]} vehicles (${mCurtain[2]}s · -${mCurtain[3]}% dmg)`;
  const mCrateDrop = text.match(/^📦 战术补给箱已空投至中场（×(\d+)）！派部队抢夺获取强化$/);
  if (mCrateDrop) return `📦 Tactical Supply Crates dropped midfield (×${mCrateDrop[1]}) — send units to claim!`;
  const mMineCd = text.match(/^💣 布雷冷却中（剩余 (\d+)s）$/);
  if (mMineCd) return `💣 Anti-Armor Mines recharging (${mMineCd[1]}s)`;
  const mMineCost = text.match(/^资金不足：布设反装甲雷场需要 \$(\d+)$/);
  if (mMineCost) return `Insufficient credits: Anti-Armor Minefield requires $${mMineCost[1]}`;
  const mMinePlant = text.match(/^💣 已布设 (\d+) 枚潜伏反装甲地雷/);
  if (mMinePlant) return `💣 Deployed ${mMinePlant[1]} concealed Anti-Armor Mines (195 HE + 1.8s tread slow)`;
  const mAidLow = text.match(/^资金不足，无法向盟友援助 \$(\d+)$/);
  if (mAidLow) return `Insufficient credits to transfer $${mAidLow[1]} to ally`;
  const mEngFix = text.match(/^🔧 工程师紧急抢修 (.+?)（\+(\d+) HP）$/);
  if (mEngFix) return `🔧 Engineer emergency-repaired ${enItemByZh(mEngFix[1])} (+${mEngFix[2]} HP)`;
  const mRepAll = text.match(/^🔧 已启动 (\d+) 座受损建筑全基地同步抢修$/);
  if (mRepAll) return `🔧 Base-wide repair started on ${mRepAll[1]} damaged structure(s)!`;
  const mEscort = text.match(/^🛡 (\d+) 支护航部队已绑定护卫「(.+?)」$/);
  if (mEscort) return `🛡 ${mEscort[1]} escort unit(s) assigned to guard ${enItemByZh(mEscort[2])}!`;
  const mPwrOff = text.match(/^⏻ 已断电待机 (\d+) 座建筑（节电 \+(\d+)⚡，按 U 恢复）$/);
  if (mPwrOff) return `⏻ Powered off ${mPwrOff[1]} structure(s) (saved +${mPwrOff[2]}⚡ — press [U] to restore)`;
  const mPwrOn = text.match(/^⚡ 已恢复供电 (\d+) 座建筑$/);
  if (mPwrOn) return `⚡ Restored power to ${mPwrOn[1]} structure(s)`;
  const mHoldOne = text.match(/^⏸ (.+?)生产已暂挂（保留进度，点击恢复）$/);
  if (mHoldOne) return `⏸ ${enItemByZh(mHoldOne[1])} production ON HOLD (progress preserved — click ▶ to resume)`;
  const mHoldMany = text.match(/^⏸ 已暂挂 (\d+) 座产线生产（保留进度）$/);
  if (mHoldMany) return `⏸ Put ${mHoldMany[1]} production line(s) ON HOLD (progress preserved)`;
  const mResOne = text.match(/^▶ (.+?)生产已恢复继续$/);
  if (mResOne) return `▶ ${enItemByZh(mResOne[1])} production resumed`;
  const mResMany = text.match(/^▶ 已恢复 (\d+) 座产线生产$/);
  if (mResMany) return `▶ Resumed ${mResMany[1]} production line(s)`;
  const mPrioQ = text.match(/^⬆ 已优先插队：(.+)$/);
  if (mPrioQ) return `⬆ Prioritized next in queue: ${enItemByZh(mPrioQ[1])}`;
  const mShedOk = text.match(/^⚡ 紧急减载成功：关停 (\d+) 座非防御建筑（\+(\d+)⚡），防线电力已恢复！$/);
  if (mShedOk) return `⚡ Emergency load-shed: powered off ${mShedOk[1]} non-defense structure(s) (+${mShedOk[2]}⚡) — defenses online!`;
  const mShedPart = text.match(/^⚡ 已紧急减载 (\d+) 座建筑（\+(\d+)⚡），仍缺 (\d+)⚡——请补建电厂！$/);
  if (mShedPart) return `⚡ Load-shed ${mShedPart[1]} structure(s) (+${mShedPart[2]}⚡), still short ${mShedPart[3]}⚡ — build Power Plant!`;
  const mShedRest = text.match(/^⚡ 已自动恢复 (\d+) 座待机建筑供电（消耗 (\d+)⚡）$/);
  if (mShedRest) return `⚡ Auto-restored power to ${mShedRest[1]} standby structure(s) (-${mShedRest[2]}⚡)`;
  const mShedLowSurplus = text.match(/^⚠ 当前富余电力（\+(\d+)⚡）不足以重启待机建筑，请先补建电厂$/);
  if (mShedLowSurplus) return `⚠ Power surplus (+${mShedLowSurplus[1]}⚡) insufficient to restart standby structures — build Power Plant!`;
  if (text === '✦ 战功卓著 · 空投战术抉择') return '✦ BATTLEFIELD HONORS · TACTICAL DROP';
  if (text === '✦ 统帅嘉奖 · 终局突破抉择') return '✦ SUPREME COMMAND · BREAKTHROUGH DROP';
  const mKillMs = text.match(/^已达成 (\d+) 次击毁！从以下三项即时增援中任选其一扭转战局$/);
  if (mKillMs) return `${mKillMs[1]} Kills Achieved! Pick one instant reinforcement below to turn the tide`;
  if (text === '⚠ 无可关停的非防御耗电建筑，请立即补建电厂！') return '⚠ No non-defense draining structures left to shed — build a Power Plant!';
  if (text === '⚠ 电网正遭渗透短路瘫痪，需等待电力恢复') return '⚠ Grid sabotaged by enemy infiltration — waiting for blackout to clear';
  const mArmyAll = text.match(/^⚔ 已全选全部 (\d+) 支作战单位（再按聚焦主力）$/);
  if (mArmyAll) return `⚔ Selected all ${mArmyAll[1]} combat unit(s) (press again to center camera)`;
  const mArmyIdle = text.match(/^⚔ 已全选 (\d+) 支空闲待命作战单位$/);
  if (mArmyIdle) return `⚔ Selected ${mArmyIdle[1]} idle reserve combat unit(s)`;
  if (text === 'ℹ 当前无空闲作战部队待命') return 'ℹ No idle combat reserves available';
  const mForceFire = text.match(/^💣 (\d+) 支火力单位开始强制炮击目标坐标（按 S 停止）$/);
  if (mForceFire) return `💣 ${mForceFire[1]} unit(s) bombarding target ground (press [S] to stop)`;
  const mBulkSell = text.match(/^💰 已批量回收 (\d+) 座建筑（\+\$(\d+)）$/);
  if (mBulkSell) return `💰 Sold ${mBulkSell[1]} structure(s) (+$${mBulkSell[2]})`;
  const mLastYard = text.match(/^⚠ 确定变卖最后一座建造厂？2\.5s 内再按(?:一次变卖键| \[(.+?)\])\s*确认（或按 D 打包为 MCV）$/);
  if (mLastYard) {
    return `⚠ Confirm selling your LAST Construction Yard? Press [${mLastYard[1] || 'X'}] again within 2.5s (or [D] to repack into MCV)`;
  }
  const mSellOne = text.match(/^⚠ 确定变卖「(.+?)」（\+\$(\d+)）？2\.5s 内再按 \[(.+?)\] 确认，防止团战误卖$/);
  if (mSellOne) {
    return `⚠ Confirm selling ${enItemByZh(mSellOne[1])} (+$${mSellOne[2]})? Press [${mSellOne[3]}] again within 2.5s`;
  }
  const mSellMany = text.match(/^⚠ 确定批量变卖 (\d+) 座建筑（\+\$(\d+)）？2\.5s 内再按 \[(.+?)\] 确认$/);
  if (mSellMany) {
    return `⚠ Confirm selling ${mSellMany[1]} structures (+$${mSellMany[2]})? Press [${mSellMany[3]}] again within 2.5s`;
  }
  const mExtract = text.match(/^(?:无尽生存 · )?第 (\d+) 波凯旋撤离$/);
  if (mExtract) return `Wave ${mExtract[1]} Extraction Victory`;
  const mSurvSet = text.match(/^([^\s]+)\s+(焦土爆破|连锁光棱|机械蜂群|轨道终局)\s+(2\/4 套装激活|4\/4 终极共鸣)!?$/);
  if (mSurvSet) {
    const setNames = { '焦土爆破': 'Scorched Pyro', '连锁光棱': 'Prism Chain', '机械蜂群': 'Mech Swarm', '轨道终局': 'Orbital Endgame' };
    const tierTxt = mSurvSet[3].startsWith('4') ? '4/4 Apex Resonance' : '2/4 Set Active';
    return `${mSurvSet[1]} ${setNames[mSurvSet[2]]} ${tierTxt}!`;
  }
  const mFanDrop = text.match(/^🪂 @(.+?) · (.+)$/);
  if (mFanDrop) return `🪂 @${mFanDrop[1]} · ${enItemByZh(mFanDrop[2])}`;
  const mCatchup = text.match(/^✦ 反击模组空投解锁（阶段 (\d+)）：在下方三选一强化白隼扳回局势！$/);
  if (mCatchup) return `✦ Comeback Module Unlocked (Tier ${mCatchup[1]}): Pick 1 of 3 Falcon upgrades below to turn the tide!`;
  if (text === '挑选质变流派核心或战术强化，构筑 2/4 件套流派进化！') {
    return 'Pick a core build card or tactical boost to trigger 2/4-piece Archetype Evolutions!';
  }
  if (text === 'Boss 击破！额外获 +1 次词条刷新，挑选流派词条凑齐 2/4 件套！') {
    return 'Boss defeated! +1 free Perk Reroll awarded — build toward 2/4-piece Archetype sets!';
  }
  if (text === '基地全员建制完整撤离，本次防线战功已全额计入档案！') {
    return 'Command garrison extracted cleanly with full survival merit banked!';
  }
  if (text === '现可随时点击顶部「🏆 凯旋撤离」以胜利结算，或继续冲击无尽超频！') {
    return 'Click "🏆 Extract Win" anytime to bank a Victory, or push Endless Overdrive!';
  }
  if (text === '敌军主基地摧毁') return 'Enemy HQ Destroyed';
  const mRetOre = text.match(/^🚛 (\d+) 辆矿车立即返厂卸矿（\+\$(\d+)）$/);
  if (mRetOre) return `🚛 ${mRetOre[1]} Harvester(s) returning to deposit ore (+$${mRetOre[2]})`;
  if (text === '⚠ 无在线精炼厂可供卸矿！请恢复精炼厂供电或补建精炼厂') return '⚠ No online Refinery available — restore power or build a Refinery!';
  if (text === 'ℹ 附近无空闲作战单位可派往护航') return 'ℹ No idle combat units available to assign as escort';
  const mLowPwrHog = text.match(/^电力不足！缺口 (\d+)（需求(\d+)\/供应(\d+)），耗电大头：(.+?)（-(\d+)）——补电厂恢复$/);
  if (mLowPwrHog) return `⚠ Low Power -${mLowPwrHog[1]} (${mLowPwrHog[2]}/${mLowPwrHog[3]}) · Top drain: ${enItemByZh(mLowPwrHog[4])} (-${mLowPwrHog[5]}) — build Power Plant!`;
  const mLowPwr = text.match(/^电力不足！缺口 (\d+)（需求(\d+)\/供应(\d+)）——补电厂恢复$/);
  if (mLowPwr) return `⚠ Low Power -${mLowPwr[1]} (${mLowPwr[2]}/${mLowPwr[3]}) — build Power Plant to restore!`;
  const mAirSpot = text.match(/^⚠ 侦测到敌方(.+?)！部署防空火力！$/);
  if (mAirSpot) return `⚠ Hostile ${enItemByZh(mAirSpot[1])} detected! Deploy anti-air defenses!`;
  const mRemnant = text.match(/^📍 敌军残部位置已标定（小地图红圈），(.+)！$/);
  if (mRemnant) return `📍 Remaining hostile remnants marked on minimap — finish them off!`;
  const mTakeover = text.match(/^⚡ 已在 (\d{2}:\d{2}) 接管战局实时指挥权！$/);
  if (mTakeover) return `⚡ Live command taken over at ${mTakeover[1]} — rewrite the battle!`;
  const mFogTurret = text.match(/^⚠ 目标区域疑似有 (\d+) 座敌方防御塔/);
  if (mFogTurret) return `⚠ Intel: ~${mFogTurret[1]} hostile turrets near target (in Fog)`;
  if (text.includes('我方部队遭到攻击')) return 'Warning: Our forces are under attack!';
  if (text.includes('基地遭到攻击')) return 'Warning: Base is under attack!';
  if (text.startsWith('✦ 战术抉择已执行：')) return '✦ Tactical doctrine choice executed!';
  if (text.includes('战术狂热已充能 100%')) return '🔥 Tactical Surge 100% READY! Press [T] for 10s overdrive & heal!';
  const mActIntro = text.match(/^(?:🎯\s*)?(序章|第 [IV]+ 幕)《(.+?)》/);
  if (mActIntro) {
    const actMap = { '序章': 'PROLOGUE', '第 I 幕': 'ACT I', '第 II 幕': 'ACT II', '第 III 幕': 'ACT III', '第 IV 幕': 'ACT IV', '第 V 幕': 'ACT V' };
    const nameMap = {
      '破晓突围': 'Dawn Breakthrough', '晨雾桥头': 'Misty Bridgehead', '黑曜石核灾': 'Obsidian Core',
      '天基终局': 'Orbital Dawn', '天基破晓': 'Orbital Dawn', '废墟清剿': 'Urban Purge', '极地决战': 'Arctic Citadel',
    };
    return text.startsWith('🎯')
      ? `🎯 ${actMap[mActIntro[1]] || mActIntro[1]} · ${nameMap[mActIntro[2]] || mActIntro[2]} — Objective Updated`
      : `${actMap[mActIntro[1]] || mActIntro[1]} · ${nameMap[mActIntro[2]] || mActIntro[2]}`;
  }
  // V67 动态战役模板（支线完成 / 章节凯旋 / 电网瘫痪 / 勾选前缀）
  if (text.startsWith('✓ ')) return `✓ ${translateZhToEn(text.slice(2))}`;
  const mBonusDone = text.match(/^✦ 支线悬赏达成 · \+\$([\d,]+)$/);
  if (mBonusDone) return `✦ BONUS OBJECTIVE COMPLETE · +$${mBonusDone[1]}`;
  const mActWin = text.match(/^(序章|第 [IV]+ 幕) 胜利凯旋$/);
  if (mActWin) {
    const actMap = { '序章': 'PROLOGUE', '第 I 幕': 'ACT I', '第 II 幕': 'ACT II', '第 III 幕': 'ACT III', '第 IV 幕': 'ACT IV', '第 V 幕': 'ACT V' };
    return `${actMap[mActWin[1]] || mActWin[1]} VICTORY`;
  }
  const mWinBody = text.match(/^漂亮，指挥官！《(.+)》防线已全面攻破，全军士气高涨，准备迎接下一阶段战役！$/);
  if (mWinBody) {
    const nameMap = {
      '破晓突围': 'Dawn Breakthrough', '晨雾桥头': 'Misty Bridgehead', '黑曜石核灾': 'Obsidian Core',
      '天基终局': 'Orbital Dawn', '天基破晓': 'Orbital Dawn', '废墟清剿': 'Urban Purge', '极地决战': 'Arctic Citadel',
    };
    return `Well done, Commander! "${nameMap[mWinBody[1]] || mWinBody[1]}" defense line shattered — prepare for the next operation!`;
  }
  const mCoils = text.match(/^磁暴电网瘫痪 6 秒（(\d+) 座防塔离线）！轨道增援泰坦抵达！$/);
  if (mCoils) return `Tesla Grid blacked out for 6s (${mCoils[1]} turrets offline)! Orbital Titan reinforcements landed!`;
  // V68 无尽生存动态波次模板
  const mSurvEarlyCall = text.match(/^抢先召波 \+\$(\d+)$/);
  if (mSurvEarlyCall) return `EARLY WAVE +$${mSurvEarlyCall[1]}`;
  const mSurvBossWave = text.match(/^⚠ 第 (\d+) 波 · BOSS 终极重装压境！$/);
  if (mSurvBossWave) return `⚠ WAVE ${mSurvBossWave[1]} · BOSS ASSAULT INBOUND!`;
  const mSurvBossSub = text.match(/^(\d+) 个敌军单位多路来袭（含重型终极 Boss）· 守住基地！$/);
  if (mSurvBossSub) return `${mSurvBossSub[1]} hostiles incoming on multiple flanks (Heavy Bosses) — Hold the base!`;
  const mSurvNormWave = text.match(/^第 (\d+) 波敌军进攻！$/);
  if (mSurvNormWave) return `WAVE ${mSurvNormWave[1]} INBOUND!`;
  const mSurvNormSub = text.match(/^(\d+) 个作战单位从 (\d+) 路逼近防线$/);
  if (mSurvNormSub) return `${mSurvNormSub[1]} hostile units advancing from ${mSurvNormSub[2]} flanks`;
  const mSurvClear = text.match(/^✦ 第 (\d+) 波击退 · 赏金 \+\$(\d+)$/);
  if (mSurvClear) return `✦ WAVE ${mSurvClear[1]} CLEARED · +$${mSurvClear[2]}`;
  const mSurvDraft = text.match(/^✦ 第 (\d+) 波清场 · 肉鸽强化三选一$/);
  if (mSurvDraft) return `✦ WAVE ${mSurvDraft[1]} CLEARED · DRAFT AN UPGRADE`;
  // V69 星核争夺动态模板
  const mRiftEcho = text.match(/^回斩 ×(\d+)$/);
  if (mRiftEcho) return `ECHO SLASH ×${mRiftEcho[1]}`;
  const mRiftNova = text.match(/^星穹裂变 ×(\d+)$/);
  if (mRiftNova) return `STAR NOVA ×${mRiftNova[1]}`;
  const mPilotDown = text.match(/^击坠指挥机 \+\$(\d+)$/);
  if (mPilotDown) return `FALCON DOWN +$${mPilotDown[1]}`;
  const mPilotSub = text.match(/^悬赏 \+\$(\d+) · 技能冷却 -2s$/);
  if (mPilotSub) return `Bounty +$${mPilotSub[1]} · Cooldown -2s`;
  const mOrbPick = text.match(/^\+\$(\d+) · 充能 \+(\d+)%$/);
  if (mOrbPick) return `+$${mOrbPick[1]} · NOVA +${mOrbPick[2]}%`;
  const mModUnlock = text.match(/^✦ 白隼战术模组解锁（阶段 (\d+)）：在下方三选一强化$/);
  if (mModUnlock) return `✦ FALCON MODULE TIER ${mModUnlock[1]} UNLOCKED — Pick 1 of 3 below`;
  const modEnMap = {
    '双相折跃': 'Dual Blink', '震荡力场': 'Shock Field', '纳米力场': 'Nano Field',
    '余烬裂变': 'Nova Burn', '指挥光环': 'Command Aura', '疾速充能': 'Overcharge',
  };
  const mModFx = text.match(/^模组：(.+)$/);
  if (mModFx) return `MOD: ${modEnMap[mModFx[1]] || mModFx[1]}`;
  const mModEquip = text.match(/^✦ 已装配战术模组「(.+?)」：(.+)$/);
  if (mModEquip) return `✦ Equipped Falcon Module: ${modEnMap[mModEquip[1]] || mModEquip[1]}`;
  // V100 3D 战场浮字全英译补齐（熔甲破防 / 光棱塔串联 / 伏击暴击）
  const mShred = text.match(/^🔥 破甲 ×(\d+)!?$/);
  if (mShred) return `🔥 SHRED ×${mShred[1]}!`;
  const mPrismRelay = text.match(/^✦ 光棱塔串联 ×(\d+)!?$/);
  if (mPrismRelay) return `✦ PRISM RELAY ×${mPrismRelay[1]}!`;
  const mAmbush = text.match(/^🌲 伏击暴击 ×([\d.]+)!?$/);
  if (mAmbush) return `🌲 AMBUSH ×${mAmbush[1]}!`;
  return text;
}

export function helpManualHtml(lang, keys = {}) {
  const k = (id, def) => (keys[id] || def).toUpperCase();
  if (lang === 'en') {
    return `<div class="help-title">COMMANDER FIELD MANUAL <button id="closeHelp" class="help-key">CLOSE ×</button></div>
      <div class="help-tips"><b>Roster & Teams</b> Configure 2–8 seats before deployment (up to 1 human). Teammates share vision and Star Rift points while managing independent funds. Click STATUS to inspect seats or jump camera; in Spectator mode press Space to jump to active combat and +/- to adjust speed.</div>
      <div id="riftHelp" class="help-tips">
        <b>Star Rift Domination</b> Hold the active Rift ring with ground combat units (+1 pt/s, first team to 75 wins; contested rings pause scoring). The site rotates every 40s with a 10s beacon preview.<br>
        <b>U</b> Rally All Forces · <b>J</b> Select Falcon Commander (respawns 15s after loss if Yard stands; kills refund 2s basic cooldown)<br>
        <b>Z</b> Phase Blink (press again within 4s to Recall & heal 50% of damage taken) · <b>W</b> Aegis Field (55% ally damage absorb; Recall during Field unleashes golden Echo Slash)<br>
        <b>Tab</b> Star Nova Ultimate (100% charge → 0.8s blast dealing heavy AoE damage + 1.2s stun + allied ground heal) · <b>L</b> Quick-deploy ready building near Yard.
      </div>
      <p class="touch-tip">Touch: Tap to select, long-press to command, two-finger drag/pinch to pan & zoom.</p>
      <div class="help-grid">
        <div><b>Left Drag/Click</b> Select / Box-Select · Double-Click Same Type</div><div><b>Right Click / Drag</b> Move · Drag Formation (+Ctrl A-Move, +Alt Arc)</div>
        <div><b>${k('attackmove', 'A')}</b> Attack-Move / <b>A or Shift+Right-Click</b> Assault Rally</div><div><b>${k('patrol', 'R')}</b> Patrol (Units) / Repair (Buildings)</div>
        <div><b>${k('hold', 'G')}</b> Hold ⇄ Guard · <b>Alt+G</b> Force-Fire · <b>Alt+H</b> Hold-Fire · <b>${k('stop', 'S')}</b> Stop</div><div><b>Tab / Shift+Tab</b> Cycle Mixed-Army Subgroups</div>
        <div><b>Shift</b> Queue ×5 / Right-Click Cancel ×5</div><div><b>1–9</b> Control Groups (Ctrl+# set · <b>Shift+# append</b> · 2× focus)</div>
        <div><b>${k('idle', 'F')}</b> Idle Combat · <b>, / Alt+F</b> Cycle Idle Producer · <b>I / Alt+I</b> Harvesters · <b>Alt+E</b> Air · <b>Alt+S</b> Siege · <b>Y / Alt+A</b> All Army (+Shift Idle)</div><div><b>${k('deploy', 'D')}</b> Deploy / Siege / Mines / <b>Loop Production</b> · <b>${k('sell', 'X')}</b> Scatter / Sell</div>
        <div><b>U</b> Reverse Armor / Bldg Power · <b>Alt+U</b> Shed/Restore Grid · <b>Z</b> Smoke · <b>Alt+R</b> Retreat Damaged</div><div><b>Alt + Left Click</b> 4-Way Team Ping (Allied AI obeys!) · <b>&#96; / Shift+Space</b> 0.25× Tactical Slow-Mo</div>
        <div><b>F2 / F3 / F4</b> Commander Powers · <b>${k('superweapon', 'V')}</b> Superweapon</div><div><b>${k('heroSkill', 'W')}</b> Hero Skill · <b>${k('surge', 'T')}</b> Surge · <b>${k('pause', 'P')}</b> Pause · <b>${k('home', 'H')}</b> Base</div>
        <div><b>${k('tabBuildings', 'B')}/${k('tabInfantry', 'N')}/${k('tabVehicles', 'C')}/${k('tabTech', 'K')}</b> Build Tabs</div><div><b>Alt+1–4</b> Camera Bookmarks (Shift+Alt+# save) · <b>+/-</b> Speed · <b>F9 / Shift+F9</b> Save/Load · <b>Space</b> Alert</div>
      </div>
      <div class="help-codex">
        <div class="hc-title">ARMOR &amp; WEAPON COUNTER MATRIX</div>
        <table>
          <thead><tr><th>Weapon Type</th><th>Light / Inf</th><th>Heavy Armor</th><th>Buildings</th><th>Air</th></tr></thead>
          <tbody>
            <tr><th>Bullets / Sniper</th><td>100%</td><td class="weak">40%</td><td class="weak">50%</td><td>80%</td></tr>
            <tr><th>AP Shells / Bombs</th><td class="weak">60%</td><td>100%</td><td>100%</td><td class="weak">—</td></tr>
            <tr><th>Missiles / SAM</th><td>90%</td><td>90%</td><td>90%</td><td class="strong">130% ★</td></tr>
            <tr><th>Prism / Laser / Rail</th><td class="strong">120% ★</td><td>100%</td><td>80%</td><td>100%</td></tr>
            <tr><th>Flamethrower</th><td class="strong">150% ★</td><td class="weak">55%</td><td class="strong">115% ★</td><td class="weak">—</td></tr>
          </tbody>
        </table>
      </div>
      <div class="help-tips"><b>Tactical Core &amp; Story</b> Heavy/Flank hits stack <b>Armor Shred ×1–3</b> (+10–30% dmg); Precision beams/snipers detonate <b>Armor Shatter (×1.18)</b> at max stacks! Rapid/Flame fire suppresses Infantry (crouched, slowed; Heroes &amp; Lv3 Aces rally nearby squads). Dodge Boss red ground telegraphs with <b>[X] Smart Scatter</b> or interrupt with EMP for instant Shred ×2. In Campaign, Lv2/Lv3 Veterans carry over across Acts (click the left Ace Squad Bar to jump or emergency-retreat!) and your Guardian vs Iron choices shape Volkov's counter-squads &amp; dual endings.</div>
      <div class="help-tips"><b>Classic RTS Tricks (V52)</b> <b>Engineer Hijack</b>: right-click an EMP-stunned, &lt;35% HP vehicle, or enemy Harvester to seize it (+48% HP)! <b>Base Sabotage</b>: capturing enemy Refinery steals 25% credits, Power triggers an 8s blackout, Barracks/Factory grants 3 instant-Veteran builds. <b>Scrap Refit</b>: drive combat vehicles over battlefield wrecks for +$ credits, +12% heal &amp; up to ⚙×2 (+20% DMG / +16% ROF). <b>Turret Overcharge</b>: park Volkov near a Tesla Coil or Vanguard near a Laser Turret for +35% DMG, +2 range &amp; blackout immunity! Watch for 16% Jackpot Crates (18s Full Map Reveal or cross-faction prototype drop) and Ace Wanted Bounties.</div>
      <div class="help-tips"><b>Pro RTS Controls &amp; Gold Master Systems (V73–V150 · V300 Gold Milestone)</b> <b>Ctrl+1–9</b> binds production buildings too (auto-switches build tab); <b>Ctrl+Shift+1–9</b> steals selected units out of other groups. Press <b>,</b> or <b>Alt+F</b> to cycle idle factories/barracks without leaving the frontline (double-press or <b>Shift+,</b> to pan). Right-click a friendly unit with Barracks/Factory selected for live <b>Follow-Unit Rally</b> (reinforcements auto-join its control group!) or right-click ore for <b>Ore Rally</b>. Hold <b>Ctrl+Right-Click/Drag</b> for <b>Convoy Speed-Match</b>; homing weapons auto-split fire to avoid overkill. Press <b>O</b> for <b>Strategic Zoom NATO Icons</b>; press <b>F6</b> (or click <b>TREE</b> in the topbar) anytime to open the live interactive <b>4-Tier Faction Tech Tree</b> and queue unlocked builds directly. Left-click the Minimap to cast powers, A-Move, Patrol, or <b>Alt+Click Ping</b>. Selecting Infantry illuminates emerald <b>3D Crater Cover Rings</b> (-25% DMG / -35% Suppression; ignored by Flamethrowers); hovering enemies previews live <b>Counter / Ricochet / No Anti-Air</b> matchups. Click any locked build card to <b>Quick-Jump &amp; Highlight</b> its missing prerequisite; watch for 3D low-power <b>⚡</b> production bars, <b>Idle Factory</b> macro alerts, live <b>Theater Event Countdown Pills</b>, and promoted Lv2/Lv3 veterans appearing in the left <b>Ace Squad Bar</b> across Skirmish &amp; Campaign! Allied T2 deploys linked <b>Prism Towers</b> (+40% DMG per relay tower, max +120%), <b>Aurora</b> shield-breakers (2.0×), <b>Longsword</b> siege MLRS (1.45×), and twin-Hellfire <b>Reaper UAVs</b>; Soviet T2 deploys uncrushable <b>Tesla Troopers</b> (chain stun + overcharge allied Tesla Coils) and fast anti-armor <b>Terror Drones</b>. All 6 theaters feature signature dynamics: <b>Arctic Blizzard Squalls</b> (-2 vision), <b>Canyon Ion Storms</b> (+15% energy DMG / -20% air speed + 3D lightning), <b>Basin Rich Ore Surges</b>, <b>Plains Air-Drop Convoys</b>, <b>River Bridges</b>, and <b>Urban Bunkers</b>. Customize Skirmish with <b>5 Mutators</b> (Rich Ore, Turbo Build, Lethal, No Superweapons, 2× Funds) plus <b>Reveal Map</b> &amp; <b>1-Click Shareable Seed Links</b>, unlock <b>16 Career Medals</b>, inspect post-match <b>Army / Economy / Kills Timeline Graphs</b>, and export a <b>1200×630 PNG Battle Poster</b> (now with live <b>Trade-Efficiency %</b> KPI)! In Replay/Spectator mode press <b>V</b> for Per-Team Fog Vision, <b>N</b> to jump to hotspots, click timeline highlight pins, or press <b>⚡ TAKE COMMAND</b> to seize live control mid-replay! Choose among <b>4 AI Rival Generals</b> (Iron / Raider / Tech / Sky Marshal) in Lobby/Roster, right-click any wounded unit in the <b>Multi-Unit HP Micro-Tiles</b> for instant Retreat-Repair, manage <b>3 Save Slots</b> in ⚙ Settings, and back up your career via <b>FWP_PROF1</b> codes in the Dossier. Press <b>[D]</b> on a Construction Yard to pack back into an <b>MCV</b> (relocate bases or dodge superweapons), right-click enemies with selected defense turrets for <b>Manual Focus-Fire</b> (<b>[S]</b> to clear), and on the Debrief screen press <b>[R]</b> for <b>⚡ Rewind Turning Point &amp; Retry</b> (<b>[Enter]</b> Rematch · <b>[Esc]</b> Lobby). While placing buildings, preview live <b>Power Grid Impact</b>, <b>3D Prism Relay Beams</b>, <b>Refinery Ore Distance</b> &amp; <b>High-Ground Range</b>; drag-box turrets or <b>Ctrl/Double-Click</b> buildings to select all of that type, click idle <b>Macro Chips</b> for instant Harv/Army/Prod/Turret/Wounded selection, press <b>[Alt+Shift+R]</b> for <b>Base-Wide Repair-All</b>, and <b>[Shift+Alt+F]</b> to select all producers for a unified rally. Right-click friendly units with combat squads for <b>Live Dynamic Escort</b>, press <b>[U]</b> on selected power-draining buildings for <b>Selective Power Off/On</b> during blackouts, or hit <b>[Alt+U]</b> (or click <b>⚡ SHED</b> in the Low Power alert) for <b>Emergency Grid Load-Shed &amp; Auto-Restore</b>; use <b>Shift+Right-Click</b> to batch-cancel ×5 queued builds without losing active progress, view live <b>Minimap Order Vectors, Offline Pips, Focus Pings &amp; Fog-Safe Landmark Hover Tooltips</b> (Crates, Bridges, Oil Derricks, Bases &amp; Ore), press <b>[Y / Alt+A]</b> for All Combat (<b>Shift+Y / Shift+Alt+A</b> for Idle Reserves, <b>Alt+I</b> for All Harvesters), press <b>[Space]</b> to cycle spatially distinct alert hotspots, press <b>[M]</b> to mute/unmute audio, hover any visible turret/unit/depot for live <b>3D Threat, Repair &amp; Blast Range Rings</b>, press <b>[Alt+G]</b> for classic <b>Force-Fire Ground Bombardment</b> (flushes stealth, sweeps enemy mines &amp; ignites forests), bulk-sell multiple selected structures safely with <b>[X]</b> (last Construction Yard protected by double-tap guard), right-click a friendly Refinery (or press <b>[D]</b>) with a loaded Harvester to <b>Return &amp; Deposit Ore Immediately</b>, click <b>🛡 Call Escort</b> on selected Harvesters/MCVs to assign nearby idle guards, use <b>[Shift+F9]</b> for instant <b>Quick-Load</b>, view complete <b>Strategic Zoom [O] NATO Flagship, Prism/Railgun &amp; Offline Icons</b>, inspect <b>3D ⚡OFF Building Badges &amp; Harvester Golden Ore Cargo Bars</b>, watch <b>Control Group Bar Under-Fire Pulses &amp; Producer Status Dots</b> (<b>Shift+Click</b> to combine groups; groups &amp; bookmarks persist across Saves!), click <b>Interactive Building Queue Chips</b> or <b>Clear Rally ✕</b> directly in selection, jump replay highlights with <b>[ / ]</b> (with full Replay visibility for mines, scans &amp; 3D prod HUD obeying <b>[V]</b> team POV), scale army output automatically via <b>Multi-Factory / Multi-Barracks Load-Balancing</b>, sweep enemy stealth mines safely with <b>Engineers (+$50 salvage)</b>, toggle <b>[Alt+H] Hold-Fire</b> (3D <b>🔇HOLD</b> badge) to keep Mirage Tanks &amp; Snipers cloaked until manual focus-fire, press <b>[Alt+E]</b> (or click <b>✈ Air</b> chip) for instant <b>Air Wing</b> command and <b>[Alt+S]</b> for <b>Siege Artillery &amp; Specialists</b> (MLRS/Longsword/Sniper/Mirage/Engineer; browse all chords inside the <b>Keybinds</b> dialog), use <b>[F6] Tech Tree</b> live owned/queued/power badges &amp; <b>Shift+Click ×5</b> unit batching, preview <b>3D Hero Aura, [W] Ultimate &amp; Engineer Mine-Sweep Radius Rings</b>, inspect <b>3D Urban Bunker Garrison (🏰) &amp; Hovercraft Cargo (🚤) Badges + Azure Sub-Bars</b>, use classic Red Alert <b>⏸ ON HOLD</b> production pause/resume (preserving 100% progress even on Construction Yard!), click <b>🎯 Siege / ⏸ Hold</b> macro chips or <b>Superweapon Countdown Bars</b> to aim/locate bases, hover <b>Micro-Tiles, Type Pills or Control Groups</b> for live <b>3D Golden Spotlight Rings</b>, right-click a friendly <b>Repair Bay</b> with wounded vehicles or <b>Field Hospital</b> with wounded infantry for instant triage routing, use the live <b>[Tab] Subgroup Breadcrumb &amp; Restore All</b> bar during mixed-army micro, press <b>[Alt+P]</b> anytime to toggle <b>ON HOLD</b> production (double-click any <b>#prodStrip</b> pill to pan camera to that producer; right-click any queued chip in selection to <b>Prioritize Next</b> without losing progress!), read distinct <b>Minimap Occupied Urban Bunker &amp; ON HOLD Pause Glyphs</b>, keep your preferred Skirmish Lobby settings automatically saved across sessions, spot squad top-ace <b>👑 MVP</b> crowns in the micro-tile grid, press <b>[D]</b> on a loaded <b>Hovercraft</b> even in deep water to auto-route to the nearest beach and unload automatically, inspect live <b>Effective Build Time &amp; Speed Multipliers</b> (multi-factory boost / low-power penalty) on sidebar tooltips, track <b>NATO Amphibious Transport &amp; ON HOLD Pause Glyphs</b> in Strategic Zoom <b>[O]</b> plus live <b>Minimap Superweapon Impact ETA (s)</b> badges, read live <b>3D ⚡EMP &amp; 🛡IRON Countdown Chips</b> above stunned or Iron-Curtained units/turrets (and in the hover tactical card), resume forgotten paused queues via the <b>⏸ PROD ON HOLD · ▶ RESUME</b> alert pill, hover any node inside the <b>[F6] Tech Tree</b> for live stats &amp; effective build time, inspect accurate <b>Powered-Off Savings &amp; Sabotage</b> telemetry in the Power Grid tooltip, spot amber <b>ON HOLD</b> dots on Control Groups &amp; live <b>EMP/Iron Curtain/Hold</b> telemetry in the Command Dock, track live <b>⚡EMP/🛡IRON</b> pips + right-click Retreat-Repair on the <b>Ace Squad Bar</b>, read live effective remaining <b>ETA (s)</b> on <b>#prodStrip</b> pills, mirror <b>HUD Hover Golden Beacons</b> directly onto both the 3D battlefield and Tactical Radar Minimap (alongside multi-leg <b>Shift-Queued Waypoint</b> &amp; <b>Amphibious Landing</b> radar vectors), click individual <b>Onboard Passenger Chips</b> inside Urban Bunkers or Hovercraft to selectively evacuate/unload one unit at a time, inspect accurate <b>Powered-Off Spare Power</b> &amp; <b>⏸ ON HOLD</b> badges on sidebar build cards, read live timed <b>EMP / Iron Curtain / Fusion Rush / Overclock</b> badges in the selection panel, hover <b>Battle Ticker, Alert Strip, or Superweapon Bars</b> to preview live radar crosshair beacons on the Minimap before panning, manage selected structure groups with the <b>Multi-Building Bulk Action Bar</b> (Hold/Resume, Loop, Power Off/On, Repair) and right-click damaged building tiles to repair, peel wounded units with 1-click <b>↩ Retreat Wounded</b> while healthy squads keep fighting, read smart cursor warnings for enemy <b>Iron Curtain (-70%)</b> shields &amp; <b>EMP-Stunned</b> free-fire windows, face smarter Normal/Hard AI that pulls harassed Harvesters to safety and self-repairs critical structures, hover bottom-dock <b>Commander Powers [F2–F4]</b>, <b>Hero Ultimates [W]</b>, <b>Tactical Surge [T]</b> &amp; <b>Superweapons [V]</b> for instant military spec tooltips (with Tech Uplink -20% CD telemetry), read truthful <b>STRUCTURES ×N</b> &amp; <b>RESUME [Alt+P]</b> controls in the Command Dock, hover the top <b>Counter Advisor</b> pill to preview threat/wounded radar crosshairs &amp; 3D spotlights before clicking, hover <b>Control Group [1–9]</b> badges for live military roster, DPS &amp; production cards, read fog-safe live production, Hero/Flagship &amp; Harvester cargo telemetry directly on <b>Minimap &amp; 3D Hover Cards</b> (plus enemy Engineer sabotage heist intel), face sharper Normal/Hard AI that prioritizes intercepting infiltrating Engineers &amp; emergency-unloads sinking Hovercraft on shore (with upgraded economic recovery, multi-base air/ground defense &amp; deterministic storm physics), smoke clouds actively break distant enemy target locks, captured bunkers/hijacked transports evict hostile passengers cleanly while preserving carried-veteran identities &amp; garrison XP, enjoy mutually exclusive aiming modes, symmetric <b>Shift+Tab</b> subgroup cycling, reserved-keybind protection, zero-collision 720p HUD &amp; 3D overhead badges, fog-accurate waterfalls &amp; highland VFX, and bespoke breaker/pause/hold-fire/landing SFX with clean voice squelch &amp; mute sync, and inspect post-match <b>Tech &amp; Build-Order Timing</b> &amp; <b>Combat/Macro Efficiency</b> comparisons. Toggle <b>Colorblind High-Contrast Mode</b> or live <b>Performance Telemetry</b> in ⚙ Settings. <b>V207–V214 Spectacle &amp; Tactical Leap</b>: heavy artillery &amp; bombs carve persistent <b>3D Smoldering Battlefield Craters</b> (cooling embers + infantry cover scars); press <b>[Alt+Q]</b> (or click the sidebar Doctrine bar) to unleash your <b>Sub-Faction Active Field Protocol</b> (Prism Overdrive, Nanite Repair Dome, Skyborne Wing Drop, Red Steel Rush, Thermobaric Salvo, or Phantom Smoke Raid); click any <b>📍 FOCUS</b> EVA Tactical Comms card or right-edge <b>High-Value Kill-Feed</b> pill (Flagships/Aces/Hijacks/Bridges/Protocols) to snap camera &amp; radar ping straight to the action; promoted <b>Lv3 Elite Aces</b> project a 4.5-tile golden <b>Field Command Aura</b> (+10% DMG / +8% SPD to nearby allies); river bridge demolitions erupt with tall 3D water geysers &amp; floating deck planks while <b>$1,200 Overdrive Crates</b> shine with crimson-gold jackpot beams; and holding <b>Alt</b> during right-click formation drags projects a golden curved <b>Flank-Arc Preview</b> &amp; live deployment banner! <b>V215–V218 Bounty &amp; War-Room Polish</b>: enemy Lv3 Aces (<b>+$500</b>) and Bosses (<b>+$750</b>) project rotating crimson-gold <b>3D Wanted Bounty Crosshairs</b> (synced with hover-card bounties); bases charging a <b>Superweapon</b> within 25s or READY ignite diegetic <b>3D Orbital Ion / Nuclear Capacitor Spires</b>; press <b>[Alt+W]</b> anytime to peel &amp; reverse-retreat only wounded units (&le;55% HP) while healthy frontline squads stay selected; and Strategic Zoom <b>[O]</b> pulses live <b>3D Battle-Front Hotspot Radar Rings</b> over active clashes &amp; strikes! <b>V219–V222 Air Physics &amp; Base Grid</b>: flying craft realistically <b>bank &amp; pitch</b> through turns and spiral down in flaming <b>3D Air-Crash</b> trails (erupting in water geysers over rivers or scorch craters on land); online <b>Prism Towers</b> visibly link via glowing <b>3D Photonic Relay Conduits</b> while <b>Repair Bays &amp; Field Hospitals</b> project live welding/bio-heal beam tethers onto wounded units; press <b>[Alt+C]</b> to cycle damaged structures by severity (<b>[Shift+Alt+C]</b> auto-repairs) and use <b>Alt+Right-Click</b> on the Minimap for instant <b>Quick Attack-Move</b>! <b>V223–V226 Radar, Muzzle &amp; Command Polish</b>: online Radar Stations sweep a classic <b>38° Phosphor Radar Wedge</b> with concentric range rings and linked <b>Prism Grid</b> vectors (flickering with an amber <b>LOW PWR / RADAR OFF</b> warning during blackouts); heavy cannons, railguns &amp; artillery kick up <b>3D Ground Concussion Dust Rings</b>; the <b>STATUS</b> Battle Roster shows fog-safe allied <b>Tech Tier / Army / ⚡SW</b> telemetry; Normal/Hard AI surgically targets nuclear reactors &amp; Prism relay hubs; and press <b>[Alt+B]</b> to cycle all Construction Yards &amp; MCVs straight onto the Build tab! <b>V227–V230 Survival Intel, Night Turrets &amp; Perimeter Macro</b>: Endless Survival prep HUD now previews <b>Next-Wave Tactical Intel Badges</b> (<b>☠ BOSS / ✈ AIR / 👁 STEALTH / 🎯 ARTY / Flank Count</b>) with hover counter-composition advice; <b>Prism Towers &amp; SAM Sites</b> join night/dusk/weather <b>3D Turret Searchlights</b> while heavy ordnance striking rivers/lakes blasts tall <b>3D Water Column Geysers &amp; Dual Foam Rings</b>; and press <b>[Alt+T]</b> to select all online defense turrets (lighting up color-coded ground/high-ground/SAM-cyan/offline-amber <b>3D Perimeter Coverage Rings</b> for unified right-click focus-fire; double-tap pans to centroid, <b>[Shift+Alt+T]</b> triages damaged or offline turrets)! <b>V231–V234 Aero Downwash, Superweapon Aftermath &amp; Tactical Clarity</b>: Heavy aircraft (<b>Gunship / Sky Carrier / Kirov</b>) now whip up biome-aware <b>3D Rotor/Thruster Downwash Dust Vortices</b> over land and turbulent radial spray ripples over rivers; <b>Nuclear &amp; Ion Cannon</b> strikes leave persistent fog-safe <b>3D Glowing Lime Fallout &amp; Electric-Cyan Ionized Aftermath Fields</b> with rising embers/sparks; friendly units in <b>Hold-Fire [Alt+H]</b> or <b>Hold-Ground [G]</b> display crisp <b>3D Vector Stance Badges</b> (amber slashed-reticle / cyan shield, zero text clutter); and press <b>[Alt+L]</b> (<b>[Shift+Alt+L]</b> for uncaptured only) to cycle visible <b>Strategic Landmarks</b> (Oil Derricks, Tech Uplinks, Field Hospitals &amp; Bridge Huts)! <b>V235–V238 Bridges, Placement Threat &amp; Cargo Polish</b>: Tactical Minimap now displays fog-safe <b>Live Bridge Integrity</b> (Intact span, pulsing amber <b>Damaged &lt;55% HP</b> with 3D deck smoke/sparks, and crimson <b>✕ Destroyed</b>); placing any structure inside a visible enemy defense turret's range tints the ghost caution-amber, projects a live <b>Crimson 3D Turret Kill-Zone Ring &amp; Warning Link</b>, and flashes <b>⚠ Under Enemy Fire</b>; Harvesters fill their <b>3D Gold Ore Bed Proportionally</b> (0–100% with full-load shimmer); and press <b>[Alt+M]</b> (<b>[Shift+Alt+M]</b> for all) to select <b>Loaded Hovercraft Transports &amp; Garrisoned Bunkers</b> for instant <b>[D]</b> landings or evacuations! <b>V239–V242 Superweapon Beacons, Napalm Infernos &amp; Apex Macro</b>: Tactical Minimap now pulses fog-safe <b>Superweapon Silo Beacons</b> (cyan <b>⚡</b> / crimson <b>☢</b> charge rings &amp; rapid READY ripples) over charging facilities; Kirov bombs, Cruise Missiles &amp; Flamethrowers ignite persistent <b>3D Burning Napalm Ground Patches</b> (flickering embers, flames &amp; smoke on land); captured <b>Oil Derricks &amp; Tech Uplinks</b> emit live gas-flares and orbital data pulses; and press <b>[Alt+K]</b> to select your entire <b>Tier-3 Apex &amp; Hero Strike Force</b> cleanly separate from chaff (<b>[Shift+Alt+K]</b> for Heroes &amp; Flagships only)! <b>V243–V246 Anti-Air Scramble, Iron Curtain 3D Shell &amp; Smart AI AA</b>: Press <b>[Alt+N]</b> to scramble all mobile Anti-Air units (<b>[Shift+Alt+N]</b> combines online <b>SAM / Laser</b> batteries too — double-tap snaps straight to incoming enemy air flagships, and right-clicking a target with mixed units+turrets locks unified <b>Squad Attack + Turret Focus-Fire</b> simultaneously!); <b>Iron Curtain &amp; Fusion Rush</b> units now project an iconic <b>3D Crimson-Obsidian Energy Shell &amp; Wireframe Lattice</b>, while deployed Siege Artillery anchor with glowing 4-corner <b>3D Stabilizer Lock Pads</b>; and Normal/Hard AI now scrambles SAM &amp; mobile AA against incoming Kirovs/Carriers while low-power diagnostics cleanly ignore powered-off structures! <b>V247–V250 Milestone · Stealth Exposure, Parachute Drops &amp; Engineer Macro</b>: Cloaked friendly <b>Mirage Tanks &amp; Ghost Snipers</b> now warn you immediately when their cover is blown by enemy detectors or scans via a rapidly pulsing <b>Crimson 3D Stealth Ring &amp; Vector Radar-Eye Alert Badge</b>; mid-match <b>Supply Crates</b> descend from the sky under swaying <b>3D Tactical Parachutes</b> with golden touchdown rings; and press <b>[Alt+V]</b> (<b>[Shift+Alt+V]</b> for idle engineers only) to select your <b>Engineer Corps</b> cleanly separate from frontline squads (auto-illuminating their 2.6-tile mine-disarm rings for fast captures, bridge repairs &amp; hijacks)! <b>V251–V254 Salvage Forge Auras, Economy Radar &amp; Scavenger AI</b>: Battlefield-upgraded <b>Scrap Lv1/Lv2 Vehicles</b> glow with rotating octagonal <b>3D Scrap-Forge Gold Auras</b>, while Hero/Doctrine <b>Overcharged Turrets</b> pulse with dual counter-rotating <b>3D Electric-Cyan Plasma Rings</b>; the <b>Tactical Minimap</b> displays fog-safe <b>Harvester SOS Distress Diamonds</b>, dashed <b>Tactical Smoke Canopies</b>, and visible <b>Salvage Wreck Diamonds</b> (with hover value intel); press <b>[Shift+Alt+I]</b> to lock directly onto endangered, wounded, or idle <b>Harvesters</b> and snap the camera to save your economy; and Normal/Hard AI combat vehicles now opportunistically scavenge nearby wrecks for Scrap refits! <b>V255–V264 Ten-Round Tactical Polish</b>: The <b>Tactical Alert Strip</b> surfaces urgent <b>Harvester Under Fire</b> raids (with inline <b>🛡 ESCORT</b> dispatch) and unclaimed <b>Supply Crates</b>; <b>Armor Shred ×1–3</b> vehicles burn with fractured <b>3D Molten Rings</b> (blazing crimson Shatter-Ready core at ×3) alongside <b>Suppressed</b> infantry arcs, while offline/EMP/sabotaged structures project <b>3D Roof Warning Diamonds</b>; active VIP bodyguards display sleek <b>3D Escort Tethers</b> and Repair/Hospital beams emit rising heal sparks; press <b>[Alt+J]</b> to globally triage all critical wounded combat units (&lt;55% HP, Aces first) or <b>[Shift+Alt+J]</b> for instant army-wide <b>Retreat-Repair</b>; the Minimap highlights explored neutral <b>Oil Derricks / Uplinks / Hospitals</b> with capture-opportunity rings and live damaged <b>Bridge HP %</b>; Hover Cards expose <b>Shatter Ready</b> &amp; <b>Track Cripple</b> readouts while the Dock displays live <b>AA / No AA</b> squad coverage; Normal/Hard AI precision units focus-fire shredded armor and preserve Lv2+ Aces earlier; and crystalline <b>Armor-Shatter</b> &amp; <b>Harvester Distress</b> SFX seal 100% simulation audio coverage! <b>V265–V268 Orbital Countdown, Group Intel &amp; Safe Economy</b>: Incoming <b>Ion Cannon</b> (electric-cyan) and <b>Tactical Nuke</b> (crimson-amber) strikes project vertical <b>3D Orbital Lock-On Lasers</b> &amp; world-space <b>SCATTER [X]</b> countdown holograms over ground zero; <b>Control Groups (1–9)</b> show live <b>🔇 Hold-Fire</b> ambush badges on the bar and surface <b>AA / No AA</b>, <b>Hold-Fire</b> &amp; <b>Scrap</b> counts on hover; and <b>Harvesters</b> deterministically avoid enemy-camped ore patches &amp; besieged forward refineries (without peeking at cloaked ambushes)! <b>V269–V272 Smart MCV Deploy, Burning Airframes &amp; Theater KPI</b>: Deploying an <b>MCV [D]</b> automatically snaps 1–2 tiles around edge rocks or obstacles to the nearest legal 3×3 pad, and <b>Harvesters</b> automatically resume ore mining once topped off at a <b>Repair Bay</b>; critically damaged <b>Aircraft</b> (&lt;50% / &lt;28% HP) trail mid-air engine fire &amp; falling embers while burning <b>Structures</b> (&lt;45% HP) billow smoke &amp; roof flames; and the live <b>STATUS</b> roster displays allied harvester counts plus a fog-safe <b>Theater Control KPI Footer</b> (Harvesters, Captured Landmarks, Lv2+ Aces &amp; Live Trade %)! <b>V273–V276 Engineer Beams, Precision Air/Siege Macros &amp; Debrief Insights</b>: Active <b>Engineers</b> project fog-safe color-coded <b>3D Operation Beams</b> &amp; weld sparks when operating within 4.2 tiles (emerald <b>Field Repair</b>, golden <b>Structure Capture</b>, crimson-orange <b>Vehicle Hijack</b>); press <b>[Shift+Alt+E]</b> to select <b>Idle-Only Air Wing</b> sorties without recalling airborne strike flights, and <b>[Shift+Alt+S]</b> to select <b>Siege Artillery Only</b> (MLRS / Longsword) for instant <b>[D]</b> siege deployment; and the Post-Match Debrief features a live <b>Strategic Insights &amp; Coaching Strip</b> highlighting Trade ROI, Economic Dominance, Veteran Ace Core, and actionable hotkey drills! <b>V277–V280 Ore-Transfer Beams, Auto-Evac Bunkers &amp; 1-Click Auto-Mine</b>: Unloading <b>Harvesters</b> project fog-safe <b>3D Golden Ore-Transfer Beams</b> &amp; crystal sparks into Refineries; critically damaged garrisoned <b>Urban Bunkers</b> (&le;16% HP) trigger automatic <b>Emergency Breach Evacuation</b> to save veteran infantry at 100% HP before collapse; the <b>Idle Harvester</b> alert strip now includes a 1-click <b>⛏ MINE</b> button to resume safe mining without leaving combat; and <b>[Shift+Alt+B]</b> selects all Construction Yards &amp; MCVs simultaneously! <b>V281–V284 Superweapon Ready Alerts, 3D Self-Repair Scan Halos &amp; Autonomous Engineers</b>: Charged <b>Ion Cannons / Tactical Nukes</b> pop a priority <b>Superweapon Ready</b> alert banner with a 1-click <b>⚡ ARM / ☢ ARM</b> targeting pill; self-repairing friendly structures project a fog-safe <b>3D Emerald Holographic Scan Halo</b> sweeping upward across their facade; and idle <b>Engineers</b> autonomously field-weld nearby damaged friendly buildings/turrets within 3.2 tiles and walk out to safely disarm detected enemy mines within 5.5 tiles (+$50 bounty, strictly fog-safe)! <b>V285–V288 Incoming Strike Evade, 3D Surge Overdrive Auras &amp; Surge-Ready Pill</b>: Hostile <b>Ion Cannons / Tactical Nukes</b> trigger a Priority-0 <b>Inbound Strike</b> countdown alert with an inline <b>💨 EVADE</b> button that radially scatters every at-risk unit straight out of ground zero; <b>Tactical Surge</b> &amp; <b>Overclock</b> buffs illuminate combat squads with spinning <b>3D Golden / Electric-Cyan Hexagonal Overdrive Auras</b>; and reaching 100% Surge pops a 1-click <b>🔥 SURGE</b> alert pill! <b>V289–V292 AI Eco Strike Evasion, 3D Fuel Depot Ambush Rings &amp; Esports Caster Telemetry</b>: Normal/Hard AI now evacuates unarmed <b>Harvesters, MCVs &amp; Engineers</b> out of incoming Superweapon &amp; Airstrike blast zones; visible <b>Volatile Fuel Depots</b> project fog-safe <b>3D Amber Ambush Rings</b> whenever enemy units enter blast range and rapid <b>Crimson Critical-Fuse Rings</b> below 55% HP; and the Spectator/Replay <b>Esports Caster Bar</b> displays live per-team <b>Superweapon Readiness</b> (<b>⚡ READY / ☢ CD</b>), <b>Captured Landmarks (🚩)</b>, and <b>Lv2+ Aces (★)</b>! <b>V293–V296 Ace Bar Quick-Cast Ults, 3D Hero Ultimate Crests &amp; Autonomous Bridge Repair</b>: Charged Heroes &amp; Flagships display a 1-click <b>⚡ Quick-Cast</b> button directly on the left <b>Ace Squad Bar</b> and project a privacy-safe <b>3D Royal Diamond Ult Crest Halo</b> beneath them on the battlefield; and idle <b>Engineers</b> within 7.5 tiles of a destroyed or damaged river bridge autonomously rush to the <b>Bridge Repair Hut</b> to restore the crossing once clear of enemy ambush guards! <b>V297–V300 Gold Milestone · Bunker Overwatch Rings, Protocol Alert &amp; 100% EN Sim Invariant</b>: Occupied <b>Urban Bunkers</b> project fog-safe <b>3D Overwatch Kill-Zone Rings</b> (electric cyan for allies, pulsing crimson threat ring for visible enemy garrisons); charged <b>Sub-Faction Field Protocols</b> pop a priority <b>Protocol Ready</b> alert with a 1-click <b>CAST [Alt+Q]</b> pill completing the Superweapon / Surge / Protocol alert trilogy; <b>100%</b> of simulation message &amp; drama-banner strings are permanently locked to EN zero-CJK; and exported <b>1200×630 V300 Gold Battle Posters</b> showcase live <b>Strategic Insights Badges</b>!</div>`;
  }
  return `<div class="help-title">指挥官手册 <button id="closeHelp" class="help-key">关闭　×</button></div>
    <div class="help-tips"><b>席位与组队</b>　部署时可配置 2～8 个席位，最多一名真人。队友共享视野和星核积分，资源与指挥独立。点「战况」查看各席状态并定位友军。纯电脑观战时可点席位或按 ${k('home', 'H')} 切换基地，空格跳转交战区，按 + / − 调整速度。</div>
    <div id="riftHelp" class="help-tips">
      <b>星核争夺</b>　用地面作战单位独占光圈，每队每秒得 1 分，先到 75 分获胜。多队同时在圈内不计分。每 40 秒轮换一次，换区前 10 秒点亮下一据点预告信标，点击比分定位当前星核。<br>
      <b>U</b> 全军集结　<b>J</b> 选中白隼（保留建造厂，阵亡 15 秒后重返前线；参与击杀缩减基础技能冷却 2 秒）<br>
      <b>Z</b> 选点折跃（4 秒内再按回溯并恢复期间损血的一半）　<b>W</b> 相位力场（吸收 55% 伤害，力场期间回溯释放金色回斩）<br>
      <b>Tab · 星穹裂变</b>（满 100% 选点引爆高伤+1.2s 瘫痪+友军急救）　<b>L</b> 就绪建筑自动部署到基地。
    </div>
    <p class="touch-tip">触屏：轻点选择，长按下令，双指拖动或缩放。折跃时拖动瞄准，松手施放。</p>
    <div class="help-grid">
      <div><b>左键</b> 框选 / 点选 · 双击全选同屏同兵种</div><div><b>右键点击 / 拖拽</b> 移动攻击 · 拖拽展开阵型（+Ctrl 攻推 · +Alt 包抄）</div>
      <div><b>${k('attackmove', 'A')}</b> 攻击移动 / <b>A 或 Shift+右键</b> 设攻击集结点</div><div><b>${k('patrol', 'R')}</b> 巡逻（部队）/ 维修（建筑）</div>
      <div><b>${k('hold', 'G')}</b> 固守 ⇄ 警戒 · <b>Alt+G</b> 强制炮击 · <b>Alt+H</b> 静默停火 · <b>${k('stop', 'S')}</b> 停止</div><div><b>Tab / Shift+Tab</b> 混编部队兵种循环切换</div>
      <div><b>Shift</b> 排队指令 / ×5 生产 / 右键×5 批量撤单</div><div><b>1-9</b> 编队（Ctrl+数字保存 · <b>Shift+数字追加</b> · 双击聚焦）</div>
      <div><b>${k('idle', 'F')}</b> 空闲部队 · <b>, / Alt+F</b> 空闲产线 · <b>I / Alt+I</b> 矿车 · <b>Alt+E</b> 空军 · <b>Alt+S</b> 攻城特种 · <b>Y / Alt+A</b> 全军（+Shift 空闲）</div><div><b>${k('deploy', 'D')}</b> 展开/架设/布雷/<b>循环造兵</b> · <b>${k('sell', 'X')}</b> 散兵/变卖</div>
      <div><b>U</b> 倒车护甲/单建筑断电 · <b>Alt+U</b> 紧急减载复电 · <b>Z</b> 烟雾 · <b>Alt+R</b> 伤撤回修</div><div><b>Alt + 左键</b> 4 向团战信号轮盘 · <b>&#96; / Shift+空格</b> 0.25× 战术子弹时间</div>
      <div><b>F2 / F3 / F4</b> 指挥官支援 · <b>${k('superweapon', 'V')}</b> 超级武器</div><div><b>${k('heroSkill', 'W')}</b> 终极技 · <b>${k('surge', 'T')}</b> 狂热 · <b>${k('pause', 'P')}</b> 暂停 · <b>${k('home', 'H')}</b> 基地</div>
      <div><b>${k('tabBuildings', 'B')}/${k('tabInfantry', 'N')}/${k('tabVehicles', 'C')}/${k('tabTech', 'K')}</b> 建造页切换</div><div><b>Alt+1–4</b> 镜头书签（Shift+Alt+# 保存）· <b>+/-</b> 变速 · <b>F9 / Shift+F9</b> 快存/快读 · <b>空格</b> 警报</div>
    </div>
    <div class="help-codex">
      <div class="hc-title">武器与护甲克制速查矩阵</div>
      <table>
        <thead><tr><th>武器类型</th><th>轻甲 / 步兵</th><th>重型装甲</th><th>防御 / 建筑</th><th>空中单位</th></tr></thead>
        <tbody>
          <tr><th>机枪 / 狙击</th><td>100%</td><td class="weak">40%</td><td class="weak">50%</td><td>80%</td></tr>
          <tr><th>穿甲炮 / 航弹</th><td class="weak">60%</td><td>100%</td><td>100%</td><td class="weak">—</td></tr>
          <tr><th>防空 / 导弹</th><td>90%</td><td>90%</td><td>90%</td><td class="strong">130% ★</td></tr>
          <tr><th>光棱 / 激光 / 磁暴</th><td class="strong">120% ★</td><td>100%</td><td>80%</td><td>100%</td></tr>
          <tr><th>烈焰喷射</th><td class="strong">150% ★</td><td class="weak">55%</td><td class="strong">115% ★</td><td class="weak">—</td></tr>
        </tbody>
      </table>
    </div>
    <div class="help-tips"><b>三核进阶指南</b>：重炮/烈焰/侧背暴击叠加 <b>熔甲破防 ×1–3</b>（最高 +30% 易伤），光棱/狙击/泰坦命中满层触发 <b>破甲爆裂 ×1.18</b>！机枪/烈焰可 <b>火力压制</b> 步兵使其蹲伏减速（英雄与 Lv3 王牌光环可快速鼓舞解除）；遇 Boss 二阶段红圈蓄力按 <b>[X] 智能散兵</b> 径向逃离，或用 EMP 打断并附加破甲×2。战役存活老兵将跨幕继承（左侧王牌栏一键选中/定位/危急撤修），仁帅与铁腕抉择将改写沃尔科夫反制与双线结局！</div>
    <div class="help-tips"><b>红警灵魂骚套路（V52）</b>：<b>工程师破门劫车</b>（右键 EMP/磁暴瘫痪、残血 ≤35% 敌方载具或敌军矿车直接策反接管并回血 48%）；<b>敌营渗透三连</b>（占敌矿厂窃库 25%、占电厂令敌营断电 8s、占兵营重工窃取 3 次天生 Lv1 老兵蓝图）；<b>战地废料改装</b>（地面战车/机甲碾压回收残骸返现 + 回血 12% + 最高 ⚙×2 火力/射速改装）；<b>英雄高压充能</b>（沃尔科夫站磁暴线圈旁 / 林澈上校站激光塔与光棱塔旁触发 +35% 火力、+2 射程且停电照样开火）；中场补给箱 16% 概率爆出 <b>18s 全图透视 / 跨阵营绝密原型机空投</b>，击杀敌方王牌更有 <b>猎头悬赏金币雨</b>！</div>
    <div class="help-tips"><b>职业级 RTS 操控与 V100 黄金版 · V150 黄金里程碑 → V300 黄金里程碑全系统（V73–V300）</b>：<b>Ctrl+1–9</b> 支持编队生产建筑（按号自动切建造页），<b>Ctrl+Shift+1–9</b> 一键从旧编队夺取重组；按 <b>,</b> 或 <b>Alt+F</b> 不切离前线视角轮询选中空闲兵营/工厂（连按或 <b>Shift+,</b> 跳镜定位）。兵营/战车厂右键友军设 <b>动态跟车增援</b>，右键矿脉设 <b>分矿采矿集结</b>。按住 <b>Ctrl+右键/拖拽</b> 下达 <b>编队齐速推进</b>，在途导弹/炮弹自动防溢出分火。按 <b>O</b> 拉升 <b>战略高空缩放 NATO 图标</b>；按 <b>F6</b>（或点击顶栏 <b>科技树</b>）随时呼出 <b>4 阶交互式阵营科技树蓝图</b> 并直点排产。小地图左键可直接下达攻推/巡逻/支援/超武与 <b>Alt+左键</b> 信号。选中步兵点亮翡翠色 <b>3D 弹坑掩体环</b>，悬停敌军即时显示 <b>强克制 / 重甲跳弹 / 无法对空</b> 实时评估；点击锁定建造项 <b>一键跳转并高亮前置建筑</b>，基地头顶实时显示低电 <b>⚡</b> 降速与 <b>空闲产线</b> 提醒，遭遇战晋升的 Lv2/Lv3 老兵实时入驻左侧 <b>王牌小队快选栏</b>！蓝军实装 <b>光棱防御塔串联增幅网</b>（周边 3 塔汇聚最高 +120% 伤害）、破盾 <b>极光重坦</b>、拆楼 <b>长剑导弹车</b> 与双发地狱火 <b>死神无人机</b>；红军实装免疫碾压 <b>磁暴步兵</b> 与极速反甲 <b>恐怖自爆蜘蛛</b>。6 张战场均具专属动态事件与实时倒计时胶囊：<b>极地暴风雪</b>（视野 -2）、<b>峡谷离子风暴</b>（能量火力 +15% / 空速 -20% + 3D 蓝紫落雷）、<b>矿区富矿井喷</b>、<b>草原战略空投走廊</b>、<b>河谷断桥两栖</b> 与 <b>都市巷战堡垒</b>。大厅高级设置支持 <b>5 项自定义遭遇战变异规则</b> 及 <b>全图透视</b> 与 <b>一键战局种子分享链接</b>，解锁全部 <b>16 枚荣誉勋章</b>；战后支持交互切换 <b>军力 / 经济 / 击毁</b> 曲线并一键导出 <b>1200×630 战报 PNG 海报</b>（含 <b>战损转化 %</b> 效率指标）！回放按 <b>V</b> 切分阵营视野、按 <b>N</b> 跳焦点战区、点击时间轴高光节点并支持 <b>⚡ 接管实战</b> 改写结局！大厅与席位支持自选 <b>4 大宿敌 AI 将军</b>（铁血/游击/科技/空天霸权），编队单兵血条微操格右键残血单位瞬间倒车撤修，⚙ 设置内置 <b>3 槽位战局存档</b>，生涯勋章墙支持 <b>FWP_PROF1</b> 档案代码一键备份恢复，选中建造厂按 <b>[D]</b> 可重新打包为 <b>机动基地车 MCV</b>（转移基地/躲核弹），选中防御炮塔右键敌军可 <b>手动锁定集火目标</b>（按 <b>[S]</b> 取消），战后结算支持按 <b>[R]</b> 一键 <b>⚡ 回到转折点重战</b>（<b>[Enter]</b> 再来一局 · <b>[Esc]</b> 返回部署），建筑选址实时预览 <b>电网盈亏、3D 光棱串联光束、矿脉距离与高地射程</b>；支持框选炮塔集群、<b>Ctrl/双击同类建筑全选</b>、右侧 <b>宏观快选芯片</b>、<b>[Alt+Shift+R]</b> 全基地一键同步维修与 <b>[Shift+Alt+F]</b> 全产线统一集结；作战单位右键友军可 <b>绑定动态护航</b>，选中耗电建筑按 <b>[U]</b> 可 <b>选择性断电节能</b>，低电时按 <b>[Alt+U]</b>（或点击警报条 <b>⚡ 减载</b>）一键 <b>紧急减载保防御塔</b>、富余时自动复电；<b>Shift+右键</b> 支持 <b>×5 批量撤单且保留在产进度</b>，小地图实时投射 <b>选中部队作战航线、断电斜杠、镜头定位光环与防穿雾战略地标悬停提示</b>（补给箱/大桥/油井/基地/矿脉），按 <b>[Y / Alt+A]</b> 全选战力（<b>Shift+Y / Shift+Alt+A</b> 仅选空闲后备军、<b>Alt+I</b> 全选矿车），连按 <b>[空格]</b> 空间去重巡检多线警报，按 <b>[M]</b> 一键静音，悬停任意可见炮塔/单位/油料堆即时显示 <b>3D 射程威慑圈与维修/爆破半径</b>，按 <b>[Alt+G]</b> 开启经典红警 <b>强制炮击地面</b>（盲炸逼隐/排雷/焚林），多选建筑按 <b>[X]</b> 可安全 <b>批量回收</b>（最后一座建造厂双按防误卖），载矿车右键己方矿厂或按 <b>[D]</b> 可 <b>立即返厂卸矿</b>，选中矿车/MCV 支持一键 <b>🛡 呼叫护航</b> 调派就近空闲战力，按 <b>[Shift+F9]</b> 一键 <b>快速读档</b>，高空战略缩放 <b>[O]</b> 全面覆盖光棱/轨炮/空天旗舰与断电斜杠 NATO 图标，3D 战场新增 <b>建筑 ⚡断电 头顶微章与矿车金色载矿副条</b>，底栏编队徽章实时呈现 <b>受击红闪预警与产线忙闲圆点</b>（支持 <b>Shift+点击</b> 合并选中，编队与镜头书签随快存/存档位完整保留），选中产线可直接点击 <b>交互队列芯片撤单</b> 或一键 <b>清除集结点 ✕</b>，回放支持 <b>[ / ]</b> 上下跳转高光节点（含超武/星穹/占领/劫持，全图与 <b>[V]</b> 分阵营视野同步透视雷场/扫描/维修与 3D 产线进度），多兵营/多战车工厂支持 <b>全自动负载均衡并行造兵</b>，工程师靠近敌方潜伏地雷自动 <b>安全排雷 (+$50 拆弹回收)</b>，作战单位支持 <b>[Alt+H] 静默停火</b>（头顶 <b>🔇停火</b> 微章，保护幻影/狙击潜行伏击且仍响应手动右键点名），按 <b>[Alt+E]</b>（或点 <b>✈ 空军</b> 宏芯片）一键全选空天作战机群，按 <b>[Alt+S]</b> 一键圈选 <b>远程攻城炮与特种支援兵团</b>（火箭炮/长剑/狙击/幻影/工程师，全部高阶组合热键已内置 <b>按键设置</b> 速查表），<b>[F6] 科技树</b> 实时呈现已拥有/在产数量、电力增减与 <b>Shift+点击 ×5</b> 批量排产，选中英雄/工程师或悬停 <b>[W] 大招按钮</b> 实时投射 <b>3D 光环、排雷与终极技射程圈</b>，3D 战场直观显示 <b>城市堡垒驻军（🏰）与气垫登陆艇载员（🚤）微章及蔚蓝载量副条</b>，支持经典红警 <b>⏸ 生产暂挂（ON HOLD）</b>（含建造厂在内完整冻结保留进度不断电），右侧新增 <b>🎯 攻城 / ⏸ 暂挂</b> 宏快选芯片且可点击 <b>超级武器倒计时条</b> 一键瞄准或防穿雾定位基地，鼠标悬停 <b>微操血条格 / 兵种胶囊 / 编队徽章</b> 即时点亮 <b>3D 战场金色定位光环</b>，受损载具右键友方 <b>修理厂</b> 或伤兵右键 <b>野战医院</b> 即刻显示智能急救意图并自动进厂/入圈回血，混编部队按 <b>[Tab]</b> 切换子群时右侧浮现 <b>兵种面包屑与一键还原整编条</b>，随时按 <b>[Alt+P]</b> 键盘暂挂/恢复当前产线（双击侧栏产线胶囊直跳镜头，右键产线待产芯片一键 <b>优先插队</b> 不丢进度），小地图专属区分 <b>驻军/空置城市堡垒与暂挂双竖标记</b>，遭遇战大厅自动记忆上次部署偏好，编队微操格以 <b>👑 皇冠</b> 标出队内王牌击杀王，载兵气垫艇在深水按 <b>[D]</b> 自动导航至最近海岸并抢滩卸载，侧栏建造卡实时显示 <b>多产线加速/低电惩罚后的真实有效建造耗时</b>，高空战略视角 <b>[O]</b> 专属覆盖 <b>两栖运输舰与暂挂双竖 NATO 图标</b>，小地图来袭超武准星实时标注 <b>落点倒计时秒数</b>，3D 战场与悬停侦察卡同步显示 <b>⚡EMP 瘫痪与 🛡铁幕护甲读秒微章</b>，右上角警报条新增 <b>⏸ 产线暂挂 · 一键 ▶ 恢复</b>，<b>[F6] 科技树</b> 全节点支持悬停查看 <b>完整军工属性与实时造时</b>，电网悬停卡片精准核算 <b>断电建筑节能量与敌方渗透瘫痪倒计时</b>，编队栏独立区分 <b>暂挂琥珀脉动圆点</b> 且底坞单选直显 <b>[⏸暂挂] / EMP / 铁幕读秒</b>，左侧王牌栏同步 <b>⚡EMP/🛡铁幕微标、右键一键撤修与 3D 悬停定位环</b>，侧栏产线胶囊实时倒计 <b>有效剩余造时 ETA</b>，悬停任意编队/王牌/产线/微操格均在 <b>3D 战场与战术小地图同步点亮金色定位信标</b>（小地图同步绘制 <b>Shift 多段排队航线与两栖抢滩向量</b>），选中城市堡垒或气垫艇可直接点击 <b>单兵载员芯片</b> 选择性单独撤离/卸载，侧栏建造卡精准排除断电建筑余电虚警并标示 <b>⏸ 暂挂 / ⏻ 断电</b> 徽章，单选详情栏实时读秒展示 <b>EMP/铁幕/聚变冲锋/超频</b>，悬停 <b>战报条 / 警报条 / 超武倒计时</b> 无需切镜即可在小地图先亮十字雷达定位靶，多选己方建筑专属提供 <b>批量群控条</b>（暂挂/循环/断电/维修）与微操格右键挂机维修，混编部队支持一键 <b>↩ 剥离伤兵撤修</b> 同时保留健康主力作战，悬停敌方铁幕单位/EMP 瘫痪目标触发专属 <b>减伤转火预警与免费输出意图提示</b>，普通/困难 AI 升级 <b>受袭矿车紧急避险回厂与核心建筑受损自动抢修</b>，悬停底部指挥坞 <b>支援技 [F2–F4] / 英雄大招 [W] / 战术狂热 [T] / 超级武器 [V]</b> 即时展示完整军工参数与卫星站 -20% 冷却悬停卡，底坞精准区分 <b>建筑集群 ×N 与暂挂一键恢复 [Alt+P]</b>，悬停顶栏 <b>战区反制顾问胶囊</b> 同步在小地图与 3D 战场预览威胁靶标及重伤单位定位环，悬停 <b>1–9 编队徽章</b> 即时展开军工编制/总火力/产线战态悬停卡，小地图与 <b>3D 悬停侦察卡</b> 同步呈现防穿雾在产进度、英雄旗舰大招、气垫艇载员、矿车矿载与敌方工程师渗透彩蛋情报，普通/困难 AI 升级 <b>优先拦截渗透工程师与濒毁登陆艇紧急抢滩保兵</b>（并强化缺矿车/缺电破冰防死锁、多基地分矿空地协防与全确定性天象物理），战术烟幕立即打断敌军远距锁定，占楼/劫船彻底清退敌兵并完整继承跨幕老兵履历与驻军经验，全套操控升级为 <b>互斥瞄准态、对称 Shift+Tab 子群循环、保留键改键保护、720p HUD 与 3D 头顶微章零撞车防裁切、瀑布/高地 VFX 严格贴合迷雾与海拔、断电/暂挂/停火/抢滩专属拟音与干净语音闪避静音同步</b>，AI 遭遇喷火兵攻楼或堡垒濒毁会智能弃堡撤离反打，战后复盘新增 <b>科技攀升与建造时序对比</b> 及 <b>战损转化/经济效率对比</b>，并可在 ⚙ 设置开启 <b>色弱友好 / 高对比阵营色</b> 与 <b>实时帧率/实体遥测</b>。<b>V207–V214 视听与战术奇观跃升</b>：重炮/空袭/核爆实时在战场留下 <b>持久 3D 立体炮弹坑与 15s 冷却余烬</b>（直观呈现步兵掩体地形伤痕）；按 <b>[Alt+Q]</b>（或点击侧栏子阵营协议条）一键瞬发 <b>六大子阵营专属战地主动王牌协议</b>（光棱谐振过载/纳米战地抢修罩/空天侦察增援/钢铁洪流冲锋/温压燃烧齐射/幽灵烟幕突袭，AI 将军亦对称施放）；点击带 <b>📍 定位</b> 标记的 EVA 战地通讯窗或右侧 <b>高价值战报微胶囊</b>（旗舰/王牌/劫车/断桥/协议）即可直接平滑切镜并点亮小地图雷达定位环；晋升 <b>Lv3 精英王牌</b> 自动辐射 4.5 格金色 <b>战地指挥光环</b>（周边友军 +10% 火力 / +8% 移速）；跨河大桥爆破激起冲天水柱并漂浮断桥浮板，<b>$1,200 决战超频箱</b> 配备绯金高塔信标与着陆尘浪；右键拖拽阵型按住 <b>Alt</b> 实时投射金色弯月 <b>包抄弧阵预瞄线</b> 与顶部动态展开横幅！<b>V215–V218 悬赏与战区实景抛光</b>：敌方 Lv3 王牌（<b>+$500</b>）与 Boss（<b>+$750</b>）脚下投射旋转绯金 <b>3D 通缉悬赏瞄准环</b>（悬停侦察卡赏金同步）；基地超级武器进入 25 秒充能或就绪时升起实景 <b>3D 离子/核弹双环充能光柱</b>；随时按 <b>[Alt+W]</b> 一键剥离残血（&le;55%）单位倒车撤修并保留健康主力继续操作；高空战略视角 <b>[O]</b> 实时脉动 <b>3D 战区热点雷达脉冲环</b> 标示激战与超武落点！<b>V219–V222 空战物理与基地能源光束网</b>：飞行单位拟真 <b>转弯压坡侧倾与巡航俯仰</b>，击落进入 <b>3D 螺旋着火坠毁轨道</b>（坠河激起冲天水柱，坠陆炸出焦土弹坑）；在线 <b>光棱防御塔</b> 常驻连接 <b>3D 串联光导网络</b>，<b>修理厂与野战医院</b> 向伤兵/伤车实时投射 <b>焊修/生物急救光束</b>；按 <b>[Alt+C]</b> 按伤势严重度轮询受损建筑（<b>[Shift+Alt+C]</b> 即刻自修），小地图 <b>Alt+右键</b> 直接下达快捷攻移！<b>V223–V226 雷达、重炮与宏操抛光</b>：在线雷达站启用经典 <b>38° 磷光余辉扇扫</b>、同心测距环与 <b>光棱串联电网线</b>（低电/断电闪烁 <b>⚡ 雷达低电 / 离线</b> 干扰徽章）；重炮、轨炮与火箭炮地面开火激起 <b>3D 震尘冲击环</b>；<b>战况</b> 面板展示防穿雾友方 <b>科技阶梯 / 军力 / ⚡超武</b> 摘要；普通/困难 AI 升级 <b>优先外科打击核电与光棱节点</b>；按 <b>[Alt+B]</b> 一键轮询全部建造厂与基地车并直切建筑建造页！<b>V227–V230 生存情报、夜战防线与重炮水柱</b>：无尽生存休整期 HUD 新增 <b>下波战术情报微章</b>（<b>☠ Boss / ✈ 空袭 / 👁 潜行 / 🎯 远程 / 几路包抄</b>）及悬停精准兵种反制建议；<b>光棱塔与 SAM 防空阵地</b> 补齐夜战/黄昏/雨雾 <b>3D 炮塔探照灯</b>，重炮/导弹落水激起 <b>高耸 3D 水柱间歇泉与双层浪环</b>；按 <b>[Alt+T]</b> 一键全选在线防线炮塔（同时点亮区分地面/高地/防空青/离线橙的 <b>全防线 3D 覆盖射程圈</b> 并可直接右键统一集火，连按跳转防线重心，<b>[Shift+Alt+T]</b> 秒选受损或离线炮塔抢修）！<b>V231–V234 重型空军下洗流、超武残能场与态势微章</b>：重型飞行器（<b>武装炮艇 / 空天航母 / 基洛夫</b>）悬停或巡航时在地面卷起 <b>生态自适应 3D 旋翼下洗尘环</b>、掠过水面激起径向喷雾浪环；<b>战术核弹与离子炮</b> 落点留下防穿雾 <b>3D 放射性荧光绿余辉场 / 电青离子化残能场</b> 与升腾余烬电弧；己方处于 <b>静默停火 [Alt+H]</b> 或 <b>固守阵地 [G]</b> 的单位头顶呈现纯矢量 <b>3D 战术姿态微章</b>（琥珀禁射准星 / 天青固守盾，告别忘关停火）；按 <b>[Alt+L]</b>（<b>[Shift+Alt+L]</b> 仅看未占领）一键轮询全图可见 <b>战略地标</b>（油井、卫星站、野战医院、桥梁维修屋）！<b>V235–V238 桥梁态势、落基防坑与矿斗载兵</b>：战术小地图新增防穿雾 <b>跨河大桥实时状态</b>（完好通车、<b>&lt;55% 危桥闪橙</b> 伴随桥面 3D 滚烟火星、断桥 <b>红色 ✕ 路阻</b>）；建造落点进入可见敌方对地炮塔射程时，幽灵自动转 <b>警告橙</b> 并同步投射 <b>敌塔红色 3D 火力网与警戒红线</b>（顶栏提示 <b>⚠ 敌塔射程覆盖</b>）；采矿车 <b>3D 黄金矿斗按 0–100% 载矿比例平滑长高</b>（满载泛金光）；按 <b>[Alt+M]</b>（<b>[Shift+Alt+M]</b> 全选）一键框选 <b>满载气垫登陆艇或驻军战术堡垒</b>，无缝衔接 <b>[D]</b> 抢滩/撤离！<b>V239–V242 超武雷达信标、凝固汽油火海与精锐宏操</b>：战术小地图新增防穿雾 <b>超级武器充能/就绪设施脉冲信标</b>（<b>⚡ / ☢</b> 充能进度环与就绪双脉冲告警）；基洛夫温压航弹、巡航导弹与喷火兵命中陆地留存 <b>持续 3D 凝固汽油燃烧火区</b>；已占领 <b>油井与卫星站</b> 实时喷涌油气火炬与上行青光脉冲；按 <b>[Alt+K]</b> 一键框选全部 <b>T3 高科精锐与英雄打击群</b>（与廉价前排兵彻底分离，<b>[Shift+Alt+K]</b> 专选英雄与决战旗舰）！<b>V243–V246 防空紧急升空、3D 铁幕护罩与智能防空 AI</b>：按 <b>[Alt+N]</b> 一键紧急调遣全图可对空机动部队（<b>[Shift+Alt+N]</b> 连同在线 <b>SAM/激光塔</b> 一并选中，连按直接锁镜来袭敌机，且混选部队与防御塔右键敌军同步触发 <b>齐射+炮塔锁火</b>）；<b>铁幕与聚变冲锋</b> 实装经典 <b>3D 暗红黑耀能量罩、旋转晶格与底环</b>，架设火炮配备四角发光 <b>3D 锚定锁标</b>；普通/困难 AI 遭遇基洛夫/空天航母入侵将自动联动 SAM 与防空车紧急拦截，低电耗电大头诊断精准排除已手动断电建筑！<b>V247–V250 里程碑 · 潜行暴露告警、空投伞降与工兵宏操</b>：己方潜行中的 <b>幻影坦克与幽灵狙击手</b> 一旦被敌方近身反隐或卫星扫描识破，脚下隐形环立即转 <b>猩红急闪</b> 并在左上翼弹出纯矢量 <b>3D 猩红雷达侦测眼告警</b>；中场 <b>战术补给箱</b> 新增 <b>3D 降落伞风摆空投着陆演出</b>；按 <b>[Alt+V]</b>（<b>[Shift+Alt+V]</b> 仅选空闲工兵）一键专选 <b>工程兵军团</b>（与前排炮火彻底隔离，自动点亮 2.6 格翡翠排雷环以便抢占油井、修桥与劫车）！<b>V251–V254 废料锻金光环、矿车求救雷达与拾荒 AI</b>：完成战地吞噬改装的 <b>Scrap Lv1/Lv2 战车</b> 配备旋转八角 <b>3D 锻金改装光环</b>，受到英雄/教义高压超频的防御塔亮起双层逆旋 <b>3D 电青高压等离子环</b>；战术小地图新增防穿雾 <b>受袭/残血矿车求救菱标</b>、<b>战术烟幕虚线圈</b> 与实时视野 <b>可打捞残骸金菱标</b>（悬停直读回收金额）；按 <b>[Shift+Alt+I]</b> 秒选受袭、残血或空闲采矿车并自动锁镜急救经济，普通/困难 AI 战车战后也会顺路拾取残骸完成废料改装！<b>V255–V264 十轮战术全面精修</b>：左上角 <b>战术警报条</b> 新增 <b>矿车正遭袭击</b> 红警（内联一键 <b>🛡 护航</b>）与 <b>空投补给箱</b> 机会提示；受 <b>熔甲破防 ×1–3</b> 重甲呈现 <b>3D 熔裂碎弧</b>（满 3 层猩红爆闪提示可引爆破甲）及步兵压制弧，低电/破坏断电/EMP/待机建筑屋顶升起 <b>3D 菱形警示信标</b>；护航战车与 VIP 间亮起 <b>3D 天青护航联结光束</b>、焊修/医院喷涌急救星火；按 <b>[Alt+J]</b> 全局急救全图 &lt;55% HP 重伤作战单位（王牌优先锁镜，<b>[Shift+Alt+J]</b> 全军伤兵一键撤修）；小地图对已探索待占中立地标亮起 <b>抢占呼吸环</b> 并显示 <b>危桥耐久 %</b>；悬停卡片新增 <b>可引爆破甲/断履/抢修</b> 标签，底部指挥坞多选栏实时提示 <b>防空 / 无防空</b> 配置；普通/困难 AI 精准单位主动集火熔甲目标并提前保命 Lv2+ 老兵；新增 <b>破甲爆裂 &amp; 矿车遇袭双响</b> 拟音并锁定 100% 仿真事件音效闭环！<b>V265–V268 轨道倒计时激光、编队情报与避险采矿</b>：来袭 <b>天基离子炮（电青）</b> 与 <b>战术核导弹（猩红）</b> 在落点投射垂直 <b>3D 轨道锁定激光束</b> 与 <b>散兵 [X]</b> 世界空间读秒标牌；<b>1–9 编队栏</b> 为全员静默伏击编队亮起 <b>🔇</b> 徽章，悬停直读 <b>防空/无防空、静默停火与废料改装</b> 编制；<b>采矿车</b> 新增确定性威胁感知选矿与受袭矿厂分流（自动绕开敌军蹲守矿区与围攻分矿厂，且绝不穿雾透视隐身伏击）！<b>V269–V272 智能展开基地车、战机起火与战区 KPI</b>：按 <b>[D]</b> 展开 <b>机动基地车（MCV）</b> 时自动在 1–2 格内绕开边缘碎石/障碍贴合最近合法 3×3 地基，撤退至 <b>修理厂</b> 修满的 <b>采矿车</b> 自动恢复采矿作业；重伤 <b>战机/基洛夫</b>（&lt;50% / &lt;28% HP）在高空拖出双发黑烟、引擎火舌与坠落火星，危损 <b>建筑</b>（&lt;45% HP）楼顶喷涌浓烟烈焰；<b>战况</b> 面板新增友军矿车数与防穿雾 <b>战区掌控 KPI 汇总条</b>（矿车、已占地标、王牌数与实时战损比）！<b>V273–V276 工程作业光束、空炮精筛宏操与战后战略洞察</b>：执行 4.2 格内任务的 <b>工程兵</b> 实时投射防穿雾分色 <b>3D 工程作业光束与焊花</b>（翡翠 <b>战地抢修</b>、鎏金 <b>占领建筑</b>、绯橙 <b>劫持载具</b>）；按 <b>[Shift+Alt+E]</b> 专选 <b>空闲待命空军</b> 避免误撤在途机群，按 <b>[Shift+Alt+S]</b> 专选 <b>远程架设火炮（雷霆/长剑）</b> 配合 <b>[D]</b> 秒架阵地；战后结算新增 <b>战略复盘洞察与可执行热键教练卡</b>，量化复盘战损转化、经济领先、王牌留存与下局提速建议！<b>V277–V280 卸矿金晶光束、危楼自动撤离与一键复采</b>：向精炼厂卸矿的 <b>采矿车</b> 实时投射防穿雾 <b>3D 金晶输送光束与矿晶星火</b>；耐久跌至 <b>&le;16%</b> 的驻军 <b>城市战术堡垒</b> 将在坍塌前触发 <b>自动紧急撤离</b> 满血保住老兵步兵；<b>闲置矿车</b> 警报条新增内联 <b>⛏ 采矿</b> 钮不切视角一键复采，按 <b>[Shift+Alt+B]</b> 一键全选全部建造厂与基地车！<b>V281–V284 超武就绪警报、建筑自修全息扫描环与自主工程兵</b>：充能完毕的 <b>天基离子炮 / 战术核弹</b> 在顶栏弹出高优 <b>超武就绪警报</b> 与一键 <b>⚡ 瞄准 / ☢ 瞄准</b> 钮；开启自修的己方建筑亮起防穿雾 <b>3D 翡翠全息扫描光环与上升扫描带</b>；待命 <b>工程兵</b> 自动免费焊修 3.2 格内受损友军建筑与炮塔，并主动前往 5.5 格内已侦测敌方地雷完成安全排雷（+$50 拆弹回收，严守迷雾绝不作弊）！<b>V285–V288 超武来袭一键疏散、3D 狂热超频光环与狂热就绪条</b>：敌方 <b>离子炮 / 核弹</b> 倒计时触发最高优 <b>超武来袭红警</b>，内联 <b>💨 疏散</b> 钮一键将爆心内全部友军径向撤出杀伤圈；激活 <b>战术狂热</b> 或 <b>超频</b> 时全军亮起旋转 <b>3D 金焰 / 电青六角超频光环</b>，狂热满 100% 时顶栏同步弹出 <b>🔥 爆发</b> 一键激活条！<b>V289–V292 AI 经济避险、油罐 3D 伏击预警圈与赛事播报增强</b>：普通/困难 AI 遭遇超武与空袭时会同步疏散 <b>采矿车、基地车与工程兵</b>；可见 <b>易爆油罐</b> 在敌军步入 4.2 格爆心时亮起防穿雾 <b>3D 琥珀伏击引爆圈</b>，耐久跌破 55% 切换高频 <b>猩红危损引信圈</b>；观战/回放顶栏 <b>赛事播报条</b> 新增双队实时 <b>超武就绪/读秒</b>、<b>战略地标 (🚩)</b> 与 <b>Lv2+ 王牌数 (★)</b>！<b>V293–V296 王牌栏一键放大招、英雄大招 3D 皇家纹章与自主修桥</b>：大招充能就绪的英雄与旗舰在左侧 <b>王牌连队栏</b> 直接亮起一键 <b>⚡ 释放钮</b>，战场脚下同步旋转防泄密 <b>3D 皇家双菱大招纹章光环</b>；待命 <b>工程兵</b> 在 7.5 格内发现断桥或危桥维修屋且无敌军埋伏把守时自动前去抢修重建！<b>V297–V300 黄金里程碑 · 堡垒射界圈、协议警报与 100% 仿真 EN 零残留闭环</b>：驻军 <b>城市战术堡垒</b> 实时投射防穿雾 <b>3D 射界警戒圈</b>（友军电青 / 可见敌军猩红威胁圈，一眼绕开敌方火力点）；冷却完毕的 <b>子阵营王牌战术协议</b> 在顶栏弹出 <b>协议就绪</b> 警报与一键 <b>释放 [Alt+Q]</b> 钮，补齐超武/狂热/协议三联警报；永久锁定 <b>100% 仿真层 EN 零中文残留门禁</b>，且导出的 <b>1200×630 V300 黄金版战报海报</b> 附带实时 <b>战略洞察徽章条</b>！</div>`;
}
