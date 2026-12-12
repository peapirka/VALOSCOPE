'use strict';

// core/replay-geo.js 的护栏：这一层的每个数都要能被一句话讲清口径，
// 所以单测锁的是「口径」，不是具体数字。
//   1. 阵亡 = 位置流提前停住且本回合不回来；复活式的短暂停，不算。
//   2. 队伍 = 整场固定，换边不换队友；某回合聚类标签翻转不能把人分到对面。
//   3. 交火 = 准星压在敌方头部 12° 内、至少 250ms；差一点点不算。
//   4. 非人类角色（技能体）帧数少，不能算进十人。

const test = require('node:test');
const assert = require('node:assert');
const geo = require('./replay-geo.js');

const D = Math.PI / 180;

/** 造一帧。yaw/pitch 用「度」传，内部按弧度存，跟解析器一致。 */
function mk(guid, ft, x, y, z, yawDeg, pitchDeg) {
  return { guid, ft, x, y, z, yaw: yawDeg * D, pitch: pitchDeg * D };
}

/** 在 [t0,t1] 上按 20Hz 造一段静止帧。 */
function still(guid, t0, t1, x, y, yawDeg, pitchDeg = 0, z = 0) {
  const out = [];
  for (let t = t0; t <= t1 + 1e-9; t += 0.05) out.push(mk(guid, t, x, y, z, yawDeg, pitchDeg));
  return out;
}

const W = [{ index: 1, startMs: 0, combatStartMs: 30000, combatEndMs: 90000, endMs: 95000 }];

test('阵亡：位置流在回合中段停住且本回合不再出现，才算阵亡', () => {
  const frames = geo.indexFrames([
    ...still('a', 30, 55, 0, 0, 0),          // 55s 停 → 阵亡
    ...still('b', 30, 95, 100, 0, 0),        // 活到最后
    ...still('c', 30, 40, 200, 0, 0),        // 40s 停，但 70s 回来（换弹式抖动）→ 不算
    ...still('c', 70, 95, 200, 0, 0),
  ]);
  const deaths = geo.deriveDeaths(frames, W, ['a', 'b', 'c']);
  assert.deepEqual(deaths.map((d) => d.guid), ['a']);
  assert.ok(deaths[0].t >= 54.9 && deaths[0].t <= 55.1);
  // 最后停在本回合结束那一刻的不算阵亡
  assert.equal(deaths.some((d) => d.guid === 'b'), false);
});

test('阵亡：位置流只在最后 4s 内断掉，不判阵亡（结算阶段本来就不发帧）', () => {
  const frames = geo.indexFrames([...still('a', 30, 92, 0, 0, 0)]);
  assert.equal(geo.deriveDeaths(frames, W, ['a']).length, 0);
});

test('队伍：换边/聚类标签翻转都不改队友，整场固定五人', () => {
  // 四个队友在左下角，五个敌人在右上角；第二回合把两拨人的坐标整体对调
  const moves = [];
  const mates = ['s', 'm1', 'm2', 'm3', 'm4'];
  const foes = ['e1', 'e2', 'e3', 'e4', 'e5'];
  mates.forEach((g, i) => moves.push(...still(g, 1, 2, 0, i * 50, 0)));
  foes.forEach((g, i) => moves.push(...still(g, 1, 2, 4000, i * 50, 0)));
  mates.forEach((g, i) => moves.push(...still(g, 101, 102, 4000, i * 50, 0)));
  foes.forEach((g, i) => moves.push(...still(g, 101, 102, 0, i * 50, 0)));
  const windows = [
    { index: 1, startMs: 0, combatStartMs: 1000, endMs: 100000 },
    { index: 2, startMs: 100000, combatStartMs: 101000, endMs: 200000 },
  ];
  const frames = geo.indexFrames(moves);
  const t = geo.teamSets(frames, windows, [...mates, ...foes], 's');
  assert.deepEqual(t.mates.sort(), ['m1', 'm2', 'm3', 'm4']);
  assert.deepEqual(t.theirs.sort(), ['e1', 'e2', 'e3', 'e4', 'e5']);
});

