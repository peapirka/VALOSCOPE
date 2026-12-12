'use strict';

// 近 N 场基线 —— 录像分析的历史对照数据。
//
// 纪律：
// 1. 只从本机已同步的对局里算，不调接口、不猜。
// 2. 只给「录像分析和战绩数据口径能对上」的指标：KD、爆头率、ADR、ACS、
//    表现评分、首杀、残局、胜率、回合数。补枪率/预瞄率这类逐枪指标
//    WeGame 根本不给，这里就不编对照值，交给上层标「无历史对照」。
// 3. 样本不足（<3 场）时对应字段返回 null，不拿 1 场当「均值」。

const BASELINE_MODES = new Set(['competitive', 'unrated', 'premier', 'swiftplay']);

function bNum(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function bAvg(list) {
  const nums = (list || []).map(bNum).filter((n) => n !== null);
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function bRound(value, digits = 1) {
  const n = bNum(value);
  if (n === null) return null;
  const p = 10 ** digits;
  return Math.round(n * p) / p;
}

/**
 * @param {Array} matches 已标准化的对局（core/analytics 的 normalizeMatch 产物）
 * @param {number} limit  取最近多少场
 * @returns {{available:boolean, n:number, scope:string, kd:number|null, ...}}
 */
function baselineFrom(matches, limit = 10) {
  const all = (Array.isArray(matches) ? matches : [])
    .filter((m) => m && typeof m === 'object' && BASELINE_MODES.has(String(m.mode || '')));
  // 列表通常是新在前；有 startedAt 就按时间倒序，保证「近」是真的近。
  const sorted = all.slice().sort((a, b) => {
    const ta = String(a.startedAt || '');
    const tb = String(b.startedAt || '');
    if (!ta || !tb) return 0;
    return tb.localeCompare(ta);
  });
  const competitive = sorted.filter((m) => String(m.mode) === 'competitive');
  const useCompetitive = competitive.length >= 3;
  const pool = (useCompetitive ? competitive : sorted).slice(0, Math.max(1, limit));

  const out = {
    available: pool.length > 0,
    n: pool.length,
    scope: useCompetitive ? 'competitive' : 'mixed',
    limit,
    kd: null, hs: null, adr: null, acs: null, rating: null,
    firstKills: null, clutch: null, kast: null, winRate: null, rounds: null,
    samples: { hs: 0, adr: 0, acs: 0, rating: 0, kast: 0 },
  };
  if (!pool.length) return out;

  const kills = pool.reduce((s, m) => s + (bNum(m.kills) || 0), 0);
  const deaths = pool.reduce((s, m) => s + (bNum(m.deaths) || 0), 0);
  out.kd = deaths > 0 ? bRound(kills / deaths, 2) : null;

  const hsList = pool.map((m) => bNum(m.hs)).filter((n) => n !== null);
  out.samples.hs = hsList.length;
  out.hs = hsList.length >= 3 ? bRound(bAvg(hsList)) : null;

  const adrList = pool.map((m) => bNum(m.adr)).filter((n) => n !== null);
  out.samples.adr = adrList.length;
  out.adr = adrList.length >= 3 ? bRound(bAvg(adrList)) : null;

  const acsList = pool.map((m) => bNum(m.acs)).filter((n) => n !== null);
  out.samples.acs = acsList.length;
  out.acs = acsList.length >= 3 ? bRound(bAvg(acsList)) : null;

  const ratingList = pool.map((m) => bNum(m.rating)).filter((n) => n !== null);
  out.samples.rating = ratingList.length;
  out.rating = ratingList.length >= 3 ? bRound(bAvg(ratingList)) : null;

  const kastList = pool.map((m) => bNum(m.kast)).filter((n) => n !== null);
  out.samples.kast = kastList.length;
  out.kast = kastList.length >= 3 ? bRound(bAvg(kastList)) : null;

  const fkList = pool.map((m) => bNum(m.firstKills)).filter((n) => n !== null);
  out.firstKills = fkList.length >= 3 ? bRound(bAvg(fkList)) : null;

  const clutchList = pool.map((m) => bNum(m.clutch)).filter((n) => n !== null);
  out.clutch = clutchList.length >= 3 ? bRound(bAvg(clutchList)) : null;

  const wins = pool.filter((m) => String(m.outcome || '') === 'win').length;
  out.winRate = bRound((wins / pool.length) * 100);

  const roundList = pool
    .map((m) => {
      const w = bNum(m.roundsWon);
      const l = bNum(m.roundsLost);
      return w !== null && l !== null ? w + l : null;
    })
    .filter((n) => n !== null);
  out.rounds = roundList.length >= 3 ? bRound(bAvg(roundList)) : null;

  return out;
}

/** 对照文案：有基线就说清是哪几场，没有就直说没有。 */
function baselineLabel(base) {
  if (!base || !base.available) return '无历史对照';
  const scope = base.scope === 'competitive' ? '竞技' : '全部模式';
  return `近 ${base.n} 场${scope}均值`;
}

const valoBaselineApi = { baselineFrom, baselineLabel, BASELINE_MODES };

if (typeof module !== 'undefined' && module.exports) module.exports = valoBaselineApi;
if (typeof window !== 'undefined') window.ValoBaseline = valoBaselineApi;
