const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('./analytics');

const raw = [
  { battle_id: '1', game_enum: 'competitive', used_map: { name: '亚海悬城' }, hero_name: '捷风', result_title: '获胜', kda: '20/10/5', score_avg: 250, round_won: 13, round_fail: 8, time: '2026-12-06T10:00:00+08:00' },
  { battle_id: '2', game_enum: 'competitive', used_map: { name: '亚海悬城' }, hero_name: '捷风', result_title: '失败', kda: '15/15/5', score_avg: 210, round_won: 9, round_fail: 13, time: '2026-12-05T10:00:00+08:00' },
  { battle_id: '3', game_enum: 'unrated', used_map: { name: '霓虹町' }, hero_name: '猎枭', result_title: '获胜', kda: '10/5/10', score_avg: 180, round_won: 13, round_fail: 6, time: '2026-12-04T10:00:00+08:00' },
];

test('maps rank tiers to Chinese rank names', () => {
  assert.equal(A.rankLabel(0), '未定级');
  assert.equal(A.rankLabel(3), '黑铁一');
  assert.equal(A.rankLabel(5), '黑铁三');
  assert.equal(A.rankLabel(7), '青铜二');
  assert.equal(A.rankLabel(13), '黄金二');
  assert.equal(A.rankLabel(21), '超凡一');
  assert.equal(A.rankLabel(24), '神话一');
  assert.equal(A.rankLabel(27), '辐能战魂');
  assert.equal(A.rankLabel(null), '未定级');
});

test('normalizes raw Mval fields', () => {
  const matches = A.normalizeMatches(raw);
  assert.equal(matches.length, 3);
  assert.equal(matches[0].map, '亚海悬城');
  assert.equal(matches[0].agent, '捷风');
  assert.equal(matches[0].kills, 20);
  assert.equal(matches[0].outcome, 'win');
});

test('computes weighted KD, KDA and win rate', () => {
  const s = A.summarize(A.normalizeMatches(raw));
  assert.equal(s.count, 3);
  assert.equal(s.wins, 2);
  assert.equal(s.kd, 45 / 30);
  assert.ok(Math.abs(s.kda - 65 / 30) < 1e-10);
  assert.ok(Math.abs(s.winRate - 200 / 3) < 1e-10);
  // ACS 按用户规格：各场算术平均（多图系列赛口径），不是回合加权。
  assert.ok(Math.abs(s.acs - (250 + 210 + 180) / 3) < 1e-10);
});

test('map breakdown includes KD and KDA', () => {
  const rows = A.breakdown(A.normalizeMatches(raw), 'map');
  assert.equal(rows[0].name, '亚海悬城');
  assert.equal(rows[0].count, 2);
  assert.equal(rows[0].winRate, 50);
  assert.equal(rows[0].kd, 35 / 25);
  assert.equal(rows[0].kda, 45 / 25);
});

test('filters by map and mode', () => {
  const matches = A.normalizeMatches(raw);
  assert.equal(A.filterMatches(matches, { map: '霓虹町' }).length, 1);
  assert.equal(A.filterMatches(matches, { mode: 'competitive' }).length, 2);
  assert.equal(A.filterMatches(matches, { query: '猎枭' }).length, 1);
});

test('merge deduplicates by match id', () => {
  const matches = A.normalizeMatches(raw);
  const merged = A.mergeMatches(matches, [{ ...matches[0], acs: 300 }]);
  assert.equal(merged.length, 3);
  assert.equal(merged[0].acs, 300);
});

test('merge does not wipe existing kill events when a later sync has no round detail', () => {
  // 回归：syncBattles 只给最近 N 场竞技拉逐回合坐标，超出窗口的场次 incoming.killEvents
  // 是空数组。若直接 spread，历史已补到的热力图坐标会被洗空（源工重镇老图曾因此没点）。
  const old = {
    id: 'duel-1', startedAt: '2026-11-01T12:00:00Z', subject: 'subject-a', mode: 'competitive',
    killEvents: [{ roundNum: 1, killer: 'me', x: 0.4, y: 0.6 }],
    roundLog: [{ round_num: 1, is_attack: 1, is_win: 1 }],
    scoreboard: [{ name: 'me', kills: 12 }],
    weapons: [{ name: 'Vandal', kills: 10 }],
  };
  const refreshed = {
    ...old, kills: 22, killEvents: [], roundLog: [], scoreboard: [], weapons: [],
  };
  const merged = A.mergeSyncedMatches([old], [refreshed], 'subject-a', 'subject-a');
  assert.equal(merged.length, 1);
  assert.equal(merged[0].kills, 22, '列表真值仍用新值');
  assert.equal(merged[0].killEvents.length, 1, '空事件不得覆盖已有坐标');
  assert.equal(merged[0].roundLog.length, 1, '空回合不得覆盖已有回合');
  assert.equal(merged[0].scoreboard.length, 1, '详情拉取失败带空记分板不得洗掉历史十人记分板');
  assert.equal(merged[0].weapons.length, 1, '空武器统计不得洗掉历史武器真值');
});

test('merge still takes fresh non-empty scoreboard and weapons', () => {
  const old = {
    id: 'duel-3', startedAt: '2026-11-01T12:00:00Z', subject: 'subject-a',
    scoreboard: [{ name: 'old' }], weapons: [{ name: 'Vandal', kills: 10 }],
  };
  const refreshed = {
    ...old,
    scoreboard: [{ name: 'new' }], weapons: [{ name: 'Phantom', kills: 20 }],
  };
  const merged = A.mergeMatches([old], [refreshed]);
  assert.equal(merged[0].scoreboard[0].name, 'new', '新的非空记分板必须覆盖旧的');
  assert.equal(merged[0].weapons[0].name, 'Phantom', '新的非空武器统计必须覆盖旧的');
});

test('merge still takes fresh non-empty kill events', () => {
  const old = { id: 'duel-2', startedAt: '2026-11-01T12:00:00Z', subject: 'subject-a', killEvents: [{ roundNum: 1, x: 0.1 }] };
  const refreshed = { ...old, killEvents: [{ roundNum: 2, x: 0.8 }] };
  const merged = A.mergeMatches([old], [refreshed]);
  assert.equal(merged[0].killEvents.length, 1);
  assert.equal(merged[0].killEvents[0].roundNum, 2, '新的非空真值必须覆盖旧的');
});

