import { createSkirmish } from '../src/sim/world.js';
import { Commander } from '../src/sim/ai.js';
import { pilotNeedsRally } from '../src/sim/rift.js';
import { DIFFS, GAME_MODES, MAP_TYPES, RIFT, TICK_RATE } from '../src/config.js';

const usesEconomy = strategy => strategy === 'economy' || strategy === 'regroup';

function reinforce(w) {
  const side = 'player';
  if (w.sides[side].placing) w.issueCommand(side, { type: 'placeNearBase' });
  const buildings = w.buildingsOf(side);
  const has = type => buildings.some(b => b.type === type);
  const order = item => {
    const { ok, producer } = w.canProduce(side, item);
    if (ok && !producer.queue.length) w.issueCommand(side, { type: 'produce', item });
  };
  if (!has('barracks')) order('barracks');
  else if (w.power[side].supply - w.power[side].demand < 30) order('power');
  else if (!has('factory')) order('factory');
  else if (!has('radar')) order('radar');
  if (has('factory')) order(w.unitsOf(side).filter(u => u.type === 'harvester').length < 2 ? 'harvester' : 'cheetah');
  if (has('barracks') && (has('factory') || w.credits[side] > 2100)) order('rocket');
  if (has('radar') && w.credits[side] > 2400) order(w.upgrades[side].owned.has('ap') ? 'composite' : 'ap');
}

function play(seed, map, diff, strategy) {
  const w = createSkirmish(seed, map, GAME_MODES.rift), r = w.rift;
  const ai = new Commander(w, 'enemy', diff);
  const economy = usesEconomy(strategy);
  const issue = cmd => w.issueCommand('player', cmd);
  const firstSpawn = w.nextId, arrivals = { player: new Set(), enemy: new Set() };
  let site = -1, pilot;
  for (let t = 0; t < TICK_RATE * 480 && !w.winner; t++) {
    if (strategy !== 'idle' && t >= TICK_RATE * 2 && t % (TICK_RATE / 2) === 0) {
      const u = r.pilots.player.unit, p = r.sites[r.index];
      if (site !== r.index || (u && u !== pilot) || (strategy === 'regroup' && pilotNeedsRally(r, 'player'))) {
        issue({ type: 'contest' });
        site = r.index; pilot = u;
      }
      if (economy) {
        reinforce(w);
        for (const unit of w.entities.values()) {
          if (unit.id >= firstSpawn && unit.kind === 'unit' && unit.weapon && unit.type !== 'falcon'
            && Math.hypot(unit.x - p.x, unit.y - p.y) <= RIFT.radius) arrivals[unit.side].add(unit.id);
        }
      }
      if ((strategy === 'skills' || economy) && u) {
        const foes = w.unitsOf('enemy').filter(e => e.weapon && w.fog[w.idx(Math.floor(e.x), Math.floor(e.y))] === 2
          && Math.hypot(e.x - u.x, e.y - u.y) < RIFT.nova.range);
        if (r.charge.player >= RIFT.nova.maxCharge && foes.length) {
          const cluster = foes.find(e => foes.filter(o => Math.hypot(o.x - e.x, o.y - e.y) <= RIFT.nova.radius).length >= 2) || foes[0];
          issue({ type: 'nova', x: cluster.x, y: cluster.y });
        }
        const nearFoes = foes.filter(e => Math.hypot(e.x - u.x, e.y - u.y) < RIFT.blink.range);
        if (nearFoes.length && t >= u.fieldReady && u.hp < u.maxHp) issue({ type: 'field' });
        const target = nearFoes.find(e => Math.hypot(e.x - p.x, e.y - p.y) < RIFT.radius);
        if (!u.anchor && r.orb && t >= u.blinkReady && Math.hypot(r.orb.x - u.x, r.orb.y - u.y) < RIFT.blink.range) {
          issue({ type: 'blink', x: r.orb.x, y: r.orb.y });
        } else if (!u.anchor && target && t >= u.blinkReady) issue({ type: 'blink', x: target.x, y: target.y });
        else if (u.anchor && (u.hp < u.anchor.hp * .5 || Math.hypot(u.x - p.x, u.y - p.y) > RIFT.radius)) issue({ type: 'blink' });
      }
    }
    w.tick(); ai.tick(); w.events.length = 0;
  }
  return { map, seed, winner: w.winner, seconds: Math.round(w.tickCount / TICK_RATE),
    spent: w.stats.player.spent, arrived: arrivals.player.size, enemyArrived: arrivals.enemy.size };
}

const count = Number(process.argv[2] ?? 1), diff = process.argv[3] ?? 'normal';
const strategies = ['idle', 'rally', 'skills', 'economy', 'regroup'];
const selectedStrategy = process.argv[4], selectedMap = process.argv[5];
if (!Number.isSafeInteger(count) || count < 1 || !Object.hasOwn(DIFFS, diff)
  || (selectedStrategy !== undefined && !strategies.includes(selectedStrategy))
  || (selectedMap !== undefined && !Object.hasOwn(MAP_TYPES, selectedMap))) {
  throw Error('用法：node test/rift-play.mjs [正整数] [easy|normal|hard] [idle|rally|skills|economy|regroup] [standard|river|maze|plains]');
}
const maps = selectedMap ? [selectedMap] : Object.keys(MAP_TYPES);
for (const strategy of selectedStrategy ? [selectedStrategy] : strategies) {
  const games = [];
  for (const map of maps) {
    for (let i = 0; i < count; i++) games.push(play(2333 + i, map, diff, strategy));
  }
  const durations = games.map(g => g.seconds);
  const unfinished = games.filter(g => !g.winner);
  const wins = games.filter(g => g.winner === 'player');
  const perMap = maps.map(map => `${MAP_TYPES[map].name} ${wins.filter(game => game.map === map).length}`).join('，');
  const arrivals = usesEconomy(strategy)
    ? `，进圈增援最少：我方 ${Math.min(...games.map(g => g.arrived))}，敌方 ${Math.min(...games.map(g => g.enemyArrived))}` : '';
  console.log(diff, strategy, `玩家获胜 ${wins.length}/${games.length}（${perMap}），未结束 ${unfinished.length}，时长 ${Math.min(...durations)}–${Math.max(...durations)}s${arrivals}`);
  const failed = games.filter(g => !g.winner || (usesEconomy(strategy)
    && (!g.spent || !g.arrived || (diff === 'hard' && !g.enemyArrived))));
  if (failed.length) {
    console.error('超时或增援未进圈：', failed);
    process.exitCode = 1;
  }
}
