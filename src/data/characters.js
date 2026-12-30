// L3 Canonical Character Registry & Combinatorial Soldier Identity Pool
// Single source of truth for all named campaign/Rift commanders, heroes, and 200+ unique soldier personas.
// Pure deterministic data module (zero DOM, zero Math.random, zero Date.now).

export const CANONICAL_CHARACTERS = {
  vanguard: {
    zh: '林澈上校 · 光棱统帅',
    en: 'Col. Lin · Prism Commander',
    callsignZh: '林澈上校「光棱统帅」',
    callsignEn: 'COL. LIN · PRISM COMMANDER',
    portrait: 'hero_ally',
    bioZh: '盟军最高光棱外骨骼原型机驾驶者，以身作盾引领突击连穿透火线。',
    bioEn: 'Pilot of the Allied prototype Prism Exosuit, leading every breakthrough from the front.',
  },
  volkov: {
    zh: '沃尔科夫元帅 · 磁暴先锋',
    en: 'Marshal Volkov · Tesla Vanguard',
    callsignZh: '沃尔科夫元帅',
    callsignEn: 'MARSHAL VOLKOV',
    portrait: 'hero_soviet',
    bioZh: '红军铁幕军团最高统帅兼重装磁暴改造突击者，亲赴前线踏雷而行。',
    bioEn: 'Supreme Soviet Iron Curtain Marshal and heavy Tesla shock commander who leads from the storm.',
  },
  falcon: {
    zh: '苏岚中校 · 白隼王牌',
    en: 'Lt.Col. Su Lan · Falcon Ace',
    callsignZh: '苏岚中校 · 白隼王牌',
    callsignEn: 'LT.COL. SU LAN · FALCON ACE',
    portrait: 'pilot',
    bioZh: '星核战区「白隼」原型指挥机王牌驾驶员，以相位折跃与回斩绝技闻名全军。',
    bioEn: 'Star Rift Falcon prototype ace pilot renowned across the fleet for Phase Blink & Echo Slash.',
  },
  ally_cmd: {
    zh: '陈凛上校',
    en: 'Col. Chen',
    portrait: 'ally_cmd',
  },
};

export const HERO_PERSONAS = {
  vanguard: CANONICAL_CHARACTERS.vanguard,
  volkov: CANONICAL_CHARACTERS.volkov,
  falcon: CANONICAL_CHARACTERS.falcon,
};

const ALLIED_CURATED = [
  { zh: '陆沉舟中尉', en: 'Lt. Lu', bioZh: '曾守卫河谷双桥三天三夜，从不抛弃侧翼战友。', bioEn: 'Held the valley twin bridges for 72 hours; never leaves a flank behind.' },
  { zh: '苏明月技师', en: 'Tech. Su', bioZh: '前天体光学研究员，相信聚焦之光能穿透最厚铁幕。', bioEn: 'Former astrophysicist who trusts focused light over heavy steel.' },
  { zh: '林致远班长', en: 'Sgt. Lin', bioZh: '老牌装甲连排头兵，总把最硬的正面迎向敌炮。', bioEn: 'Veteran armor lead who always keeps his glacis pointed at the storm.' },
  { zh: '顾清寒上士', en: 'SSgt. Gu', bioZh: '沉默寡言的狙击老手，风声里能听出履带的节奏。', bioEn: 'Quiet marksman who reads distant engine cadence on the wind.' },
  { zh: '周铁山军士', en: 'Sgt. Zhou', bioZh: '从黑曜石峡谷杀出的突击手，火光就是他的路标。', bioEn: 'Obsidian Canyon breacher who navigates battle by firelight.' },
  { zh: '夏晚晴中士', en: 'Cpl. Xia', bioZh: '自愿请缨两栖突击连，坚信奇袭能少流一半血。', bioEn: 'Volunteered for amphibious raids to end wars faster and save lives.' },
  { zh: '韩烈风少尉', en: 'Ens. Han', bioZh: '修理厂老焊工的儿子，比谁都懂装甲的呼吸。', bioEn: 'Repair-bay welder\'s son who knows every bolt and heartbeat of his hull.' },
  { zh: '程望舒上尉', en: 'Capt. Cheng', bioZh: '口袋里装着一张褪色星图，发誓打完这仗就回故乡。', bioEn: 'Carries a faded star chart, promising to return home once peace holds.' },
];

