// V47 故事核：跨幕持久化王牌老兵连队 + 指挥官路线（仁帅 vs 铁腕）+ 反派沃尔科夫记忆反制
// 纯模拟与数据层：零 DOM 依赖、零 localStorage、零 Math.random、零 Date.now（100% 确定性）

import { UNITS } from '../config.js';
import { unitPersona, recordUnitMemory, recordChronicle } from './chronicle.js';

export const CAMPAIGN_PROFILE_KEY = 'future-war-campaign-story-v1';

const CARRY_ELIGIBLE = new Set([
  'vanguard', 'titan', 'prism', 'cheetah', 'mirage', 'hunter',
  'longsword', 'gunship', 'carrier', 'apoc', 'tyrant', 'volkov', 'flamer', 'sniper',
]);

export function createEmptyCampaignProfile() {
  return {
    version: 1,
    doctrine: 'balanced', // 'guardian' | 'iron' | 'balanced'
    guardianPts: 0,
    ironPts: 0,
    lastWinStyle: null,   // 'prism' | 'air' | 'superweapon' | 'armor'
    completedMissions: [],
    choices: {},          // { [missionId]: { choiceId, doctrine, labelZh, labelEn } }
    veterans: [],         // 跨幕存活王牌连队（最多 4 人）
    memorial: [],         // 跨幕永久阵亡王牌名录
  };
}

export function resolveDoctrine(guardianPts = 0, ironPts = 0) {
  if (guardianPts > ironPts) return 'guardian';
  if (ironPts > guardianPts) return 'iron';
  return 'balanced';
}

// 登记一次带有战略/道德路线的战术抉择（跨幕生效并改变沃尔科夫针对台词与结局分支）
export function recordDoctrineChoice(profile, missionId, choice) {
  if (!profile || !choice) return profile;
  const doc = choice.doctrine === 'guardian' ? 'guardian' : choice.doctrine === 'iron' ? 'iron' : null;
  if (doc === 'guardian') profile.guardianPts = (profile.guardianPts || 0) + 1;
  else if (doc === 'iron') profile.ironPts = (profile.ironPts || 0) + 1;
  profile.doctrine = resolveDoctrine(profile.guardianPts, profile.ironPts);
  profile.choices ??= {};
  if (missionId) {
    profile.choices[missionId] = {
      choiceId: choice.id,
      doctrine: doc || 'balanced',
      labelZh: choice.name || choice.id,
      labelEn: choice.nameEn || choice.id,
    };
  }
  return profile;
}

// 归纳玩家本幕胜出主导打法（供下一幕沃尔科夫针对性呛声与调兵反制）
export function inferPlayerWinStyle(world, side = 'player') {
  if (!world) return 'armor';
  const stats = world.stats?.[side];
  if ((stats?.superFired || stats?.superUsed || 0) >= 1) return 'superweapon';
  const units = world.unitsOf(side).filter(u => !u.dead);
  const airN = units.filter(u => UNITS[u.type]?.fly).length;
  const prismN = units.filter(u => u.type === 'prism' || u.type === 'mirage' || u.type === 'vanguard').length;
  if (airN >= 3) return 'air';
  if (prismN >= 2) return 'prism';
  return 'armor';
}

