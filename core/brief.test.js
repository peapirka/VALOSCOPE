'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('./brief.js');
const { analyzeReplay } = require('./replay.js');
const { buildDemoReplay } = require('./replay-demo.js');
const { baselineFrom, baselineLabel } = require('./baseline.js');

function demoBrief(options = {}) {
  return B.buildBrief(analyzeReplay(buildDemoReplay()), options);
}

test('首屏 5 项齐全，且全是可核对的数', () => {
  const b = demoBrief();
  assert.ok(b.headline.text.length >= 8, '一句话诊断');
  assert.ok(b.score.value > 0 && b.score.value <= 100, '总分');
  assert.ok(b.topIssue && b.topIssue.title, '最严重的问题');
  assert.equal(b.evidence.length, 2, '证据必须正好 2 条');
  assert.ok(b.goal && b.goal.goal !== b.goal.current, '唯一目标要能变');
});

test('每条问题都拆成事实/推断/建议三型，事实带回合锚点', () => {
  const b = demoBrief();
  assert.ok(b.topIssue.fact.text);
  assert.ok(b.topIssue.fact.anchors.length >= 1, '事实必须能定位到回合');
  assert.ok(b.topIssue.fact.anchors.every((a) => Number.isInteger(a.round) && a.round >= 1));
  assert.ok(b.topIssue.fact.dataId, '事实必须带数据 ID');
  assert.ok(b.topIssue.advice.text, '必须给建议');
  if (b.topIssue.inferred) assert.ok(b.topIssue.inferred.text);
});

test('证据与目标都指向已有指标，且数值与指标表一致', () => {
  const b = demoBrief();
  for (const e of b.evidence) {
    const m = b.metrics.find((x) => x.id === e.dataId);
    assert.ok(m, `证据 ${e.dataId} 必须在指标表里`);
    assert.equal(e.value, `${m.value}${m.unit || ''}`, '证据数字必须与指标同源');
    assert.ok(e.anchors.length >= 1, '证据要能跳回合');
  }
  const gm = b.metrics.find((x) => x.id === b.goal.dataId);
  assert.ok(gm, '目标必须指向指标');
  assert.equal(b.goal.current, gm.value, '目标当前值必须等于指标值');
});

test('每个指标都写清口径与人话，缺数据的不硬编', () => {
  const b = demoBrief();
  assert.ok(b.metrics.length >= 10);
  for (const m of b.metrics) {
    assert.ok(m.definition.length >= 12, `${m.label} 缺计算口径`);
    assert.ok(m.plain.length >= 6, `${m.label} 缺人话解释`);
    assert.ok(m.id && m.id.startsWith('D'), `${m.label} 缺数据 ID`);
    assert.notEqual(m.value, undefined);
  }
  // 没有历史对局的指标一律 null，不拿 0 冒充
  for (const m of b.metrics) {
    if (m.baseline !== null) assert.ok(Number.isFinite(Number(m.baseline)));
  }
});

test('补枪慢要给出原因，而不是只报百分比', () => {
  const b = demoBrief();
  const trade = b.metrics.find((m) => m.key === 'tradeRate');
  assert.ok(trade);
  assert.ok(trade.cause, '补枪率必须有因果解释');
  assert.match(trade.cause, /米|ms|机会|反应|距离/);
  const head = b.metrics.find((m) => m.key === 'headline');
  assert.ok(head.cause, '头线率必须解释偏高还是偏低');
  const over = b.metrics.find((m) => m.key === 'overshoot');
  assert.ok(over && over.cause, '大拉过冲要解释');
});

test('攻防各只留一个主问题，样本不足不下结论', () => {
  const b = demoBrief();
  assert.equal(b.sides.attack.rounds + b.sides.defense.rounds, b.rounds.length);
  for (const side of [b.sides.attack, b.sides.defense]) {
    if (side.status === 'thin') assert.equal(side.issue, null, '样本不足不能给结论');
    if (side.issue) {
      assert.ok(side.issue.fact.anchors.length >= 1, '分侧结论也要锚回合');
      assert.ok(side.issue.advice.text);
    }
  }
});

