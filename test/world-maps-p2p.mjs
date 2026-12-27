import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GAME_MODES, MAP_TYPES, T } from '../src/config.js';
import { createMatch } from '../src/sim/match.js';
import { CAMPAIGN_MISSIONS, CAMPAIGN_ORDER } from '../src/sim/campaign.js';
import { BIOMES } from '../src/render/terrain.js';
import { setLang, locText } from '../src/i18n/i18n.js';
import {
  encodeP2pSignal, decodeP2pSignal, buildP2pInviteUrl, extractP2pTokenFromUrl,
  buildP2pSeats, createP2pTurnCombiner, P2pClient,
} from '../src/net/p2pClient.js';

test('新地图《废墟都市》与《雪原要塞》地形特征、地堡/高地/冰湖布局与生态配置完整', () => {
  assert.ok(MAP_TYPES.urban && MAP_TYPES.arctic, 'MAP_TYPES 应注册 urban 与 arctic');
  assert.ok(BIOMES.urban && BIOMES.arctic, 'BIOMES 应注册 urban 与 arctic 生态配置');
  assert.ok(BIOMES.arctic.snowLine < 0 && BIOMES.arctic.defaultWeather === 'snow', '雪原要塞应默认全图覆雪与飘雪天气');

  // 废墟都市：4 座对称城市地堡 + 中央卫星站 + 混凝土废墟岩块
  const urbanMatch = createMatch({ seed: 6104, map: 'urban', mode: GAME_MODES.classic });
  const uw = urbanMatch.world;
  const urbanBunkers = [...uw.entities.values()].filter(b => b.kind === 'building' && b.type === 'bunker_civ');
  assert.equal(urbanBunkers.length, 4, '废墟都市应包含 4 座十字路口战术地堡');
  assert.ok([...uw.entities.values()].some(b => b.type === 'uplink'), '废墟都市应包含中央科技卫星站');

  // 雪原要塞：中央冰湖水域 + 双雪峰高地 + 建筑与矿区合法通行
  const arcticMatch = createMatch({ seed: 9502, map: 'arctic', mode: GAME_MODES.classic });
  const aw = arcticMatch.world;
  let waterCount = 0;
  let highCount = 0;
  for (let i = 0; i < aw.tiles.length; i++) {
    if (aw.tiles[i] === T.WATER) waterCount++;
    if (aw.tiles[i] === T.HIGH) highCount++;
  }
  assert.ok(waterCount >= 60, `雪原要塞中央冰湖应具备足够水域供两栖偷袭 (${waterCount})`);
  assert.ok(highCount >= 10, `雪原要塞应包含对称高地雪峰 (${highCount})`);

  // 确保两张新图在星核模式与标准对战推进 90 帧均零异常
  for (const map of ['urban', 'arctic']) {
    const mRift = createMatch({ seed: 1234, map, mode: GAME_MODES.rift });
    for (let t = 0; t < 90; t++) mRift.tick();
    assert.ok(mRift.world.rift, `${map} 地图应完整兼容星核争夺模式`);
  }
});

test('六幕剧情战役（序章 + I–V 幕）：第 IV 幕《废墟清剿》与第 V 幕《极地决战》完整推进与英文零残留', () => {
  assert.deepEqual(CAMPAIGN_ORDER, [
    'first_contact', 'bridge_hold', 'obsidian_core', 'orbital_endgame', 'urban_purge', 'arctic_citadel',
  ]);

  // 第 IV 幕：废墟清剿
  const act4 = createMatch({ seed: 6104, map: 'urban', mode: GAME_MODES.campaign, mission: 'urban_purge', fund: 8500 });
  const w4 = act4.world;
  const enemyGarrisons = w4.buildingsOf('enemy').filter(b => b.type === 'bunker_civ' && b.garrison?.length > 0);
  assert.equal(enemyGarrisons.length, 3, '第 IV 幕开局应有 3 座敌军驻防市区地堡');
  assert.ok(w4.unitsOf('player').filter(u => u.type === 'flamer').length >= 3, '第 IV 幕玩家开局应配备 3 名喷火清楼兵');
  for (const b of enemyGarrisons) { b.garrison.length = 0; b.side = 'neutral'; }
  act4.campaign.tick();
  assert.equal(w4.campaignState.bonus.done, true, '肃清全部 3 座市区地堡应完成第 IV 幕支线悬赏');
  assert.equal(w4.campaignState.stage, 2, '清除堡垒群后应触发市区重装空降进入阶段 2');

  // 第 V 幕：极地决战
  const act5 = createMatch({ seed: 9502, map: 'arctic', mode: GAME_MODES.campaign, mission: 'arctic_citadel', fund: 13000 });
  const w5 = act5.world;
  const bosses = w5.unitsOf('enemy').filter(u => u.type === 'volkov' || u.type === 'apoc');
  assert.ok(bosses.length >= 3, '第 V 幕敌军应部署沃尔科夫英雄与双天启近卫队');
  const cdBefore = w5.superCd.player;
  w5.killEntity(bosses[0], w5.unitsOf('player')[0]);
  w5.killEntity(bosses[1], w5.unitsOf('player')[0]);
  act5.campaign.tick();
  assert.equal(w5.campaignState.bonus.done, true, '4 分钟内击破敌方极地旗舰应完成支线悬赏');
  assert.ok(w5.superCd.player < cdBefore, '完成支线应缩短离子炮冷却');
  assert.equal(w5.campaignState.stage, 2, '击破双旗舰应触发极光破雪王牌航母增援进入阶段 2');

  // 全 6 幕英文零中文残留
  setLang('en');
  try {
    const HAS_CJK = /[\u4e00-\u9fff]/;
    for (const id of CAMPAIGN_ORDER) {
      const m = CAMPAIGN_MISSIONS[id];
      for (const s of [m.act, m.name, m.bonusDesc, ...m.stages]) {
        assert.ok(!HAS_CJK.test(locText(s)), `战役 ${id} 英文翻译残留中文: ${s} -> ${locText(s)}`);
      }
    }
  } finally {
    setLang('zh');
  }
});