// 战役胜利结算：提取存活的 Lv2/Lv3 老兵与英雄写入跨幕王牌连队，并永久归档阵亡跨幕老兵
export function archiveMissionOutcome(profile, world, missionId, won = true) {
  const next = profile ? { ...createEmptyCampaignProfile(), ...profile } : createEmptyCampaignProfile();
  if (!world) return next;

  // 永久铭刻本幕阵亡的跨幕老兵
  const fallenCarried = (world.fallenHeroes || []).filter(h => h.carriedVeteran);
  next.memorial = [...(next.memorial || [])];
  for (const f of fallenCarried) {
    if (!next.memorial.some(m => m.callsignZh === f.nameZh && m.missionId === missionId)) {
      next.memorial.push({
        callsignZh: f.nameZh,
        callsignEn: f.nameEn,
        unitType: f.type,
        kills: f.kills || 0,
        missionId,
      });
    }
  }
  const fallenNames = new Set(fallenCarried.map(f => f.nameZh));

  if (won) {
    // Commit pending moral/doctrine choices strictly on victory so defeats cannot farm doctrine points
    const pendingChoices = Array.isArray(world._pendingDoctrineChoices) ? world._pendingDoctrineChoices : [];
    for (const entry of pendingChoices) {
      recordDoctrineChoice(next, entry.missionId || missionId, entry.choice);
    }
    if (missionId && !next.completedMissions.includes(missionId)) {
      next.completedMissions = [...next.completedMissions, missionId];
    }
    next.lastWinStyle = inferPlayerWinStyle(world, 'player');

    // V196: 从存活的己方高价值老兵/英雄（含驻守堡垒与气垫艇内未卸载老兵）中按战绩选出最多 4 名跨幕老兵
    const allPlayerUnits = [...world.unitsOf('player')];
    for (const e of world.entities.values()) {
      if (e.dead) continue;
      if (e.kind === 'building' && e.garrison?.length) {
        for (const g of e.garrison) if ((g.side || e.side) === 'player') allPlayerUnits.push(g);
      } else if (e.kind === 'unit' && e.cargo?.length) {
        for (const c of e.cargo) if ((c.side || e.side) === 'player') allPlayerUnits.push(c);
      }
    }
    const candidates = allPlayerUnits
      .filter(u => !u.dead && CARRY_ELIGIBLE.has(u.type) && ((u.level || 0) >= 1 || u.carriedVeteran || UNITS[u.type]?.uniqueHero))
      .sort((a, b) => ((b.level || 0) * 1000 + (b.kills || 0) * 120 + (b.xp || 0))
        - ((a.level || 0) * 1000 + (a.kills || 0) * 120 + (a.xp || 0)));

    const kept = [];
    const seen = new Set();
    for (const u of candidates) {
      if (kept.length >= 4) break;
      const p = u.customPersona || unitPersona(u, world);
      if (!p || seen.has(p.zh) || fallenNames.has(p.zh)) continue;
      seen.add(p.zh);
      kept.push({
        callsignZh: p.zh,
        callsignEn: p.en,
        bioZh: p.bioZh,
        bioEn: p.bioEn,
        portrait: p.portrait,
        type: u.type,
        level: u.level || 0,
        xp: Math.max(u.xp || 0, (u.level || 0) >= 2 ? 680 : (u.level || 0) === 1 ? 260 : 120),
        kills: u.kills || 0,
        missionsServed: (u.missionsServed || 1) + 1,
        bondNameZh: u.bondPartner?.kia ? null : (u.bondPartner?.nameZh || null),
        bondNameEn: u.bondPartner?.kia ? null : (u.bondPartner?.nameEn || null),
        memories: (u.memories || []).slice(-3),
      });
    }
    // 保留未出战但仍健在的旧连队老兵（不覆盖为空）
    for (const old of (next.veterans || [])) {
      if (kept.length >= 4) break;
      if (fallenNames.has(old.callsignZh) || seen.has(old.callsignZh)) continue;
      seen.add(old.callsignZh);
      kept.push(old);
    }
    next.veterans = kept;
  } else {
    // 战败时只剔除本幕确认阵亡的跨幕老兵
    next.veterans = (next.veterans || []).filter(v => !fallenNames.has(v.callsignZh));
  }
  return next;
}

