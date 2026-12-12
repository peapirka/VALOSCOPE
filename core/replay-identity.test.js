'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { resolveSelfSlot } = require('./replay-identity');

// 真实回放（国服 13.11）解出的十人槽位：三组名字（槽位序 / 账号 / 英雄）来自同一份 PlayerArray
const SLOTS = [
  { slot: 0, guid: '596', agent: '捷风', team: 'B' },
  { slot: 1, guid: '920', agent: '遐思', team: 'B' },
  { slot: 2, guid: '1024', agent: '霓虹', team: 'B' },
  { slot: 3, guid: '1346', agent: '壹决', team: 'B' },
  { slot: 4, guid: '1558', agent: '尚勃勒', team: 'B' },
  { slot: 5, guid: '708', agent: '遐思', team: 'A' },
  { slot: 6, guid: '816', agent: '黑梦', team: 'A' },
  { slot: 7, guid: '1116', agent: '钢锁', team: 'A' },
  { slot: 8, guid: '1240', agent: '寻路人', team: 'A' },
  { slot: 9, guid: '1452', agent: '不死鸟', team: 'A' },
];

const META = { timestamp: '2026-12-12T12:04:16.549Z' };

function board(teamA, teamB) {
  const mk = (rows, teamId) => rows.map((agent) => ({ agent, teamId, isSelf: false }));
  const a = mk(teamA, 'blue');
  const b = mk(teamB, 'red');
  return [...a, ...b];
}

function matchWithBoard(selfAgent, selfTeam, boardRows, startedAt = '2026-12-12T12:05:00.000Z') {
  const rows = boardRows.map((r) => ({ ...r, isSelf: r.agent === selfAgent && r.teamId === selfTeam }));
  return { id: 'm1', startedAt, agent: selfAgent, scoreboard: rows };
}

test('没有槽位直接拒绝', () => {
  const r = resolveSelfSlot({ slots: [], meta: META }, [{ id: 'x' }]);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no-slots');
});

test('没有战绩直接拒绝', () => {
  const r = resolveSelfSlot({ slots: SLOTS, meta: META }, []);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no-matches');
});

test('对局时间差太远不硬凑', () => {
  const m = matchWithBoard('捷风', 'blue', board(
    ['捷风', '遐思', '霓虹', '壹决', '尚勃勒'],
    ['遐思', '黑梦', '钢锁', '寻路人', '不死鸟'],
  ), '2026-12-10T08:00:00.000Z');
  const r = resolveSelfSlot({ slots: SLOTS, meta: META }, [m]);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'time-mismatch');
});

test('队伍 + 英雄唯一匹配：认出 slot 3', () => {
  // 我的队里五个英雄与回放 B 组一致，我在其中用「壹决」——同组只有一个人用
  const m = matchWithBoard('壹决', 'blue', board(
    ['捷风', '遐思', '霓虹', '壹决', '尚勃勒'],
    ['遐思', '黑梦', '钢锁', '寻路人', '不死鸟'],
  ));
  const r = resolveSelfSlot({ slots: SLOTS, meta: META }, [m]);
  assert.equal(r.ok, true);
  assert.equal(r.slot, 3);
  assert.equal(r.guid, '1346');
  assert.equal(r.confidence, 'high');
});

test('两队各有同一个英雄时，靠队伍区分（不会认成对面）', () => {
  // 遐思在两组都出现；我属于 A 组，所以应是 slot 5 而不是 slot 1
  const m = matchWithBoard('遐思', 'red', board(
    ['捷风', '遐思', '霓虹', '壹决', '尚勃勒'],
    ['遐思', '黑梦', '钢锁', '寻路人', '不死鸟'],
  ));
  const r = resolveSelfSlot({ slots: SLOTS, meta: META }, [m]);
  assert.equal(r.ok, true);
  assert.equal(r.slot, 5);
  assert.equal(r.guid, '708');
});

test('只有本人英雄、没有十人名单：全局唯一也能定，但只算中等置信', () => {
  const m = { id: 'm2', startedAt: '2026-12-12T12:05:00.000Z', agent: '壹决' };
  const r = resolveSelfSlot({ slots: SLOTS, meta: META }, [m]);
  assert.equal(r.ok, true);
  assert.equal(r.slot, 3);
  assert.equal(r.confidence, 'medium');
});

test('本人英雄在十人里出现两次且无队伍信息时，不猜', () => {
  const m = { id: 'm3', startedAt: '2026-12-12T12:05:00.000Z', agent: '遐思' };
  const r = resolveSelfSlot({ slots: SLOTS, meta: META }, [m]);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'agent-duplicated');
  assert.deepEqual(r.candidates.sort(), [1, 5]);
});

test('「未知英雄」占位符不参与比对', () => {
  // 本人那一行英雄没解出来时，不能拿占位符去撞任何槽位
  const rows = [
    ...board(['捷风', '遐思', '霓虹', '壹决', '尚勃勒'], ['遐思', '黑梦', '钢锁', '寻路人', '不死鸟']),
  ].map((r) => ({ ...r, isSelf: false }));
  rows[0].isSelf = true;
  rows[0].agent = '未知英雄';
  const m = { id: 'm4', startedAt: '2026-12-12T12:05:00.000Z', agent: '未知英雄', scoreboard: rows };
  const r = resolveSelfSlot({ slots: SLOTS, meta: META }, [m]);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'not-found');
});

test('多场候选时取时间最近的那场', () => {
  const far = matchWithBoard('捷风', 'blue', board(
    ['捷风', '遐思', '霓虹', '壹决', '尚勃勒'],
    ['遐思', '黑梦', '钢锁', '寻路人', '不死鸟'],
  ), '2026-12-12T09:00:00.000Z');
  const near = matchWithBoard('壹决', 'blue', board(
    ['捷风', '遐思', '霓虹', '壹决', '尚勃勒'],
    ['遐思', '黑梦', '钢锁', '寻路人', '不死鸟'],
  ), '2026-12-12T12:06:00.000Z');
  const r = resolveSelfSlot({ slots: SLOTS, meta: META }, [far, near]);
  assert.equal(r.ok, true);
  assert.equal(r.slot, 3);
});

test('回放没有时间戳时退化成英雄匹配，不因缺时间就罢工', () => {
  const m = { id: 'm5', startedAt: '2026-01-01T00:00:00.000Z', agent: '壹决' };
  const r = resolveSelfSlot({ slots: SLOTS, meta: {} }, [m]);
  assert.equal(r.ok, true);
  assert.equal(r.slot, 3);
});
