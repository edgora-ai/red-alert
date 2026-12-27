import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { applySubFactionDoctrine, castDoctrineProtocol } from '../src/sim/doctrines.js';
import { DramaHUD } from '../src/ui/drama.js';
import { computeEntityStatusChips } from '../src/render/entityHud.js';
import { helpManualHtml } from '../src/i18n/i18nCatalog.js';
import { setLang } from '../src/i18n/i18n.js';

function makeFakeEl() {
  return {
    hidden: true, className: '', textContent: '', innerHTML: '',
    classList: { _s: new Set(), add(...a) { a.forEach(x => this._s.add(x)); }, remove(...a) { a.forEach(x => this._s.delete(x)); }, toggle(k, v) { if (v) this._s.add(k); else this._s.delete(k); } },
  };
}

test('V209-1: DramaHUD 点击定位 EVA 通讯窗严守战争迷雾，悬停触发小地图信标，并响应子阵营协议高光横幅', () => {
  const els = new Map([
    ['evaComms', makeFakeEl()], ['evaPortrait', makeFakeEl()], ['evaCallsign', makeFakeEl()],
    ['evaFocusTag', makeFakeEl()], ['evaTitle', makeFakeEl()], ['evaText', makeFakeEl()],
    ['evaChoices', makeFakeEl()], ['dramaBanner', makeFakeEl()], ['dramaTitle', makeFakeEl()],
    ['dramaSub', makeFakeEl()],
  ]);
  const origDoc = globalThis.document;
  globalThis.document = { getElementById: id => els.get(id) || null };
  try {
    const m = createMatch({ seed: 20901, mapKey: 'plains', modeKey: 'classic' });
    const w = m.world;
    applySubFactionDoctrine(w, 'player', 'prism_div');
    const yard = w.buildingsOf('player').find(b => b.type === 'yard');
    w.updateFog();

    const drama = new DramaHUD(null);
    const focused = [];
    const hovered = [];
    drama.onFocus = (x, y) => focused.push([x, y]);
    drama.onHoverCoord = c => hovered.push(c);

    // 1) 未探明黑雾中的敌方 bossAlert 严禁开放可点击定位坐标（零穿雾）
    drama.consumeEvents([{ type: 'bossAlert', unitType: 'apoc', side: 'enemy', x: 86, y: 86 }], w);
    assert.equal(els.get('evaFocusTag').hidden, true, '黑雾中的敌方 Boss 警报不得暴露可点击坐标');
    els.get('evaComms').onclick?.();
    assert.equal(focused.length, 0);

    // 2) 己方王牌晋升在基地附近 → 开放 📍 定位并支持悬停信标与点击切镜
    drama.consumeEvents([{ type: 'promote', level: 2, unitType: 'cheetah', side: 'player', x: yard.x + 2, y: yard.y }], w);
    assert.equal(els.get('evaFocusTag').hidden, false, '己方事件必须点亮 📍 定位标记');
    els.get('evaComms').onmouseenter?.();
    assert.ok(hovered.length === 1 && hovered[0].x === yard.x + 2);
    els.get('evaComms').onclick?.();
    assert.deepEqual(focused, [[yard.x + 2, yard.y]]);

    // 3) 激活子阵营协议触发高光横幅（EN 零中文）
    setLang('en');
    drama.consumeEvents([{ type: 'doctrineProtocol', protocol: 'prism_overdrive', side: 'player', x: yard.x, y: yard.y }], w);
    assert.equal(els.get('dramaBanner').hidden, false);
    assert.equal(/[\u4e00-\u9fff]/.test(els.get('dramaTitle').textContent), false, 'EN 协议高光横幅零中文');
    assert.equal(/[\u4e00-\u9fff]/.test(els.get('dramaSub').textContent), false, 'EN 协议副标题零中文');
    setLang('zh');
  } finally {
    globalThis.document = origDoc;
  }
});

test('V209-2: 3D 头顶状态微章正确展示己方 ⚡AMBUSH / ⚡OVER 且绝不向敌方泄密，V210 双语手册零中文残留', () => {
  const m = createMatch({ seed: 20902, mapKey: 'plains', modeKey: 'classic' });
  const w = m.world;
  applySubFactionDoctrine(w, 'player', 'prism_div');
  applySubFactionDoctrine(w, 'enemy', 'shadow_raider');
  w.doctrineCd.player = 0;
  w.doctrineCd.enemy = 0;
  const pYard = w.buildingsOf('player').find(b => b.type === 'yard');
  const eYard = w.buildingsOf('enemy').find(b => b.type === 'yard');
  const pPrism = w.addUnit('player', 'prism', pYard.x + 2, pYard.y);
  const eTyrant = w.addUnit('enemy', 'tyrant', eYard.x - 2, eYard.y);

  assert.equal(castDoctrineProtocol(w, 'player'), true);
  assert.equal(castDoctrineProtocol(w, 'enemy'), true);

  const pChips = computeEntityStatusChips(w, pPrism, true);
  assert.equal(pChips.some(c => c.text.includes('OVER')), true, '己方光棱激活协议应展示 ⚡OVER 微章');
  const eChips = computeEntityStatusChips(w, eTyrant, true);
  assert.equal(eChips.some(c => c.text.includes('AMBUSH') || c.text.includes('OVER')), false, '严禁泄露敌方隐蔽伏击强化或内部协议超频');

  const enManual = helpManualHtml('en');
  const zhManual = helpManualHtml('zh');
  assert.ok(/V2\d\d/.test(enManual) && enManual.includes('Alt+Q') && enManual.includes('Craters'));
  assert.equal(/[\u4e00-\u9fff]/.test(enManual), false, 'V210+ EN 战地手册零中文残留');
  assert.ok(/V2\d\d/.test(zhManual) && zhManual.includes('Alt+Q'));
});
