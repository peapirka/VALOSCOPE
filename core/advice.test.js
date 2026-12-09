const test = require('node:test');
const assert = require('node:assert');
const A = require('./analytics');

// ---------- 经济评分 ----------

test('economyProfile 按实测分档：85+ 优秀、72+ 良好、60+ 一般、其余偏弱', () => {
  const mk = (value, mode = 'competitive') => ({ mode, economyScore: value });
  assert.strictEqual(A.economyProfile([mk(90), mk(88)]).band, 'excellent');
  assert.strictEqual(A.economyProfile([mk(78), mk(76)]).band, 'good');
  assert.strictEqual(A.economyProfile([mk(66), mk(64)]).band, 'fair');
  assert.strictEqual(A.economyProfile([mk(52), mk(48)]).band, 'weak');
});

test('economyProfile 排除乱斗与死斗，量纲不同的分不混进均值', () => {
  const rows = [
    { mode: 'competitive', economyScore: 80 },
    { mode: 'teamdeathmatch', economyScore: 2600 },
    { mode: 'deathmatch', economyScore: null },
    { mode: 'competitive', economyScore: null },
  ];
  const profile = A.economyProfile(rows);
  assert.strictEqual(profile.samples, 1);
  assert.strictEqual(Math.round(profile.mean), 80);
});

test('economyProfile 没有真值时不出分数', () => {
  const profile = A.economyProfile([{ mode: 'competitive', economyScore: null }]);
  assert.strictEqual(profile.samples, 0);
  assert.strictEqual(profile.mean, null);
  assert.strictEqual(profile.band, null);
  assert.match(profile.note, /未返回/);
});

test('economyFromRaw 只认本人 subject，不拿十人列表第一人顶替', () => {
  const raw = {
    mode: 'competitive',
    detail: { players: [{ subject: 'mate', economyScore: 30 }, { subject: 'me', economyScore: 88 }] },
  };
  const mine = A.normalizeMatch(raw, 0, 'me');
  assert.strictEqual(mine.economyScore, 88);
  // 没有 subject 线索时留空，避免把队友的经济分算到自己头上。
  const unknown = A.normalizeMatch(raw);
  assert.strictEqual(unknown.economyScore, null);
});

test('economyFromRaw 只在回合制模式生效，乱斗模式留空', () => {
  const raw = (mode) => ({
    mode,
    subject: 'me',
    detail: { players: [{ subject: 'me', economyScore: 2100 }] },
  });
  assert.strictEqual(A.normalizeMatch(raw('competitive')).economyScore, 2100);
  assert.strictEqual(A.normalizeMatch(raw('teamdeathmatch')).economyScore, null);
});

// ---------- 分项建议 ----------

function rows(list) {
  return list.map((r) => ({ count: 3, winRate: 50, acs: 200, ...r }));
}

test('performanceSummary 把四段拼成一段连贯的话，标题词只做句内过渡', () => {
  const text = A.performanceSummary({
    agents: rows([{ name: '捷风', winRate: 62, count: 5, acs: 280 }, { name: '贤者', winRate: 31, count: 4 }]),
    maps: rows([{ name: '源工重镇', winRate: 67, sides: { attackWinRate: 55, defenseWinRate: 40 } }]),
    sides: { attackWinRate: 45, defenseWinRate: 58, samples: 6 },
    economy: { samples: 10, mean: 71, min: 42, max: 101, label: '经济管理一般', band: 'fair' },
    overallWinRate: 50,
  });
  assert.strictEqual(typeof text, 'string');
  assert.ok(text.startsWith('英雄方面，'));
  ['地图方面，', '攻守方面，', '经济方面，'].forEach((lead) => assert.ok(text.includes(lead), lead));
  // 一段话里不该出现空段或断句错误（连续两个句号）。
  assert.ok(!/。。/.test(text));
  assert.ok(!text.includes('undefined') && !text.includes('null'));
});

