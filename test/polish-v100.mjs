import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GAME_MODES } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { CAREER_MEDALS, recordMatchResult, loadCareer } from '../src/app/progression.js';
import { I18N } from '../src/i18n/i18n.js';
import { helpManualHtml, translateZhToEn } from '../src/i18n/i18nCatalog.js';

const CJK_RE = /[\u4e00-\u9fff]/;

function memStore() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
  };
}

describe('V100 Gold Master Milestone: 16 Career Medals & Manual Sync', () => {
  it('unlocks all 4 new V100 medals (prism_architect, tesla_master, storm_commander, sandbox_architect)', () => {
    assert.equal(CAREER_MEDALS.length, 16);
    const store = memStore();

    // 1) Allied Prism Tower + Arctic dynamic weather + Custom Mutator win
    const m1 = createMatch({
      seed: 10001, map: 'arctic', mode: GAME_MODES.classic,
      mutators: ['fast_build', 'lethal'],
    });
    const yard = m1.world.buildingsOf('player').find(b => b.type === 'yard');
    m1.world.addBuilding('player', 'prism_tower', yard.tx + 4, yard.ty);
    m1.world.winner = 'player';
    const r1 = recordMatchResult(m1.world, { grade: 'S' }, store);
    const ids1 = r1.newlyUnlocked.map(x => x.id);
    assert.ok(ids1.includes('prism_architect'), 'Unlocks prism_architect');
    assert.ok(ids1.includes('storm_commander'), 'Unlocks storm_commander on Arctic skirmish');
    assert.ok(ids1.includes('sandbox_architect'), 'Unlocks sandbox_architect with active mutators');

    // 2) Soviet / Tesla Trooper victory
    const m2 = createMatch({ seed: 10002, map: 'maze', mode: GAME_MODES.classic });
    m2.world.addUnit('player', 'tesla_trooper', 30, 30);
    m2.world.winner = 'player';
    const r2 = recordMatchResult(m2.world, { grade: 'A' }, store);
    assert.ok(r2.newlyUnlocked.some(x => x.id === 'tesla_master'), 'Unlocks tesla_master');

    const loaded = loadCareer(store);
    for (const id of ['prism_architect', 'tesla_master', 'storm_commander', 'sandbox_architect']) {
      assert.ok(loaded.medals.includes(id), `Persisted medal ${id}`);
      const zh = I18N.zh.medals[id];
      const en = I18N.en.medals[id];
      assert.ok(zh && zh[0] && zh[1], `ZH medal i18n exists for ${id}`);
      assert.ok(en && !CJK_RE.test(`${en[0]} ${en[1]}`), `EN medal i18n zero-CJK for ${id}`);
    }
  });

  it('syncs V100 Gold Master manual (ZH & EN zero-CJK) and lobby badge 0/16', () => {
    const html = readFileSync('index.html', 'utf8');
    assert.ok(html.includes('0/16'), 'index.html careerBadge reflects 16 total medals');

    const enDoc = helpManualHtml('en');
    assert.ok(!CJK_RE.test(enDoc), 'EN help manual contains ZERO CJK');
    for (const kw of ['Gold Master', '5 Mutators', 'Shareable Seed Links', '16 Career Medals', 'Cycle Idle Producer', 'Theater Event Countdown Pills']) {
      assert.ok(enDoc.includes(kw), `EN manual includes V100 feature: ${kw}`);
    }
    const zhDoc = helpManualHtml('zh');
    for (const kw of ['V100 黄金版', '5 项自定义遭遇战变异规则', '一键战局种子分享链接', '16 枚荣誉勋章', '空闲产线', '王牌小队快选栏']) {
      assert.ok(zhDoc.includes(kw), `ZH manual includes V100 feature: ${kw}`);
    }
    for (const popup of ['🔥 破甲 ×3!', '✦ 光棱充能 ×3!', '✦ 光棱塔串联 ×3!', '🌲 伏击暴击 ×1.7!', '⚡ 侧背暴击!', '⚡ 超导破甲!']) {
      const tr = translateZhToEn(popup);
      assert.ok(!CJK_RE.test(tr), `EN 3D combat popup zero-CJK: ${popup} -> ${tr}`);
    }
  });
});