test('残局卡写清敌方位置、关键决策、做对与做错', () => {
  const b = demoBrief();
  assert.ok(b.clutches.length >= 1);
  const c = b.clutches[0];
  assert.ok(Number.isInteger(c.round));
  assert.ok(['bad', 'warn', 'good', 'muted'].includes(c.verdict.tone));
  assert.ok(c.decision.length > 0);
  assert.ok(c.right.length >= 1 && c.wrong.length >= 1);
  assert.ok(c.enemySeen.length >= 1 || /待核对/.test(c.enemyNote), '敌方位置要么给坐标，要么标待核对');
});

test('只突出少数回合：高光与致命各最多 2 个', () => {
  const b = demoBrief();
  const hl = b.rounds.filter((r) => r.flag === 'highlight').length;
  const ft = b.rounds.filter((r) => r.flag === 'fatal').length;
  assert.ok(hl <= 2 && ft <= 2, `高光 ${hl} / 致命 ${ft} 过多`);
  assert.ok(hl + ft >= 1, '至少要有一个重点回合');
});

test('录像确认不了的内容要列成待核对', () => {
  const b = demoBrief();
  assert.ok(b.unverified.length >= 2);
  assert.ok(b.unverified.some((t) => /语音|报点/.test(t)));
  assert.ok(b.unverified.some((t) => /技能/.test(t)));
});

test('空回放不抛错、也不编结论', () => {
  const b = B.buildBrief({}, {});
  assert.equal(b.score.value, null);
  assert.equal(b.topIssue, null);
  assert.equal(b.evidence.length, 0);
  assert.equal(b.metrics.length, 0);
  assert.ok(/无法分析|算不出/.test(b.headline.text));
});

test('有上一局时给出分数变化，没有就直说没有', () => {
  const b1 = demoBrief();
  const b2 = demoBrief({ previous: { value: b1.score.value - 5 } });
  assert.equal(b2.score.delta, 5);
  assert.match(b2.score.deltaNote, /\+5/);
  const b3 = demoBrief();
  assert.equal(b3.score.delta, null);
  assert.match(b3.score.deltaNote, /首次/);
});

test('近 10 场基线只算能对上的口径，缺样本留空', () => {
  const matches = Array.from({ length: 12 }, (_, i) => ({
    mode: 'competitive', outcome: i < 7 ? 'win' : 'loss',
    kills: 20 - i, deaths: 15, hs: 25 + i, adr: 140,
    startedAt: new Date(Date.UTC(2026, 11, 1 + i)).toISOString(),
  }));
  const base = baselineFrom(matches, 10);
  assert.equal(base.n, 10);
  assert.equal(base.scope, 'competitive');
  assert.ok(base.kd > 0);
  assert.equal(base.winRate, 50, '按时间倒序取最近 10 场，胜率应为 5/10');
  assert.ok(base.hs > 0);
  // ADR 只给了 12 场里 10 场？这里全有，故有值
  assert.ok(base.adr > 0);
  assert.equal(base.kast, null, 'KAST 没给就不能编');
});

test('基线样本不足 3 场时不拿一场当均值', () => {
  const base = baselineFrom([{ mode: 'competitive', outcome: 'win', kills: 20, deaths: 10, hs: 30 }], 10);
  assert.equal(base.n, 1);
  assert.equal(base.hs, null);
  assert.equal(base.kd, 2);
  assert.match(baselineLabel(base), /近 1 场/);
  assert.equal(baselineFrom([]).available, false);
});

test('有历史基线的指标必须带上对照值', () => {
  const { analyzeReplay: ar } = require('./replay.js');
  const { buildDemoReplay: demo } = require('./replay-demo.js');
  const view = ar(demo());
  const base = baselineFrom(Array.from({ length: 5 }, () => ({
    mode: 'competitive', outcome: 'win', kills: 18, deaths: 14, hs: 30, adr: 150,
    startedAt: '2026-12-01T00:00:00Z',
  })), 10);
  const b = B.buildBrief(view, { baseline: base });
  const kd = b.metrics.find((m) => m.key === 'kd');
  assert.equal(kd.baseline, Math.round((18 / 14) * 100) / 100);
  const hs = b.metrics.find((m) => m.key === 'hs');
  assert.equal(hs.baseline, 30);
  assert.equal(hs.status, 'ok');
});