test('performanceAdvice 固定返回英雄/地图/攻守/经济四段', () => {
  const items = A.performanceAdvice({
    agents: rows([{ name: '捷风', winRate: 60 }, { name: '贤者', winRate: 33 }]),
    maps: rows([{ name: '源工重镇', winRate: 67, sides: { attackWinRate: 55, defenseWinRate: 40 } }, { name: '隐世修所', winRate: 33 }]),
    sides: { attackWinRate: 45, defenseWinRate: 58, samples: 6 },
    economy: { samples: 10, mean: 71, min: 42, max: 101, label: '经济管理一般', band: 'fair' },
    overallWinRate: 50,
  });
  assert.deepStrictEqual(items.map((i) => i.key), ['agent', 'map', 'side', 'economy']);
});

test('英雄建议点名主玩与低胜率英雄，并给出可执行动作', () => {
  const items = A.performanceAdvice({
    agents: rows([{ name: '捷风', winRate: 62, count: 5, acs: 280 }, { name: '贤者', winRate: 31, count: 4 }, { name: '零', winRate: 55, count: 2 }]),
    maps: [], sides: {}, economy: null, overallWinRate: 50,
  });
  const agent = items.find((i) => i.key === 'agent').text;
  assert.match(agent, /你主玩捷风/);
  assert.match(agent, /贤者/);
  assert.match(agent, /关键局/);
});

test('地图建议在最弱图的防守端偏弱时点出防守站位', () => {
  const items = A.performanceAdvice({
    agents: [],
    maps: rows([
      { name: '隐世修所', winRate: 30, sides: { attackWinRate: 50, defenseWinRate: 35 } },
      { name: '源工重镇', winRate: 70, sides: { attackWinRate: 55, defenseWinRate: 60 } },
    ]),
    sides: {}, economy: null, overallWinRate: 50,
  });
  const map = items.find((i) => i.key === 'map').text;
  assert.match(map, /隐世修所/);
  assert.match(map, /防守端先守点后推/);
  assert.match(map, /源工重镇/);
});

test('攻守建议按差值方向给出倾斜建议', () => {
  const attackWeak = A.performanceAdvice({ agents: [], maps: [], sides: { attackWinRate: 38, defenseWinRate: 60, samples: 8 }, economy: null, overallWinRate: 50 });
  assert.match(attackWeak.find((i) => i.key === 'side').text, /进攻弱/);

  const defenseWeak = A.performanceAdvice({ agents: [], maps: [], sides: { attackWinRate: 62, defenseWinRate: 40, samples: 8 }, economy: null, overallWinRate: 50 });
  assert.match(defenseWeak.find((i) => i.key === 'side').text, /防守弱/);

  const even = A.performanceAdvice({ agents: [], maps: [], sides: { attackWinRate: 52, defenseWinRate: 50, samples: 8 }, economy: null, overallWinRate: 50 });
  assert.match(even.find((i) => i.key === 'side').text, /不用刻意倾斜/);
});

test('攻守样本不足时明确标注只作参考', () => {
  const items = A.performanceAdvice({ agents: [], maps: [], sides: { attackWinRate: 40, defenseWinRate: 60, samples: 2 }, economy: null, overallWinRate: 50 });
  assert.match(items.find((i) => i.key === 'side').text, /只有 2 场/);
});

test('经济建议：偏弱档给存钱与强起规则，无真值时如实说明', () => {
  const weak = A.performanceAdvice({
    agents: [], maps: [], sides: {},
    economy: { samples: 10, mean: 64, min: 42, max: 90, label: '经济管理一般', band: 'fair' },
    overallWinRate: 50,
  });
  assert.match(weak.find((i) => i.key === 'economy').text, /连败两局先存钱/);

  const missing = A.performanceAdvice({ agents: [], maps: [], sides: {}, economy: { samples: 0, mean: null }, overallWinRate: 50 });
  assert.match(missing.find((i) => i.key === 'economy').text, /没回传经济评分/);
});
