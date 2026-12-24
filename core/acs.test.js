const test = require('node:test');
const assert = require('node:assert/strict');
const ACS = require('./acs');

const SUBJECT = 'ME';

function makeMatch(overrides = {}) {
  return {
    subject: SUBJECT,
    roundsWon: 10, roundsLost: 8,
    kills: 3, deaths: 2, assists: 2,
    adr: 150,
    roundLog: null,
    killEvents: null,
    raw: { raw: {}, detail: { players: [] } },
    ...overrides,
  };
}

test('killBase 按存活敌人数分档', () => {
  assert.equal(ACS.killBase(5), 150);
  assert.equal(ACS.killBase(4), 130);
  assert.equal(ACS.killBase(3), 110);
  assert.equal(ACS.killBase(2), 90);
  assert.equal(ACS.killBase(1), 70);
  assert.equal(ACS.killBase(0), 0);
  assert.equal(ACS.killBase(6), 150);
});

test('multiBonus 首杀不给，每多一杀 +50', () => {
  assert.equal(ACS.multiBonus(0), 0);
  assert.equal(ACS.multiBonus(1), 0);
  assert.equal(ACS.multiBonus(2), 50);
  assert.equal(ACS.multiBonus(3), 100);
});

test('officialAcs 只认明确 ACS 字段，不以 performanceScore/statsScore 冒充', () => {
  const m = makeMatch({
    raw: { raw: { performanceScore: 129, statsScore: 2324 }, detail: { players: [] } },
  });
  assert.equal(ACS.officialAcs(m), null);
  const m2 = makeMatch({ raw: { raw: { acs: 321 }, detail: {} } });
  assert.equal(ACS.officialAcs(m2), 321);
});

test('resolveAcs 官方原值优先于 legacy', () => {
  const m = makeMatch({
    raw: { raw: { acs: 300 }, detail: { players: [] } },
    roundLog: [{ round_num: 0, damage: 100, kills: 1, assists: 0 }],
    killEvents: [{ roundNum: 0, killer: SUBJECT, victim: 'X', team: 'Red', gametime: 1 }],
  });
  const r = ACS.resolveAcs(m);
  assert.equal(r.source, 'official');
  assert.equal(r.acs, 300);
  assert.equal(r.official, true);
});

test('replayKillBase 按击杀顺序递减存活敌人数', () => {
  const events = [
    { roundNum: 0, killer: SUBJECT, victim: 'a', team: 'Red', gametime: 100 },
    { roundNum: 0, killer: SUBJECT, victim: 'b', team: 'Red', gametime: 200 },
    { roundNum: 0, killer: SUBJECT, victim: 'c', team: 'Red', gametime: 300 },
  ];
  // 我方 Blue，敌方 Red。第一杀存活 5 敌=150，第二杀 4=130，第三杀 3=110，合计 390。
  const base = ACS.replayKillBase(events, SUBJECT, 'Blue');
  assert.equal(base.get(0).get(SUBJECT), 390);
});

test('legacyAcsFromRounds 逐回合复现：含伤害/击杀分档/多杀/助攻', () => {
  const m = makeMatch({
    roundsWon: 2, roundsLost: 0,
    roundLog: [
      { round_num: 0, damage: 500, kills: 2, assists: 1 },
      { round_num: 1, damage: 300, kills: 0, assists: 0 },
    ],
    killEvents: [
      { roundNum: 0, killer: SUBJECT, victim: 'a', team: 'Red', gametime: 100 },
      { roundNum: 0, killer: SUBJECT, victim: 'b', team: 'Red', gametime: 200 },
    ],
    scoreboard: [{ subject: SUBJECT, isSelf: 1, team: 'Blue' }],
  });
  // 回合0: 500 + (150+130) + 多杀50 + 助攻25 = 855
  // 回合1: 300 + 0 + 0 + 0 = 300
  // 合计 1155 / 2 回合 = 577.5 -> 578
  const r = ACS.resolveAcs(m);
  assert.equal(r.source, 'legacy-rounds');
  assert.equal(r.acs, 578);
  assert.equal(r.official, false);
});

test('legacyAcsFromRounds 缺事件时返回 null，交给 totals', () => {
  const m = makeMatch({
    roundLog: [{ round_num: 0, damage: 500, kills: 2, assists: 1 }],
    killEvents: [],
  });
  assert.equal(ACS.legacyAcsFromRounds(m), null);
});

test('legacyAcsFromTotals 无逐回合时用 totals 近似', () => {
  const m = makeMatch({
    roundsWon: 10, roundsLost: 8,
    kills: 10, assists: 4,
    raw: { raw: {}, detail: { players: [{ subject: SUBJECT, totalDamage: 2700, tripleKillCount: 1, quadraKillCount: 0 }] } },
  });
  // damage=2700, kills=10*110=1100, assists=4*25=100, multi=1*50=50 => 3950/18=219.4->219
  const r = ACS.resolveAcs(m);
  assert.equal(r.source, 'legacy-totals');
  assert.equal(r.acs, 219);
});

test('legacyAcsFromTotals 数据不可靠时留空，不瞎算', () => {
  // 回合数占位（1/0）或伤害缺失时返回 null。
  const badRounds = makeMatch({
    roundsWon: 1, roundsLost: 0, kills: 21, assists: 6,
    raw: { raw: {}, detail: { players: [{ subject: SUBJECT, totalDamage: 4246 }] } },
  });
  assert.equal(ACS.legacyAcsFromTotals(badRounds), null);
  const noDamage = makeMatch({
    roundsWon: 10, roundsLost: 8, kills: 25, assists: 2,
    raw: { raw: {}, detail: { players: [{ subject: SUBJECT, totalDamage: 0 }] } },
  });
  assert.equal(ACS.legacyAcsFromTotals(noDamage), null);
});

test('averageAcs 各场算术平均，不是按回合加权', () => {
  const matches = [
    { acs: 300, roundsWon: 10, roundsLost: 0 },
    { acs: 150, roundsWon: 2, roundsLost: 20 },
  ];
  // 算术平均 (300+150)/2 = 225；回合加权会是 (300*10+150*22)/32=196.9
  assert.equal(ACS.averageAcs(matches), 225);
});

test('averageAcs 忽略空值与零值', () => {
  assert.equal(ACS.averageAcs([{ acs: 200 }, { acs: null }, { acs: 0 }, {}]), 200);
  assert.equal(ACS.averageAcs([]), null);
});

test('不含下包/拆包/技能价值：这些字段不参与战斗分', () => {
  const m = makeMatch({
    roundsWon: 1, roundsLost: 0,
    plants: 5, defuses: 5,
    roundLog: [{ round_num: 0, damage: 100, kills: 0, assists: 0 }],
    killEvents: [],
  });
  const a = ACS.legacyAcsFromTotals(makeMatch({
    roundsWon: 10, roundsLost: 8, plants: 5, defuses: 5,
    kills: 0, assists: 0,
    raw: { raw: {}, detail: { players: [{ subject: SUBJECT, totalDamage: 1800 }] } },
  }));
  assert.equal(a.acs, 100);
  assert.equal(m.plants, 5);
});

test('officialAcs never mistakes a derived acsEstimated object for an official value', () => {
  const derived = { acs: 203.6, acsEstimated: true, raw: {} };
  const match = makeMatch({ raw: { raw: derived } });
  assert.equal(ACS.officialAcs(match), null);
  const official = makeMatch({ raw: { raw: { acs: 203.6 } } });
  assert.equal(ACS.officialAcs(official), 204);
});