test('repeat sync keeps older matches of the same account', () => {
  const old = { id: 'old', startedAt: '2026-10-01T12:00:00Z', subject: 'subject-a', kills: 10 };
  const shared = { id: 'shared', startedAt: '2026-11-01T12:00:00Z', subject: 'subject-a', kills: 12 };
  const fresh = { id: 'shared', startedAt: '2026-11-01T12:00:00Z', subject: 'subject-a', kills: 20 };
  const merged = A.mergeSyncedMatches([old, shared], [fresh], 'subject-a', 'subject-a');
  assert.equal(merged.length, 2);
  assert.equal(merged[0].kills, 20);
  assert.equal(merged[1].id, 'old');
});

function syncedWegameMatch(overrides = {}) {
  const baseRaw = {
    id: 'abc', startedAt: '2026-11-07 15:11:03', map: '亚海悬城', agent: '捷风', outcome: 'win',
    kills: 20, deaths: 10, assists: 5, acs: 250, acsEstimated: true, rating: 480,
    kast: null, adr: 160, hs: 30, roundsWon: 13, roundsLost: 7, source: 'WeGame', mode: 'competitive',
    raw: { apEventId: 'abc', dtEventTime: '2026-11-07 15:11:03' }, detail: { players: [] },
  };
  return {
    ...A.normalizeMatch(baseRaw), source: 'WeGame',
    roundLog: [{ round_num: 1, is_attack: 1, is_win: 1 }],
    scoreboard: [{ name: '我' }], killEvents: [{ roundNum: 1 }],
    weapons: [{ name: '狂徒' }], subject: 'SUBJ123', ...overrides,
  };
}

test('startup migration keeps synced local truth fields (roundLog/scoreboard/killEvents/subject/weapons)', () => {
  const match = syncedWegameMatch();
  const { matches } = A.migrateStoredMatches([match]);
  const out = matches[0];
  assert.equal(out.roundLog.length, 1);
  assert.equal(out.scoreboard.length, 1);
  assert.equal(out.killEvents.length, 1);
  assert.equal(out.weapons.length, 1);
  assert.equal(out.subject, 'SUBJ123');
});

test('startup migration does not rewrite current-version scores', () => {
  const match = syncedWegameMatch();
  const { matches } = A.migrateStoredMatches([match]);
  assert.equal(matches[0].rating, 480);
  assert.equal(matches[0].acs, 250);
  assert.equal(matches[0].acsEstimated, true);
});

test('startup migration still converts legacy performanceScore-in-acs data', () => {
  const legacyRaw = {
    id: 'old', startedAt: '2026-09-01 10:00:00', kills: 20, deaths: 10, assists: 5,
    roundsWon: 13, roundsLost: 7, source: 'WeGame', mode: 'competitive',
    raw: {}, detail: { players: [{ subject: 'SUBJ123', totalDamage: 3000, statsKills: 20, statsAssists: 5, statsRoundsPlayed: 20 }] },
  };
  const legacy = { ...A.normalizeMatch(legacyRaw), acs: 480, acsEstimated: false, rating: null, subject: 'SUBJ123', source: 'WeGame' };
  const { matches } = A.migrateStoredMatches([legacy]);
  assert.equal(matches[0].rating, 480);
  assert.ok(Math.abs(matches[0].acs - 266.25) < 0.01);
  assert.equal(matches[0].acsEstimated, true);
});

test('switching account does not mix previous subject matches', () => {
  const old = { id: 'old', startedAt: '2026-10-01T12:00:00Z', subject: 'subject-a', kills: 10 };
  const fresh = { id: 'new', startedAt: '2026-11-01T12:00:00Z', subject: 'subject-b', kills: 20 };
  const merged = A.mergeSyncedMatches([old], [fresh], 'subject-b', 'subject-a');
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, 'new');
});

test('parses Mval short dates in the current year', () => {
  const parsed = A.normalizeMatch({ time: '11-28 21:35:12' }).startedAt;
  assert.equal(A.formatDate(parsed, false), `${new Date().getFullYear()}-11-28`);
});

test('maps team deathmatch to its own label', () => {
  const match = A.normalizeMatch({ game_enum: 'teamdeathmatch', game_mode: '团队乱斗' });
  assert.equal(match.mode, 'teamdeathmatch');
  assert.equal(match.modeLabel, '团队乱斗');
});

test('builds per-agent breakdown inside a map', () => {
  const rows = A.mapAgentBreakdown(A.normalizeMatches(raw));
  const ascent = rows.find((row) => row.name === '亚海悬城');
  assert.equal(ascent.children.length, 1);
  assert.equal(ascent.children[0].name, '捷风');
  assert.equal(ascent.children[0].count, 2);
});

test('never fabricates ADR, KAST, headshot rate or rating from the list', () => {
  const match = A.normalizeMatch({ kda: '20/10/5', score_avg: 250, round_won: 13, round_fail: 8, result_title: '获胜' });
  assert.equal(match.adr, null);
  assert.equal(match.kast, null);
  assert.equal(match.hs, null);
  assert.equal(match.rating, null);
  assert.equal(match.adrEstimated, false);
  assert.equal(match.kastEstimated, false);
  assert.equal(match.hsEstimated, false);
  assert.equal(match.ratingEstimated, false);
});

test('keeps real values supplied by the scoreboard', () => {
  const match = A.normalizeMatch({ kda: '20/10/5', score_avg: 250, adr: 160, kast: 78, hs: 26, performance_score: 348 });
  assert.equal(match.adr, 160);
  assert.equal(match.kast, 78);
  assert.equal(match.hs, 26);
  assert.equal(match.rating, 348);
});

test('does not treat deathmatch total score as ACS', () => {
  const match = A.normalizeMatch({ game_enum: 'deathmatch', kda: '20/22/6', score_avg: 6025, round_won: 0, round_fail: 1 });
  assert.equal(match.acs, null);
  const s = A.summarize([match]);
  assert.equal(s.acs, null);
});

test('assigns season from startedAt using official act anchors', () => {
  assert.equal(A.normalizeMatch({ time: '2026-12-06T10:00:00+08:00' }).season, '2026-a6');
  assert.equal(A.normalizeMatch({ time: '2026-05-10T10:00:00+08:00' }).season, '2026-a3');
  assert.equal(A.normalizeMatch({ time: '2026-01-05T10:00:00+08:00' }).season, '2025-a6');
  assert.equal(A.seasonLabel('2026-a6'), 'V26第六幕');
});

test('uses registered WeGame season names and short axis labels', () => {
  A.registerSeasonLabels([{ sid: 'uuid-act-6', name: '2026赛季 第六幕' }]);
  assert.equal(A.seasonLabel('uuid-act-6'), 'V26第六幕');
  assert.equal(A.shortSeasonName('2025赛季 第二幕'), 'V25第二幕');
  A.registerSeasonLabels([]);
});

test('treats zero kast as placeholder, not a true value', () => {
  assert.equal(A.validKast(0), null);
  assert.equal(A.validKast(71.9), 71.9);
  assert.equal(A.normalizeMatch({ kda: '20/10/5', kast: 0 }).kast, null);
});

