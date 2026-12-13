'use strict';

// 深度复盘纯函数层单测：回合时间线、局诊断、死因分类、首接触、攻守拆分、
// 同段位分位与目标追踪。用一份手写的 9 回合对局做基准，所有断言都是固定值。
const test = require('node:test');
const assert = require('node:assert');
const D = require('./deep');

const SELF = 'me-1';
const ALLY = ['ally-1', 'ally-2', 'ally-3', 'ally-4'];
const ENEMY = ['enemy-1', 'enemy-2', 'enemy-3', 'enemy-4', 'enemy-5'];
const WEAPONS = { 'w-vandal': '幻影', 'w-ghost': '鬼魅' };
const AGENTS = { 'a-jett': '捷风', 'a-reyna': '蕾娜', 'a-sova': '猎枭' };

function ev(round, killer, victim, at, opts = {}) {
  const killerOurs = killer === SELF || ALLY.includes(killer);
  return {
    roundNum: round,
    killer,
    victim,
    weaponId: opts.weapon || 'w-vandal',
    x: opts.kx ?? 100,
    y: opts.ky ?? 100,
    deathX: opts.dx ?? 100,
    deathY: opts.dy ?? 100,
    deathApprox: Boolean(opts.approx),
    team: killerOurs ? 'Blue' : 'Red',
    gametime: at,
  };
}

function roundRow(index, isAttack, isWin, result, extra = {}) {
  return {
    round_num: index,
    is_attack: isAttack ? 1 : 0,
    is_win: isWin ? 1 : 0,
    result,
    kills: extra.kills ?? null,
    deaths: extra.deaths ?? null,
    damage: extra.damage ?? null,
    firstKill: extra.firstKill ?? 0,
    teamFirstBlood: extra.teamFirstBlood ?? 0,
  };
}

