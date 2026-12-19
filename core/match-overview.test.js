'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('./analytics');

test('sideBreakdown 按攻守聚合逐回合真值', () => {
  const s = A.sideBreakdown({ roundLog: [
    { round_num: 0, is_attack: 1, kills: 2, deaths: 1, assists: 1, damage: 300 },
    { round_num: 1, is_attack: 1, kills: 1, deaths: 2, assists: 0, damage: 120 },
    { round_num: 2, is_attack: 0, kills: 3, deaths: 0, assists: 2, damage: 450 },
  ] });
  assert.equal(s.attack.rounds, 2);
  assert.equal(s.attack.kills, 3);
  assert.equal(s.attack.deaths, 3);
  assert.equal(s.attack.assists, 1);
  assert.equal(s.attack.damage, 420);
  assert.equal(s.attack.damagePerRound, 210);
  assert.equal(s.defense.rounds, 1);
  assert.equal(s.defense.kills, 3);
  assert.equal(s.defense.deaths, 0);
  assert.equal(s.defense.assists, 2);
  assert.equal(s.defense.damagePerRound, 450);
});

test('sideBreakdown 无逐回合数据时留空不猜', () => {
  const s = A.sideBreakdown({});
  assert.equal(s.attack.rounds, 0);
  assert.equal(s.attack.damagePerRound, null);
  assert.equal(s.defense.damagePerRound, null);
});

test('sideBreakdown 缺失值按 0 累加，不产生 NaN', () => {
  const s = A.sideBreakdown({ roundLog: [
    { is_attack: 1, kills: null, deaths: undefined, assists: '', damage: null },
    { is_attack: 0, kills: '2', deaths: 1, assists: 3, damage: '80' },
  ] });
  assert.ok(Number.isFinite(s.attack.kills));
  assert.equal(s.attack.kills, 0);
  assert.equal(s.defense.kills, 2);
  assert.equal(s.defense.damage, 80);
});

test('opponentsFromScoreboard 只取敌方，伤害用 totalDamage 真值', () => {
  const rows = A.opponentsFromScoreboard([
    { name: '我', isSelf: true, team: '我方', tier: 7, kills: 9, raw: { totalDamage: 1907 } },
    { name: '队友', team: '我方', tier: 10, kills: 28, raw: { totalDamage: 3000 } },
    { name: '敌人A', team: '敌方', tier: 7, kills: 2, deaths: 2, assists: 2, raw: { totalDamage: 570, statsScore: 900 } },
    { name: '敌人B', team: '敌方', tier: 11, kills: 1, deaths: 5, assists: 2, raw: { totalDamage: 415 } },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, '敌人A'); // 伤害降序
  assert.equal(rows[0].damage, 570);   // 不是 statsScore 900
  assert.equal(rows[0].rank, '青铜二');
  assert.equal(rows[1].rank, '白银三');
  assert.equal(rows[1].deaths, 5);
});

test('opponentsFromScoreboard 无敌方或非数组时返回空', () => {
  assert.deepEqual(A.opponentsFromScoreboard([]), []);
  assert.deepEqual(A.opponentsFromScoreboard(null), []);
});

test('duelOpponents 按逐回合击杀事件重算对位击杀/死亡', () => {
  const ME = 'me';
  const A1 = 'a1', A2 = 'a2';
  const match = {
    subject: ME,
    killEvents: [
      { killer: ME, victim: A1 }, { killer: ME, victim: A1 },
      { killer: A1, victim: ME }, { killer: A1, victim: ME }, { killer: A1, victim: ME },
      { killer: ME, victim: A2 }, { killer: A2, victim: ME },
      { killer: A1, victim: A2 }, // 对手之间互杀，不计入我对位
    ],
  };
  const sb = [
    { name: '我', isSelf: true, team: '我方', tier: 7, raw: { subject: ME } },
    { name: '敌人A', isSelf: false, team: '敌方', tier: 7, raw: { subject: A1 }, kills: 22, deaths: 9 },
    { name: '敌人B', isSelf: false, team: '敌方', tier: 11, raw: { subject: A2 }, kills: 15, deaths: 14 },
  ];
  const rows = A.duelOpponents(match, sb);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, '敌人A');
  assert.equal(rows[0].duelKills, 2);  // 我杀 A1 两次
  assert.equal(rows[0].duelDeaths, 3); // A1 杀我三次
  assert.equal(rows[1].duelKills, 1);
  assert.equal(rows[1].duelDeaths, 1);
  // 对位求和 = 我方总击杀/总死亡
  assert.equal(rows.reduce((n, r) => n + r.duelKills, 0), 3);
  assert.equal(rows.reduce((n, r) => n + r.duelDeaths, 0), 4);
  // 对位数据不是对手自身 K/D
  assert.notEqual(rows[0].duelKills, 22);
  assert.equal(rows[0].duelDeaths, 3);
});