// 在新一幕开局将跨幕王牌老兵连队空投进战场（恢复姓名、履历、老兵等级、击杀数与路线增益）
export function deployCarriedVeterans(world, profile, spawnFn, anchorX, anchorY, missionName = '', missionNameEn = '') {
  if (!world || !profile) return [];
  // 1) 应用跨幕指挥官路线被动收益
  if (profile.doctrine === 'guardian' && (profile.guardianPts || 0) > 0) {
    world.credits.player = (world.credits.player || 0) + 800;
    world.xpBonusMul = { ...(world.xpBonusMul || {}), player: 1.15 };
  } else if (profile.doctrine === 'iron' && (profile.ironPts || 0) > 0) {
    if (world.upgrades?.player) world.upgrades.player.fire = +((world.upgrades.player.fire || 1) * 1.08).toFixed(3);
    world.flankBonus = { ...(world.flankBonus || {}), player: (world.flankBonus?.player || 0) + 0.15 };
  }

  const usedNames = (world._usedPersonaNames ??= new Set());
  for (const fallen of (profile.memorial || [])) {
    if (fallen?.callsignZh) usedNames.add(fallen.callsignZh);
  }
  // 2) 空投全部跨幕老兵连队（最多 4 人，与归档席位严格一致）
  const roster = (profile.veterans || []).slice(0, 4);
  const deployed = [];
  const offsets = [[-2.4, -1.6], [2.4, -1.6], [0, -3.0], [0, -1.0]];
  roster.forEach((vet, idx) => {
    const [ox, oy] = offsets[idx] || [0, -2.5];
    const u = spawnFn(world, 'player', vet.type, anchorX + ox, anchorY + oy, true);
    if (!u) return;
    u.customPersona = {
      zh: vet.callsignZh,
      en: vet.callsignEn,
      bioZh: vet.bioZh,
      bioEn: vet.bioEn,
      portrait: vet.portrait || 'armor',
    };
    world._usedPersonaNames?.add?.(vet.callsignZh);
    u.carriedVeteran = true;
    u.missionsServed = vet.missionsServed || 2;
    u.kills = vet.kills || 0;
    u.memories = Array.isArray(vet.memories) ? vet.memories.map(m => ({ ...m })) : [];
    u._savedBondNameZh = vet.bondNameZh || null;
    u._savedBondNameEn = vet.bondNameEn || null;
    if (vet.xp > 0) world.addXp(u, vet.xp, { silent: true });
    recordUnitMemory(
      world, u,
      `第 ${u.missionsServed} 次随队跨幕空降《${missionName || '新战区'}》`,
      `Tour #${u.missionsServed} orbital drop into ${missionNameEn || 'active theater'}`,
    );
    deployed.push(u);
  });

  // 恢复老兵之间保存的跨幕战友羁绊，未匹配者再编组配对
  if (deployed.length >= 2) {
    for (const a of deployed) {
      if (a.bondPartner || !a._savedBondNameZh) continue;
      const savedMate = deployed.find(b => b !== a && b.customPersona?.zh === a._savedBondNameZh);
      if (savedMate) {
        a.bondPartner = { id: savedMate.id, nameZh: savedMate.customPersona.zh, nameEn: savedMate.customPersona.en, kia: false };
        if (!savedMate.bondPartner) {
          savedMate.bondPartner = { id: a.id, nameZh: a.customPersona.zh, nameEn: a.customPersona.en, kia: false };
        }
      }
    }
    for (let i = 0; i < deployed.length; i++) {
      const a = deployed[i], b = deployed[(i + 1) % deployed.length];
      if (!a.bondPartner && a.customPersona?.zh !== b.customPersona?.zh) {
        a.bondPartner = { id: b.id, nameZh: b.customPersona.zh, nameEn: b.customPersona.en, kia: false };
      }
    }
  }
  if (deployed.length > 0) {
    const lead = deployed[0];
    const p = lead.customPersona;
    recordChronicle(world, 'veteranCarry', {
      zh: `跨幕王牌连队空降归位！${p.zh} 等 ${deployed.length} 名老兵再度随军出征！`,
      en: `Veteran Spearhead deployed! ${p.en} & ${deployed.length} veterans return for Tour #${lead.missionsServed}!`,
      x: lead.x, y: lead.y,
    });
    world.events.push({
      type: 'characterComms',
      speaker: p.portrait || 'armor',
      tone: 'gold',
      voiceId: 'veteran_carry',
      callsignZh: `${p.zh} · 第 ${lead.missionsServed} 次出征`,
      callsignEn: `${p.en} · TOUR #${lead.missionsServed}`,
      titleZh: '跨幕王牌连队归位！',
      titleEn: 'VETERAN SPEARHEAD DEPLOYED',
      lineZh: `指挥官，我们 ${deployed.length} 个老伙计一个不少全跟着空降下来了！这仗继续交给我们打头阵！`,
      lineEn: `Commander, all ${deployed.length} of us veterans dropped right on mark. Lead the way — we hold the spearhead!`,
    });
    world.events.push({ type: 'cameraFocus', x: lead.x, y: lead.y, dur: 2.2 });
  }
  return deployed;
}