// 两队各自紧成一团：我方在 x=0，敌方在 x=5000；单个敌人交战时会移动，
// 这样分队取点的时刻（回合开始 +2s）看到的仍是两团，不会被交火位置带偏。
function squadMoves(extra) {
  const moves = [];
  moves.push(...still('self', 1, 30, 0, 0, 0, 0));
  ['m1', 'm2', 'm3', 'm4'].forEach((g, i) => moves.push(...still(g, 1, 30, 0, 300 + i * 100, 0, 0)));
  ['e2', 'e3', 'e4', 'e5'].forEach((g, i) => moves.push(...still(g, 1, 30, 5000, 300 + i * 100, 0, 0)));
  moves.push(...extra);
  return moves;
}

test('交火：准星压在敌方头部 12° 内满 250ms 才算一段，偏出去就不算', () => {
  const windows = [{ index: 1, startMs: 0, combatStartMs: 1000, combatEndMs: 30000, endMs: 31000 }];
  const moves = squadMoves([
    ...still('e1', 1, 5, 5000, 0, 0, 0),
    ...still('e1', 6, 30, 1000, 0, 0, 0),   // 6s 起走到正前方 10m
  ]);
  const g = geo.buildGeo({ moves, roundWindows: windows, selfGuid: 'self' });
  assert.equal(g.ok, true);
  assert.ok(g.teams.mates.indexOf('e1') < 0, '敌人不能被分进我方');
  assert.ok(g.engage.total >= 1, '正前方 10m 的敌人应该算一段交火');
  const e = g.engage.entries[0];
  assert.ok(Math.abs(e.errYaw) <= 1, '正对时 yaw 偏差应该接近 0');
  assert.ok(e.distance > 9 && e.distance < 11, '距离应按厘米换算成米');

  // 敌人挪到侧面 60°：超出 12° 门限，不该再算交火
  const away = squadMoves([
    ...still('e1', 1, 5, 5000, 0, 0, 0),
    ...still('e1', 6, 30, 500, 1000, 0, 0),
  ]);
  const g2 = geo.buildGeo({ moves: away, roundWindows: windows, selfGuid: 'self' });
  assert.equal(g2.engage.total, 0);
});

test('交火：已阵亡的敌人不再计入（倒地后的残留帧不算目标）', () => {
  const windows = [{ index: 1, startMs: 0, combatStartMs: 1000, combatEndMs: 30000, endMs: 31000 }];
  const moves = squadMoves([
    ...still('e1', 1, 1, 1000, 0, 0, 0),    // 开战瞬间就没帧了
  ]);
  const g = geo.buildGeo({ moves, roundWindows: windows, selfGuid: 'self' });
  assert.equal(g.engage.total, 0, '唯一在正前方的敌人已死，不该有交火段');
  assert.ok(g.deaths.some((d) => d.guid === 'e1'));
});

test('pitch 符号：数据里正数是抬头时，拟合结果应为 +1', () => {
  const windows = [{ index: 1, startMs: 0, combatStartMs: 1000, combatEndMs: 30000, endMs: 31000 }];
  const moves = [];
  // 敌人在上方 200cm、水平 500cm → 需要抬头约 22°，self 的 pitch 也给 +22
  moves.push(...still('self', 1, 30, 0, 0, 0, 22, 0));
  moves.push(...still('e1', 1, 30, 500, 0, 0, 0, 200));
  ['m1', 'm2', 'm3', 'e2'].forEach((g, i) => moves.push(...still(g, 1, 30, 3000 + i * 100, 0, 0, 0, 0)));
  const frames = geo.indexFrames(moves);
  const fit = geo.fitPitchSign(frames, 'self', ['e1', 'e2'], windows);
  assert.equal(fit.sign, 1);
  assert.equal(fit.fitted, true);
});
