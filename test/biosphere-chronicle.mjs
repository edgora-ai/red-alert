import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { T, WEAPONS, GAME_MODES, TICK_RATE } from '../src/config.js';
import { fire } from '../src/sim/combat.js';
import { ENV_RULES, igniteForestAround, onWorldLightning } from '../src/sim/environment.js';
import { unitPersona, checkMiracleSurvivor, pickMatchMvp, onCombatKillBond } from '../src/sim/chronicle.js';
import { resultTable } from '../src/ui/scoreboard.js';
import { setLang } from '../src/i18n/i18n.js';
import { translateZhToEn } from '../src/i18n/i18nCatalog.js';

test('动态森林山火：喷火引燃树林、晴天蔓延并烧穿开辟装甲通道、雷雨自动灭火', () => {
  const m = createMatch({ seed: 2801, map: 'plains', mode: GAME_MODES.classic });
  const w = m.world;
  // 在 (44..46, 48..49) 布置一片森林屏障
  for (let ty = 48; ty <= 49; ty++) for (let tx = 44; tx <= 46; tx++) w.tiles[w.idx(tx, ty)] = T.TREE;
  assert.equal(w.isBlocked(45, 48), true);

  // 喷火兵向林缘敌兵喷火 → 自动引燃树林山火并记入战役编年史
  const flamer = w.addUnit('player', 'flamer', 42.5, 48.5);
  const foe = w.addUnit('enemy', 'rifle', 44.2, 48.5);
  fire(w, flamer, WEAPONS.flameW, foe);
  assert.ok(w.wildfires.length > 0, 'flamethrower ignites nearby forest tiles');
  assert.ok(w.chronicle.some(c => c.kind === 'wildfire'), 'wildfire logged to match chronicle');

  // 推进 7.5 秒（晴天）：林木彻底焚毁为平地，开辟出可通行装甲通道！
  const tv0 = w.terrainVersion;
  for (let i = 0; i < ENV_RULES.fireDuration + 15; i++) m.tick();
  assert.ok(w.burnedTrees.size > 0, 'burned tree keys recorded for renderer hide');
  assert.ok(w.terrainVersion > tv0, 'terrainVersion bumped after forest burned');
  const [btx, bty] = [...w.burnedTrees][0].split(',').map(Number);
  assert.equal(w.tileAt(btx, bty), T.GRASS, 'burned forest tile turns passable grass');
  assert.equal(w.isBlocked(btx, bty), false, 'tanks can drive through burned forest corridor');

  // 雷雨天灭火校验：点火后在雨天迅速扑灭且不烧毁树林
  w.tiles[w.idx(55, 48)] = T.TREE;
  w.weather = 'rain';
  assert.ok(igniteForestAround(w, 55.5, 48.5, 1.2, 'player') >= 1);
  for (let i = 0; i < Math.ceil(ENV_RULES.fireDuration / ENV_RULES.rainExtinguishMul) + 5; i++) m.tick();
  assert.equal(w.wildfires.some(f => f.key === '55,48'), false, 'rain extinguishes fire rapidly');
  assert.equal(w.tileAt(55, 48), T.TREE, 'rain saves forest from burning down');
});

test('雷暴闪电过载充能磁暴塔/沃尔科夫 + 晨雾加速迷彩隐身 + 工程兵打捞战地残骸回收军费', () => {
  const m = createMatch({ seed: 2802, map: 'plains', mode: GAME_MODES.classic });
  const w = m.world;
  const volk = w.addUnit('enemy', 'volkov', 50, 50);
  const charged = onWorldLightning(w, 52, 50);
  assert.ok(charged >= 1);
  assert.equal(volk.overclock, ENV_RULES.lightningChargeTicks);

  // 晨雾天象：隐形狙击手现形倒计时双倍消退
  const sniper = w.addUnit('player', 'sniper', 30, 50);
  sniper.cloak = 20;
  w.weather = 'mist';
  m.tick();
  assert.equal(sniper.cloak, 18, 'mist reduces cloak reveal timer twice as fast');

  // 击毁重型天启坦克掉落 $420 可回收战地残骸，工程兵接近自动打捞入账
  const apoc = w.addUnit('enemy', 'apoc', 40, 50);
  w.killEntity(apoc);
  assert.equal(w.wrecks.length, 1);
  assert.equal(w.wrecks[0].value, 420);
  const credits0 = w.credits.player;
  w.addUnit('player', 'engineer', 40.8, 50.2);
  m.tick();
  assert.equal(w.wrecks.length, 0, 'wreck salvaged by engineer');
  assert.equal(w.credits.player, credits0 + 420, 'salvage credits added to player bank');
});

