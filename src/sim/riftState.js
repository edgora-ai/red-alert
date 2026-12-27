// L4 Rift Mode Shared State Leaf — Breaks circular dependency between `combat.js` and `rift.js`.

import { RIFT } from '../config.js';

export function hasRiftModule(w, side, id) {
  return !!w.rift?.modules?.[side]?.includes(id);
}

export function addNovaCharge(w, side, amount) {
  if (!w.rift || !amount || w.winner) return;
  const c = w.rift.charge;
  if (c[side] === undefined) return;
  const mul = hasRiftModule(w, side, 'overcharge') ? 1.25 : 1;
  const wasReady = c[side] >= RIFT.nova.maxCharge;
  c[side] = Math.min(RIFT.nova.maxCharge, c[side] + amount * mul);
  if (!wasReady && c[side] >= RIFT.nova.maxCharge && side === w.humanSide) {
    w.messages.push({ side, text: '✦ 终极技「星穹裂变」充能完毕！按 Tab 选点释放', ttl: 160 });
    w.events.push({ type: 'novaReady' });
  }
}