test('filters matches by season', () => {
  const matches = A.normalizeMatches(raw);
  assert.equal(A.filterMatches(matches, { season: '2026-a6' }).length, 3);
  assert.equal(A.filterMatches(matches, { season: '2025-a6' }).length, 0);
});

test('timeline follows filtered match sequence instead of calendar days', () => {
  const rows = A.timeline(A.normalizeMatches(raw), 14);
  assert.equal(rows.length, 3);
  assert.ok(rows.every((row) => row.acs !== null));
  assert.ok(rows.every((row) => row.rating === null));
});

test('normalizes ten-player scoreboard', () => {
  const scoreboard = A.normalizeScoreboard({
    data: {
      players: [
        { role_name: '示例玩家', hero_name: '捷风', kda: '21/12/7', score_avg: 268, headshot_rate: 24.5 },
        { role_name: '对手A', hero_name: '贤者', kda: '14/18/9', score_avg: 198, headshot_rate: 18.2 },
      ],
    },
  }, { selfName: '示例玩家' });
  assert.equal(scoreboard.length, 2);
  assert.equal(scoreboard[0].name, '示例玩家');
  assert.equal(scoreboard[0].isSelf, true);
  assert.equal(scoreboard[0].kills, 21);
  assert.equal(scoreboard[1].acs, 198);
});

test('reads nested hero info and avatar from scoreboard', () => {
  const scoreboard = A.normalizeScoreboard({
    data: {
      list: [
        { role_name: '示例玩家', hero: { name: '捷风', icon: 'https://example.com/jett.png' }, kda: '21/12/7', score_avg: 268, headshot_rate: 24.5 },
        { role_name: '对手A', agent_name: '贤者', kda: '14/18/9', score_avg: 198, headshot: 18.2 },
      ],
    },
  }, { selfName: '示例玩家' });
  assert.equal(scoreboard.length, 2);
  assert.equal(scoreboard[0].agent, '捷风');
  assert.equal(scoreboard[0].avatar, 'https://example.com/jett.png');
  assert.equal(scoreboard[1].agent, '贤者');
  assert.equal(scoreboard[1].hs, 18.2);
});

test('drops implausible ACS instead of estimating a replacement', () => {
  const m = A.normalizeMatch({ battle_id: 'x', kda: '20/10/5', score_avg: 3456, round_won: 13, round_fail: 8 });
  assert.equal(m.acs, null);
  const s = A.summarize([m]);
  assert.equal(s.acs, null);
});

test('semantic scoreboard parsing finds hero, avatar, hs and rating under unknown keys', () => {
  const payload = { data: { player_list: [
    { user_nick: 'Shadow', kills: 21, deaths: 12, assists: 7,
      roleHeroName: '芮娜', roleHeroIcon: 'https://img.qq.com/agents/rena.png',
      headShotRate: 31.5, kastValue: 76.2,
      weapon_stats: [ { weaponName: 'Vandal', kills: 15, headShotRate: 34.1 }, { weaponName: 'Phantom', kills: 4, headShotRate: 22.0 } ] },
    { user_nick: 'Rival', kills: 9, deaths: 18, assists: 3 },
  ] } };
  const players = A.normalizeScoreboard(payload, { selfName: 'Shadow' });
  assert.equal(players.length, 2);
  const self = players.find((p) => p.isSelf);
  assert.equal(self.agent, '芮娜');
  assert.match(self.avatar, /rena\.png/);
  assert.equal(self.hs, 31.5);
  assert.equal(self.kast, 76.2);
  assert.ok(self.weapons.length >= 1);
  assert.equal(self.weapons[0].name, 'Vandal');
  assert.equal(self.weapons[0].hs, 34.1);
});

test('reads real Mval scoreboard fields: used_agent, head_shots_rate, damage and performance_score', () => {
  const payload = { data: { detail: { my_team: 'Blue' }, scoreboard: [
    { user_name: '玩家#123', role_id: 'self', is_me: 1, team: 'Blue', kda: '18/9/7', score_avg: '285',
      used_agent: { id: 'uuid-15', name: '星礈', icon: 'https://img/15.png', avatar: 'https://img/head15.png' },
      damage: '178', head_shots_rate: '25.00%', total_head_shots: 13, performance_score: '348', performance_rating: '优秀',
      first_kill_count: 0, plant_count: 0, defuse_count: 0 },
    { user_name: '对手#456', role_id: 'rival', team: 'Red', kda: '25/7/8', score_avg: '360',
      used_agent: { name: '不死鸟', avatar: 'https://img/head06.png' }, damage: '217', head_shots_rate: '12.09%', performance_score: '489' },
  ] } };
  const players = A.normalizeScoreboard(payload, { selfId: 'self' });
  assert.equal(players.length, 2);
  const self = players.find((p) => p.isSelf);
  assert.equal(self.name, '玩家#123');
  assert.equal(self.agent, '星礈');
  assert.equal(self.agentId, 'uuid-15');
  assert.match(self.avatar, /head15\.png/);
  assert.equal(self.team, '我方');
  assert.equal(self.acs, 285);
  assert.equal(self.adr, 178);
  assert.equal(self.hs, 25);
  assert.equal(self.headshotHits, 13);
  assert.equal(self.rating, 348);
  assert.equal(self.grade, '优秀');
  const rival = players.find((p) => !p.isSelf);
  assert.equal(rival.agent, '不死鸟');
  assert.equal(rival.team, '敌方');
  assert.equal(rival.rating, 489);
});

test('WeGame performanceScore is ACS, not an independent rating', () => {
  const match = A.normalizeMatch({
    battle_id: 'wg-acs',
    game_enum: 'competitive',
    time: '2026-11-07 15:11:03',
    kda: '18/9/7',
    acs: 348.95,
    performanceScore: '348.95069892664304',
    statsScore: '6281',
    statsRoundsPlayed: 18,
  });
  assert.equal(match.acs, 349);
  assert.equal(match.rating, null);
});

test('weaponsFromEvents derives KPR from covered rounds, not whole-match rounds', () => {
  const events = [
    { killer: 'me', weaponId: 'aaaa', roundNum: 9 },
    { killer: 'me', weaponId: 'aaaa', roundNum: 10 },
    { killer: 'other', weaponId: 'aaaa', roundNum: 10 },
    { killer: 'me', weaponId: 'bbbb', roundNum: 11 },
  ];
  const rows = A.weaponsFromEvents(events, 'me', { aaaa: '幻影', bbbb: '鬼魅' }, 3);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, '幻影');
  assert.equal(rows[0].kills, 2);
  assert.equal(rows[0].rounds, 3);
  assert.equal(rows[0].kpr, 2 / 3);
});