function makeMatch() {
  const players = [];
  const put = (subject, name, teamId, agent, tier) => players.push({
    subject, name, teamId, partyId: `party-${tier}`, characterId: agent,
    competitiveTier: tier, statsRoundsPlayed: 9, statsKills: 10, statsDeaths: 6, statsAssists: 3,
    totalDamage: 1500, totalHeadshots: 5, firstKillCount: 1, statsScore: 2000, performanceScore: 220,
    economyScore: 80,
  });
  put(SELF, '我', 'Blue', 'a-jett', 7);
  ALLY.forEach((s, i) => put(s, `队友${i + 1}`, 'Blue', i % 2 ? 'a-sova' : 'a-reyna', 7));
  ENEMY.forEach((s, i) => put(s, `对手${i + 1}`, 'Red', i % 2 ? 'a-reyna' : 'a-sova', 8));

  const events = [
    // 0 手枪局·进攻·负：先拿到人数领先，最后被打成 0 人
    ev(0, 'ally-1', 'enemy-1', 5000),
    ev(0, 'enemy-2', 'ally-1', 6000),
    ev(0, 'enemy-3', 'ally-2', 7000),
    ev(0, 'enemy-4', 'ally-3', 8000),
    ev(0, 'enemy-5', 'ally-4', 9000),
    ev(0, 'enemy-2', SELF, 20000, { weapon: 'w-ghost' }),
    // 1 防守·胜：本人首杀开团，全队推平
    ev(1, SELF, 'enemy-1', 10000),
    ev(1, SELF, 'enemy-2', 20000),
    ev(1, 'ally-1', 'enemy-3', 30000),
    ev(1, 'ally-2', 'enemy-4', 40000),
    ev(1, 'ally-3', 'enemy-5', 50000),
    // 2 防守·负：本人首死，被队友换掉
    ev(2, 'enemy-1', SELF, 15000, { kx: 100, ky: 100, dx: 500, dy: 100 }),
    ev(2, 'ally-1', 'enemy-1', 18000),
    ev(2, 'enemy-2', 'ally-1', 20000),
    ev(2, 'enemy-3', 'ally-2', 22000),
    ev(2, 'enemy-4', 'ally-3', 24000),
    ev(2, 'enemy-5', 'ally-4', 26000),
    // 3 进攻·胜：落后三人后翻盘
    ev(3, 'enemy-1', 'ally-1', 5000),
    ev(3, 'enemy-2', 'ally-2', 6000),
    ev(3, 'enemy-3', 'ally-3', 7000),
    ev(3, SELF, 'enemy-1', 20000),
    ev(3, SELF, 'enemy-2', 25000),
    ev(3, SELF, 'enemy-3', 30000),
    ev(3, SELF, 'enemy-4', 35000),
    ev(3, SELF, 'enemy-5', 40000),
    // 4 进攻·胜：只剩一人时翻盘（残局）
    ev(4, 'enemy-1', 'ally-1', 5000),
    ev(4, 'enemy-2', 'ally-2', 6000),
    ev(4, 'enemy-3', 'ally-3', 7000),
    ev(4, 'enemy-4', 'ally-4', 8000),
    ev(4, SELF, 'enemy-1', 20000),
    ev(4, SELF, 'enemy-2', 25000),
    ev(4, SELF, 'enemy-3', 30000),
    ev(4, SELF, 'enemy-4', 35000),
    ev(4, SELF, 'enemy-5', 40000),
    // 12 第二把手枪局·防守·负：坐标近似，距离不可判定
    ev(12, 'enemy-1', SELF, 30000, { approx: true }),
    ev(12, 'enemy-2', 'ally-1', 35000),
    ev(12, 'enemy-3', 'ally-2', 36000),
    ev(12, 'enemy-4', 'ally-3', 37000),
    ev(12, 'enemy-5', 'ally-4', 38000),
    // 13 进攻·负：开局近距对枪被打掉（对枪失败）
    ev(13, 'enemy-1', SELF, 10000, { kx: 100, ky: 100, dx: 500, dy: 100 }),
    ev(13, 'enemy-2', 'ally-1', 20000),
    ev(13, 'enemy-3', 'ally-2', 22000),
    ev(13, 'enemy-4', 'ally-3', 24000),
    ev(13, 'enemy-5', 'ally-4', 26000),
    // 14 进攻·负：非首死、远距、没人换（补位/被压进）
    ev(14, 'ally-1', 'enemy-1', 5000),
    ev(14, 'enemy-2', 'ally-1', 6000),
    ev(14, 'enemy-3', 'ally-2', 7000),
    ev(14, 'enemy-4', 'ally-3', 8000),
    ev(14, 'enemy-2', SELF, 12000, { kx: 100, ky: 100, dx: 5000, dy: 100 }),
    ev(14, 'enemy-5', 'ally-4', 15000),
    // 15 进攻·负：本人最后一个阵亡（无价值死亡）
    ev(15, 'enemy-1', 'ally-1', 5000),
    ev(15, 'enemy-1', 'ally-2', 6000),
    ev(15, 'enemy-1', 'ally-3', 7000),
    ev(15, 'enemy-1', 'ally-4', 8000),
    ev(15, 'enemy-1', SELF, 9000),
  ];

  const roundLog = [
    roundRow(0, true, false, 'Eliminated', { kills: 0, deaths: 1, damage: 120, teamFirstBlood: 1 }),
    roundRow(1, false, true, 'Eliminated', { kills: 2, deaths: 0, damage: 400, firstKill: 1, teamFirstBlood: 1 }),
    roundRow(2, false, false, 'Bomb detonated', { kills: 0, deaths: 1, damage: 60 }),
    roundRow(3, true, true, 'Eliminated', { kills: 5, deaths: 0, damage: 700 }),
    roundRow(4, true, true, 'Eliminated', { kills: 5, deaths: 0, damage: 700 }),
    roundRow(12, false, false, 'Eliminated', { kills: 0, deaths: 1, damage: 80 }),
    roundRow(13, true, false, 'Eliminated', { kills: 0, deaths: 1, damage: 90 }),
    roundRow(14, true, false, 'Eliminated', { kills: 0, deaths: 1, damage: 70, teamFirstBlood: 1 }),
    roundRow(15, true, false, 'Eliminated', { kills: 0, deaths: 1, damage: 40 }),
  ];

  return {
    id: 'match-1',
    subject: SELF,
    map: '亚海悬城',
    mode: 'competitive',
    outcome: 'loss',
    roundsWon: 3,
    roundsLost: 6,
    economyScore: 80,
    roundLog,
    killEvents: events,
    scoreboard: [
      { name: '我', team: '我方', agent: '捷风', agentId: 'a-jett', tier: 7, isSelf: true },
      { name: '队友1', team: '我方', agent: '猎枭', agentId: 'a-sova', tier: 7 },
      { name: '对手1', team: '对方', agent: '蕾娜', agentId: 'a-reyna', tier: 8 },
      { name: '对手2', team: '对方', agent: '猎枭', agentId: 'a-sova', tier: 8 },
    ],
    raw: { detail: { players } },
  };
}

const opts = {
  agentOf: (id) => AGENTS[id] || null,
  weaponOf: (id) => WEAPONS[id] || null,
  roleOf: (agent) => ({ 捷风: '决斗', 蕾娜: '决斗', 猎枭: '先锋' }[agent] || null),
};