test('零服务器 WebRTC P2P 信令编解码、?p2p= 邀请链接、双端锁步回合配对与断线 AI 接管', async () => {
  const token = encodeP2pSignal('FWP1', { sdp: 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n', hostName: '房主Alpha', config: { map: 'urban', preset: 'coop2v2' } });
  assert.ok(token.startsWith('FWP1:'));
  const inviteUrl = buildP2pInviteUrl(token, 'https://futurewar.game/play?foo=bar#top');
  assert.ok(inviteUrl.startsWith('https://futurewar.game/play?p2p='));
  assert.equal(extractP2pTokenFromUrl(inviteUrl), token);
  const decoded = decodeP2pSignal(inviteUrl);
  assert.equal(decoded.prefix, 'FWP1');
  assert.equal(decoded.payload.hostName, '房主Alpha');
  assert.equal(decoded.payload.config.map, 'urban');

  // 2v2 人机混编席位
  const seats = buildP2pSeats('coop2v2', 'Alpha', 'Bravo');
  assert.equal(seats.length, 4);
  assert.equal(seats.filter(s => s.role === 'human').length, 2);
  assert.equal(seats.filter(s => s.role === 'ai').length, 2);

  // 确定性锁步回合配对 + 校验和核验 + 断线接管
  const emitted = [];
  const syncEvents = [];
  const comb = createP2pTurnCombiner({
    localSide: 'player',
    peerSide: 'enemy',
    onTurn: pkt => emitted.push(pkt),
    onSyncStatus: info => syncEvents.push(info),
  });
  comb.submitLocal({ turn: 2, commands: [{ type: 'produce', item: 'power' }], checksum: { tick: 30, hash: 'ABCD1234' } });
  assert.equal(emitted.length, 0, '未收到对端回合前应保持锁步等待');
  comb.receivePeer({ turn: 2, commands: [{ type: 'produce', item: 'barracks' }], checksum: { tick: 30, hash: 'ABCD1234' } });
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].commands.length, 2);
  assert.deepEqual(syncEvents, [{ ok: true, tick: 30 }]);

  // 模拟对端断线：本地继续推进并自动下发对端 AI 接管指令
  comb.submitLocal({ turn: 3, commands: [] });
  comb.markPeerDropped();
  assert.equal(emitted.length, 2);
  assert.deepEqual(emitted[1].takeovers, ['enemy']);

  // 模拟双端 P2pClient 完整握手 + DataChannel 开局与回合互通
  const channels = [];
  function makeMockPC() {
    const pc = {
      iceGatheringState: 'complete',
      localDescription: null,
      remoteDescription: null,
      ondatachannel: null,
      createDataChannel(name) {
        const dc = { name, readyState: 'connecting', sent: [], send(d) { this.peer?.onmessage?.({ data: d }); }, close() { this.readyState = 'closed'; } };
        channels.push(dc);
        return dc;
      },
      async createOffer() { return { type: 'offer', sdp: 'v=0 mock-offer' }; },
      async createAnswer() { return { type: 'answer', sdp: 'v=0 mock-answer' }; },
      async setLocalDescription(d) { this.localDescription = d; },
      async setRemoteDescription(d) { this.remoteDescription = d; },
      close() {},
    };
    return pc;
  }
  let hostStarted = null, guestStarted = null;
  const host = new P2pClient({ onMatchStart: p => { hostStarted = p; } }, { createPeerConnection: makeMockPC });
  const guest = new P2pClient({ onMatchStart: p => { guestStarted = p; } }, { createPeerConnection: makeMockPC });

  const { token: offerTok } = await host.createHostOffer({ name: 'HostA', preset: 'coop2v2', map: 'arctic' });
  const { answerToken } = await guest.acceptOfferCreateAnswer(offerTok, 'GuestB');
  await host.applyGuestAnswer(answerToken);
  // 模拟底层 WebRTC 数据通道建链完成
  const hostDc = channels[0];
  const guestDc = { name: hostDc.name, readyState: 'open', send(d) { hostDc.onmessage?.({ data: d }); }, close() {} };
  hostDc.peer = guestDc;
  hostDc.readyState = 'open';
  guest.pc.ondatachannel({ channel: guestDc });
  hostDc.onopen();
  guestDc.onopen();

  assert.equal(host.state, 'connected');
  assert.equal(guest.state, 'connected');
  assert.equal(host.startMatch(777888), true);
  assert.equal(hostStarted?.seed, 777888);
  assert.equal(guestStarted?.seed, 777888);
  assert.equal(hostStarted?.localSide, 'player');
  assert.equal(guestStarted?.localSide, 'enemy');
  assert.equal(guestStarted?.config.map, 'arctic');
  host.disconnect();
  guest.disconnect();

  // DOM 完整性断言
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const id of ['lanTabP2p', 'lanTabWs', 'lanP2pPane', 'p2pHostBtn', 'p2pCopyLinkBtn', 'p2pJoinBtn', 'p2pStartBtn']) {
    assert.ok(html.includes(`id="${id}"`), `index.html 应包含 P2P 控件 #${id}`);
  }
});