test('season table covers years before 2025', () => {
  const a1 = A.seasonForStartedAt('2023-05-01T10:00:00+08:00');
  const a2 = A.seasonForStartedAt('2024-09-01T10:00:00+08:00');
  assert.ok(String(a1).startsWith('2023'));
  assert.ok(String(a2).startsWith('2024'));
});

test('career season summary only counts competitive matches and exposes sample counts', () => {
  const rows = A.normalizeMatches([
    { battle_id: 'c1', game_enum: 'competitive', time: '2026-11-01 20:00', kda: '20/10/5', score_avg: 300, adr: 180 },
    { battle_id: 'd1', game_enum: 'deathmatch', time: '2026-11-02 20:00', kda: '30/20/5', score_avg: 6000, adr: 90 },
    { battle_id: 'h1', game_enum: 'hurm', time: '2026-11-03 20:00', kda: '25/15/5', score_avg: 2500, adr: 80 },
    { battle_id: 'c2', game_enum: 'competitive', time: '2026-09-01 20:00', kda: '15/15/5', score_avg: 220, adr: 140 },
  ]);
  const summary = A.summarize(rows);
  assert.equal(summary.seasons.length, 2);
  assert.ok(summary.seasons.every((row) => row.mode === 'competitive'));
  assert.equal(summary.seasons.reduce((n, row) => n + row.count, 0), 2);
  assert.equal(summary.seasons.find((row) => row.id === '2026-a6').count, 1);
  assert.equal(summary.samples.adr, 4);
  const competitive = A.summarize(A.competitiveOnly(rows));
  assert.equal(competitive.samples.adr, 2);
  assert.equal(competitive.samples.acs, 2);
});

test('ADR aggregates by rounds but ACS by simple per-match average', () => {
  const rows = A.normalizeMatches([
    { battle_id: 'w1', game_enum: 'competitive', time: '2026-11-01 20:00', kda: '20/10/5', score_avg: 300, adr: 200, round_won: 13, round_fail: 7 },
    { battle_id: 'w2', game_enum: 'competitive', time: '2026-11-02 20:00', kda: '10/15/5', score_avg: 150, adr: 100, round_won: 4, round_fail: 12 },
  ]);
  const s = A.summarize(rows);
  // ADR 仍按回合加权（总伤害÷总回合）；ACS 按用户规格改为各场算术平均。
  assert.equal(s.adr, (200 * 20 + 100 * 16) / 36);
  assert.equal(s.acs, (300 + 150) / 2);
});

test('map breakdown includes first-kill and plant stats without inventing values', () => {
  const rows = A.normalizeMatches([
    { battle_id: 'm1', game_enum: 'competitive', time: '2026-11-01 20:00', used_map: 'Ascent', kda: '20/10/5', score_avg: 300, round_won: 13, round_fail: 7, firstKills: 4, result_title: '获胜' },
    { battle_id: 'm2', game_enum: 'competitive', time: '2026-11-02 20:00', used_map: 'Ascent', kda: '10/15/5', score_avg: 150, round_won: 4, round_fail: 12, firstKills: 0, result_title: '失败' },
  ]);
  const [map] = A.breakdown(rows, 'map');
  assert.equal(map.avgFirstKills, 2);
  assert.equal(map.firstKillSamples, 2);
  // 无逐回合首杀数据时回退到按场口径，并标记 basis，避免和逐回合口径混淆。
  assert.equal(map.firstKillWinRate, 100);
  assert.equal(map.firstKillWinBasis, 'match');
  assert.equal(map.firstKillRoundCount, 0);
  assert.equal(map.avgPlants, null, 'missing plant data must stay null');
  assert.equal(map.totalRounds, 36);
});

test('map breakdown firstKillWinRate counts rounds where I got first kill, not matches', () => {
  // 甲：本人首杀 3 回合（赢1负2），场次赢 → 按场口径 100%，按回合口径 33.3%。
  // 乙：本人首杀 1 回合（负），场次负。合并后逐回合 1/4=25%，按场 1/2=50%。
  const rows = A.normalizeMatches([
    {
      battle_id: 'fk1', game_enum: 'competitive', time: '2026-11-01 20:00', used_map: 'Ascent',
      kda: '20/10/5', score_avg: 300, round_won: 13, round_fail: 7, firstKills: 3, result_title: '获胜',
      roundLog: [
        { round_num: 0, is_attack: 1, is_win: 1, kills: 1, deaths: 0, damage: 300, firstKill: 1 },
        { round_num: 1, is_attack: 1, is_win: 0, kills: 1, deaths: 1, damage: 200, firstKill: 1 },
        { round_num: 2, is_attack: 0, is_win: 0, kills: 0, deaths: 1, damage: 100, firstKill: 1 },
        { round_num: 3, is_attack: 0, is_win: 1, kills: 2, deaths: 0, damage: 400, firstKill: 0 },
      ],
    },
    {
      battle_id: 'fk2', game_enum: 'competitive', time: '2026-11-02 20:00', used_map: 'Ascent',
      kda: '10/15/5', score_avg: 150, round_won: 8, round_fail: 13, firstKills: 1, result_title: '失败',
      roundLog: [
        { round_num: 0, is_attack: 1, is_win: 0, kills: 1, deaths: 1, damage: 150, firstKill: 1 },
        { round_num: 1, is_attack: 0, is_win: 1, kills: 1, deaths: 0, damage: 180, firstKill: 0 },
      ],
    },
  ]);
  const [map] = A.breakdown(rows, 'map');
  assert.equal(map.firstKillWinBasis, 'round', '有逐回合首杀数据时必须用回合口径');
  assert.equal(map.firstKillRoundCount, 4, '本人首杀回合数');
  assert.equal(map.firstKillRoundWins, 1, '本人首杀回合获胜数');
  assert.ok(Math.abs(map.firstKillWinRate - 25) < 0.01, '首杀胜率=1/4=25%，不是按场的 50%');
  assert.ok(Math.abs(map.firstKillMatchWinRate - 50) < 0.01, '按场口径仅作备查');
});