const SOVIET_CURATED = [
  { zh: '阿列克谢大尉', en: 'Capt. Alexei', bioZh: '北境雪原铁甲教官，认为唯有钢铁与炮火不会背叛。', bioEn: 'Northern tundra armor instructor who trusts steel above all.' },
  { zh: '伊琳娜中尉', en: 'Lt. Irina', bioZh: '高压磁暴实验室尖兵，雷雨天是她最爱的主场。', bioEn: 'High-voltage Tesla vanguard who fights sharpest under thunderclouds.' },
  { zh: '德米特里军士', en: 'Sgt. Dmitri', bioZh: '经历过三次桥头强渡，履带上的每道划痕都有名字。', bioEn: 'Three-time bridgehead survivor; every scar on his hull has a name.' },
  { zh: '奥尔洛夫少校', en: 'Maj. Orlov', bioZh: '赤熊重装旅先锋，座右铭是“碾过去，别回头”。', bioEn: 'Red Bear heavy spearhead whose creed is simple: push forward, never yield.' },
  { zh: '娜塔莎上士', en: 'SSgt. Natasha', bioZh: '以精准火箭齐射闻名，总能为队友撕开最后一道缺口。', bioEn: 'Renowned rocket salvo ace who cracks the final breach for her squad.' },
  { zh: '维克托中士', en: 'Cpl. Viktor', bioZh: '曾在废墟堡垒独守六小时，拒绝在弹尽前撤离半步。', bioEn: 'Held a ruined urban bunker alone for six hours without flinching.' },
];

// 16 x 16 = 256 combinatorial Allied personas (distinct from curated 8)
const ALLIED_SURNAMES = [
  ['沈', 'Shen'], ['秦', 'Qin'], ['宋', 'Song'], ['许', 'Xu'],
  ['何', 'He'], ['吕', 'Lu'], ['高', 'Gao'], ['梁', 'Liang'],
  ['谢', 'Xie'], ['唐', 'Tang'], ['冯', 'Feng'], ['于', 'Yu'],
  ['董', 'Dong'], ['萧', 'Xiao'], ['曹', 'Cao'], ['袁', 'Yuan'],
];
const ALLIED_GIVENS = [
  ['惊蛰', 'Jingzhe'], ['长风', 'Changfeng'], ['明远', 'Mingyuan'], ['青岚', 'Qinglan'],
  ['星河', 'Xinghe'], ['云川', 'Yunchuan'], ['景行', 'Jingxing'], ['安澜', 'Anlan'],
  ['凌云', 'Lingyun'], ['照野', 'Zhaoye'], ['砺锋', 'Lifeng'], ['怀瑾', 'Huaijin'],
  ['北辰', 'Beichen'], ['逐浪', 'Zhulang'], ['霁月', 'Jiyue'], ['擎苍', 'Qingcang'],
];
const ALLIED_RANKS = [
  ['下士', 'Cpl.'], ['中士', 'Sgt.'], ['上士', 'SSgt.'],
  ['少尉', 'Ens.'], ['中尉', 'Lt.'], ['上尉', 'Capt.'],
];
const ALLIED_BIOS = [
  ['曾在黎明掩护战中拖回两台瘫痪猎豹，车组全员零阵亡。', 'Towed two disabled Cheetahs out of dawn crossfire with zero crew losses.'],
  ['随身带着一枚旧怀表，坚持每次炮击齐射前默数三拍。', 'Carries an heirloom pocket watch, counting three steady beats before every salvo.'],
  ['从港口护航舰队调入陆战旅，擅长在浓雾里捕捉敌方雷达回波。', 'Transferred from coastal escort duty; reads radar echoes cleanly through thick mist.'],
  ['出身高原气象站，总能比参谋部提前五分钟预判雷暴风向。', 'Raised at a highland weather post; predicts storm shifts minutes ahead of HQ.'],
  ['机械工程系退学参军，半分钟内就能靠听音辨别履带张力异常。', 'Left mechanical school to enlist; diagnoses track tension faults by ear alone.'],
  ['坚信真正的胜利不是摧毁多少钢铁，而是把身旁的战友带回家。', 'Believes true victory is measured not in wrecked steel, but in comrades brought home.'],
  ['在玄武峡谷演习中创下连射十二发全中移动靶的团级纪录。', 'Set the regiment record in Basalt Canyon with twelve consecutive moving-target hits.'],
  ['电台呼号永远低沉冷静，哪怕警报红灯闪烁也从不抬高半个音调。', 'Keeps a calm, level radio cadence even when cockpit sirens flash crimson.'],
];

