'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('./replay.js');
const { buildDemoReplay } = require('./replay-demo.js');

test('normalizeReplay 补齐缺字段并且不丢真值', () => {
  const v = R.normalizeReplay({
    meta: { source: 'file', map: 'Bind' },
    players: [{ guid: 'a', name: '甲', team: 'A', isSelf: true }],
    shots: [{ guid: 'a', t: 100, hit: true }],
  });
  assert.equal(v.meta.source, 'file');
  assert.equal(v.meta.map, 'Bind');
  assert.equal(v.selfGuid, 'a');
  assert.equal(v.shots.length, 1);
  assert.equal(v.shots[0].hit, true);
  assert.deepEqual(v.kills, []);
  assert.deepEqual(v.moves, []);
});

test('num 显式排除 null/undefined/空串', () => {
  assert.equal(R.num(null), null);
  assert.equal(R.num(undefined), null);
  assert.equal(R.num(''), null);
  assert.equal(R.num('12.5'), 12.5);
  assert.equal(R.num('abc'), null);
});

test('angleDeltaDeg 取最短方向', () => {
  assert.equal(R.angleDeltaDeg(350, 10), -20);
  assert.equal(R.angleDeltaDeg(10, 350), 20);
  assert.equal(R.angleDeltaDeg(null, 10), null);
});

test('crosshairHeightAt 用 pitch 反推准星高度', () => {
  const h = R.crosshairHeightAt(0, 10);
  assert.ok(h !== null && Math.abs(h - R.EYE_HEIGHT) < 0.001);
  const down = R.crosshairHeightAt(0.1, 10);
  assert.ok(down < h, 'pitch 为正朝下，高度应降低');
  assert.equal(R.crosshairHeightAt(null, 10), null);
});

test('无视角时不产出准星类假数据', () => {
  const v = R.analyzeReplay({
    meta: { source: 'file' },
    players: [{ guid: 'a', isSelf: true, team: 'A' }, { guid: 'b', team: 'B' }],
    moves: [{ guid: 'a', t: 0, x: 0, y: 0 }],
    shots: [{ guid: 'a', t: 100 }],
    rounds: [{ index: 0, is_win: 1 }],
  });
  assert.equal(v.aim.available, false);
  assert.equal(v.aim.headLineRate, null);
  assert.equal(v.aim.flickSize, null);
  assert.ok(v.aim.note && v.aim.note.includes('视角'));
});

test('演示回放能跑出完整分析且各项数值有限', () => {
  const demo = buildDemoReplay();
  const v = R.analyzeReplay(demo);
  assert.equal(v.meta.source, 'demo');
  assert.ok(v.samples.moves > 100, '移动帧数量应充足');
  assert.ok(v.samples.shots > 10, '开火样本应充足');
  assert.equal(v.aim.available, true, '演示数据带视角');
  assert.ok(v.aim.entries.length > 0);
  assert.ok(v.aim.samples > 0, '应至少有一个可算的准星误差样本');
  okFinite(v.aim.crosshairErrorAbs);
  okFinite(v.aim.headLineRate);
  okFinite(v.aim.flickSize);
  okFinite(v.aim.overshootRate);
  okFinite(v.aim.preAimRate);
});

test('contactProfile 能识别首杀/首死与 Trade', () => {
  const replay = R.normalizeReplay({
    players: [
      { guid: 'a', team: 'A', isSelf: true },
      { guid: 'b', team: 'A' },
      { guid: 'x', team: 'B' },
      { guid: 'y', team: 'B' },
    ],
    rounds: [{ index: 0, startMs: 0, endMs: 100000 }],
    // a 击杀 x（首杀），随后 x 的队友 y 击杀 a，再由 b 换掉 y → 我方一次 Trade 机会且成功
    kills: [
      { t: 1000, killer: 'a', victim: 'x' },
      { t: 2000, killer: 'y', victim: 'a' },
      { t: 3000, killer: 'b', victim: 'y' },
    ],
  });
  const c = R.contactProfile(replay);
  assert.equal(c.firstKills, 1);
  assert.equal(c.firstDeaths, 0, '首杀是我方，不算首死');
  assert.equal(c.tradeChances, 1);
  assert.equal(c.trades, 1);
  assert.equal(c.tradeDelay, 1000);
});

test('clutchProfile 识别 1v2 残局与下包守点判定', () => {
  const replay = R.normalizeReplay({
    players: [
      { guid: 'a', team: 'A', isSelf: true },
      { guid: 'b', team: 'A' }, { guid: 'c', team: 'A' }, { guid: 'd', team: 'A' }, { guid: 'e', team: 'A' },
      { guid: 'x', team: 'B' }, { guid: 'y', team: 'B' }, { guid: 'z', team: 'B' },
    ],
    rounds: [{ index: 0, side: 'attack', win: true, startMs: 0, endMs: 60000 }],
    kills: [
      { t: 5000, killer: 'x', victim: 'b' },
      { t: 6000, killer: 'x', victim: 'c' },
      { t: 7000, killer: 'x', victim: 'd' },
      { t: 8000, killer: 'y', victim: 'e' },
      { t: 9000, killer: 'x', victim: 'x' }, // 无效自杀，忽略
    ],
    bomb: [{ t: 12000, action: 'plant', guid: 'a' }],
  });
  const c = R.clutchProfile(replay);
  assert.equal(c.total, 1);
  const found = c.found[0];
  assert.equal(found.enemies, 5, '四个队友阵亡、对手一个没死，应为 1v5');
  assert.equal(found.planted, true);
  assert.ok(['good', 'warn', 'bad', 'muted'].includes(found.verdict.tone));
});

test('economyProfile 按消费分档并算各档胜率', () => {
  const replay = R.normalizeReplay({
    players: [{ guid: 'a', isSelf: true }],
    rounds: [
      { index: 0, startMs: 0, endMs: 1000, is_win: 1 },
      { index: 1, startMs: 2000, endMs: 3000, is_win: 0 },
      { index: 2, startMs: 4000, endMs: 5000, is_win: 1 },
    ],
    economy: [
      { t: 100, guid: 'a', spend: 5000 },
      { t: 2100, guid: 'a', spend: 1200 },
      { t: 4100, guid: 'a', spend: 0 },
    ],
  });
  const e = R.economyProfile(replay);
  assert.equal(e.fullBuy, 1);
  assert.equal(e.eco, 1);
  assert.equal(e.save, 1);
  assert.equal(e.fullBuyWin, 100);
  assert.equal(e.ecoWin, 0);
});

test('utilities 与 position 有基本输出', () => {
  const v = R.analyzeReplay(buildDemoReplay({ rounds: 3 }));
  assert.ok(v.utility.used > 0);
  assert.ok(Object.keys(v.utility.byKind).length > 0);
  assert.ok(v.position.samples > 0);
  assert.ok(v.position.cells.length > 0);
  assert.equal(v.rounds.length, 3);
});

test('analyzeReplay 输出的 targets 都有当前值与目标值', () => {
  const v = R.analyzeReplay(buildDemoReplay());
  for (const t of v.targets) {
    assert.ok(t.label && t.key);
    assert.ok(Object.prototype.hasOwnProperty.call(t, 'current'));
    assert.ok(Object.prototype.hasOwnProperty.call(t, 'goal'));
  }
});

function okFinite(n) {
  if (n === null) return;
  assert.ok(Number.isFinite(n), `期望有限数或 null，实际 ${n}: ${typeof n}`);
}