test('sideWinRates computes attack/defense win rate from real round logs only', () => {
  // 攻击 4 回合赢 3，防守 4 回合赢 1；round_num=-1 的总览行不算。
  const match = {
    mode: 'competitive',
    roundLog: [
      { round_num: -1, is_attack: 0, is_win: 0 },
      { round_num: 0, is_attack: 1, is_win: 1 },
      { round_num: 1, is_attack: 1, is_win: 1 },
      { round_num: 2, is_attack: 1, is_win: 1 },
      { round_num: 3, is_attack: 1, is_win: 0 },
      { round_num: 4, is_attack: 0, is_win: 1 },
      { round_num: 5, is_attack: 0, is_win: 0 },
      { round_num: 6, is_attack: 0, is_win: 0 },
      { round_num: 7, is_attack: 0, is_win: 0 },
    ],
  };
  const s = A.sideWinRates([match]);
  assert.equal(s.attackWins, 3);
  assert.equal(s.attackRounds, 4);
  assert.equal(s.defenseWins, 1);
  assert.equal(s.defenseRounds, 4);
  assert.equal(s.attackWinRate, 75);
  assert.equal(s.defenseWinRate, 25);
  assert.equal(s.samples, 1);
});

test('sideWinRates stays null when no round log exists (no estimation)', () => {
  const s = A.sideWinRates([{ mode: 'competitive' }, { mode: 'competitive', roundLog: [] }]);
  assert.equal(s.attackWinRate, null);
  assert.equal(s.defenseWinRate, null);
  assert.equal(s.samples, 0);
});

test('weaponSummary aggregates kills, damage and weighted headshot rate', () => {
  const matches = [
    { weapons: [{ name: '幻影', kills: 10, damage: 1600, headshotRate: 20 }, { name: '鬼魅', kills: 2, damage: 120, headshotRate: 50 }] },
    { weapons: [{ name: '幻影', kills: 10, damage: 1500, headshotRate: 30 }] },
  ];
  const list = A.weaponSummary(matches);
  assert.equal(list[0].name, '幻影');
  assert.equal(list[0].kills, 20);
  assert.equal(list[0].damage, 3100);
  assert.ok(Math.abs(list[0].headshotRate - 25) < 1e-10, 'equal kill counts weight headshot evenly');
});

test('firstKillSummary derives rate from real first-kill and round counts (no estimation)', () => {
  const matches = [
    { firstKills: 3, roundsWon: 13, roundsLost: 5, outcome: 'win' },
    { firstKills: 1, roundsWon: 8, roundsLost: 13, outcome: 'loss' },
    { firstKills: 0, roundsWon: 13, roundsLost: 2, outcome: 'win' },
    { roundsWon: 13, roundsLost: 7, outcome: 'win' }, // 无首杀真值，跳过
  ];
  const f = A.firstKillSummary(matches);
  assert.equal(f.total, 4);
  assert.equal(f.rounds, 54);
  assert.equal(f.samples, 3);
  assert.ok(Math.abs(f.rate - 4 / 54 * 100) < 1e-10);
  assert.equal(f.withFk, 2);
  assert.equal(f.withFkWins, 1);
  assert.equal(f.winRate, 50);
});

test('firstKillSummary stays null when no real data', () => {
  const f = A.firstKillSummary([{ roundsWon: 13, roundsLost: 7 }]);
  assert.equal(f.rate, null);
  assert.equal(f.samples, 0);
});

test('rateSummary derives KDR/KPR/DPR from kills, deaths and real rounds', () => {
  const r = A.rateSummary([
    { kills: 20, deaths: 10, roundsWon: 13, roundsLost: 7 },
    { kills: 10, deaths: 10, roundsWon: 10, roundsLost: 10 },
  ]);
  assert.equal(r.kills, 30);
  assert.equal(r.deaths, 20);
  assert.equal(r.rounds, 40);
  assert.equal(r.kdr, 1.5);
  assert.equal(r.kpr, 0.75);
  assert.equal(r.dpr, 0.5);
});

test('sideSplit computes attack/defense ADR from round damage, never fabricates side first kills', () => {
  const s = A.sideSplit([{
    id: 'm1',
    roundLog: [
      { round_num: -1, is_attack: 1, is_win: 1, damage: 999 },
      { round_num: 0, is_attack: 1, is_win: 1, kills: 2, deaths: 1, damage: 200 },
      { round_num: 1, is_attack: 0, is_win: 0, kills: 1, deaths: 2, damage: 100 },
    ],
  }]);
  assert.equal(s.attack.adr, 200);
  assert.equal(s.defense.adr, 100);
  assert.equal(s.attack.kpr, 2);
  assert.equal(s.defense.dpr, 2);
  assert.equal(s.attack.winRate, 100);
  assert.equal(s.defense.winRate, 0);
  assert.equal(s.attack.firstKillRate, null);
});

test('sameTierBaseline only uses real competitive tier samples with at least three matches', () => {
  const base = (tier) => ({ mode: 'competitive', tier, kills: 20, deaths: 10, assists: 5, roundsWon: 13, roundsLost: 7, acs: 240, adr: 160, kast: 75, hs: 25, outcome: 'win' });
  const s = A.sameTierBaseline([base(13), base(13), base(13), base(16), base(16)]);
  assert.equal(s['13'].count, 3);
  assert.equal(s['13'].kdr, 2);
  assert.equal(s['13'].kpr, 1);
  assert.equal(s['16'], undefined);
});

test('weaponSummary exposes per-weapon ADR without inventing weapon KDR', () => {
  const list = A.weaponSummary([
    { id: 'a', roundsWon: 10, roundsLost: 10, weapons: [{ name: '幻影', kills: 10, damage: 1600, headshotRate: 25 }] },
    { id: 'b', roundsWon: 10, roundsLost: 10, weapons: [{ name: '幻影', kills: 5, damage: 800, headshotRate: 20 }] },
  ]);
  assert.equal(list[0].adr, 60);
  assert.equal(list[0].kdr, null);
});

test('heatmapPoints maps kill and death events with map multipliers', () => {
  const mapMeta = { xMultiplier: 0.0001, xScalarToAdd: 0.5, yMultiplier: -0.0001, yScalarToAdd: 0.5 };
  const matches = [{
    id: 'm1', map: '亚海悬城', subject: 'me',
    killEvents: [
      { killer: 'me', victim: 'x', x: 1000, y: -2000, deathX: 3000, deathY: 1000 },
      { killer: 'x', victim: 'me', x: 3000, y: 1000 },
      { killer: 'other', victim: 'other', x: 1000, y: 1000 },
    ],
  }];
  const kills = A.heatmapPoints(matches, { map: '亚海悬城', subject: 'me', type: 'kill', mapMeta });
  assert.equal(kills.length, 1);
  assert.equal(kills[0].x, 0.6);
  assert.equal(kills[0].y, 0.7);
  const deaths = A.heatmapPoints(matches, { map: '亚海悬城', subject: 'me', type: 'death', mapMeta });
  assert.equal(deaths.length, 1);
  assert.equal(deaths[0].approximate, true);
  assert.equal(deaths[0].x, 0.8);
  assert.equal(deaths[0].y, 0.4);
  assert.equal(A.heatmapPoints(matches, { map: '亚海悬城', subject: 'me', type: 'kill', mapMeta: null }).length, 0);
});