test('buildTimeline 还原回合标签与存活曲线', () => {
  const t = D.buildTimeline(makeMatch(), opts);
  assert.equal(t.trackable, true);
  assert.equal(t.rounds.length, 9);
  assert.equal(t.summary.wins, 3);
  const r0 = t.rounds[0];
  assert.equal(r0.side, 'attack');
  assert.equal(r0.win, false);
  assert.equal(r0.endedOurs, 0);
  assert.equal(r0.endedTheirs, 4);
  assert.ok(r0.tags.includes('pistol'));
  assert.ok(r0.tags.includes('advantageLost'));
  assert.ok(t.rounds[3].tags.includes('comeback'));
  assert.ok(t.rounds[4].tags.includes('clutch'));
  assert.equal(t.summary.pistol.length, 2);
  // 第 1 回合同样是「先拿到人数领先再输」：队友先杀一个，之后被逐个打掉
  assert.equal(t.summary.advantageLost.length, 2);
  assert.deepEqual(t.summary.advantageLost.map((r) => r.round), [1, 15]);
  assert.equal(t.summary.clutch[0].round, 5);
  // 回合里第一条事件的击杀者与受害者都翻成了中文名
  assert.equal(r0.kills[0].killer, '队友1（蕾娜）');
});

test('buildTimeline 缺阵营信息时关闭存活曲线但保留击杀明细', () => {
  const match = makeMatch();
  match.raw = null;
  match.killEvents = [];
  const t = D.buildTimeline(match, opts);
  assert.equal(t.trackable, false);
  assert.equal(t.rounds[0].endedOurs, null);
  assert.equal(t.rounds[0].maxLead, null);
  assert.ok(!t.rounds[0].tags.includes('advantageLost'));
});

test('diagnose 命中手枪局全丢、人数领先被翻与进攻连败', () => {
  const match = makeMatch();
  const result = D.diagnose(match, D.buildTimeline(match, opts));
  assert.equal(result.headline, '这局怎么输的');
  const keys = result.findings.map((f) => f.key);
  assert.ok(keys.includes('pistol'));
  assert.ok(keys.includes('advantageLost'));
  assert.ok(keys.includes('streak-attack'));
  const pistol = result.findings.find((f) => f.key === 'pistol');
  assert.equal(pistol.tone, 'bad');
  assert.deepEqual(pistol.rounds, [1, 13]);
  // 连败段能点回具体回合
  const streak = result.findings.find((f) => f.key === 'streak-attack');
  assert.deepEqual(streak.rounds, [14, 15, 16]);
});

test('deathProfile 按规则分出四类死亡', () => {
  const d = D.deathProfile(makeMatch(), opts);
  assert.equal(d.total, 6);
  assert.equal(d.byType.traded, 1);   // 第 3 回合被队友换掉
  assert.equal(d.byType.duel, 1);     // 第 14 回合开局近距对枪
  assert.equal(d.byType.wasted, 2);   // 第 1、16 回合最后一个死
  assert.equal(d.byType.refrag, 2);   // 第 13 回合坐标近似、第 15 回合远距没换
  assert.equal(d.classified, 6);
  const traded = d.deaths.find((x) => x.type === 'traded');
  assert.equal(traded.traded, true);
  assert.equal(traded.firstDeath, true);
  assert.equal(traded.range, '近距');
  const far = d.deaths.find((x) => x.round === 15);
  assert.equal(far.range, '远距');
  const approx = d.deaths.find((x) => x.round === 13);
  assert.equal(approx.distance, null);
  assert.equal(approx.range, '—');
  assert.equal(Math.round(d.tradeRate * 10) / 10, 16.7);
  // 武器与对位都按真值聚合
  assert.equal(d.byWeapon[0].count >= 1, true);
  assert.ok(d.byOpponent.some((x) => x.agent));
});

test('deathProfile 首死中远距归对枪失败，坐标近似与非首死不误归', () => {
  const match = makeMatch();
  // 16 回合：首死 + 远距 + 没人换；17 回合：首死 + 坐标近似（无法判距）
  match.killEvents = match.killEvents.concat([
    ev(16, 'enemy-1', SELF, 10000, { kx: 100, ky: 100, dx: 5000, dy: 100 }),
    ev(17, 'enemy-1', SELF, 10000, { approx: true }),
  ]);
  match.roundLog = match.roundLog.concat([
    roundRow(16, true, false, 'Eliminated', { deaths: 1 }),
    roundRow(17, true, false, 'Eliminated', { deaths: 1 }),
  ]);
  const d = D.deathProfile(match, opts);
  const farFirst = d.deaths.find((x) => x.round === 17);
  assert.equal(farFirst.firstDeath, true);
  assert.equal(farFirst.traded, false);
  assert.equal(farFirst.range, '远距');
  assert.equal(farFirst.type, 'duel');
  const approxFirst = d.deaths.find((x) => x.round === 18);
  assert.equal(approxFirst.firstDeath, true);
  assert.equal(approxFirst.distance, null);
  assert.equal(approxFirst.type, 'refrag'); // 无距离数据不猜，仍归补位
  // 非首死的远距阵亡仍是补位，不能被新规则吃掉
  const farNonFirst = d.deaths.find((x) => x.round === 15);
  assert.equal(farNonFirst.firstDeath, false);
  assert.equal(farNonFirst.type, 'refrag');
});