// ---------------------------------------------------------------------------
// v1.37：攻防分开、归因、总分构成、待核对可标记
// ---------------------------------------------------------------------------
test('进攻复盘与防守复盘各一个核心问题、一条证据、一个可量化目标', () => {
  const b = demoBrief();
  for (const key of ['attack', 'defense']) {
    const s = b.sides[key];
    assert.equal(s.status, 'ok', `${key} 样本足够`);
    assert.ok(s.issue && s.issue.title, `${key} 必须有一个核心问题`);
    assert.ok(s.evidence.length >= 1, `${key} 必须给证据`);
    if (s.goal) {
      assert.notEqual(s.goal.current, s.goal.goal, `${key} 目标必须能变`);
      assert.ok(Number.isFinite(s.goal.current) && Number.isFinite(s.goal.goal));
      assert.match(s.goal.arithmetic, /[0-9]/, `${key} 目标要能数出来`);
      assert.ok(s.goal.dataId && s.goal.dataId.startsWith('D'), `${key} 目标要绑数据 ID`);
    }
  }
  // 证据里的数值必须等于这边统计出来的值，不能跟指标表打架
  const atk = b.sides.attack;
  const ev = atk.evidence.find((e) => e.label.includes('头线'));
  if (ev) assert.equal(ev.value, `${atk.stats.headRate}%`);
});

test('四个核心指标都要有归因结论，不能只罗列现象', () => {
  const b = demoBrief();
  const need = ['preaim', 'openWin', 'tradeDelay', 'tradeGap'];
  for (const key of need) {
    const m = b.metrics.find((x) => x.key === key);
    assert.ok(m, `${key} 指标要存在`);
    assert.ok(m.attribution, `${key} 必须有归因块`);
    assert.ok(m.attribution.rows.length >= 1, `${key} 归因要有拆解行`);
    assert.ok(m.attribution.conclusion.length >= 10, `${key} 归因要有一句结论`);
    assert.match(m.attribution.conclusion, /[0-9]/, `${key} 结论必须带数字`);
    assert.ok(m.attribution.dataId, `${key} 归因要绑数据 ID`);
  }
});

test('总分构成能拆到每一维，并说明和上一局差在哪', () => {
  const prev = {
    value: 55,
    parts: [
      { key: 'aim', label: '枪法', points: 12 },
      { key: 'trade', label: '交火', points: 20 },
      { key: 'economy', label: '经济', points: 12 },
      { key: 'utility', label: '道具', points: 11 },
    ],
  };
  const b = demoBrief({ previous: prev });
  const bd = b.score.breakdown;
  assert.ok(bd, '必须有构成对象');
  assert.equal(bd.parts.length, b.score.parts.length, '每一维都要列出');
  for (const p of bd.parts) {
    assert.ok(Number.isFinite(p.points), `${p.label} 要有贡献分`);
    assert.ok(p.weight >= 10 && p.weight <= 40, `${p.label} 权重要写成百分数`);
  }
  assert.ok(bd.deltaParts && bd.deltaParts.length, '要有涨跌来源');
  assert.ok(bd.deltaSource.length > 0);
  // 贡献分之和应约等于总分（四舍五入误差 ≤ 维度数）
  const sum = bd.parts.reduce((s, p) => s + p.points, 0);
  assert.ok(Math.abs(sum - b.score.value) <= bd.parts.length, `贡献和 ${sum} 应接近总分 ${b.score.value}`);
});

test('待核对未标记时依赖它的结论只能算「待核对」', () => {
  const b = demoBrief();
  assert.ok(b.pending.length >= 2);
  const gap = b.metrics.find((m) => m.key === 'tradeGap');
  assert.equal(gap.attribution.provisional, true, '补枪距离归因依赖「没有语音」，未核对前要标待核对');
  assert.equal(b.metrics.find((m) => m.key === 'preaim').attribution.provisional, false, '不相关的归因不该被连坐');
});

test('标记「无法核对」后，依赖它的结论必须撤下；标记「已核对」则解除', () => {
  const rejected = demoBrief({ checks: { U1: 'rejected' } });
  const gap = rejected.metrics.find((m) => m.key === 'tradeGap');
  assert.equal(gap.attribution.dropped, true, '被否决的归因要撤下');
  assert.ok(rejected.suppressed.length >= 1, '要说明撤下了什么');

  const confirmed = demoBrief({ checks: { U1: 'confirmed' } });
  const gap2 = confirmed.metrics.find((m) => m.key === 'tradeGap');
  assert.equal(gap2.attribution.provisional, false, '核对通过就该当定论');
  assert.equal(gap2.attribution.dropped, false);
});