// 反派沃尔科夫跨幕记忆与动态反制（按关卡与玩家历史路线/打法/王牌动态轮换，消除死代码分支）
export function buildVolkovMemoryPlan(missionId, profile) {
  if (!profile) return null;
  const leadVet = profile.veterans?.[0];
  const style = profile.lastWinStyle;
  const doc = profile.doctrine;
  const vetTagZh = leadVet ? `连带「${leadVet.callsignZh}」在内，` : '';
  const vetTagEn = leadVet ? `including "${leadVet.callsignEn}", ` : '';

  if ((style === 'air' || style === 'superweapon') && (missionId === 'orbital_endgame' || missionId === 'arctic_citadel' || !leadVet)) {
    return {
      counterUnit: 'hunter',
      titleZh: '沃尔科夫 · 针对防空部署',
      titleEn: 'VOLKOV · ANTI-AIR COUNTERMEASURES',
      lineZh: `以为还能靠空军和轨道打击占便宜？${vetTagZh}我已在全线加派防空猎手与分散重甲！`,
      lineEn: `Think air raids and orbital tricks will work twice? ${vetTagEn}my AA hunters are waiting across every ridge!`,
    };
  }
  if (doc === 'iron' && (profile.ironPts || 0) > 0 && (missionId === 'obsidian_core' || missionId === 'urban_purge' || !leadVet)) {
    return {
      counterUnit: 'apoc',
      titleZh: '沃尔科夫 · 铁腕对决',
      titleEn: 'VOLKOV · IRON AGAINST IRON',
      lineZh: `情报说你上回毫不手软地用焦土和铁拳赢了？${vetTagZh}很好，那就看看谁的钢铁更硬！`,
      lineEn: `Intel says you crushed the last sector with scorched iron — ${vetTagEn}let us see whose steel breaks first!`,
    };
  }
  if (doc === 'guardian' && (profile.guardianPts || 0) > 0 && (missionId === 'urban_purge' || missionId === 'obsidian_core' || !leadVet)) {
    return {
      counterUnit: 'mlrs',
      titleZh: '沃尔科夫 · 嘲讽仁帅路线',
      titleEn: 'VOLKOV · MOCKING THE GUARDIAN',
      lineZh: `还在忙着保桥救人？${vetTagZh}战场容不下仁慈——远程火箭营已就位，看你守不守得住！`,
      lineEn: `Still trying to save every bridge and civilian? ${vetTagEn}mercy loses wars — rocket batteries, open fire!`,
    };
  }
  if (leadVet && (profile.completedMissions?.length || 0) >= 1) {
    return {
      counterUnit: style === 'air' ? 'hunter' : style === 'prism' ? 'apoc' : 'tyrant',
      titleZh: '沃尔科夫 · 宿敌档案锁定',
      titleEn: 'VOLKOV · RIVAL DOSSIER LOCKED',
      lineZh: `又是那个叫「${leadVet.callsignZh}」的漏网王牌？我已经调派近卫反制编队，今天就把你们的连队一起埋在这里！`,
      lineEn: `That ace "${leadVet.callsignEn}" again? My counter-guard is already deployed — your veteran squad ends here!`,
    };
  }
  if (doc === 'iron' && (profile.ironPts || 0) > 0) {
    return {
      counterUnit: 'apoc',
      titleZh: '沃尔科夫 · 铁腕对决',
      titleEn: 'VOLKOV · IRON AGAINST IRON',
      lineZh: '情报说你上回毫不手软地用焦土和铁拳赢了？很好，那就看看谁的钢铁更硬！',
      lineEn: 'Intel says you crushed the last sector with scorched iron. Good — let us see whose steel breaks first!',
    };
  }
  if (doc === 'guardian' && (profile.guardianPts || 0) > 0) {
    return {
      counterUnit: 'mlrs',
      titleZh: '沃尔科夫 · 嘲讽仁帅路线',
      titleEn: 'VOLKOV · MOCKING THE GUARDIAN',
      lineZh: '还在忙着保桥救人？战场容不下仁慈——远程火箭营已就位，看你守不守得住！',
      lineEn: 'Still trying to save every bridge and civilian? Mercy loses wars — rocket batteries, open fire!',
    };
  }
  return null;
}

