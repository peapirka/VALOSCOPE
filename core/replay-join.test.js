'use strict';

const test = require('node:test');
const assert = require('node:assert');
const J = require('./replay-join.js');

// 造一份「回放侧」的几何摘要：只要 survival.byRound 与 roundWindows 长度
function replayWith(deaths, rounds) {
  return {
    roundWindows: Array.from({ length: rounds }, (_, i) => ({ index: i + 1 })),
    geo: {
      ok: true,
      survival: {
        byRound: deaths.map((died, i) => ({ round: i, selfDied: Boolean(died), startMs: i * 100000 })),
      },
    },
  };
}

// 造一场战绩：roundLog 的 deaths 反向表达「本人这一回合死没死」
function matchWith(deaths, opts = {}) {
  return {
    id: opts.id || 'm1',
    map: opts.map || '隐世修所',
    startedAt: opts.startedAt || '2026-11-07T07:11:00.000Z',
    mode: 'competitive',
    kills: opts.kills ?? 18,
    deaths: opts.deaths ?? 9,
    assists: 7,
    hs: 25,
    adr: 178,
    kast: 94,
    acs: 285,
    firstKills: opts.firstKills ?? 0,
    outcome: 'win',
    roundLog: deaths.map((died, i) => ({
      round_num: i,
      kills: opts.killsPerRound ? opts.killsPerRound[i] || 0 : 0,
      deaths: died ? 1 : 0,
      damage: 100,
      is_win: i % 2,
      is_attack: i < 6 ? 0 : 1,
    })),
  };
}

const PATTERN = [1, 0, 1, 1, 0, 0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0, 0];

test('候选筛选：地图名与回合数都要对上，缺胜负标记的一律排除', () => {
  const rep = replayWith(PATTERN, 18);
  const good = matchWith(PATTERN);
  const wrongMap = matchWith(PATTERN, { map: '莲华古城' });
  const wrongRounds = matchWith(PATTERN.slice(0, 16));
  const noMarks = matchWith(PATTERN);
  noMarks.roundLog = noMarks.roundLog.map((r) => ({ ...r, is_win: undefined, is_attack: undefined }));
  const got = J.candidatesFor(rep, [good, wrongMap, wrongRounds, noMarks], '隐世修所');
  assert.equal(got.length, 1);
  assert.equal(got[0].id, 'm1');
});

test('指纹：回放侧与战绩侧逐回合比对，完全一致记 1', () => {
  const rep = J.replayDeathPattern(replayWith(PATTERN, 18).geo);
  const mat = J.matchDeathPattern(matchWith(PATTERN));
  assert.equal(J.agreementOf(rep, mat), 1);
});

test('指纹：错一回合，吻合率下降而不是照收', () => {
  const broken = PATTERN.slice();
  broken[3] = 0;
  const rep = J.replayDeathPattern(replayWith(broken, 18).geo);
  const mat = J.matchDeathPattern(matchWith(PATTERN));
  assert.ok(J.agreementOf(rep, mat) < 1);
  assert.ok(J.agreementOf(rep, mat) > 0.9);
});

test('对齐成功：唯一候选、指纹吻合，产出回合真值与整场统计', () => {
  const rep = replayWith(PATTERN, 18);
  rep.geo.survival.byRound = rep.geo.survival.byRound.map((r) => ({ ...r }));
  const res = J.buildJoin(rep, [matchWith(PATTERN, { killsPerRound: [0, 0, 0, 2, 0, 5] })], '隐世修所');
  assert.equal(res.ok, true);
  assert.equal(res.confidence, 'unique');
  assert.equal(res.agreement, 1);
  assert.equal(res.stats.kills, 18);
  assert.equal(res.stats.deaths, 9);
  assert.equal(res.stats.kd, 2);
  assert.equal(res.stats.headshotRate, 25);
  assert.equal(res.stats.adr, 178);
  assert.equal(res.rounds.length, 18);
  assert.equal(res.rounds[0].attack, false);
  assert.equal(res.rounds[17].attack, true);
  assert.equal(res.rounds[1].win, true);
  assert.equal(res.note.indexOf('隐世修所') >= 0, true);
});

test('对齐拒绝：两场指纹打平（分不清是哪一场）就不接', () => {
  const rep = replayWith(PATTERN, 18);
  const a = matchWith(PATTERN, { id: 'a' });
  const b = matchWith(PATTERN, { id: 'b' });
  const res = J.buildJoin(rep, [a, b], '隐世修所');
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'ambiguous');
});

test('对齐拒绝：指纹对不上（不是同一局）不接', () => {
  const other = PATTERN.map((x) => (x ? 0 : 1));
  const rep = replayWith(other, 18);
  const res = J.buildJoin(rep, [matchWith(PATTERN)], '隐世修所');
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'low-agreement');
});

test('对齐拒绝：没有同图同回合数的战绩，返回 no-candidate 而不是硬凑', () => {
  const rep = replayWith(PATTERN, 18);
  const res = J.buildJoin(rep, [matchWith(PATTERN, { map: '盐海矿镇' })], '隐世修所');
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'no-candidate');
  assert.equal(res.candidates, 0);
});

test('对齐拒绝：没有指纹（几何层没算出来）不出数', () => {
  const rep = { roundWindows: [{ index: 1 }], geo: { ok: false } };
  const res = J.buildJoin(rep, [matchWith([true])], '隐世修所');
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'no-fingerprint');
});

test('整场统计：死亡为 0 时 K/D 不除零', () => {
  const s = J.statsOf({ kills: 3, deaths: 0, roundLog: [] });
  assert.equal(s.kd, 3);
  const z = J.statsOf({ kills: 0, deaths: 0, roundLog: [] });
  assert.equal(z.kd, null);
});

test('回合真值：is_win/is_attack 的 0/1 要转成布尔，别把 0 当缺值', () => {
  const rows = J.roundsOf(matchWith(PATTERN));
  assert.equal(rows[0].win, false);
  assert.equal(rows[1].win, true);
  assert.equal(rows[0].attack, false);
  assert.equal(rows[17].attack, true);
});
