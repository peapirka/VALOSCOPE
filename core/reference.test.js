'use strict';

// 基准线层测试：重点守三件事——方向别搞反、覆盖别漏项、没数据别硬编。

const test = require('node:test');
const assert = require('node:assert');

const R = require('./reference');
const B = require('./brief');

const ALL_IDS = ['D01', 'D02', 'D03', 'D04', 'D05', 'D06', 'D07', 'D08', 'D09', 'D10', 'D11',
  'D12', 'D13', 'D14', 'D15', 'D16', 'D17', 'D18', 'D19', 'D20', 'D21', 'D22'];

test('方向表覆盖全部 22 项，一个都不能少', () => {
  for (const id of ALL_IDS) {
    assert.ok(R.METRIC_DIRECTION[id], `${id} 缺方向定义`);
    assert.ok(['up', 'down', 'abs', 'range'].includes(R.METRIC_DIRECTION[id]), `${id} 方向值非法`);
  }
  assert.strictEqual(Object.keys(R.METRIC_DIRECTION).length, ALL_IDS.length);
});

test('分组把 22 项分完，不重不漏', () => {
  const seen = [];
  for (const g of R.METRIC_GROUPS) seen.push(...g.ids);
  assert.strictEqual(seen.length, ALL_IDS.length, '分组条目总数应等于 22');
  assert.strictEqual(new Set(seen).size, ALL_IDS.length, '有指标被分进两个组');
  for (const id of ALL_IDS) assert.ok(seen.includes(id), `${id} 没被分到任何组`);
});

test('方向判色：越低越好的指标，低了才算好', () => {
  const band = { low: 40, high: 52, unit: '%', basis: 'estimate' };
  const low = R.judge(35, band, 'down');
  const high = R.judge(60, band, 'down');
  assert.strictEqual(low.level, 'good', '过冲率 35% 应算好');
  assert.strictEqual(high.level, 'poor', '过冲率 60% 应算短板');
  const up = R.judge(60, band, 'up');
  assert.strictEqual(up.level, 'good', '越高越好的指标 60 应算好');
});

test('方向判色：垂直偏差带符号，按绝对值判', () => {
  const band = { low: 2, high: 4, unit: '°', basis: 'estimate' };
  // -6 度（偏高 6 度）与 +6 度（偏低 6 度）同样差
  assert.strictEqual(R.judge(-6, band, 'abs').level, 'poor');
  assert.strictEqual(R.judge(6, band, 'abs').level, 'poor');
  assert.strictEqual(R.judge(-1.2, band, 'abs').level, 'good');
});

test('区间型指标只看在不在带内', () => {
  const band = { low: 5, high: 9, unit: '次', basis: 'estimate' };
  assert.strictEqual(R.judge(7, band, 'range').level, 'good');
  assert.notStrictEqual(R.judge(2, band, 'range').level, 'good');
});

test('没有段位带就返回 none，绝不编一个对照出来', () => {
  for (const id of ['D07', 'D08', 'D13', 'D14', 'D20']) {
    assert.strictEqual(R.bandFor(id, 'plat'), null, `${id} 不该有段位带`);
    const ref = R.referenceFor(id, 3, null, 'plat');
    assert.strictEqual(ref.kind, 'none');
    assert.strictEqual(ref.value, null);
  }
});

test('段位键非法时回落到铂金，不返回 undefined', () => {
  const b = R.bandFor('D01', '这是瞎写的');
  assert.ok(b);
  assert.strictEqual(b.rank, 'plat');
  assert.ok(b.low < b.high);
});

test('参考带每条都有 basis，且只允许 public / estimate', () => {
  for (const [id, band] of Object.entries(R.REF_BANDS)) {
    if (!band) continue;
    assert.ok(['public', 'estimate'].includes(band.basis), `${id} basis 非法`);
    for (const rk of R.RANKS) {
      const range = band[rk.key];
      assert.ok(Array.isArray(range) && range[0] < range[1], `${id}/${rk.key} 区间不合法`);
    }
  }
});

test('自我历史：样本不足 3 局不给均值', () => {
  const archive = [
    { id: 'a', at: '2026-12-01', metrics: { D01: 30 } },
    { id: 'b', at: '2026-12-02', metrics: { D01: 40 } },
  ];
  const base = R.archiveBaseline(archive, {});
  assert.strictEqual(base.n, 2);
  assert.strictEqual(base.values.D01, undefined, '只有 2 局就给了均值，等于拿偶然当规律');
});

test('自我历史：3 局起给均值，并排除当前这一局', () => {
  const archive = [
    { id: 'a', at: '2026-12-01', metrics: { D01: 30 } },
    { id: 'b', at: '2026-12-02', metrics: { D01: 40 } },
    { id: 'c', at: '2026-12-03', metrics: { D01: 50 } },
    { id: 'now', at: '2026-12-04', metrics: { D01: 90 } },
  ];
  const base = R.archiveBaseline(archive, { currentId: 'now' });
  assert.strictEqual(base.values.D01, 40);
  assert.strictEqual(base.ranges.D01.n, 3);
});

test('自我对照优先于段位带', () => {
  const selfBase = { available: true, n: 5, scopeLabel: '近 5 局', values: { D09: 70 }, counts: { D09: 5 } };
  const ref = R.referenceFor('D09', 55, selfBase, 'plat');
  assert.strictEqual(ref.kind, 'self', '有自我历史就不该退到段位带');
  assert.strictEqual(ref.self.value, 70);
  // 补枪率 55% 低于自己历史 70%，应判短板
  assert.strictEqual(ref.level, 'poor');
});

test('自我对照：波动小于 5% 算持平，别把噪音标成进步', () => {
  const selfBase = { available: true, n: 5, scopeLabel: '近 5 局', values: { D09: 60 }, counts: { D09: 5 } };
  assert.strictEqual(R.referenceFor('D09', 61, selfBase, 'plat').level, 'fair');
  assert.strictEqual(R.referenceFor('D09', 75, selfBase, 'plat').level, 'good');
});

test('brief 接上基准线后，每条有带的指标都拿到 ref，且分组统计自洽', () => {
  const { analyzeReplay } = require('./replay');
  const { buildDemoReplay } = require('./replay-demo');
  const view = analyzeReplay(buildDemoReplay());
  const brief = B.buildBrief(view, { baseline: null, selfBase: null, rank: 'plat' });
  const withBand = brief.metrics.filter((m) => R.bandFor(m.id, 'plat'));
  assert.ok(withBand.length >= 12, '有段位带的指标不该这么少');
  for (const m of withBand) {
    assert.ok(m.ref && m.ref.kind === 'band', `${m.id} 没拿到段位对照`);
    assert.ok(['good', 'fair', 'poor'].includes(m.ref.level), `${m.id} level 非法`);
    assert.ok(m.ref.text.length > 4, `${m.id} 对照文案太短`);
  }
  const total = brief.refs.groups.reduce((s, g) => s + g.total, 0);
  assert.strictEqual(total, brief.metrics.length, '分组统计加起来应等于指标总数');
  assert.ok(brief.refs.groups.every((g) => g.poor >= 0 && g.good >= 0));
});