// 非终局幕（序章至第 IV 幕）战区推进简报：记录路线倾向与老兵连队，不剧透第 V 幕最终结局
export function buildActDebrief(profile, missionId, isEn = false) {
  const doc = profile?.doctrine || 'balanced';
  const vets = profile?.veterans?.length || 0;
  const mt = MISSION_TITLES[missionId];
  const mName = mt ? (isEn ? mt[1] : mt[0]) : (isEn ? 'Sector' : '战区');
  if (doc === 'guardian') {
    return isEn
      ? {
        badge: `🛡 DOCTRINE STANDING · GUARDIAN (${profile?.guardianPts || 0})`,
        title: `${mName} Secured — Veteran Spearhead Advancing`,
        text: `Your restraint preserved critical assets and carried ${vets} veteran crews forward (+$800 & +15% XP next act). Volkov is regrouping ahead.`,
      }
      : {
        badge: `🛡 战区路线记录 · 仁帅倾向 (${profile?.guardianPts || 0})`,
        title: `《${mName}》战区肃清 —— 王牌连队整装北进`,
        text: `你保全了关键战区设施并带出 ${vets} 名跨幕王牌老兵（下幕开局 +$800 · 经验 +15%）。沃尔科夫残部正退往下一防线。`,
      };
  }
  if (doc === 'iron') {
    return isEn
      ? {
        badge: `⚔ DOCTRINE STANDING · IRON FIST (${profile?.ironPts || 0})`,
        title: `${mName} Crushed — Iron Spearhead Advancing`,
        text: `Your relentless push broke the Soviet line with ${vets} elite crews advancing (+8% Firepower & +15% Flank Crit next act).`,
      }
      : {
        badge: `⚔ 战区路线记录 · 铁腕倾向 (${profile?.ironPts || 0})`,
        title: `《${mName}》防线碾碎 —— 铁拳纵队继续推进`,
        text: `你以铁血强攻撕开红军防线，${vets} 名精锐王牌将随军转战下幕（下幕火力 +8% · 侧背暴击 +15%）。沃尔科夫已发出复仇通缉。`,
      };
  }
  return isEn
    ? {
      badge: '⚖ DOCTRINE STANDING · BALANCED',
      title: `${mName} Cleared — Next Operation Ready`,
      text: `${vets} veteran crews survived to reinforce the next theater. Upcoming moral choices will determine your final Arctic Citadel ending.`,
    }
    : {
      badge: '⚖ 战区路线记录 · 均衡统帅',
      title: `《${mName}》捷报 —— 准备转战下一战区`,
      text: `本幕共有 ${vets} 名王牌老兵归档待命。后续关卡中的战略抉择将最终决定第 V 幕极地决战的史诗结局。`,
    };
}

// 双线史诗结局评语（第 III / V 幕或任意战役收官时按指挥官路线生成）
export function buildEndingEpilogue(profile, isEn = false) {
  const doc = profile?.doctrine || 'balanced';
  const vets = profile?.veterans?.length || 0;
  const fallen = profile?.memorial?.length || 0;
  if (doc === 'guardian') {
    return isEn
      ? {
        badge: '✦ ENDING A · GUARDIAN OF DAWN',
        title: 'Guardian of Dawn — Peace Forged Without Scorched Earth',
        text: `You preserved vital infrastructure and brought ${vets} battle-forged veterans home (${fallen} honored on the memorial). Allied cities rebuild under your banner.`,
      }
      : {
        badge: '✦ 仁帅结局 · 破晓守护者',
        title: '破晓守护者 —— 不留焦土的荣耀凯旋',
        text: `你以仁帅之道保住了关键通道与战友生命，率 ${vets} 名跨幕王牌老兵凯旋归乡（纪念碑永铭 ${fallen} 名烈士）。盟军全境在破晓晨光中重燃生机。`,
      };
  }
  if (doc === 'iron') {
    return isEn
      ? {
        badge: '✦ ENDING B · IRON DOMINANCE',
        title: 'Iron Dominance — Victory Through Overwhelming Force',
        text: `Your ruthless spearhead shattered Volkov's frontlines with ${vets} elite survivors (${fallen} fallen). Peace holds through sheer steel deterrence — yet embers still smolder in the north.`,
      }
      : {
        badge: '✦ 铁腕结局 · 钢铁霸权',
        title: '钢铁霸权 —— 绝对火力的震慑终局',
        text: `你以铁血强攻与焦土威慑彻底粉碎了沃尔科夫的防线，${vets} 名铁甲王牌屹立废墟之上（阵亡 ${fallen} 人）。和平在绝对武力下维持，但北境余烬仍在暗处涌动……`,
      };
  }
  return isEn
    ? {
      badge: '✦ ENDING C · BALANCED COMMANDER',
      title: 'Theater Victor — Pragmatic Balance of Steel & Shield',
      text: `Balancing precision strikes with veteran preservation, you led ${vets} seasoned aces to decisive victory across the theater.`,
    }
    : {
      badge: '✦ 平衡结局 · 战区统帅',
      title: '战区统帅 —— 铁拳与护盾的完美平衡',
      text: `你在果断强攻与保全战友之间拿捏得恰到好处，率领 ${vets} 名身经百战的王牌连队赢下战区决胜。`,
    };
}

