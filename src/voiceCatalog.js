// 商业级离线军事语音清单与兵种语音映射（纯数据模块，无 DOM 依赖）
// 语音由 scripts/gen-vo.mjs 经军用无线电 / EVA 全息 / 重甲座舱三套 DSP 母带链离线压制为紧凑单声道 MP3。

export const VOICE_LANGS = ['zh', 'en'];

export const VOICE_CLIPS = {
  // ---------- EVA 全息战术中枢播报 ----------
  building_ready: {
    profile: 'eva', radio: false, category: 'eva', priority: 2, cooldown: 1600,
    zh: '建筑建造完毕', en: 'Construction complete.',
  },
  unit_ready: {
    profile: 'eva', radio: false, category: 'eva', priority: 1, cooldown: 2000,
    zh: '步兵小队就绪', en: 'Unit ready.',
  },
  veh_ready: {
    profile: 'eva', radio: false, category: 'eva', priority: 1, cooldown: 2000,
    zh: '装甲单位就绪', en: 'Armored unit ready.',
  },
  tech_done: {
    profile: 'eva', radio: false, category: 'eva', priority: 3, cooldown: 1500,
    zh: '科技研发完成', en: 'Technology upgraded.',
  },
  under_attack: {
    profile: 'eva', radio: false, category: 'alert', priority: 4, cooldown: 5200,
    zh: '警告，基地遭到攻击', en: 'Warning. Base under attack.',
  },
  low_power: {
    profile: 'eva', radio: false, category: 'alert', priority: 3, cooldown: 6500,
    zh: '电力不足', en: 'Low power.',
  },
  super_launch: {
    profile: 'eva', radio: false, category: 'urgent', priority: 5, cooldown: 2200,
    zh: '警告，超级武器已发射', en: 'Warning. Superweapon launched.',
  },
  boss_kirov: {
    profile: 'heavy', radio: true, category: 'urgent', priority: 5, cooldown: 3200,
    zh: '基洛夫重型飞艇，已抵达战区', en: 'Kirov airship reporting.',
  },
  boss_alert: {
    profile: 'eva', radio: false, category: 'urgent', priority: 5, cooldown: 2800,
    zh: '警告，侦测到敌方终极武装', en: 'Warning. Enemy dreadnought detected.',
  },
  ace_promoted: {
    profile: 'eva', radio: false, category: 'eva', priority: 3, cooldown: 2600,
    zh: '单位晋升精英王牌', en: 'Unit promoted to Ace.',
  },
  surge_ready: {
    profile: 'eva', radio: false, category: 'eva', priority: 3, cooldown: 2600,
    zh: '战术狂热充能就绪', en: 'Tactical surge ready.',
  },
  surge_active: {
    profile: 'eva', radio: false, category: 'urgent', priority: 4, cooldown: 2200,
    zh: '战术狂热激活，全军超频', en: 'Tactical surge activated.',
  },
  reinf_arrived: {
    profile: 'eva', radio: false, category: 'eva', priority: 3, cooldown: 2400,
    zh: '增援部队已抵达战场', en: 'Reinforcements have arrived.',
  },
  choice_ready: {
    profile: 'eva', radio: false, category: 'eva', priority: 3, cooldown: 2400,
    zh: '战术增援决策已就绪', en: 'Tactical command choice ready.',
  },
  victory: {
    profile: 'eva', radio: false, category: 'urgent', priority: 6, cooldown: 1000,
    zh: '作战胜利，指挥官', en: 'Mission accomplished, Commander.',
  },
  defeat: {
    profile: 'eva', radio: false, category: 'urgent', priority: 6, cooldown: 1000,
    zh: '防线失守，作战失败', en: 'Mission failed.',
  },

  // ---------- 战地兵种无线电应答（按兵种分层声线 + 无线电静噪框） ----------
  inf_sel: {
    profile: 'radio_a', radio: true, category: 'unit', priority: 1, cooldown: 1700,
    zh: '突击小队待命', en: 'Squad ready, Commander.',
  },
  inf_move: {
    profile: 'radio_a', radio: true, category: 'unit', priority: 1, cooldown: 1700,
    zh: '收到，全速推进', en: 'Copy that, moving out!',
  },
  tank_sel: {
    profile: 'radio_b', radio: true, category: 'unit', priority: 1, cooldown: 1700,
    zh: '装甲部队就位', en: 'Armor reporting.',
  },
  tank_move: {
    profile: 'radio_b', radio: true, category: 'unit', priority: 1, cooldown: 1700,
    zh: '明白，引擎全开', en: 'Affirmative, rolling out.',
  },
  prism_sel: {
    profile: 'radio_b', radio: true, category: 'unit', priority: 1, cooldown: 1700,
    zh: '光棱矩阵校准完毕', en: 'Prism array calibrated.',
  },
  prism_move: {
    profile: 'radio_b', radio: true, category: 'unit', priority: 1, cooldown: 1700,
    zh: '调整聚焦坐标', en: 'Adjusting lens vectors.',
  },
  air_sel: {
    profile: 'radio_a', radio: true, category: 'unit', priority: 1, cooldown: 1700,
    zh: '空中编队巡航中', en: 'Air wing standing by.',
  },
  air_move: {
    profile: 'radio_a', radio: true, category: 'unit', priority: 1, cooldown: 1700,
    zh: '航线锁定，全速突击', en: 'Vector locked, engaging!',
  },
  eng_sel: {
    profile: 'radio_b', radio: true, category: 'unit', priority: 1, cooldown: 1700,
    zh: '工程兵准备就绪', en: 'Engineer ready.',
  },
  eng_move: {
    profile: 'radio_b', radio: true, category: 'unit', priority: 1, cooldown: 1700,
    zh: '马上接管目标', en: 'Moving to capture.',
  },
  heavy_sel: {
    profile: 'heavy', radio: true, category: 'unit', priority: 1, cooldown: 1700,
    zh: '重装装甲，听候指令', en: 'Heavy armor online.',
  },
  heavy_move: {
    profile: 'heavy', radio: true, category: 'unit', priority: 1, cooldown: 1700,
    zh: '碾碎前方防线', en: 'Crushing all resistance.',
  },
  titan_sel: {
    profile: 'heavy', radio: true, category: 'unit', priority: 1, cooldown: 1700,
    zh: '泰坦机甲，核心满载', en: 'Titan online. Reactor nominal.',
  },
  titan_move: {
    profile: 'heavy', radio: true, category: 'unit', priority: 1, cooldown: 1700,
    zh: '重型迈进，目标清除', en: 'Advancing. Target locked.',
  },

  // ---------- V51 高燃战斗 / 剧情抉择 / 战术操作新增 10 条中英双语无线电语音 ----------
  boss_phase2: {
    profile: 'eva', radio: false, category: 'urgent', priority: 5, cooldown: 3200,
    zh: '警报，敌方旗舰进入二阶段过载', en: 'Warning. Dreadnought entering phase two overdrive.',
  },
  boss_interrupt: {
    profile: 'eva', radio: false, category: 'urgent', priority: 4, cooldown: 2600,
    zh: '敌方蓄力已打断，全军集火', en: 'Boss charge interrupted. Focus fire!',
  },
  shatter_crit: {
    profile: 'radio_b', radio: true, category: 'unit', priority: 2, cooldown: 3600,
    zh: '装甲击穿，脆弱点暴露', en: 'Armor shattered. Target exposed!',
  },
  veteran_carry: {
    profile: 'heavy', radio: true, category: 'eva', priority: 4, cooldown: 2400,
    zh: '老兵连队归位，随时听令', en: 'Veteran spearhead deployed. Ready for action.',
  },
  doctrine_guardian: {
    profile: 'eva', radio: false, category: 'eva', priority: 4, cooldown: 2400,
    zh: '仁帅路线确立，民心士气高涨', en: 'Guardian doctrine confirmed. Morale rising.',
  },
  doctrine_iron: {
    profile: 'heavy', radio: true, category: 'eva', priority: 4, cooldown: 2400,
    zh: '铁腕路线确立，钢铁碾压一切', en: 'Iron fist doctrine confirmed. Crush all resistance.',
  },
  retreat_repair: {
    profile: 'radio_a', radio: true, category: 'unit', priority: 2, cooldown: 2800,
    zh: '收到，伤员后撤维修', en: 'Copy, pulling back for repairs.',
  },
  slowmo_on: {
    profile: 'eva', radio: false, category: 'eva', priority: 2, cooldown: 3600,
    zh: '战术慢动作已启动', en: 'Tactical slow motion engaged.',
  },
  auto_macro: {
    profile: 'eva', radio: false, category: 'eva', priority: 2, cooldown: 3000,
    zh: '智能副官已接管基础后勤', en: 'Logistics adjutant online.',
  },
  sudden_death: {
    profile: 'eva', radio: false, category: 'urgent', priority: 5, cooldown: 4000,
    zh: '警报，决战超频阶段启动', en: 'Alert. Sudden death overdrive active.',
  },

  // ---------- V54 活体世界地勤呼喊与单位连点彩蛋真人级神经配音（彻底告别蜂鸣器模拟！） ----------
  crew_alert: {
    profile: 'radio_a', radio: true, category: 'unit', priority: 2, cooldown: 3200,
    zh: '敌袭！快卧倒隐蔽！', en: 'Incoming! Take cover!',
  },
  crew_salute: {
    profile: 'radio_a', radio: true, category: 'unit', priority: 2, cooldown: 2200,
    zh: '地勤就位，跑道一切正常！', en: 'Ground crew ready. Tarmac clear, sir!',
  },
  crew_cheer: {
    profile: 'radio_a', radio: true, category: 'unit', priority: 2, cooldown: 2800,
    zh: '干得漂亮，直接命中！', en: 'Outstanding! Direct hit, Commander!',
  },
  titan_poke: {
    profile: 'heavy', radio: true, category: 'unit', priority: 3, cooldown: 1200,
    zh: '装甲板敲得咚咚响，长官有急事？', en: 'Quit tapping the armor plating, Commander!',
  },
  apoc_poke: {
    profile: 'heavy', radio: true, category: 'unit', priority: 3, cooldown: 1200,
    zh: '天启很重，戳不动，不如派我去碾平他们！', en: 'Too heavy to tickle. Send me to crush them!',
  },
  kirov_poke: {
    profile: 'heavy', radio: true, category: 'unit', priority: 3, cooldown: 1200,
    zh: '基洛夫报道，别戳气囊，会漏气的！', en: 'Kirov reporting. Careful poking the hull!',
  },
  prism_poke: {
    profile: 'radio_b', radio: true, category: 'unit', priority: 3, cooldown: 1200,
    zh: '别对着棱镜呵气，刚擦亮的光学镜片！', en: 'Hey! I just polished those crystal lenses!',
  },
  eng_poke: {
    profile: 'radio_b', radio: true, category: 'unit', priority: 3, cooldown: 1200,
    zh: '扳手在手，天下我有，指哪修哪！', en: 'Wrench in hand, Commander. Point the way!',
  },
  inf_poke: {
    profile: 'radio_a', radio: true, category: 'unit', priority: 3, cooldown: 1200,
    zh: '长官，别老戳头盔，容易晕！', en: 'Quit tapping my helmet, sir!',
  },
  tank_poke: {
    profile: 'radio_b', radio: true, category: 'unit', priority: 3, cooldown: 1200,
    zh: '引擎怠速嗡嗡响，随时听候调遣！', en: 'Engine idling hot. Awaiting your mark!',
  },
};

