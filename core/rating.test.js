const test = require('node:test');
const assert = require('node:assert');
const A = require('./analytics');

const roleOf = () => '决斗';

function killEventsFor({ rounds = 24, fk = 0 } = {}) {
  const events = [];
  for (let r = 0; r < rounds; r += 1) {
    if (r < fk) events.push({ roundNum: r, killer: 'me', victim: `rival-${r}`, team: 'blue', gametime: 1 });
    else events.push({ roundNum: r, killer: 'rival-1', victim: 'rival-2', team: 'red', gametime: 1 });
  }
  return events;
}

function mkMatch(over = {}) {
  const rounds = over.rounds ?? 24;
  return {
    id: 'm1',
    mode: 'competitive',
    outcome: 'win',
    kills: 28,
    deaths: 13,
    assists: 5,
    acs: 340,
    adr: 225,
    kast: 92,
    hs: 25,
    rating: 280,
    roundsWon: Math.ceil(rounds / 2),
    roundsLost: Math.floor(rounds / 2),
    firstKills: 7,
    roundLog: [],
    killEvents: killEventsFor({ rounds, fk: 7 }),
    subject: 'me',
    startedAt: '2026-12-01T10:00:00.000Z',
    ...over,
  };
}

test('KAST 分段映射对上 75/85/92/97/100 五个锚点', () => {
  assert.strictEqual(Math.round(A.kastPoint(75)), 60);
  assert.strictEqual(Math.round(A.kastPoint(85)), 75);
  assert.strictEqual(Math.round(A.kastPoint(92)), 88);
  assert.strictEqual(Math.round(A.kastPoint(97)), 95);
  assert.strictEqual(Math.round(A.kastPoint(100)), 100);
  assert.ok(Math.abs(A.kastPoint(80) - 67.5) < 0.01);
  assert.strictEqual(A.kastPoint(null), null);
});

test('四个位置的维度权重各占 100%', () => {
  for (const role of ['决斗', '先锋', '控场', '哨卫']) {
    const w = A.POSITION_WEIGHTS[role];
    const sum = w.output + w.contact + w.participation + w.survival + w.conversion;
    assert.ok(Math.abs(sum - 1) < 1e-9, `${role} 权重和为 ${sum}`);
  }
});

test('稳定性：没有崩盘局给 90 以上，偶有一场给 70 左右', () => {
  const clean = Array.from({ length: 15 }, (_, i) => mkMatch({ id: `c${i}`, acs: 300 + (i % 3) * 4 }));
  const cClean = A.stabilityModel(clean);
  assert.strictEqual(cClean.crash, 0);
  assert.ok(cClean.score >= 90, `干净样本稳定性 ${cClean.score}`);

  const oneCrash = Array.from({ length: 15 }, (_, i) => mkMatch({ id: `o${i}`, acs: i === 0 ? 100 : 300 + (i % 3) * 4 }));
  const cOne = A.stabilityModel(oneCrash);
  assert.strictEqual(cOne.crash, 1);
  assert.strictEqual(cOne.score, 72);
});

test('稳定性：剔除掉线、挂机与异常短局', () => {
  const rows = [
    mkMatch({ id: 'short', rounds: 5, acs: 60 }),
    mkMatch({ id: 'afk', kills: 0, deaths: 0, assists: 0, acs: 90 }),
    ...Array.from({ length: 6 }, (_, i) => mkMatch({ id: `ok${i}`, acs: 280 })),
  ];
  const st = A.stabilityModel(rows);
  assert.strictEqual(st.excluded, 2);
  assert.strictEqual(st.count, 6);
});

test('决斗位高数据可以达到 S，且核心项门槛生效', () => {
  const strong = Array.from({ length: 15 }, (_, i) => mkMatch({ id: `s${i}`, acs: 340 + (i % 4) }));
  const model = A.recentPositionModel(strong, { roleOf });
  assert.strictEqual(model.position, '决斗');
  assert.ok(model.score >= 82, `总分 ${model.score}`);
  assert.ok(model.stability.score >= 70);
  assert.ok(model.core.pass, '首杀率应达标');
  assert.strictEqual(model.tier, 'S');
});

test('总分过线但核心项不达标时只给 A，并说明卡点', () => {
  const weakFirst = Array.from({ length: 15 }, (_, i) => mkMatch({
    id: `w${i}`, acs: 340 + (i % 4), firstKills: 3, killEvents: killEventsFor({ rounds: 24, fk: 3 }),
  }));
  const model = A.recentPositionModel(weakFirst, { roleOf });
  assert.ok(model.gate.total, `门槛总分 ${model.rawScore}`);
  assert.strictEqual(model.core.pass, false);
  assert.strictEqual(model.tier, 'A');
  assert.match(model.gateNote, /首杀率/);
});

test('哨卫不因首杀率低而被扣分：同数据换位置后核心项变成 DPR', () => {
  const rows = Array.from({ length: 15 }, (_, i) => mkMatch({ id: `r${i}`, acs: 250, adr: 170, firstKills: 1 }));
  const duelist = A.recentPositionModel(rows, { roleOf: () => '决斗' });
  const sentinel = A.recentPositionModel(rows, { roleOf: () => '哨卫' });
  assert.strictEqual(sentinel.core.key, 'dpr');
  assert.ok(sentinel.positionScore > duelist.positionScore, '同一份数据，哨卫口径应高于决斗口径');
});

test('缺失指标不补值，权重在可用维度间归一', () => {
  const rows = Array.from({ length: 15 }, (_, i) => mkMatch({
    id: `n${i}`, kast: 0, roundLog: [], killEvents: [],
  }));
  const model = A.recentPositionModel(rows, { roleOf, kastFallback: null });
  assert.ok(model.score !== null);
  assert.ok(model.dims.every((d) => d.score !== null));
  const weightSum = model.dims.reduce((s, d) => s + d.weight, 0);
  assert.ok(weightSum < 1, '缺失维度应被剔除，而不是补 0 分');
  assert.strictEqual(model.metrics.kast, null);
});

test('主位置按出场最多的职责判定', () => {
  const rows = [
    ...Array.from({ length: 8 }, (_, i) => mkMatch({ id: `d${i}`, agentRole: '决斗' })),
    ...Array.from({ length: 5 }, (_, i) => mkMatch({ id: `s${i}`, agentRole: '哨卫' })),
    ...Array.from({ length: 2 }, (_, i) => mkMatch({ id: `c${i}`, agentRole: '控场' })),
  ];
  const model = A.recentPositionModel(rows, {});
  assert.strictEqual(model.position, '决斗');
  assert.strictEqual(model.positionSamples, 8);
  assert.strictEqual(model.positionMix.length, 3);
});
