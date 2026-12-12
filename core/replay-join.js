'use strict';

// 回放 ↔ 战绩 对齐（纯函数，双环境，无 require）
//
// 背景：国服 .vrf 解不出逐发命中与击杀归属，所以「补枪、残局、K/D、爆头、ADR、
// 回合胜负、攻防」这些在回放里是空的。但同一局在战绩接口里是有真值的——每回合
// 的击杀/死亡/伤害/胜负/攻防，以及整场 K/D、爆头率、ADR、首杀数。
//
// 难点是「认局」：回放不带对局 ID，只有地图与时间线。做法是：
//   1) 地图名与回合数必须完全一致；
//   2) 用「本人每回合是否阵亡」做指纹——回放侧由位置流中断推出，战绩侧由
//      roundLog.deaths > 0 给出。两者同一局必然逐回合吻合，不同局不可能吻合。
//   3) 只有唯一最高分、且吻合率达到下限才接；否则宁可不接并说明原因。
//
// 注意：这里绝不猜。有歧义就返回 ok:false 与候选数，界面显示「没对上」，
// 不拿「ego 最近的一场」当答案。

const JOIN_MIN_AGREEMENT = 0.75;

function toNum(v, fallback = null) {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/** 战绩里带回合明细、且地图与回合数都能对上的候选。 */
function candidatesFor(replay, matches, mapName) {
  const rounds = Array.isArray(replay && replay.roundWindows) ? replay.roundWindows.length : 0;
  if (!rounds) return [];
  const want = String(mapName || '').trim();
  if (!want) return [];
  return (Array.isArray(matches) ? matches : []).filter((m) => {
    if (!m) return false;
    if (String(m.map || '').trim() !== want) return false;
    const log = Array.isArray(m.roundLog) ? m.roundLog : [];
    if (log.length !== rounds) return false;
    // 没有胜负/攻防标记的明细没法用，直接排除
    return log.every((r) => r && (r.is_win === 0 || r.is_win === 1 || r.is_win === true || r.is_win === false));
  });
}

/** 回放侧的指纹：每回合本人是否阵亡（0 基回合号）。 */
function replayDeathPattern(geo) {
  const byRound = Array.isArray(geo && geo.survival && geo.survival.byRound) ? geo.survival.byRound : [];
  const out = new Map();
  for (const r of byRound) {
    if (!r) continue;
    const idx = toNum(r.round, null);
    if (idx === null) continue;
    out.set(idx, r.selfDied === true || r.selfDied === 1);
  }
  return out;
}

/** 战绩侧的指纹：每回合本人死亡数 > 0。 */
function matchDeathPattern(match) {
  const log = Array.isArray(match && match.roundLog) ? match.roundLog : [];
  const out = new Map();
  log.forEach((r, i) => out.set(i, toNum(r && r.deaths, 0) > 0));
  return out;
}

/** 两个指纹逐回合比对，返回吻合率；样本不足返回 null。 */
function agreementOf(replayPattern, matchPattern) {
  let total = 0;
  let same = 0;
  for (const [idx, died] of replayPattern) {
    if (!matchPattern.has(idx)) continue;
    total += 1;
    if (matchPattern.get(idx) === died) same += 1;
  }
  return total >= 5 ? same / total : null;
}

/** 战绩整场统计。adr/hs 若来自估算，标记出来，界面不冒充真值。 */
function statsOf(match) {
  const kills = toNum(match.kills, 0);
  const deaths = toNum(match.deaths, 0);
  const adr = toNum(match.adr, null);
  const hs = toNum(match.hs, null);
  const log = Array.isArray(match.roundLog) ? match.roundLog : [];
  const damage = log.reduce((s, r) => s + toNum(r && r.damage, 0), 0);
  return {
    kills,
    deaths,
    assists: toNum(match.assists, 0),
    kd: deaths > 0 ? kills / deaths : (kills > 0 ? kills : null),
    headshotRate: hs,
    headshotEstimated: match.hsEstimated === true,
    adr,
    adrEstimated: match.adrEstimated === true,
    kast: toNum(match.kast, null),
    kastEstimated: match.kastEstimated === true,
    acs: toNum(match.acs, null),
    firstKills: toNum(match.firstKills, null),
    damage,
    outcome: match.outcome || null,
  };
}

function roundsOf(match) {
  const log = Array.isArray(match.roundLog) ? match.roundLog : [];
  return log.map((r, i) => ({
    index: i,
    win: r.is_win === 1 || r.is_win === true,
    attack: r.is_attack === 1 || r.is_attack === true,
    kills: toNum(r.kills, 0),
    deaths: toNum(r.deaths, 0),
    assists: toNum(r.assists, 0),
    damage: toNum(r.damage, 0),
  }));
}

/**
 * 尝试把一份回放接上一场战绩。
 * @returns {{ok:true, ...}|{ok:false, reason:string, candidates:number}}
 */
function buildJoin(replay, matches, mapName) {
  const cands = candidatesFor(replay, matches, mapName);
  if (!cands.length) {
    return { ok: false, reason: 'no-candidate', candidates: 0 };
  }
  const rp = replayDeathPattern(replay && replay.geo);
  if (!rp.size) return { ok: false, reason: 'no-fingerprint', candidates: cands.length };

  const scored = cands.map((m) => ({
    match: m,
    agreement: agreementOf(rp, matchDeathPattern(m)),
    when: Date.parse(m.startedAt) || 0,
  })).filter((x) => x.agreement !== null);

  if (!scored.length) {
    return { ok: false, reason: 'no-fingerprint', candidates: cands.length };
  }
  scored.sort((a, b) => (b.agreement - a.agreement) || (b.when - a.when));
  const best = scored[0];
  const runner = scored[1];

  if (best.agreement < JOIN_MIN_AGREEMENT) {
    return { ok: false, reason: 'low-agreement', candidates: cands.length, agreement: best.agreement };
  }
  // 并列最高且都过关 → 分不清是哪一场，不接
  if (runner && runner.agreement === best.agreement && runner.agreement >= JOIN_MIN_AGREEMENT) {
    return { ok: false, reason: 'ambiguous', candidates: cands.length, agreement: best.agreement };
  }

  const m = best.match;
  const stats = statsOf(m);
  return {
    ok: true,
    matchId: m.id || m.matchId || null,
    map: m.map || mapName,
    startedAt: m.startedAt || null,
    mode: m.mode || null,
    outcome: stats.outcome,
    agreement: Math.round(best.agreement * 100) / 100,
    confidence: scored.length > 1 ? 'fingerprint' : 'unique',
    rounds: roundsOf(m),
    stats,
    note: `${m.map} · ${(m.roundLog || []).length} 回合 · 回合胜负、攻防、本人击杀与伤害取官方战绩（阵亡指纹吻合 ${Math.round(best.agreement * 100)}%）`,
  };
}

const replayJoinApi = {
  JOIN_MIN_AGREEMENT,
  candidatesFor,
  replayDeathPattern,
  matchDeathPattern,
  agreementOf,
  statsOf,
  roundsOf,
  buildJoin,
};
if (typeof module !== 'undefined' && module.exports) module.exports = replayJoinApi;
if (typeof window !== 'undefined') window.ValoReplayJoin = replayJoinApi;
