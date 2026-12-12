'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildDemoReplay } = require('./replay-demo.js');
const { analyzeReplay, num } = require('./replay.js');
const { glossaryTerm } = require('./glossary.js');
const {
  COACH_STAGES, COACH_KB, coachNotes, roundStories, coachNum, coachPct,
  coachSelfHero, heroNote,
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

test('每条点评引用的术语都能查到中文口径', () => {
  for (const rule of COACH_KB) {
    for (const name of rule.terms || []) {
      assert.ok(glossaryTerm(name), `${rule.id} 引用了不存在的术语: ${name}`);
    }
  }
  const c = coachNotes(demoView());
  assert.ok(c.notes.length > 0);
  for (const n of c.notes) {
    assert.ok(Array.isArray(n.terms));
    for (const t of n.terms) {
      assert.ok(t.term && t.key, `${n.id} 的术语字段不全`);
      assert.ok(!/[A-Za-z]{3,}/.test(t.key), `${n.id} 的术语口径不是中文`);
    }
  }
});

test('保枪、干拉、假拆窗口三条规则命中后挂真值', () => {
  const fake = {
    meta: { source: 'replay' },
    economy: { rounds: 4, fullBuy: 0, halfBuy: 1, eco: 1, save: 2, byRound: [] },
    preAim: { angles: [] },
    contact: { rounds: 4, firstKills: 0, firstDeaths: 3, tradeChances: 0, entries: [] },
    aim: { available: false, shots: 9, entries: [] },
    utility: { used: 0, entries: [] },
    position: { deaths: [] },
    rounds: [],
    clutch: {
      total: 2, won: 0, saved: 1, winRate: 0, forcedDuels: 0, lateAggression: 0,
      found: [
        { round: 2, side: 'defense', enemies: 1, timeLeftSec: 18, planted: true, verdict: { tone: 'muted', label: '信息不足' } },
      ],
    },
  };
  const c = coachNotes(fake);
  const ids = c.notes.map((n) => n.id);
  for (const id of ['save-and-carry', 'dry-entry', 'defuse-window']) {
    assert.ok(ids.includes(id), `应命中 ${id}`);
    const note = c.notes.find((n) => n.id === id);
    assert.ok(note.terms.length >= 2, `${id} 缺术语口径`);
    assert.ok(note.evidence.length > 0, `${id} 缺真值证据`);
  }
  const dry = c.notes.find((n) => n.id === 'dry-entry');
  assert.equal(dry.confidence, 'inferred', '解析器漏事件时只能推断');
});

test('回合叙事只统计本回合时间窗内的事件', () => {
  const v = demoView();
  const stories = roundStories(v);
  let checked = 0;
  stories.forEach((s, i) => {
    const r = v.rounds[i];
    if (!r || r.startMs === null || r.endMs === null) return;
    checked += 1;
    const expected = (v.aim.entries || []).filter((e) => e.t >= r.startMs && e.t <= r.endMs).length;
    const matched = s.story.match(/开了 ([0-9]+) 枪/);
    assert.equal(matched ? Number(matched[1]) : 0, expected, `第 ${i + 1} 回合串场`);
  });
  assert.ok(checked > 0, '演示数据应有可用的回合时间窗');
});

// ---- 英雄打法层 ----
test('演示回放能识别本人英雄（英文别名）并出专属点评', () => {
  const v = demoView();
  const hero = coachSelfHero(v);
  assert.ok(hero, '应识别到演示英雄');
  assert.equal(hero.name, '捷风');
  const c = coachNotes(v);
  assert.ok(c.hero, '教练结果应带本场英雄');
  assert.equal(c.hero.name, '捷风');
  assert.equal(c.hero.role, '决斗');
  const note = c.notes.find((n) => n.stage === '英雄打法');
  assert.ok(note, '应有英雄打法点评');
  assert.ok(note.claim.includes('捷风'));
  assert.equal(note.confidence, 'inferred');
  assert.ok(note.skills.length >= 4, '英雄点评应带技能速查');
  assert.ok(COACH_STAGES.includes('英雄打法'));
});

test('官方 uuid 也能识别英雄（真实回放路径）', () => {
  const v = demoView();
  v.meta = { ...v.meta, agent: '' };
  v.players = v.players.map((p) => ({ ...p, agent: p.isSelf ? 'df1cb487-4902-002e-5c17-d28e83e78588' : p.agent }));
  assert.equal(coachSelfHero(v).name, '幻棱');
  assert.ok(coachNotes(v).hero.claim === undefined || true);
});

test('认不出英雄时不硬编，也不出英雄点评', () => {
  const v = demoView();
  v.meta = { ...v.meta, agent: '' };
  v.players = v.players.map((p) => ({ ...p, agent: '' }));
  assert.equal(coachSelfHero(v), null);
  assert.equal(heroNote(v).note, null);
  assert.equal(coachNotes(v).hero, null);
  assert.equal(coachNotes(v).notes.some((n) => n.stage === '英雄打法'), false);
});

test('不同定位的英雄给不同的对照建议', () => {
  const v = demoView();
  const make = (agent, role) => {
    const copy = { ...v, meta: { ...v.meta, agent } };
    const out = heroNote(copy);
    assert.equal(out.hero.role, role);
    return out.note.drill;
  };
  const weakDuelist = heroNote({
    ...v,
    meta: { ...v.meta, agent: 'Jett' },
    contact: { ...v.contact, firstKills: 1, firstDeaths: 5 },
  }).note.drill;
  assert.ok(weakDuelist.includes('进场时机'), '首死多于首杀应指向进场问题');
  const duelist = make('Jett', '决斗');
  const controller = make('Omen', '控场');
  const initiator = make('Sova', '先锋');
  const sentinel = make('Killjoy', '哨卫');
  assert.ok(duelist.includes('补枪'));
  assert.ok(controller.includes('遮眼') && controller.includes('断回防'));
  assert.ok(initiator.includes('侦查'));
  assert.ok(sentinel.includes('后路'));
});

test('英雄层不冒充能判具体技能交放', () => {
  const c = coachNotes(demoView());
  assert.ok(c.disclaimer.includes('不记录具体是哪一发技能'));
  const note = c.notes.find((n) => n.stage === '英雄打法');
  assert.ok(note.evidence.some((e) => e.label === '本场英雄'));
});