test('heatmapDensity is match-count invariant and weights event share', () => {
  const size = 64;
  const radius = 4;
  const base = [
    { x: 0.25, y: 0.25, matchId: 'a' },
    { x: 0.25, y: 0.25, matchId: 'a' },
    { x: 0.25, y: 0.25, matchId: 'a' },
    { x: 0.75, y: 0.75, matchId: 'a' },
  ];
  const one = A.heatmapDensity(base, size, radius);
  // 同一分布复制到 12 场：每场归一化后求平均，逐像素必须一致。
  const many = [];
  for (let i = 0; i < 12; i += 1) for (const p of base) many.push({ ...p, matchId: `m${i}` });
  const twelve = A.heatmapDensity(many, size, radius);
  let maxDiff = 0;
  for (let i = 0; i < one.length; i += 1) maxDiff = Math.max(maxDiff, Math.abs(one[i] - twelve[i]));
  assert.ok(maxDiff < 1e-6, `density must not scale with match count, diff=${maxDiff}`);
  // 3:1 的事件占比必须读出冷热差，少数位置仍可见。
  const hot = 16 * size + 16;
  const cold = 48 * size + 48;
  assert.ok(one[hot] > one[cold], 'more events at a spot must read hotter');
  assert.ok(one[cold] > 0, 'minority spot stays visible');
  assert.equal(one[0], 0, 'far corner stays cold');
  assert.deepEqual([...A.heatmapDensity([], 8, 2)], new Array(64).fill(0));
});

test('heatmapDensity does not saturate across 100 matches', () => {
  const size = 64;
  const radius = 4;
  const points = [];
  for (let m = 0; m < 100; m += 1) {
    for (let k = 0; k < 20; k += 1) {
      const seed = (m * 37 + k * 17) % 101;
      const clustered = k < 12; // 每场 12 点聚集、8 点分散，模拟真实打法的热点
      points.push({
        x: clustered ? 0.28 + (seed / 101) * 0.08 : 0.08 + (seed / 101) * 0.84,
        y: clustered ? 0.28 + (((seed * 13) % 101) / 101) * 0.08 : 0.08 + (((seed * 13) % 101) / 101) * 0.84,
        matchId: `m${m}`,
      });
    }
  }
  const field = A.heatmapDensity(points, size, radius);
  let hotPixels = 0;
  for (const v of field) if (v > 0.6) hotPixels += 1;
  const ratio = hotPixels / field.length;
  assert.ok(ratio < 0.05, `saturated pixels ${(ratio * 100).toFixed(1)}% must stay low`);
  assert.ok(field.some((v) => v > 0.3), 'hotspots must still stand out');
});

test('normalizeMatch keeps locally stored kill events for heatmaps', () => {
  const match = A.normalizeMatch({ battle_id: 'k1', killEvents: [{ killer: 'me', x: 1, y: 2 }], subject: 'me' });
  assert.equal(match.subject, 'me');
  assert.equal(match.killEvents.length, 1);
});

test('analytics exports every helper used by the WeGame sync IPC', () => {
  // 主进程 wegame:syncBattles 依赖 normalizeMatch/normalizePlayer，
  // 漏删导出会让扫码成功后同步整条链路报 TypeError。
  for (const name of ['normalizeMatch', 'normalizeMatches', 'normalizePlayer', 'mergeMatches']) {
    assert.equal(typeof A[name], 'function', `${name} must be exported`);
  }
  const player = A.normalizePlayer({ name: '捷风', kills: 12, deaths: 8, assists: 3 }, 0, {});
  assert.equal(player.name, '捷风');
});

test('mapPoint uses callout bounds so every official callout lands inside the minimap', () => {
  // 官方 x/yScalarToAdd 对隐世修所会把全部点算到图外（实测 0/21），
  // callouts 是地图自带的真值点，按它的范围归一化才能与底图重合。
  const meta = {
    xMultiplier: 0.000075, yMultiplier: -0.000075, xScalarToAdd: 1.09345, yScalarToAdd: 0.642728,
    callouts: [
      { location: { x: -3357, y: -12715 } },
      { location: { x: 6721, y: -2643 } },
      { location: { x: 3100, y: -4683 } },
    ],
  };
  for (const callout of meta.callouts) {
    const point = A.mapPoint(callout.location.x, callout.location.y, meta);
    assert.ok(point, `callout ${callout.location.x} must map inside`);
    assert.ok(point.x >= 0 && point.x <= 1);
    assert.ok(point.y >= 0 && point.y <= 1);
  }
  assert.ok(A.mapPoint(-9000, -13000, meta) === null, 'points outside map bounds stay unrendered');
  assert.ok(A.mapBounds(meta).xmin < -3357);
});

test('callout-based mapping rotates to match the displayIcon minimap', () => {
  const meta = {
    xMultiplier: 0.000075, yMultiplier: -0.000075, xScalarToAdd: 0, yScalarToAdd: 0,
    callouts: [
      { location: { x: -1000, y: -1000 } }, { location: { x: 1000, y: 1000 } },
      { location: { x: -1000, y: 1000 } }, { location: { x: 1000, y: -1000 } },
    ],
  };
  const point = A.mapPoint(1000, 0, meta);
  // 先按 bounds 归一化得到 (0.98, 0.5)，displayIcon 需再做反对角变换 -> (0.5, 0.02)。
  assert.ok(Math.abs(point.x - 0.5) < 0.01);
  assert.ok(Math.abs(point.y - 0.02) < 0.01);
});

test('worldPoint follows the per-map calibration instead of guessing', () => {
  // 回放角色坐标和官方 API 不是同一个原点：只按 scale 投，实测只有两成落在图上。
  // 标定把朝向/缩放/平移固定成数据，这里锁住「按标定算」和「没标定就不投」两条。
  const meta = {
    xMultiplier: 0.000072, yMultiplier: -0.000072, xScalarToAdd: 0.454789, yScalarToAdd: 0.917752,
  };
  const calib = {
    orientation: 'antitranspose', scaleX: 1, scaleY: 1, offsetX: 0.3917, offsetY: 0.3504,
  };
  // 莲华古城实测的本人活动范围中心附近，人工核对过落在小地图内
  const point = A.worldPoint(5000, 0, meta, calib);
  assert.ok(point, '有标定时必须能投出来');
  assert.ok(point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1);
  assert.ok(A.worldPoint(5000, 0, meta, null) === null, '没标定就不能投，别拿 callout 边界硬凑');
  assert.ok(A.worldPoint(5000, 0, meta, { orientation: 'unknown-orientation' }) === null);
  // 越界的点直接丢掉，不夹到边上
  assert.ok(A.worldPoint(1e9, 0, meta, calib) === null);
});

