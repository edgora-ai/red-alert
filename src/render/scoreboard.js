import { DIFFS, TICK_RATE } from '../config.js';
import { PAINTS } from '../sim/roster.js';

function clock(ticks) {
  const seconds = Math.ceil(ticks / TICK_RATE);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function seatName(seat) {
  return `${seat.slot} · ${seat.role === 'human' ? '你' : `${DIFFS[seat.difficulty].name} AI`}`;
}

function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

export function scoreTeams(world) {
  const eligible = new Set(world.seats.filter(seat => !world.eliminated.has(seat.side)).map(seat => seat.teamSide));
  const teams = [...world.teams].sort((left, right) => Number(eligible.has(right)) - Number(eligible.has(left))
    || world.rift.score[right] - world.rift.score[left]);
  if (world.spectating) return teams.slice(0, 2);
  return ['player', teams.find(team => team !== 'player')];
}

export class Scoreboard {
  constructor(world, input, game) {
    this.world = world;
    this.game = game;
    this.board = document.getElementById('battleRoster');
    this.toggle = document.getElementById('scoreBtn');
    this.board.innerHTML = '<header></header>' + world.seats.map(seat =>
      `<button data-side="${seat.side}" style="--paint:${PAINTS[seat.color].color}"><strong>${seatName(seat)}</strong><span>${seat.team} 队</span><small></small></button>`).join('');
    this.rows = [...this.board.querySelectorAll('button')];
    for (const row of this.rows) row.onclick = () => input.focusSeat(row.dataset.side);
    this.toggle.onclick = () => {
      if (world.observing) game.speedIdx = (game.speedIdx + 1) % game.SPEEDS.length;
      else this.setOpen(this.board.hidden);
      this.update();
    };
    this.setOpen(world.observing);
  }

  setOpen(open) {
    this.board.hidden = !open;
    this.toggle.setAttribute('aria-expanded', String(open));
    this.toggle.textContent = open ? '建造' : '战况';
  }

  update() {
    const world = this.world;
    if (world.observing !== this.observing) {
      this.observing = world.observing;
      document.body.classList.toggle('observing', world.observing);
      if (world.observing) this.setOpen(true);
    }
    if (world.observing) setText(this.toggle, `观战 ${this.game.SPEEDS[this.game.speedIdx]}×`);
    if (this.board.hidden) return;
    const time = world.timeLimit ? `剩余 ${clock(Math.max(0, world.timeLimit - world.tickCount))}` : clock(world.tickCount);
    const label = world.spectating ? '全图观战' : world.observing ? '队友视野' : '战况';
    setText(this.board.firstElementChild, `${label} · ${time}`);
    for (const row of this.rows) {
      const side = row.dataset.side, seat = world.sides[side];
      const out = world.eliminated.has(side);
      const ally = world.allied('player', side);
      const disabled = out || (!world.spectating && !ally);
      if (row.disabled !== disabled) row.disabled = disabled;
      row.classList.toggle('out', out);
      const relation = world.spectating ? (seat.faction === 'player' ? '蓝军' : '红军') : side === 'player' ? '本方' : ally ? '友军' : '敌军';
      const score = world.rift ? ` · ${Math.floor(world.rift.score[seat.teamSide] / TICK_RATE)} 分` : '';
      const stats = world.stats[side];
      setText(row.querySelector('small'), `${relation}${out ? ' · 出局' : ''}${score} · 击毁 ${stats.kills}`);
      const title = disabled ? relation : `定位基地 · ${seatName(seat)}`;
      if (row.title !== title) row.title = title;
    }
  }
}

export function resultTable(world) {
  const rows = world.seats.map(seat => {
    const stats = world.stats[seat.side];
    const points = world.rift ? `<td>${(world.rift.score[seat.teamSide] / TICK_RATE).toFixed(1)}</td>` : '';
    return `<tr><th style="color:${PAINTS[seat.color].color}">${seatName(seat)}</th><td>${seat.team} 队</td>${points}
      <td>${stats.kills} / ${stats.lost}</td><td>$${stats.killsValue}</td><td>$${stats.mined}</td><td>${stats.built}</td>
      <td>${stats.superFired}</td><td>$${stats.spent}</td><td>$${Math.floor(world.credits[seat.side])}</td></tr>`;
  });
  return `<table><caption>${world.winReason} · ${clock(world.tickCount)}</caption><thead><tr><th>席位</th><th>队伍</th>${world.rift ? '<th>队分</th>' : ''}
    <th>击毁 / 损失</th><th>击毁价值</th><th>采矿</th><th>建造</th><th>超武</th><th>军费</th><th>余额</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}
