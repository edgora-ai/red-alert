import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { GAME_MODES } from '../src/config.js';
import { RiftScene } from '../src/render/riftScene.js';
import { collectActiveBoss } from '../src/ui/ui.js';
import { setLang, locText } from '../src/i18n/i18n.js';

const CJK = /[\u4e00-\u9fff]/;

test('V69: RiftScene elevates all pads/core/orb/nova/shield/aim visuals on highland terrain & reveals in replay mode', () => {
  const origDoc = globalThis.document;
  globalThis.document = {
    createElement() {
      const ctx = {
        translate() {}, beginPath() {}, arc() {}, stroke() {}, fillRect() {}, rotate() {},
        moveTo() {}, lineTo() {}, fill() {},
        getImageData: () => ({ data: new Uint8ClampedArray(1024 * 1024 * 4) }),
        putImageData() {},
      };
      return { width: 0, height: 0, getContext: () => ctx };
    },
  };
  try {
    const m = createMatch({ seed: 6901, map: 'plains', mode: GAME_MODES.rift });
    const w = m.world;
    w.replaying = true;
    const highlandY = 1.45;
    const rs = new RiftScene(w, null, () => highlandY);
    const pilot = w.rift.pilots.player.unit;
    pilot.field = { charge: 60 };
    pilot.anchor = { x: pilot.x - 3, y: pilot.y - 2 };
    w.rift.orb = { x: 48, y: 42 };
    w.rift.novas.push({ side: 'enemy', x: 50, y: 50, t: 10, max: 24 });
    const meshMap = new Map([[pilot.id, { group: { visible: true } }]]);
    rs.update(w, { blinkTarget: true, novaTarget: true }, meshMap, { x: pilot.x + 4, y: pilot.y + 3 });

    assert.ok(rs.active.position.y >= highlandY + 0.08, `active Rift core elevated (${rs.active.position.y})`);
    assert.ok(rs.orbGroup.position.y >= highlandY + 0.09, `Energy Orb elevated (${rs.orbGroup.position.y})`);
    assert.equal(rs.novaPool[0].g.visible, true, 'Enemy Star Nova visible during FW1 Replay');
    assert.ok(rs.novaPool[0].g.position.y >= highlandY + 0.12, `Star Nova ring elevated (${rs.novaPool[0].g.position.y})`);
    assert.ok(rs.teams.player.shield.position.y >= highlandY + 0.09, 'Aegis shield elevated on highland');
    assert.ok(rs.teams.player.anchor.position.y >= highlandY + 0.09, 'Phase anchor elevated on highland');
    assert.ok(rs.teams.player.trail.position.y >= highlandY + 0.12, 'Echo Slash trail elevated on highland');
    assert.ok(rs.target.position.y >= highlandY + 0.11, 'Blink aiming ring elevated on highland');
    assert.ok(rs.novaTarget.position.y >= highlandY + 0.12, 'Nova aiming ring elevated on highland');
  } finally {
    globalThis.document = origDoc;
  }
});

test('V69: Boss Bar displays in FW1 Replays/Observing & all 19 Star Rift messages/streaks/modules achieve 100% EN zero-CJK parity', () => {
  const m = createMatch({ seed: 6902, map: 'plains', mode: GAME_MODES.classic });
  const w = m.world;
  const boss = w.addUnit('enemy', 'apoc', 80, 14);
  boss.isBoss = true;
  boss.bossPhase = 2;
  boss.telegraph = { x: 78, y: 16, r: 3.2, ttl: 24, max: 54, labelZh: '铁幕重炮齐射', labelEn: 'IRON BARRAGE' };
  w.fog.fill(0); // Completely fogged — normal player cannot see it
  assert.equal(collectActiveBoss(w, 'player', true), null, 'Boss Bar respects fog for live player');
  w.replaying = true;
  const replayBoss = collectActiveBoss(w, 'player', true);
  assert.ok(replayBoss && replayBoss.id === boss.id, 'Boss Bar shows enemy Boss during FW1 Replay even in fog');
  assert.equal(replayBoss.phase, 2);
  assert.equal(replayBoss.telegraph.label, 'IRON BARRAGE');

  setLang('en');
  try {
    const samples = [
      '✦ 终极技「星穹裂变」充能完毕！按 Tab 选点释放',
      '双杀 · DOUBLE KILL', '三杀 · TRIPLE KILL', '四杀 · QUADRA KILL', '五杀 · PENTA KILL',
      '主宰战场 · UNSTOPPABLE', '击坠敌方指挥机', '白隼冷却 -2s · 星核充能加速',
      '✦ 战术能量核已投放 · 抢夺获 +$300 与 30% 终极充能',
      '⚠ 敌方白隼启动星穹裂变，注意规避预警圈！',
      '星核已转移 · 按 U 集结部队',
      '回斩 ×3', '星穹裂变 ×4', '击坠指挥机 +$300', '悬赏 +$300 · 技能冷却 -2s',
      '+$300 · 充能 +30%', '模组：双相折跃',
      '✦ 已装配战术模组「震荡力场」：力场释放或回斩命中敌人时附加 1.2s 电磁瘫痪',
      '✦ 白隼战术模组解锁（阶段 2）：在下方三选一强化',
    ];
    for (const s of samples) {
      const tr = locText(s);
      assert.ok(!CJK.test(tr), `Rift EN leak: "${s}" => "${tr}"`);
    }
  } finally {
    setLang('zh');
  }
});
