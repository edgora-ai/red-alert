import { DIFFS } from '../config.js';

export const PAINTS = {
  player: { name: '蓝', color: '#4da3ff' }, enemy: { name: '红', color: '#ff5545' },
  green: { name: '绿', color: '#5ce489' }, violet: { name: '紫', color: '#b995ff' },
  gold: { name: '黄', color: '#ffe34a' }, cyan: { name: '青', color: '#28e3ea' },
  pink: { name: '粉', color: '#ff82ca' }, orange: { name: '橙', color: '#ff9c3d' },
};

export const PAINT_HEX = Object.fromEntries(Object.entries(PAINTS).map(([key, paint]) => [key, parseInt(paint.color.slice(1), 16)]));

export const SPAWNS = [
  { name: '西南', tx: 8, ty: 79 }, { name: '东北', tx: 85, ty: 14 },
  { name: '东南', tx: 85, ty: 79 }, { name: '西北', tx: 8, ty: 14 },
  { name: '南偏西', tx: 34, ty: 79 }, { name: '北偏东', tx: 59, ty: 14 },
  { name: '南偏东', tx: 59, ty: 79 }, { name: '北偏西', tx: 34, ty: 14 },
];

export const VALID_PERSONALITIES = new Set(['auto', 'iron', 'guerrilla', 'tech', 'air']);

export function presetSeats(count = 2, teams = false, difficulty = 'normal', watch = false) {
  const colors = Object.keys(PAINTS);
  return Array.from({ length: count }, (_, index) => ({
    role: index === 0 && !watch ? 'human' : 'ai', difficulty,
    team: teams ? index % 2 + 1 : index + 1,
    faction: index % 2 ? 'enemy' : 'player', color: colors[index], spawn: 0,
    personality: 'auto',
  }));
}

export function resolveSeats(seats = presetSeats(), { allowMultiHuman = false } = {}) {
  if (!Array.isArray(seats) || seats.length < 2 || seats.length > SPAWNS.length) throw new Error('参战席位须为 2～8 个');
  const humans = seats.filter(seat => seat.role === 'human');
  if (!allowMultiHuman && humans.length > 1) throw new Error('本地对局最多支持一名真人');
  const colors = new Set(), reserved = new Set();
  for (const { role, difficulty, faction, team, color, spawn } of seats) {
    if (!['human', 'ai'].includes(role) || !Object.hasOwn(DIFFS, difficulty)) throw new Error('请选择席位类型和电脑难度');
    if (!['player', 'enemy'].includes(faction)) throw new Error('请选择阵营');
    if (!Number.isInteger(team) || team < 1 || team > 8) throw new Error('请选择 1～8 队');
    if (!Object.hasOwn(PAINTS, color) || colors.has(color)) throw new Error('每个席位需要不同的颜色');
    if (!Number.isInteger(spawn) || spawn < 0 || spawn > SPAWNS.length || reserved.has(spawn)) throw new Error('请选择不同的出生点');
    colors.add(color);
    if (spawn) reserved.add(spawn);
  }
  if (new Set(seats.map(seat => seat.team)).size < 2) throw new Error('至少需要两支不同的队伍');
  const open = SPAWNS.map((_, index) => index + 1).filter(point => !reserved.has(point));
  const first = allowMultiHuman ? seats[0] : (humans[0] ?? seats[0]);
  const ordered = [first, ...seats.filter(seat => seat !== first)];
  const ids = ['player', 'enemy', 'seat3', 'seat4', 'seat5', 'seat6', 'seat7', 'seat8'];
  const resolved = seats.map((seat, index) => ({
    ...seat,
    personality: VALID_PERSONALITIES.has(seat.personality) ? seat.personality : 'auto',
    slot: index + 1, side: ids[ordered.indexOf(seat)],
    position: seat.spawn || open.shift(), placing: null,
  }));
  for (const seat of resolved) {
    seat.teamSide = seat.team === first.team ? 'player' : resolved.find(other => other.team === seat.team).side;
  }
  return resolved;
}