test('duelOpponents 无逐回合事件时对位值留空，不返回 0 冒充真值', () => {
  const rows = A.duelOpponents({ subject: 'me' }, [
    { name: '敌人', team: '敌方', raw: { subject: 'e1' } },
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].duelKills, null);
  assert.equal(rows[0].duelDeaths, null);
});

test('duelOpponents 只取敌方，非数组返回空', () => {
  assert.deepEqual(A.duelOpponents({}, []), []);
  assert.deepEqual(A.duelOpponents({}, null), []);
  const rows = A.duelOpponents({ subject: 'me', killEvents: [] }, [
    { name: '我', isSelf: true, team: '我方' },
    { name: '队友', team: '我方' },
    { name: '敌人', team: '敌方' },
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, '敌人');
});

test('sortDuelOpponents 映射表头 key 到对位字段，null 排末尾', () => {
  const rows = [
    { name: '甲', tier: 9, duelKills: 2, duelDeaths: 3 },
    { name: '乙', tier: 21, duelKills: 4, duelDeaths: 1 },
    { name: '丙', tier: 7, duelKills: null, duelDeaths: null },
  ];
  assert.deepEqual(A.sortDuelOpponents(rows, { key: 'kills', dir: 'desc' }).map((r) => r.name), ['乙', '甲', '丙']);
  assert.deepEqual(A.sortDuelOpponents(rows, { key: 'kills', dir: 'asc' }).map((r) => r.name), ['甲', '乙', '丙']);
  assert.deepEqual(A.sortDuelOpponents(rows, { key: 'tier', dir: 'desc' }).map((r) => r.name), ['乙', '甲', '丙']);
  assert.deepEqual(A.sortDuelOpponents(rows, { key: 'deaths', dir: 'desc' }).map((r) => r.name), ['甲', '乙', '丙']);
  assert.deepEqual(A.sortDuelOpponents(rows, { key: 'name', dir: 'asc' }).map((r) => r.name), ['乙', '丙', '甲'].sort((a, b) => a.localeCompare(b, 'zh')));
  assert.deepEqual(A.sortDuelOpponents(rows, { key: null }).map((r) => r.name), ['甲', '乙', '丙']);
  assert.deepEqual(rows.map((r) => r.name), ['甲', '乙', '丙']); // 原数组不变
});

test('sortScoreboard 数值列升降序且返回新数组', () => {
  const rows = [
    { name: '甲', kills: 10, deaths: 5, acs: 200, agent: '捷风' },
    { name: '乙', kills: 20, deaths: 4, acs: 300, agent: '星礈' },
    { name: '丙', kills: 5, deaths: 0, acs: 100, agent: '贤者' },
  ];
  const desc = A.sortScoreboard(rows, { key: 'kills', dir: 'desc' });
  assert.deepEqual(desc.map((p) => p.name), ['乙', '甲', '丙']);
  assert.deepEqual(A.sortScoreboard(rows, { key: 'kills', dir: 'asc' }).map((p) => p.name), ['丙', '甲', '乙']);
  // 丙 0 死亡，KD 按击杀数 5 计，高于甲的 2
  assert.deepEqual(A.sortScoreboard(rows, { key: 'kd', dir: 'desc' }).map((p) => p.name), ['乙', '丙', '甲']);
  assert.deepEqual(A.sortScoreboard(rows, { key: null }).map((p) => p.name), ['甲', '乙', '丙']);
  assert.notEqual(desc, rows);
  assert.deepEqual(rows.map((p) => p.name), ['甲', '乙', '丙']); // 原数组不变
});

test('sortScoreboard 文本列按中文排序', () => {
  const rows = [{ name: '张三' }, { name: '李四' }, { name: '阿南西' }];
  const asc = A.sortScoreboard(rows, { key: 'name', dir: 'asc' });
  assert.deepEqual(asc.map((p) => p.name), [...rows.map((p) => p.name)].sort((a, b) => a.localeCompare(b, 'zh')));
});