test('worldPoint applies per-axis scale before the offset', () => {
  const meta = { xMultiplier: 0.001, yMultiplier: -0.001, xScalarToAdd: 0, yScalarToAdd: 1 };
  const calib = { orientation: 'none', scaleX: 0.5, scaleY: 0.5, offsetX: 0.1, offsetY: 0.1 };
  const point = A.worldPoint(400, 200, meta, calib);
  // u = 0.4, v = 0.8 -> 缩放 0.2/0.4 -> 平移 0.3/0.5
  assert.ok(Math.abs(point.x - 0.3) < 1e-6);
  assert.ok(Math.abs(point.y - 0.5) < 1e-6);
  // 缩放在平移之前做：先加偏移再缩放会得到 0.25/0.45，必须能区分开
  assert.ok(Math.abs(point.x - 0.25) > 1e-6);
});

test('minimap mask drops points outside the grey map silhouette', () => {  const meta = { callouts: [{ location: { x: 0, y: 0 } }, { location: { x: 1000, y: 1000 } }] };
  const matches = [{
    id: 'm1', map: '测试', subject: 'me',
    killEvents: [
      { killer: 'me', victim: 'other', x: 200, y: 200 },
      { killer: 'me', victim: 'other', x: 800, y: 800 },
    ],
  }];
  const mask = Array.from({ length: 64 }, () => '0'.repeat(32) + '1'.repeat(32));
  const points = A.heatmapPoints(matches, { map: '测试', subject: 'me', mapMeta: meta, mask });
  assert.equal(points.length, 1);
  assert.ok(points[0].x > 0.5);
});

test('weaponsFromEvents aggregates only self kills with known weapon ids', () => {
  const events = [
    { killer: 'me', weaponId: 'aa-bb' },
    { killer: 'me', weaponId: 'aa-bb' },
    { killer: 'me', weaponId: 'cc-dd' },
    { killer: 'other', weaponId: 'aa-bb' },
    { killer: 'me', weaponId: 'unknown' },
    { killer: 'me' },
  ];
  const rows = A.weaponsFromEvents(events, 'me', { 'aa-bb': '狂徒', 'cc-dd': '幻影' });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, '狂徒');
  assert.equal(rows[0].kills, 2);
  assert.equal(rows[1].name, '幻影');
  assert.equal(rows[1].kills, 1);
  assert.equal(A.weaponsFromEvents(events, null, { 'aa-bb': '狂徒' }).length, 0);
  assert.equal(A.weaponsFromEvents(null, 'me', {}).length, 0);
});

test('repairs WeGame scoreboard hero names from characterId and re-labels teams by self side', () => {
  const agents = new Map([['uuid-jett', '捷风'], ['uuid-sage', '贤者']]);
  const board = [
    { name: '我', isSelf: true, team: '敌方', agent: '未知英雄', agentId: 'uuid-jett', raw: { subject: 'me', teamId: 'Red', characterId: 'uuid-jett' } },
    { name: '队友', isSelf: false, team: '我方', agent: '未知英雄', agentId: 'uuid-sage', raw: { subject: 'mate', teamId: 'Red', characterId: 'uuid-sage' } },
    { name: '对手', isSelf: false, team: '敌方', agent: '未知英雄', agentId: 'uuid-jett', raw: { subject: 'rival', teamId: 'Blue', characterId: 'uuid-jett' } },
  ];
  const matches = [{ id: 'm1', source: 'WeGame', subject: 'me', agent: '未知英雄', agentId: 'uuid-jett', scoreboard: board }];
  const out = A.repairWegameScoreboards(matches, agents);
  assert.equal(out.repaired, 1);
  const fixed = out.matches[0];
  assert.equal(fixed.agent, '捷风');
  assert.deepEqual(fixed.scoreboard.map((p) => p.agent), ['捷风', '贤者', '捷风']);
  // 本人在红队：红队应标「我方」，蓝队才是「敌方」，原来的 Blue=我方 是反的。
  assert.deepEqual(fixed.scoreboard.map((p) => p.team), ['我方', '我方', '敌方']);
  // 幂等：再跑一次不应再有改动。
  assert.equal(A.repairWegameScoreboards(out.matches, agents).repaired, 0);
});

test('repair leaves legacy scoreboards with per-player team ids untouched', () => {
  const agents = new Map([['uuid-jett', '捷风']]);
  const board = ['a', 'b', 'c'].map((id, i) => ({
    name: id, isSelf: i === 0, team: id, agent: '未知英雄', agentId: 'uuid-jett', raw: { subject: id, teamId: `team-${id}` },
  }));
  const out = A.repairWegameScoreboards([{ id: 'old', source: 'WeGame', subject: 'a', scoreboard: board }], agents);
  assert.equal(out.matches[0].scoreboard[0].agent, '捷风');
  // 十人分不出两队时只修名字，队伍保持原值，不瞎标。
  assert.deepEqual(out.matches[0].scoreboard.map((p) => p.team), ['a', 'b', 'c']);
});

test('non-WeGame matches are not touched by the scoreboard repair', () => {
  const board = [{ name: 'x', isSelf: true, team: 'Team A', agent: '未知英雄', agentId: 'uuid-jett', raw: { subject: 'x', teamId: 'A' } }];
  const out = A.repairWegameScoreboards([{ id: 'd', source: '掌上无畏契约', scoreboard: board }], new Map([['uuid-jett', '捷风']]));
  assert.equal(out.repaired, 0);
  assert.equal(out.matches[0].scoreboard[0].agent, '未知英雄');
});

test('team labels follow the known self team instead of the Blue/Red literal', () => {
  const players = A.normalizeScoreboard({ data: { players: [
    { role_name: '我', teamId: 'team-red', is_self: 1, kills: 20, deaths: 10, assists: 5 },
    { role_name: '队友', teamId: 'team-red', kills: 12, deaths: 14, assists: 6 },
    { role_name: '对手', teamId: 'team-blue', kills: 9, deaths: 18, assists: 3 },
  ] } }, { myTeam: 'team-red' });
  assert.deepEqual(players.map((p) => p.team), ['我方', '我方', '敌方']);
});