// 15 x 14 = 210 combinatorial Soviet personas
const SOVIET_FIRST = [
  ['谢尔盖', 'Sergei'], ['安东', 'Anton'], ['鲍里斯', 'Boris'], ['尼古拉', 'Nikolai'],
  ['帕维尔', 'Pavel'], ['伊戈尔', 'Igor'], ['马克西姆', 'Maxim'], ['尤里', 'Yuri'],
  ['米哈伊尔', 'Mikhail'], ['罗曼', 'Roman'], ['叶莲娜', 'Elena'], ['塔季扬娜', 'Tatiana'],
  ['奥尔加', 'Olga'], ['斯维特拉娜', 'Svetlana'], ['安娜', 'Anna'],
];
const SOVIET_LAST = [
  ['沃尔科夫斯基', 'Volkovsky'], ['索科洛夫', 'Sokolov'], ['莫罗佐夫', 'Morozov'], ['彼得罗夫', 'Petrov'],
  ['科兹洛夫', 'Kozlov'], ['诺维科夫', 'Novikov'], ['费奥多罗夫', 'Fedorov'], ['库兹涅佐夫', 'Kuznetsov'],
  ['斯米尔诺夫', 'Smirnov'], ['波波夫', 'Popov'], ['列别杰夫', 'Lebedev'], ['瓦西里耶夫', 'Vasiliev'],
  ['米哈伊洛夫', 'Mikhailov'], ['格里戈里耶夫', 'Grigoriev'],
];
const SOVIET_RANKS = [
  ['下士', 'Cpl.'], ['军士', 'Sgt.'], ['上士', 'SSgt.'],
  ['中尉', 'Lt.'], ['大尉', 'Capt.'], ['少校', 'Maj.'],
];
const SOVIET_BIOS = [
  ['在西伯利亚兵工厂试车场磨炼十年，能把重坦开出轻骑的机动。', 'Spent ten winters on Siberian proving grounds; drives heavy armor like light cavalry.'],
  ['习惯把战术地图折成方块塞进胸袋，只凭直觉与指南针穿插敌后。', 'Folds tactical maps into a breast pocket and flanks by compass and instinct.'],
  ['高压电容维修出身，听到磁暴线圈蓄能蜂鸣反而最感安心。', 'Trained on high-voltage capacitors; finds the hum of charging Tesla coils calming.'],
  ['曾在极地寒流里坚守前哨七昼夜，机枪冻僵就拿扳手砸开继续打。', 'Held an arctic outpost for seven sub-zero days without yielding a single trench.'],
  ['相信压倒性火力才是最仁慈的仁慈——速战速决能少死更多人。', 'Believes overwhelming firepower is the truest mercy — ending battles fast saves lives.'],
  ['履带板内侧刻着家乡铁轨的编号，发誓胜利后坐头班列车返乡。', 'Etched his hometown rail number inside the hull, vowing to take the first train home.'],
];

function hashU32(a, b) {
  let x = ((a | 0) ^ Math.imul((b | 0) + 0x9e3779b9, 0x85ebca6b)) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35) >>> 0;
  x ^= x >>> 16;
  return x >>> 0;
}

function makeComboPersona(isSoviet, idx) {
  if (!isSoviet) {
    if (idx < ALLIED_CURATED.length) return ALLIED_CURATED[idx];
    const k = idx - ALLIED_CURATED.length;
    const sn = ALLIED_SURNAMES[k % ALLIED_SURNAMES.length];
    const gn = ALLIED_GIVENS[Math.floor(k / ALLIED_SURNAMES.length) % ALLIED_GIVENS.length];
    const rk = ALLIED_RANKS[Math.floor(k / 3) % ALLIED_RANKS.length];
    const bio = ALLIED_BIOS[k % ALLIED_BIOS.length];
    return {
      zh: `${sn[0]}${gn[0]}${rk[0]}`,
      en: `${rk[1]} ${sn[1]} ${gn[1]}`,
      bioZh: bio[0],
      bioEn: bio[1],
    };
  }
  if (idx < SOVIET_CURATED.length) return SOVIET_CURATED[idx];
  const k = idx - SOVIET_CURATED.length;
  const fn = SOVIET_FIRST[k % SOVIET_FIRST.length];
  const ln = SOVIET_LAST[Math.floor(k / SOVIET_FIRST.length) % SOVIET_LAST.length];
  const rk = SOVIET_RANKS[Math.floor(k / 3) % SOVIET_RANKS.length];
  const bio = SOVIET_BIOS[k % SOVIET_BIOS.length];
  return {
    zh: `${fn[0]}·${ln[0]}${rk[0]}`,
    en: `${rk[1]} ${fn[1]} ${ln[1]}`,
    bioZh: bio[0],
    bioEn: bio[1],
  };
}

export const ALLIED_POOL_SIZE = ALLIED_CURATED.length + ALLIED_SURNAMES.length * ALLIED_GIVENS.length;
export const SOVIET_POOL_SIZE = SOVIET_CURATED.length + SOVIET_FIRST.length * SOVIET_LAST.length;

export function buildUniqueSoldierPersona(faction, entityId, world = null) {
  const isSoviet = faction === 'enemy';
  const total = isSoviet ? SOVIET_POOL_SIZE : ALLIED_POOL_SIZE;
  const curatedLen = isSoviet ? SOVIET_CURATED.length : ALLIED_CURATED.length;
  const seed = Number.isFinite(world?.seed) ? world.seed : 1337;
  const used = world ? (world._usedPersonaNames ??= new Set()) : null;

  // Deterministic starting index: first few units get iconic curated names, then spread across 200+ pool
  let startIdx;
  if (used && used.size < curatedLen) {
    startIdx = hashU32(seed, entityId) % curatedLen;
  } else {
    startIdx = hashU32(seed ^ 0x51a7, entityId) % total;
  }

  for (let step = 0; step < total; step++) {
    const idx = (startIdx + step) % total;
    const cand = makeComboPersona(isSoviet, idx);
    if (!used || !used.has(cand.zh)) {
      used?.add(cand.zh);
      return cand;
    }
  }
  const fallback = makeComboPersona(isSoviet, startIdx);
  return {
    ...fallback,
    zh: `${fallback.zh}#${entityId}`,
    en: `${fallback.en} #${entityId}`,
  };
}
