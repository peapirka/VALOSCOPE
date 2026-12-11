'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildDemoReplay } = require('./replay-demo.js');
const { analyzeReplay, num } = require('./replay.js');
const {
  COACH_STAGES, COACH_KB, coachNotes, roundStories, coachNum, coachPct,
} = require('./coach.js');

const demoView = () => analyzeReplay(buildDemoReplay());

test('知识库条目结构完整且 id 唯一', () => {
  const ids = new Set();
  for (const rule of COACH_KB) {
    assert.ok(rule.id, '每条规则要有 id');
    assert.ok(!ids.has(rule.id), `id 重复: ${rule.id}`);
    ids.add(rule.id);
    assert.ok(COACH_STAGES.includes(rule.stage), `阶段非法: ${rule.stage}`);
    assert.ok(['data', 'inferred', 'unknown'].includes(rule.confidence), `置信度非法: ${rule.id}`);
    assert.equal(typeof rule.test, 'function');
    assert.equal(typeof rule.claim, 'function');
    assert.equal(typeof rule.why, 'string');
    assert.ok(rule.why.length > 10, `why 太短: ${rule.id}`);
    assert.ok(rule.drill.length > 10, `drill 太短: ${rule.id}`);
    assert.equal(typeof rule.evidence, 'function');
  }
});

test('数值工具正确排除空值', () => {
  assert.equal(coachNum(null), null);
  assert.equal(coachNum(undefined), null);
  assert.equal(coachNum(''), null);
  assert.equal(coachNum('NaN'), null);
  assert.equal(coachNum('42.5'), 42.5);
  assert.equal(coachPct(33.333), 33.3);
});

test('教练点评能从演示回放生成、按严重度排序', () => {
  const c = coachNotes(demoView());
  assert.ok(c.notes.length >= 3, `点评太少: ${c.notes.length}`);
  for (let i = 1; i < c.notes.length; i += 1) {
    assert.ok(c.notes[i - 1].severity >= c.notes[i].severity, '未按严重度降序');
  }
  assert.ok(c.focus, '应有焦点点评');
  assert.equal(c.focus.severity, c.notes[0].severity);
  assert.equal(c.source, 'demo');
});

test('每条点评都带真值证据且主文案说人话', () => {
  const c = coachNotes(demoView());
  for (const n of c.notes) {
    assert.ok(Array.isArray(n.evidence) && n.evidence.length > 0, `${n.id} 缺证据`);
    for (const e of n.evidence) {
      assert.ok(e.label && e.value !== undefined, `${n.id} 证据字段不全`);
    }
    assert.ok(n.claim.length >= 12, `${n.id} 文案太短`);
    assert.ok(!/^\s*$/.test(n.claim));
  }
});

test('置信度统计与 coverage 一致', () => {
  const c = coachNotes(demoView());
  const sum = c.coverage.confirmed + c.coverage.inferred + c.coverage.unknown;
  assert.equal(sum, c.coverage.total);
  assert.equal(c.coverage.total, c.notes.length);
  assert.ok(c.disclaimer.length > 30, '应有口径说明');
});

test('回合叙事覆盖所有回合、带胜负', () => {
  const v = demoView();
  const stories = roundStories(v);
  assert.equal(stories.length, v.rounds.length);
  for (const s of stories) {
    assert.ok(s.story.includes('这分拿下') || s.story.includes('这分丢了'));
    assert.equal(typeof s.win, 'boolean');
    assert.ok(s.round >= 1);
  }
});

test('缺视角数据时头线/预瞄类规则不触发', () => {
  const raw = buildDemoReplay();
  // 抹掉视角字段，模拟解析器没捞到 yaw/pitch 的真实回放
  for (const m of raw.moves) { delete m.yaw; delete m.pitch; }
  for (const s of raw.shots) { delete s.yaw; delete s.pitch; }
  const v = analyzeReplay(raw);
  assert.equal(v.samples.viewAvailable, false);
  const c = coachNotes(v);
  const ids = c.notes.map((n) => n.id);
  assert.ok(!ids.includes('headline-height'), '无视角不该报头线');
  assert.ok(!ids.includes('preaim-first-duel'), '无视角不该报预瞄');
  assert.ok(!ids.includes('overshoot'), '无视角不该报过冲');
});

test('低期望残局会被点名', () => {
  // coach 是吃 view 的纯函数，直接构造最小 view 验证规则命中，不必硬凑击杀时间线
  const fake = {
    meta: { source: 'replay' },
    economy: {}, preAim: { angles: [] }, contact: {}, aim: { entries: [] },
    position: { deaths: [] },
    rounds: [],
    clutch: {
      total: 3, won: 0, winRate: 0, forcedDuels: 2, lateAggression: 1,
      found: [
        { round: 1, enemies: 3, timeLeftSec: 40, planted: false, verdict: { tone: 'bad', label: '低期望强开' } },
        { round: 4, enemies: 2, timeLeftSec: 12, planted: true, verdict: { tone: 'muted', label: '信息不足' } },
      ],
    },
  };
  const c = coachNotes(fake);
  const ids = c.notes.map((n) => n.id);
  assert.ok(ids.includes('clutch-low-expected'), '应点名低期望强开');
  assert.ok(ids.includes('clutch-late'), '应点名出手偏晚');
  assert.ok(ids.includes('clutch-unknown'), '信息不足应单列');
  const unknown = c.notes.find((n) => n.id === 'clutch-unknown');
  assert.equal(unknown.confidence, 'unknown');
  assert.ok(unknown.claim.includes('不下结论'));
});

test('信息不足的残局标注 unknown，不编结论', () => {
  const raw = buildDemoReplay();
  const round = raw.rounds[0];
  raw.kills.push({ t: round.startMs + 300, killer: 'enemy-1', victim: 'mate-1', weapon: 'Vandal', x: 0, y: 0, deathX: 0, deathY: 0, headshot: false });
  raw.kills.push({ t: round.startMs + 350, killer: 'enemy-2', victim: 'mate-2', weapon: 'Vandal', x: 0, y: 0, deathX: 0, deathY: 0, headshot: false });
  const v = analyzeReplay(raw);
  const c = coachNotes(v);
  const unknown = c.notes.find((n) => n.id === 'clutch-unknown');
  if (unknown) {
    assert.equal(unknown.confidence, 'unknown');
    assert.ok(unknown.claim.includes('不下结论'));
  }
});

test('空回放不抛错、给空点评', () => {
  const c = coachNotes(analyzeReplay({}));
  assert.equal(c.notes.length, 0);
  assert.equal(c.focus, null);
  assert.equal(c.coverage.total, 0);
});