test('人物故事线、老兵阵亡战友复仇激昂、绝境生还勋章与赛后 MVP 纪念碑编年史（中英零残留）', () => {
  const m = createMatch({ seed: 2803, map: 'plains', mode: GAME_MODES.classic });
  const w = m.world;
  w.tickCount = 90 * TICK_RATE;

  const vg = w.addUnit('player', 'vanguard', 30, 48);
  assert.match(unitPersona(vg, w).zh, /林澈上校/);
  assert.match(unitPersona(vg, w).en, /Col\. Lin/);

  // 1) 绝境生还勋章：生命跌破 20% 后修回 85%+
  const hero = w.addUnit('player', 'cheetah', 32, 48);
  hero.kills = 4; hero.level = 2;
  hero.hp = hero.maxHp * 0.15;
  checkMiracleSurvivor(w, hero);
  assert.equal(hero.miracleMedal, undefined);
  hero.hp = hero.maxHp * 0.92;
  assert.equal(checkMiracleSurvivor(w, hero), true);
  assert.equal(hero.miracleMedal, true);
  assert.ok(w.chronicle.some(c => c.kind === 'miracle'));

  // 2) 并肩杀敌形成「战友羁绊」与个人战局记忆，随后老兵壮烈殉职 → 周围友军 5s 复仇超频 + 触发电台语音通讯 + 入祀阵亡英雄碑
  const wing1 = w.addUnit('player', 'cheetah', 33, 48);
  const wing2 = w.addUnit('player', 'rifle', 32, 51);
  const enemyTank = w.addUnit('enemy', 'tyrant', 36, 48);
  onCombatKillBond(w, hero, enemyTank);
  assert.ok(hero.bondPartner && hero.bondPartner.id === wing1.id, 'nearby wingman forms mutual battle buddy bond');
  assert.ok(hero.memories?.length >= 2, 'killer records personal battle memories');
  w._lastCommsTick = -999;
  w.killEntity(hero);
  assert.equal(wing1.overclock, 5 * TICK_RATE, 'nearby comrade enters 5s vengeance surge');
  assert.equal(wing2.overclock, 5 * TICK_RATE, 'nearby infantry enters 5s vengeance surge');
  assert.equal(wing1.bondPartner?.kia, true, 'surviving buddy marks fallen partner as KIA');
  assert.ok(w.events.some(ev => ev.type === 'characterComms' && ev.tone === 'danger'), 'vengeance surge emits character radio comms');
  assert.equal(w.fallenHeroes.length, 1);
  assert.ok(w.chronicle.some(c => c.kind === 'revenge'));

  // 3) MVP 评选与赛后纪念碑 HTML（含军用肖像、个人记忆、悼念阵亡战友条 + 中英零中文残留校验）
  const mvp = pickMatchMvp(w);
  assert.ok(mvp && mvp.id === hero.id && mvp.kia === true && mvp.miracleMedal === true);
  setLang('zh');
  const zhHtml = resultTable(w);
  assert.ok(zhHtml.includes('本场英雄榜') && zhHtml.includes('壮烈殉职') && zhHtml.includes('悼念阵亡战友') && zhHtml.includes('本场战役编年史'));
  setLang('en');
  const enHtml = resultTable(w);
  assert.ok(enHtml.includes('BATTLE MVP') && enHtml.includes('FALLEN HERO') && enHtml.includes('IN MEMORIAM') && enHtml.includes('CAMPAIGN WAR CHRONICLE'));
  assert.equal(/[\u4e00-\u9fff]/.test(enHtml), false, 'EN debrief chronicle HTML has zero CJK');
  setLang('zh');

  const cjk = /[\u4e00-\u9fff]/;
  for (const zh of [
    '🔥 森林起火！烧穿开辟通路',
    '⚡ 雷暴过载充能!',
    '🎖 绝境生还!',
    '🔧 回收残骸 +$420',
    '🔥 替战友复仇 ×3!',
  ]) {
    const en = translateZhToEn(zh);
    assert.equal(cjk.test(en), false, `EN leak for "${zh}" -> "${en}"`);
  }
});