test('deathProfile 不把击杀者坐标当受害者坐标算距离', () => {
  const match = makeMatch();
  const approx = match.killEvents.find((e) => e.deathApprox);
  assert.equal(D.distanceOf(approx), null);
  const normal = match.killEvents.find((e) => e.roundNum === 2 && e.victim === SELF);
  assert.equal(D.distanceOf(normal), 400);
});

test('firstContact 统计首杀、首死与首杀后胜率', () => {
  const fc = D.firstContact(makeMatch());
  assert.equal(fc.rounds, 9);
  assert.equal(fc.fk, 1);
  assert.equal(fc.fd, 3);
  assert.equal(fc.diff, -2);
  assert.equal(fc.winAfterFk, 100);
  assert.equal(fc.fkWinSamples, 1);
  assert.deepEqual(fc.firstDeathRounds, [2, 12, 13]);
});

test('sideSplit 分别统计攻守两侧', () => {
  const s = D.sideSplit(makeMatch());
  assert.equal(s.attack.rounds, 6);
  assert.equal(s.attack.wins, 2);
  assert.equal(s.defense.rounds, 3);
  assert.equal(s.defense.wins, 1);
  assert.equal(Math.round(s.attack.adr), 287);
  assert.deepEqual(s.attack.lostRounds, [1, 14, 15, 16]);
  assert.equal(s.defense.pistolRounds, 1);
});

test('lineupOf 读出双方英雄、职责与段位', () => {
  // 优先用十人明细：双方各 5 人，英雄与职责都从 characterId 翻译过来
  const l = D.lineupOf(makeMatch(), opts);
  assert.equal(l.ours.length, 5);
  assert.equal(l.theirs.length, 5);
  assert.equal(l.ourRoles.length, 5);
  assert.equal(l.ourRoles.filter((r) => r === '决斗').length >= 2, true);
  assert.equal(l.ourTier, 7);
  assert.equal(l.theirTier, 8);
  // 没有十人明细时退回记分板
  const bare = makeMatch();
  bare.raw = null;
  const fromBoard = D.lineupOf(bare, opts);
  assert.equal(fromBoard.ours.length, 2);
  assert.deepEqual(fromBoard.ourRoles, ['决斗', '先锋']);
});

test('aggregate 把多场累加并按真值降级', () => {
  const a = D.aggregate([makeMatch(), makeMatch()], opts);
  assert.equal(a.samples.matches, 2);
  assert.equal(a.samples.rounds, 18);
  assert.equal(a.firstContact.fk, 2);
  assert.equal(a.firstContact.fd, 6);
  assert.equal(a.deaths.total, 12);
  assert.equal(Math.round(a.deaths.tradeRate * 10) / 10, 16.7);
  assert.equal(a.economy.samples, 2);
  assert.equal(a.economy.mean, 80);
  // 同一套阵容打了两场，组合样本为 2
  assert.equal(a.lineup.comps[0].count, 2);
  assert.equal(a.lineup.roles.find((r) => r.role === '决斗').count, 2);
});

test('aggregate 面对只有记分板的对局不抛错', () => {
  const bare = { subject: SELF, mode: 'competitive', outcome: 'loss', scoreboard: [], killEvents: [], roundLog: [] };
  const a = D.aggregate([bare], opts);
  assert.equal(a.samples.withRounds, 0);
  assert.equal(a.deaths.total, 0);
  assert.equal(a.firstContact.fkRate, null);
});

test('peerPercentiles 按段位分组并给出百分位与样本量', () => {
  const matches = [makeMatch(), makeMatch()];
  const p = D.peerPercentiles(matches, { subject: SELF, tier: 8 });
  assert.equal(p.tierLabel, '青铜段');
  // 十人 × 两场 = 20 行，青铜组（6–8）全覆盖
  assert.equal(p.poolRows, 20);
  const kda = p.items.find((x) => x.key === 'kda');
  assert.ok(kda.samples >= 5);
  assert.ok(kda.percentile >= 0 && kda.percentile <= 100);
  const hsr = p.items.find((x) => x.key === 'hsr');
  assert.equal(hsr.value, 50);
});

