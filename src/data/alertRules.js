// L3 Red Alert Game Data — Declarative Tactical Alert Rules
// Plugs all 12 Red Alert HUD alerts into L2 `src/engine/alertRegistry.js` using capability traits.

import { BUILDINGS, TICK_RATE } from '../config.js';
import { getDoctrineProtocol } from './doctrineProtocols.js';
import { EN_ITEMS } from '../i18nCatalog.js';
import { createAlertRegistry } from '../engine/alertRegistry.js';
import {
  isHarvester,
  isCommandHub,
  isInfantryProducer,
  isVehicleProducer,
  isHeavyAir,
} from './entityTraits.js';

function isEntityVisible(world, e) {
  if (!e || e.dead) return false;
  if (typeof world?.isEntityVisible === 'function') return world.isEntityVisible(e);
  if (world?.noFog || world?.spectating || world?.replaying || world?.allied?.(world.localSide, e.side)) return true;
  if (!world?.fog || !world?.idx) return true;
  return world.fog[world.idx(Math.floor(e.x), Math.floor(e.y))] >= (e.kind === 'building' ? 1 : 2);
}

const strikeRem = st => Math.max(0, st?.t ?? st?.delay ?? st?.ttl ?? 0);

export const RED_ALERT_ALERT_REGISTRY = createAlertRegistry({ maxSlots: 3 })
  // Priority 0: Incoming enemy superweapon strike
  .registerRule({
    id: 'incomingStrike',
    priority: 0,
    evaluate(world, { en }) {
      const me = world.localSide;
      const hostileStrikes = (world.strikes || [])
        .filter(st => st && strikeRem(st) > 0 && world.hostile(me, st.side))
        .sort((a, b) => strikeRem(a) - strikeRem(b));
      if (!hostileStrikes.length) return null;
      const st = hostileStrikes[0];
      const isIon = st.kind === 'ion';
      const sec = Math.max(0.1, strikeRem(st) / TICK_RATE).toFixed(1);
      const blastR = st.r || (isIon ? 4.2 : 5.2);
      const atRiskUnits = world.unitsOf(me).filter(u => !u.dead && Math.hypot(u.x - st.x, u.y - st.y) <= blastR + 1.2);
      return {
        kind: 'incomingStrike',
        tone: 'danger',
        isIon,
        x: st.x,
        y: st.y,
        r: blastR,
        atRisk: atRiskUnits.length,
        ids: atRiskUnits.map(u => u.id),
        label: en
          ? (isIon ? `⚡ ION INBOUND ${sec}s` : `☢ NUKE INBOUND ${sec}s`)
          : (isIon ? `⚡ 离子炮来袭 ${sec}s` : `☢ 核弹来袭 ${sec}s`),
        sub: atRiskUnits.length > 0
          ? (en ? `${atRiskUnits.length} unit(s) in blast!` : `${atRiskUnits.length} 支友军位于爆心！`)
          : (en ? 'Click to focus ground zero' : '点击定位落点'),
      };
    },
  })
  // Priority 10: Heavy enemy aerial flagship spotted
  .registerRule({
    id: 'airThreat',
    priority: 10,
    evaluate(world, { en }) {
      const me = world.localSide;
      for (const u of world.entities.values()) {
        if (u.dead || u.kind !== 'unit' || !world.hostile(me, u.side)) continue;
        if (!isHeavyAir(u) || u.type === 'gunship') continue;
        if (!isEntityVisible(world, u)) continue;
        const isCarrier = u.type === 'carrier';
        return {
          kind: 'airThreat',
          tone: 'danger',
          x: u.x,
          y: u.y,
          label: en
            ? (isCarrier ? 'ENEMY CARRIER' : 'KIROV INBOUND')
            : (isCarrier ? '敌方空天航母' : '敌方基洛夫来袭'),
          sub: en ? 'Focus & Intercept' : '点击定位拦截',
        };
      }
      return null;
    },
  })
  // Priority 15: Harvester under fire
  .registerRule({
    id: 'harvDanger',
    priority: 15,
    evaluate(world, { en }) {
      const me = world.localSide;
      const dangerHarvs = world.unitsOf(me)
        .filter(u => !u.dead && isHarvester(u) && (
          (u.flash || 0) > 0
          || (Number.isFinite(u.lastHitTick) && (world.tickCount - u.lastHitTick) <= 60)
          || u.hp < u.maxHp * 0.55
        ))
        .sort((a, b) => (a.hp / Math.max(1, a.maxHp)) - (b.hp / Math.max(1, b.maxHp)) || (a.id - b.id));
      if (!dangerHarvs.length) return null;
      const h = dangerHarvs[0];
      return {
        kind: 'harvDanger',
        tone: 'danger',
        id: h.id,
        count: dangerHarvs.length,
        x: h.x,
        y: h.y,
        label: en
          ? (dangerHarvs.length > 1 ? `HARVESTER RAID ×${dangerHarvs.length}` : 'HARVESTER UNDER FIRE')
          : (dangerHarvs.length > 1 ? `矿车遇袭 ×${dangerHarvs.length}` : '矿车正遭袭击'),
        sub: en ? 'Focus · [Shift+Alt+I]' : '点击急救 · [Shift+Alt+I]',
      };
    },
  })
  // Priority 18: Own superweapon ready
  .registerRule({
    id: 'superReady',
    priority: 18,
    evaluate(world, { en }) {
      const me = world.localSide;
      if (world.rift || world.noSuperweapons || !world.upgrades?.[me]?.owned?.has('super') || (world.superCd?.[me] ?? 0) > 0) {
        return null;
      }
      const isNuke = world.sides?.[me]?.faction === 'enemy';
      return {
        kind: 'superReady',
        tone: 'ok',
        isNuke,
        label: en
          ? (isNuke ? '☢ NUKE READY' : '⚡ ION CANNON READY')
          : (isNuke ? '☢ 战术核弹就绪' : '⚡ 离子炮就绪'),
        sub: en ? 'Click to arm & fire' : '点击立即瞄准发射',
      };
    },
  })
  // Priority 20: Low power
  .registerRule({
    id: 'lowPower',
    priority: 20,
    evaluate(world, { en }) {
      const me = world.localSide;
      if (!world.power?.[me]?.low) return null;
      const canShed = world.buildingsOf(me).some(
        b => !b.dead && !b.poweredOff && !isCommandHub(b) && !b.weapon && (BUILDINGS[b.type]?.power || 0) < 0,
      );
      return {
        kind: 'lowPower',
        tone: 'warn',
        canShed,
        label: en ? 'LOW POWER' : '电力不足',
        sub: canShed ? (en ? 'Power Plant · [Alt+U]' : '补电厂 · [Alt+U]') : (en ? 'Build Power Plant' : '点击补建电厂'),
      };
    },
  })
  // Priority 30: Idle harvesters
  .registerRule({
    id: 'idleHarv',
    priority: 30,
    evaluate(world, { en }) {
      const me = world.localSide;
      const idleHarvs = world.unitsOf(me).filter(u =>
        isHarvester(u) && !u.dead
        && (!u.order || u.order.type === 'idle')
        && (!u.harvest || u.harvest.state === 'idle'),
      );
      if (!idleHarvs.length) return null;
      const h = idleHarvs[0];
      return {
        kind: 'idleHarv',
        tone: 'info',
        id: h.id,
        ids: idleHarvs.map(x => x.id),
        x: h.x,
        y: h.y,
        label: en ? `IDLE HARV ×${idleHarvs.length}` : `闲置矿车 ×${idleHarvs.length}`,
        sub: en ? 'Focus · [⛏ MINE]' : '点击定位 · 一键复采',
      };
    },
  })
  // Priority 35: Supply crate opportunity
  .registerRule({
    id: 'supplyCrate',
    priority: 35,
    evaluate(world, { en }) {
      const me = world.localSide;
      if (world.rift || !Array.isArray(world.crates) || !world.crates.length) return null;
      const baseBld = world.buildingsOf(me)[0];
      const sorted = [...world.crates].sort((a, b) => {
        if (!baseBld) return (a.id || 0) - (b.id || 0);
        return Math.hypot(a.x - baseBld.x, a.y - baseBld.y) - Math.hypot(b.x - baseBld.x, b.y - baseBld.y);
      });
      const c = sorted[0];
      return {
        kind: 'supplyCrate',
        tone: 'ok',
        count: sorted.length,
        x: c.x,
        y: c.y,
        label: en
          ? (sorted.length > 1 ? `SUPPLY CRATES ×${sorted.length}` : 'SUPPLY CRATE')
          : (sorted.length > 1 ? `空投补给箱 ×${sorted.length}` : '空投补给箱'),
        sub: en ? 'Click to locate & claim' : '点击定位速抢',
      };
    },
  })
  // Priority 37: Tactical Surge 100%
  .registerRule({
    id: 'surgeReady',
    priority: 37,
    evaluate(world, { en }) {
      const me = world.localSide;
      if (world.rift) return null;
      const rwSlot = world.rewardsBySide?.[me] ?? world.rewards;
      if ((rwSlot?.surge || 0) < 100 || (rwSlot?.surgeActiveUntil || 0) > (world.tickCount || 0)) return null;
      return {
        kind: 'surgeReady',
        tone: 'ok',
        label: en ? '🔥 TACTICAL SURGE 100%' : '🔥 战术狂热 100%',
        sub: en ? 'Army Overclock +25% · [T]' : '全军超频爆发 · [T]',
      };
    },
  })
  // Priority 38: Sub-Faction Field Protocol ready
  .registerRule({
    id: 'protocolReady',
    priority: 38,
    evaluate(world, { en }) {
      const me = world.localSide;
      const docProto = !world.rift ? getDoctrineProtocol(world, me) : null;
      if (!docProto?.ready) return null;
      const pName = en ? (docProto.spec.shortEn || docProto.spec.nameEn) : (docProto.spec.shortZh || docProto.spec.nameZh);
      return {
        kind: 'protocolReady',
        tone: 'ok',
        icon: docProto.spec.icon || '⚡',
        label: en ? `${docProto.spec.icon || '⚡'} ${pName.toUpperCase()} READY` : `${docProto.spec.icon || '⚡'} ${pName}就绪`,
        sub: en ? 'Field Protocol · [Alt+Q]' : '子阵营战术协议 · [Alt+Q]',
      };
    },
  })
  // Priority 40: Structure ready to place
  .registerRule({
    id: 'readyBuild',
    priority: 40,
    evaluate(world, { en }) {
      const me = world.localSide;
      const readyItem = !world.rift && world.sides?.[me]?.placing;
      if (!readyItem || !BUILDINGS[readyItem]) return null;
      const bName = en ? (EN_ITEMS[readyItem] || BUILDINGS[readyItem].name) : BUILDINGS[readyItem].name;
      return {
        kind: 'readyBuild',
        tone: 'ok',
        item: readyItem,
        label: en ? `READY · ${bName}` : `就绪 · ${bName}`,
        sub: en ? 'Click to place [L]' : '点击快建 [L]',
      };
    },
  })
  // Priority 45: Production queue paused on hold
  .registerRule({
    id: 'prodOnHold',
    priority: 45,
    evaluate(world, { en }) {
      const me = world.localSide;
      if (world.rift) return null;
      const heldBlds = world.buildingsOf(me).filter(b => !b.dead && b.prodPaused && !b.poweredOff && (b.queue?.length || 0) > 0);
      if (!heldBlds.length) return null;
      const first = heldBlds[0];
      const tab = isCommandHub(first) ? 'buildings'
        : isInfantryProducer(first) ? 'infantry'
        : isVehicleProducer(first) ? 'vehicles'
        : 'tech';
      return {
        kind: 'prodOnHold',
        tone: 'warn',
        count: heldBlds.length,
        ids: heldBlds.map(b => b.id),
        id: first.id,
        tab,
        x: first.x,
        y: first.y,
        label: en ? `PROD ON HOLD ×${heldBlds.length}` : `产线暂挂 ×${heldBlds.length}`,
        sub: en ? 'Click focus · [Alt+P]' : '点击定位 · [Alt+P]',
      };
    },
  })
  // Priority 50: Macro float warning — idle production with surplus credits
  .registerRule({
    id: 'idleProd',
    priority: 50,
    evaluate(world, { en }) {
      const me = world.localSide;
      if (world.rift || (world.tickCount || 0) < 900 || (world.credits?.[me] || 0) < 1200) return null;
      const myBlds = world.buildingsOf(me);
      const idleFac = myBlds.find(b => isVehicleProducer(b) && !b.dead && !b.poweredOff && !(b.queue?.length));
      const idleBar = !idleFac ? myBlds.find(b => isInfantryProducer(b) && !b.dead && !b.poweredOff && !(b.queue?.length)) : null;
      const idleB = idleFac || idleBar;
      if (!idleB) return null;
      const isFac = isVehicleProducer(idleB);
      return {
        kind: 'idleProd',
        tone: 'info',
        id: idleB.id,
        tab: isFac ? 'vehicles' : 'infantry',
        x: idleB.x,
        y: idleB.y,
        label: en ? (isFac ? 'IDLE FACTORY' : 'IDLE BARRACKS') : (isFac ? '战车厂空闲' : '兵营空闲'),
        sub: en ? 'Click to produce' : '点击排产增兵',
      };
    },
  });

export function collectTacticalAlerts(world, en = false) {
  if (!world || world.observing || world.replaying || world.winner) return [];
  return RED_ALERT_ALERT_REGISTRY.evaluate(world, { en });
}