export const VOICE_CLIP_IDS = Object.keys(VOICE_CLIPS);

// 将游戏内单位映射到 7 类辨识度极高的无线电声线组（优先级：泰坦 > 重装天启/基洛夫 > 空中/白隼 > 光棱/幻影 > 工程兵 > 步兵 > 常规装甲）
const CLASS_RANK = { titan: 7, heavy: 6, air: 5, prism: 4, tank: 3, eng: 2, inf: 1 };

export function classifyUnitVoice(unitType, unitDef = null) {
  if (!unitType) return 'tank';
  if (unitType === 'titan') return 'titan';
  if (unitType === 'apoc' || unitType === 'kirov' || unitType === 'tyrant' || unitType === 'mcv' || unitType === 'volkov' || unitType === 'hovercraft') return 'heavy';
  if (unitType === 'falcon' || unitType === 'gunship' || unitType === 'reaper' || unitType === 'carrier' || unitDef?.fly) return 'air';
  if (unitType === 'prism' || unitType === 'mirage' || unitType === 'tesla' || unitType === 'vanguard' || unitType === 'aurora' || unitType === 'tesla_trooper' || unitType === 'terror_drone') return 'prism';
  if (unitType === 'engineer' || unitDef?.capture) return 'eng';
  if (unitDef?.inf || unitType === 'rifle' || unitType === 'rocket' || unitType === 'aa' || unitType === 'sniper' || unitType === 'flamer') return 'inf';
  return 'tank';
}

// 混合编队选主声线：优先由编队里的王牌/旗舰（泰坦/天启/空中/光棱）领衔应答
export function pickGroupVoiceClass(units, getDef = null) {
  if (!units?.length) return null;
  let best = null;
  let bestScore = -1;
  for (const u of units) {
    if (!u || u.kind === 'building') continue;
    const cls = classifyUnitVoice(u.type, getDef ? getDef(u) : null);
    const score = (CLASS_RANK[cls] || 0) + (u.level || 0) * 0.25;
    if (score > bestScore) {
      bestScore = score;
      best = cls;
    }
  }
  return best;
}