test('peerPercentiles 样本不足时不给百分位', () => {
  const small = { subject: SELF, raw: { detail: { players: makeMatch().raw.detail.players.slice(0, 3) } } };
  const p = D.peerPercentiles([small], { subject: SELF, tier: 7 });
  assert.equal(p.items.every((x) => x.percentile === null), true);
});

test('tierGroup 按三档一段位分组', () => {
  assert.equal(D.tierGroup(3), 0);
  assert.equal(D.tierGroup(5), 0);
  assert.equal(D.tierGroup(6), 1);
  assert.equal(D.tierGroup(8), 1);
  assert.equal(D.tierGroup(24), 7);
  assert.equal(D.tierGroupLabel(7), '青铜段');
  assert.equal(D.tierGroupLabel(null), '段位未知');
});

test('suggestTargets 依据首死差与 Trade 率生成目标', () => {
  const profile = D.aggregate([makeMatch()], opts);
  const targets = D.suggestTargets(profile);
  assert.ok(targets.length >= 1 && targets.length <= 3);
  const keys = targets.map((t) => t.key);
  assert.ok(keys.includes('cut-first-death'));
  const t = targets.find((x) => x.key === 'cut-first-death');
  assert.equal(t.direction, 'down');
  assert.ok(t.goal < t.current);
  assert.ok(t.why.includes('%'));
});

test('evaluateTargets 判断达标、改善与退步', () => {
  const matches = [makeMatch()];
  const results = D.evaluateTargets([
    { key: 'cut-first-death', base: 40, goal: 50, direction: 'down' },
    { key: 'raise-trade', base: 10, goal: 20, direction: 'up' },
    { key: 'raise-fk', base: 20, goal: 30, direction: 'up' },
  ], matches, opts);
  assert.equal(results[0].status, 'reached');   // 首死 33.3% ≤ 50%
  assert.equal(results[0].samples, 1);
  assert.equal(results[1].status, 'improving'); // Trade 16.7% 高于基线 10%，但没到目标 20%
  assert.equal(results[2].status, 'behind');    // 首杀 11.1% 低于基线 20%，退步
  assert.equal(results[0].window, 5);
});

test('analyze 一次给出页面需要的全部区块', () => {
  const view = D.analyze([makeMatch()], { ...opts, subject: SELF, tier: 7 });
  assert.equal(view.samples.matches, 1);
  assert.equal(view.tierLabel, '青铜段');
  assert.ok(view.peer.items.length === 8);
  assert.ok(Array.isArray(view.targets));
  assert.equal(view.firstContact.fk, 1);
  assert.equal(view.sides.attack.rounds, 6);
  assert.equal(view.deaths.total, 6);
});

// Number(null) === 0，历史上 num() 只判 isFinite，导致所有「缺值」都变成 0，
// suggestTargets 的空值保护失效后对 null 调 toFixed，整个深度复盘页直接白屏。
test('缺值不会被当成 0：没有任何首杀/首死时也不崩', () => {
  const empty = D.diagnose({ roundLog: [], killEvents: [], scoreboard: [] }, { rounds: [] });
  assert.equal(empty.findings.length, 1);
  assert.equal(empty.findings[0].key, 'no-data');
  assert.deepEqual(D.suggestTargets({ firstContact: { fdRate: null, fkRate: null }, sides: {}, deaths: { tradeRate: null, byType: [] } }), []);
  const view = D.analyze([{ subject: SELF, mode: 'competitive', outcome: 'loss', scoreboard: [], killEvents: [], roundLog: [] }], opts);
  assert.equal(view.firstContact.fkRate, null);
  assert.equal(view.deaths.total, 0);
  assert.ok(Array.isArray(view.targets));
});

test('lineupOf 记分板里写「敌方」时也能分出对面阵容', () => {
  // WeGame 落地数据用「我方 / 敌方」，掌瓦用「我方 / 对方」，退回记分板时两种都要认。
  const bare = makeMatch();
  bare.raw = null;
  bare.scoreboard = [
    { name: '我', team: '我方', agent: '捷风', agentId: 'a-jett', isSelf: true },
    { name: '对手1', team: '敌方', agent: '蕾娜', agentId: 'a-reyna' },
  ];
  const l = D.lineupOf(bare, opts);
  assert.deepEqual(l.ours.map((p) => p.agent), ['捷风']);
  assert.deepEqual(l.theirs.map((p) => p.agent), ['蕾娜']);
});
