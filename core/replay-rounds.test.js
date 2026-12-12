'use strict';
// 回合边界还原的单测。数据取自国服 13.09 真回放实测的相位序列，
// 把「30 秒买枪 / 战斗 / 7 秒结算」这套语义锁死，免得以后改动把相位理解拧回去。
const test = require('node:test');
const assert = require('node:assert');
const { deriveRounds, roundAt, PHASE } = require('./replay-rounds.js');

// 真实序列片段：相位 1、2 在开头瞬间结束，之后是稳定的 3(买枪)→4(战斗)→5(结算)→2(过渡)
function phaseSeq(rows) {
  return rows.map(([t, phase]) => ({ t, phase }));
}

test('按相位循环还原回合：买枪窗口、战斗窗口、结算窗口', () => {
  const phases = phaseSeq([
    [0.04, 1], [0.06, 2],
    [45.05, 3], [95.24, 4], [102.2, 5],
    [102.2, 2], [132.2, 3], [203.4, 4], [210.4, 5],
    [210.4, 2], [240.4, 3], [287.1, 4], [294.1, 5],
  ]);
  const { rounds } = deriveRounds(phases);
  assert.equal(rounds.length, 3);

  // 第一回合：起点退到买枪结束前 30 秒，战斗从 45.05 开始
  assert.equal(rounds[0].combatStartSec, 45.05);
  assert.equal(rounds[0].combatEndSec, 95.24);
  // 45.05 - 30 在浮点里是 15.049999999999997，按容差比
  assert.ok(Math.abs(rounds[0].startSec - 15.05) < 1e-9, `startSec=${rounds[0].startSec}`);
  assert.equal(rounds[0].endSec, 102.2);

  // 第二回合：起点是上一回合结算结束，买枪正好 30 秒，战斗 71.2 秒
  assert.equal(rounds[1].startSec, 102.2);
  assert.equal(rounds[1].combatStartSec, 132.2);
  assert.equal(rounds[1].buySec.toFixed(2), '30.00');
  assert.equal(rounds[1].combatSec.toFixed(2), '71.20');
  assert.equal(rounds[1].settleSec.toFixed(2), '7.00');

  // 第三回合顺延
  assert.equal(rounds[2].startSec, 210.4);
  assert.equal(rounds[2].combatStartSec, 240.4);
});

test('相位 6 记为半场换边时刻，且不打断回合计数', () => {
  const phases = phaseSeq([
    [0.06, 2], [30, 3], [90, 4], [97, 5],
    [97, 2], [127, 3], [187, 4], [194, 5],
    [194, 6], [194, 2], [224, 3], [284, 4], [291, 5],
  ]);
  const { rounds, halftimeMs } = deriveRounds(phases);
  assert.equal(rounds.length, 3);
  assert.equal(halftimeMs, 194);
});

test('没有买枪记录就不猜战斗窗口', () => {
  const phases = phaseSeq([[10, 4], [20, 4], [30, 4]]);
  const { rounds } = deriveRounds(phases);
  assert.equal(rounds.length, 0);
});

test('战斗时长为负（相位序错乱）的那一条丢掉，不硬凑', () => {
  const phases = phaseSeq([
    [0.06, 2], [30, 3], [90, 4], [97, 5],
    [97, 2], [300, 3], [200, 4], // 战斗结束早于开始
    [200, 5],
  ]);
  const { rounds } = deriveRounds(phases);
  assert.equal(rounds.length, 1);
  assert.equal(rounds[0].combatStartSec, 30);
});

test('空输入与非数组输入都返回空结果', () => {
  for (const input of [[], null, undefined, {}, 'x']) {
    const out = deriveRounds(input);
    assert.deepEqual(out.rounds, []);
    assert.equal(out.halftimeMs, null);
  }
});

test('乱序输入按时间排好再用', () => {
  const phases = phaseSeq([[203.4, 4], [0.06, 2], [132.2, 3], [45.05, 3], [95.24, 4]]);
  const { rounds } = deriveRounds(phases);
  assert.equal(rounds.length, 2);
  assert.ok(rounds[0].combatStartSec < rounds[1].combatStartSec);
  assert.equal(rounds[0].combatStartSec, 45.05);
  assert.equal(rounds[1].combatStartSec, 132.2);
});

test('roundAt 同时认秒字段与毫秒字段', () => {
  const secRounds = [{ index: 1, combatStartSec: 10, combatEndSec: 20 }];
  assert.equal(roundAt(secRounds, 15), 1);
  assert.equal(roundAt(secRounds, 9.9), 0);
  assert.equal(roundAt(secRounds, 20.1), 0);

  // vrf 层转成毫秒后的形状
  const msRounds = [{ index: 2, combatStartMs: 10000, combatEndMs: 20000 }];
  assert.equal(roundAt(msRounds, 15), 2);
  assert.equal(roundAt(msRounds, 5), 0);
});

test('roundAt 对坏数据返回 0 而不是抛错', () => {
  assert.equal(roundAt(null, 5), 0);
  assert.equal(roundAt([], 5), 0);
  assert.equal(roundAt([{ index: 1 }], 5), 0);
  assert.equal(roundAt([{ index: 1, combatStartSec: 1, combatEndSec: 2 }], NaN), 0);
});

test('PHASE 常量与相位语义一致', () => {
  assert.equal(PHASE.COMBAT, 4);
  assert.equal(PHASE.BUY, 3);
  assert.equal(PHASE.SETTLE, 5);
  assert.equal(PHASE.HALFTIME, 6);
});