test('calloutPoints uses per-map calibration and keeps every point on the map outline', () => {
  const maps = require('../assets/maps.json').data;
  const calibs = require('../assets/world-calib.json').maps || {};
  const masks = require('../assets/minimap-masks.json');
  const withCalib = maps.filter((m) => calibs[m.uuid] && masks[m.uuid]);
  assert.ok(withCalib.length >= 12, `expected >=12 calibrated maps, got ${withCalib.length}`);
  let totalChecked = 0;
  for (const meta of withCalib) {
    const points = A.calloutPoints(meta, calibs[meta.uuid], masks[meta.uuid]);
    assert.ok(points.length >= (meta.callouts.length - 2), `${meta.displayName}: too few projected points`);
    // 核心回归：任何点位都不许落到地图轮廓外的白底上。
    for (const p of points) {
      assert.ok(A.maskContains(masks[meta.uuid], p.x, p.y),
        `${meta.displayName} / ${p.name}: point outside map outline (${p.x.toFixed(3)},${p.y.toFixed(3)})`);
    }
    totalChecked += points.length;
  }
  assert.ok(totalChecked >= 250, `expected >=250 on-map points, got ${totalChecked}`);
  // 点位必须与热力点在 same 坐标系：拿同一个官方坐标，比较 callout 与 worldPoint+orient。
  const meta = maps.find((m) => m.displayName === '亚海悬城');
  const points = A.calloutPoints(meta, calibs[meta.uuid], masks[meta.uuid]);
  assert.ok(points.some((p) => p.name === '部署区'));
  assert.ok(points.some((p) => p.region === 'A区'));
  assert.ok(points.some((p) => p.region === 'B区'));
  // 不传黄点时，点位必须走 worldPoint+orientPoint（和热力点同坐标系）。
  const plain = A.calloutPoints(meta, calibs[meta.uuid], masks[meta.uuid], []);
  const callout = meta.callouts.find((c) => c.regionName === '部署区');
  const base = A.worldPoint(callout.location.x, callout.location.y, meta, calibs[meta.uuid]);
  const expected = A.orientPoint(base, meta.orientation);
  const hit = plain.find((p) => p.name === '部署区' && Math.abs(p.x - expected.x) < 1e-9 && Math.abs(p.y - expected.y) < 1e-9);
  assert.ok(hit, 'callout point must match worldPoint+orientPoint of its official coordinate');
  // 没有标定就不猜坐标：宁可标不出，也不能用 bounds 自归一化乱标。
  assert.deepEqual(A.calloutPoints(meta, null, masks[meta.uuid]), []);
  assert.deepEqual(A.calloutPoints(null), []);
});

test('deploy zones snap to the pixel-true yellow sites, one-to-one, without moving other callouts or spawns', () => {
  const maps = require('../assets/maps.json').data;
  const calibs = require('../assets/world-calib.json').maps || {};
  const masks = require('../assets/minimap-masks.json');
  const siteData = require('../assets/site-markers.json').maps || {};
  const withSites = maps.filter((m) => siteData[m.uuid] && calibs[m.uuid] && masks[m.uuid]);
  assert.ok(withSites.length >= 12, `expected >=12 maps with site markers, got ${withSites.length}`);
  for (const meta of withSites) {
    const sites = siteData[meta.uuid];
    const snapped = A.calloutPoints(meta, calibs[meta.uuid], masks[meta.uuid], sites);
    const plain = A.calloutPoints(meta, calibs[meta.uuid], masks[meta.uuid], []);
    const deploy = snapped.filter((p) => p.name === '部署区');
    const deployCallouts = (meta.callouts || []).filter((c) => c.regionName === '部署区').length;
    assert.equal(deploy.length, deployCallouts, `${meta.displayName}: deploy count must equal deploy callout count`);
    assert.ok(sites.length >= deployCallouts, `${meta.displayName}: fewer yellow sites than deploy zones`);
    // 每个部署区都必须精确落在一个黄点上（base 经 orientPoint 到渲染坐标），且互不重复。
    const expectedSites = sites.map((s) => A.orientPoint(s, meta.orientation));
    const usedSite = new Set();
    for (const d of deploy) {
      assert.equal(d.siteSnapped, true, `${meta.displayName}: deploy must be snapped`);
      let matched = -1;
      expectedSites.forEach((s, i) => { if (Math.abs(s.x - d.x) < 1e-9 && Math.abs(s.y - d.y) < 1e-9) matched = i; });
      assert.ok(matched >= 0, `${meta.displayName}: deploy not on a yellow site (${d.x.toFixed(3)},${d.y.toFixed(3)})`);
      assert.ok(!usedSite.has(matched), `${meta.displayName}: two deploys snapped to same site`);
      usedSite.add(matched);
    }
    // 非部署区点位、出生点不受吸附影响：数量与坐标都和未吸附版一致。
    const othersSnapped = snapped.filter((p) => p.name !== '部署区');
    const othersPlain = plain.filter((p) => p.name !== '部署区');
    assert.equal(othersSnapped.length, othersPlain.length, `${meta.displayName}: other callouts changed count`);
    for (let i = 0; i < othersPlain.length; i++) {
      assert.ok(Math.abs(othersSnapped[i].x - othersPlain[i].x) < 1e-9 && Math.abs(othersSnapped[i].y - othersPlain[i].y) < 1e-9,
        `${meta.displayName}: ${othersPlain[i].name} must not move on snap`);
    }
  }
});

test('spawnPoints uses the official 重生点 and keeps attack above defense after calibration', () => {
  const maps = require('../assets/maps.json').data;
  const calibs = require('../assets/world-calib.json').maps || {};
  const masks = require('../assets/minimap-masks.json');
  const withSpawns = maps.filter((m) => {
    const s = A.spawnPoints(m, calibs[m.uuid], masks[m.uuid]);
    return s.attack && s.defense;
  });
  assert.ok(withSpawns.length >= 11, `expected >=11 maps with spawn points, got ${withSpawns.length}`);
  for (const meta of withSpawns) {
    const { attack, defense } = A.spawnPoints(meta, calibs[meta.uuid], masks[meta.uuid]);
    assert.equal(attack.name, '重生点', `${meta.displayName} attack spawn name`);
    assert.equal(defense.name, '重生点', `${meta.displayName} defense spawn name`);
    // 默认朝向：攻方在上（y 小）、守方在下（y 大）。反转是界面层整体 180°，
    // 这里锁住初始真值方向，防止标注把攻守写反。
    assert.ok(defense.y > attack.y, `${meta.displayName}: defense must be below attack`);
  }
  // 裂变峡谷攻方侧还有「桥」，不能被误认成出生点。
  const fracture = maps.find((m) => m.displayName === '裂变峡谷');
  const spawns = A.spawnPoints(fracture, calibs[fracture.uuid], masks[fracture.uuid]);
  assert.equal(spawns.attack.name, '重生点');
  assert.ok(spawns.attack.y < 0.35 && spawns.attack.y < spawns.defense.y, 'fracture attack spawn should be in the upper half');
});