test('每条结论都能追到指标表里的同一行（数据 ID 不悬空）', () => {
  const b = demoBrief();
  const ids = new Set(b.metrics.map((m) => m.id));
  const used = [
    b.headline.dataId,
    ...(b.topIssue ? b.topIssue.dataIds : []),
    ...b.evidence.map((e) => e.dataId),
    b.goal ? b.goal.dataId : null,
  ].filter(Boolean);
  for (const id of used) assert.ok(ids.has(id), `${id} 必须在指标表里`);
});

test('逐回合复盘：每回合都有一句小结，且与真实胜负、首杀、架点对得上', () => {
  const b = demoBrief();
  assert.equal(b.rounds.length, 8, '整场回合不能只留高光和致命');
  for (const r of b.rounds) {
    assert.ok(r.line && r.line.length >= 6, `第 ${r.round} 回合要有小结`);
    assert.ok(r.line.endsWith(r.win ? '赢下' : '丢掉'), `第 ${r.round} 回合小结的结论要和比分一致`);
    // 小结里的成分必须能在字段里找到来源，不能凭空写
    if (r.firstIsOurs) assert.ok(r.line.includes('我方先拿首杀') || r.line.includes('首死是你'));
    if (r.diedSelf) assert.ok(r.line.includes('你阵亡'));
    if (r.tradeChances > 0) assert.ok(r.line.includes(`补枪 ${r.trades}/${r.tradeChances}`));
    if (r.preAimed === true) assert.ok(r.line.includes('架好点'));
    if (r.preAimed === false) assert.ok(r.line.includes('没架好'));
  }
  const aimed = b.rounds.filter((r) => r.preAimed === true);
  const notAimed = b.rounds.filter((r) => r.preAimed === false);
  assert.ok(aimed.length + notAimed.length > 0, '至少要能判出一部分回合架没架好');
});

test('回合标签卡去掉「N 次开火」这种弱信息，只留能复盘的', () => {
  const b = demoBrief();
  for (const r of b.rounds) {
    assert.ok(r.chips.length >= 1, `第 ${r.round} 回合要有标签`);
    assert.ok(!r.chips.some((c) => /次开火/.test(c)), '开火次数不算复盘信息');
  }
  const all = b.rounds.flatMap((r) => r.chips);
  assert.ok(all.includes('首杀'), '要能看出谁拿的首杀');
  assert.ok(all.includes('残局 1v4') || all.some((c) => /^残局 1v\d+$/.test(c)), '残局要标出来');
});

test('急停指标：比例与分子分母自洽，且必须写清「算不出按键」的口径', () => {
  const b = demoBrief();
  const m = b.metrics.find((x) => x.key === 'counterStrafe');
  assert.ok(m, '必须有急停指标');
  const cs = B.buildBrief(analyzeReplay(buildDemoReplay()), {}).metrics.find((x) => x.key === 'counterStrafe');
  assert.ok(m.value > 0 && m.value <= 100, '成功率要在 0–100 之间');
  assert.match(m.definition, /速度/, '口径要写清楚是拿速度判的');
  assert.match(m.plain, /停/, '要有一句人话');
  // 分子分母必须能对上：停住数 ÷ 需要停的数
  const frac = (m.note.match(/(\d+)\/(\d+)/) || []);
  assert.equal(frac.length, 3, `${m.note} 应写成 停住/需要停`);
  const stopped = Number(frac[1]);
  const need = Number(frac[2]);
  assert.ok(Math.abs(m.value - (stopped / need) * 100) <= 0.5, `比例要和 ${stopped}/${need} 一致，实际 ${m.value}`);
});

test('急停归因：命中率差异要按「停稳 / 带速度」拆开，不只报一个数', () => {
  const b = demoBrief();
  const m = b.metrics.find((x) => x.key === 'counterStrafe');
  assert.ok(m.attribution, '要有归因块');
  assert.equal(m.attribution.dataId, 'D22');
  assert.ok(m.attribution.rows.length >= 2, '至少拆成停稳与带速度两档');
  const labels = m.attribution.rows.map((r) => r.label).join('|');
  assert.match(labels, /停稳后开火/);
  assert.match(labels, /带速度开火/);
  assert.match(m.attribution.conclusion, /[0-9]/, '结论必须带数字');
  assert.ok(m.attribution.anchors.length >= 1, '要能跳到具体那一枪');
  for (const a of m.attribution.anchors) {
    assert.ok(a.round >= 1 && Number.isFinite(a.atSec), '锚点要有回合号和回合内秒数');
  }
});