// V48/V50 大厅「战役连队档案」与跨幕英灵碑摘要（纯计算函数，支持中英双语零泄漏）
const MISSION_TITLES = {
  first_contact: ['破晓突围', 'First Contact'],
  bridge_hold: ['晨雾桥头', 'Misty Bridgehead'],
  obsidian_core: ['黑曜石核灾', 'Obsidian Meltdown'],
  orbital_endgame: ['天基破晓', 'Orbital Dawn'],
  urban_purge: ['废墟清剿', 'Urban Purge'],
  arctic_citadel: ['极地决战', 'Arctic Citadel'],
};

export function summarizeCampaignDossier(profile, isEn = false) {
  const p = profile ? { ...createEmptyCampaignProfile(), ...profile } : createEmptyCampaignProfile();
  const doc = resolveDoctrine(p.guardianPts || 0, p.ironPts || 0);
  const completed = Array.isArray(p.completedMissions) ? p.completedMissions : [];
  const vets = Array.isArray(p.veterans) ? p.veterans.slice(0, 4) : [];
  const memorialRaw = Array.isArray(p.memorial) ? p.memorial : [];
  const memorialCount = memorialRaw.length;
  const memorial = memorialRaw.slice(-4).map(m => {
    const mt = MISSION_TITLES[m.missionId];
    const missionName = mt ? (isEn ? mt[1] : mt[0]) : (isEn ? 'Campaign' : '前线战区');
    return {
      callsign: isEn ? (m.callsignEn || m.callsignZh || 'Veteran') : (m.callsignZh || m.callsignEn || '烈士'),
      unitType: m.unitType || 'cheetah',
      kills: m.kills || 0,
      missionName,
    };
  });

  let badge, perk, tone;
  if (doc === 'guardian' && (p.guardianPts || 0) > 0) {
    tone = 'cyan';
    badge = isEn ? `🛡 GUARDIAN (${p.guardianPts})` : `🛡 仁帅路线 (${p.guardianPts})`;
    perk = isEn ? 'Next Act: +$800 Credits · +15% Unit XP' : '下幕生效：开局 +$800 军费 · 全军经验 +15%';
  } else if (doc === 'iron' && (p.ironPts || 0) > 0) {
    tone = 'amber';
    badge = isEn ? `⚔ IRON (${p.ironPts})` : `⚔ 铁腕路线 (${p.ironPts})`;
    perk = isEn ? 'Next Act: +8% Firepower · +15% Flank Crit' : '下幕生效：全军火力 +8% · 侧背暴击 +15%';
  } else {
    tone = 'neutral';
    badge = isEn ? '⚖ BALANCED DOCTRINE' : '⚖ 均衡统帅路线';
    perk = isEn
      ? 'Your Act choices unlock Guardian or Iron buffs & dual endings'
      : '战役高潮抉择将解锁仁帅/铁腕跨幕增益与双线结局';
  }

  return {
    doctrine: doc,
    tone,
    badge,
    perk,
    completed,
    completedCount: completed.length,
    totalActs: 6,
    veterans: vets.map(v => ({
      callsign: isEn ? (v.callsignEn || v.callsignZh || 'Ace') : (v.callsignZh || v.callsignEn || '王牌'),
      type: v.type,
      portrait: v.portrait || 'armor',
      level: Math.max(1, (v.level || 0) + 1),
      kills: v.kills || 0,
      tours: v.missionsServed || 2,
    })),
    memorial,
    memorialCount,
    hasProgress: completed.length > 0 || vets.length > 0 || memorialCount > 0 || (p.guardianPts || 0) > 0 || (p.ironPts || 0) > 0,
  };
}
