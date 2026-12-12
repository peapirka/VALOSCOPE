'use strict';

// 基准线层：把「这个数算好还是差」变成可判定的东西。
//
// 三个来源，优先级从高到低，界面必须能分清：
//   1. self  —— 本机回放档案里你自己的历史均值。真数据，样本 ≥3 才给。
//   2. band  —— 段位参考带。**大部分是我们按 FPS 常识估的**，只有 KD/爆头率/ADR
//               三项有公开战绩统计可对。所以每条带都带 basis 字段，界面按它标注
//               「公开统计」或「估计」，不许混成一锅当权威。
//   3. none  —— 都没有就直说没有，绝不编一个数糊上去。
//
// 方向纪律（最容易出错的地方）：不是所有指标都越高越好。
//   预瞄偏差 / 拉枪过冲 / 补枪延迟 / 补枪距离 / 首死 / 强开 —— 越低越好；
//   垂直偏差带符号，按绝对值判；技能释放是区间型，不分好坏；
//   回合次数类（本人首杀、首死回合）受回合数影响，不给段位带，只给自我对照。

const REF_VERSION = 1;

// 方向：up 越高越好 / down 越低越好 / abs 按绝对值越低越好 / range 落在带内即可
const METRIC_DIRECTION = {
  D01: 'up', D02: 'down', D03: 'abs', D04: 'down', D05: 'down', D06: 'up',
  D07: 'up', D08: 'down', D09: 'up', D10: 'down', D11: 'down', D12: 'up',
  D13: 'down', D14: 'range', D15: 'up', D16: 'up', D17: 'up', D18: 'up',
  D19: 'up', D20: 'up', D21: 'up', D22: 'up',
};

// 分组：界面按这个折叠。key 与 score.parts 的 key 有重叠，但这里是展示分组，
// 不与总分口径绑定（总分只有五维，展示分五组是为了把 22 项塞进可读的块）。
const METRIC_GROUPS = [
  { key: 'aim', label: '枪法机制', hint: '准星在线、什么时候开枪', ids: ['D01', 'D02', 'D03', 'D04', 'D05', 'D22'] },
  { key: 'aware', label: '意识站位', hint: '开打之前有没有准备好', ids: ['D06', 'D07', 'D08', 'D21'] },
  { key: 'team', label: '团队协作', hint: '人倒了有没有人接上', ids: ['D09', 'D10', 'D11', 'D12', 'D13'] },
  { key: 'econ', label: '经济道具', hint: '钱和技能花得值不值', ids: ['D14', 'D15', 'D16'] },
  { key: 'result', label: '结果', hint: '最后打出多少东西', ids: ['D17', 'D18', 'D19', 'D20'] },
];

// 段位键：按国内常见叫法，不给「辐能」这种极端分段（样本太少，估了也没意义）。
const RANKS = [
  { key: 'gold', label: '黄金' },
  { key: 'plat', label: '铂金' },
  { key: 'diamond', label: '钻石' },
  { key: 'asc', label: '超凡' },
];

// 参考带：[低, 高]。basis：public = 有公开战绩统计可对；estimate = 按 FPS 常识估的。
// 没有 band 的指标（null）＝ 不该拿段位比，界面上只显示自我对照。
const REF_BANDS = {
  D01: { unit: '%', basis: 'estimate', gold: [12, 20], plat: [18, 27], diamond: [24, 34], asc: [30, 42] },
  D02: { unit: '°', basis: 'estimate', gold: [6, 8], plat: [4.5, 6], diamond: [3.4, 4.5], asc: [2.6, 3.5] },
  D03: { unit: '°', basis: 'estimate', gold: [3.5, 5], plat: [2.5, 3.6], diamond: [1.8, 2.6], asc: [1.3, 2] },
  D04: { unit: '%', basis: 'estimate', gold: [50, 62], plat: [40, 52], diamond: [30, 41], asc: [22, 32] },
  D05: { unit: 'ms', basis: 'estimate', gold: [220, 340], plat: [160, 250], diamond: [115, 190], asc: [85, 145] },
  D06: { unit: '%', basis: 'estimate', gold: [15, 25], plat: [24, 35], diamond: [32, 44], asc: [40, 55] },
  D07: null, // 次数，受回合数影响，不给段位带
  D08: null,
  D09: { unit: '%', basis: 'estimate', gold: [38, 50], plat: [48, 60], diamond: [57, 68], asc: [65, 76] },
  D10: { unit: 'ms', basis: 'estimate', gold: [1600, 2600], plat: [1200, 1900], diamond: [900, 1400], asc: [650, 1050] },
  D11: { unit: 'm', basis: 'estimate', gold: [6, 10], plat: [5, 8], diamond: [4, 6.5], asc: [3, 5] },
  D12: { unit: '%', basis: 'estimate', gold: [8, 16], plat: [12, 22], diamond: [17, 28], asc: [22, 34] },
  D13: null, // 次数
  D14: null, // 区间型，且角色差异巨大
  D15: { unit: '%', basis: 'estimate', gold: [25, 40], plat: [35, 50], diamond: [44, 58], asc: [52, 68] },
  D16: { unit: '%', basis: 'public', gold: [50, 62], plat: [50, 62], diamond: [50, 62], asc: [50, 62] },
  D17: { unit: '', basis: 'public', gold: [0.88, 1.02], plat: [0.98, 1.12], diamond: [1.08, 1.24], asc: [1.18, 1.36] },
  D18: { unit: '%', basis: 'public', gold: [17, 22], plat: [20, 25], diamond: [22, 28], asc: [26, 33] },
  D19: { unit: '', basis: 'public', gold: [118, 140], plat: [132, 155], diamond: [148, 172], asc: [165, 195] },
  D20: null, // 自研评分，外部没有可比口径
  D21: { unit: '%', basis: 'estimate', gold: [45, 53], plat: [47, 55], diamond: [49, 58], asc: [51, 60] },
  D22: { unit: '%', basis: 'estimate', gold: [45, 58], plat: [55, 68], diamond: [65, 78], asc: [74, 86] },
};

const DIRECTION_TEXT = {
  up: '越高越好',
  down: '越低越好',
  abs: '偏差越小越好',
  range: '看是否在合理区间',
};

function rNum(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function rRound(value, digits = 1) {
  const n = rNum(value);
  if (n === null) return null;
  const p = 10 ** digits;
  return Math.round(n * p) / p;
}

function rAvg(list) {
  const nums = (list || []).map(rNum).filter((n) => n !== null);
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

/** 段位参考带 → 取中间值作为「参考线」；区间本身也留着，界面画带用。 */
function bandFor(metricId, rankKey) {
  const band = REF_BANDS[metricId];
  if (!band) return null;
  const key = RANKS.some((r) => r.key === rankKey) ? rankKey : 'plat';
  const range = band[key];
  if (!Array.isArray(range) || range.length !== 2) return null;
  return {
    metricId,
    rank: key,
    rankLabel: (RANKS.find((r) => r.key === key) || {}).label || '',
    low: range[0],
    high: range[1],
    mid: rRound((range[0] + range[1]) / 2, 2),
    unit: band.unit || '',
    basis: band.basis,
    basisLabel: band.basis === 'public' ? '公开统计' : '估计值',
  };
}

/**
 * 判定一个值相对参考带的位置。
 * @returns {{level:'good'|'fair'|'poor'|'none', pos:'low'|'mid'|'high'|null, text:string}}
 *   level 语义以「打得好不好」为准，不按数值高低：
 *     好 = 落在有利一侧；差 = 落在不利一侧；中 = 带内偏中性。
 *   方向为 down 的指标，数值低于带下沿反而是 good。
 */
function judge(value, band, direction) {
  const v = rNum(value);
  const dir = direction || 'up';
  if (v === null || !band) return { level: 'none', pos: null, text: '' };
  const probe = dir === 'abs' ? Math.abs(v) : v;
  const { low, high, unit } = band;
  const fmt = (n) => `${rRound(n, Number.isInteger(n) ? 0 : 1)}${unit}`;

  if (dir === 'range') {
    const inside = probe >= low && probe <= high;
    return {
      level: inside ? 'good' : 'fair',
      pos: inside ? 'mid' : (probe < low ? 'low' : 'high'),
      text: inside ? '在合理区间内' : `落在 ${fmt(low)}–${fmt(high)} 之外`,
    };
  }

  if (dir === 'down' || dir === 'abs') {
    if (probe <= low) return { level: 'good', pos: 'low', text: `已经做进 ${fmt(low)} 以内` };
    if (probe <= high) return { level: 'fair', pos: 'mid', text: `还在 ${fmt(low)}–${fmt(high)} 区间里` };
    return { level: 'poor', pos: 'high', text: `超出 ${fmt(high)}，明显偏大` };
  }

  if (probe >= high) return { level: 'good', pos: 'high', text: `已经超过 ${fmt(high)}` };
  if (probe >= low) return { level: 'fair', pos: 'mid', text: `正好在 ${fmt(low)}–${fmt(high)} 区间` };
  return { level: 'poor', pos: 'low', text: `只有 ${fmt(probe)}，低于 ${fmt(low)}` };
}

/**
 * 自我历史基线：把档案里的历史指标聚合成均值。
 * @param {Array} archive [{ at, mode, map, agent, metrics:{D01:38,...} }]
 * @param {object} opts { limit=10, map, agent, mode, currentId }
 * @returns {{available:boolean, n:number, scope:string, values:object, ranges:object}}
 */
function archiveBaseline(archive, opts = {}) {
  const limit = Math.max(1, rNum(opts.limit) || 10);
  const list = (Array.isArray(archive) ? archive : [])
    .filter((e) => e && typeof e === 'object' && e.metrics && typeof e.metrics === 'object')
    .filter((e) => !opts.currentId || e.id !== opts.currentId)
    .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));

  // 先按地图+英雄收窄：换图换角色，硬比没意义。样本不够再退回全量。
  const narrow = list.filter((e) => (!opts.map || e.map === opts.map) && (!opts.agent || e.agent === opts.agent));
  const pool = (narrow.length >= 3 ? narrow : list).slice(0, limit);
  const scope = narrow.length >= 3 && (opts.map || opts.agent) ? 'same-map-agent' : 'all';

  const values = {};
  const ranges = {};
  const counts = {};
  const ids = new Set();
  for (const e of pool) for (const id of Object.keys(e.metrics)) ids.add(id);
  for (const id of ids) {
    const nums = pool.map((e) => rNum(e.metrics[id])).filter((n) => n !== null);
    counts[id] = nums.length;
    if (nums.length < 3) continue;
    values[id] = rRound(rAvg(nums), 2);
    ranges[id] = { min: rRound(Math.min(...nums), 2), max: rRound(Math.max(...nums), 2), n: nums.length };
  }

  return {
    available: pool.length > 0,
    n: pool.length,
    scope,
    scopeLabel: scope === 'same-map-agent' ? `同图同英雄近 ${pool.length} 局` : `近 ${pool.length} 局`,
    values,
    ranges,
    counts,
  };
}

/**
 * 组装一条指标的对照：自我历史优先，没有就退段位带，都没有就是 none。
 * @returns {{kind:'self'|'band'|'none', value, text, level, band, self}}
 */
function referenceFor(metricId, value, selfBase, rankKey) {
  const dir = METRIC_DIRECTION[metricId] || 'up';
  const selfVal = selfBase && selfBase.values ? rNum(selfBase.values[metricId]) : null;
  const band = bandFor(metricId, rankKey);

  if (selfVal !== null) {
    const cur = rNum(value);
    const diff = cur === null ? null : rRound(cur - selfVal, 1);
    // 变动幅度小于历史值的 5% 就当持平，别把噪音标成进步。
    const scale = Math.abs(selfVal) > 0 ? Math.abs(selfVal) : 1;
    const rel = diff === null ? 0 : Math.abs(diff) / scale;
    const better = diff === null ? null
      : (dir === 'down' || dir === 'abs' ? diff < 0 : diff > 0);
    const level = diff === null || rel < 0.05 ? 'fair' : (better ? 'good' : 'poor');
    const lowerBetter = dir === 'down' || dir === 'abs';
    return {
      kind: 'self',
      value: selfVal,
      level,
      text: diff === null ? '' : `${diff > 0 ? '+' : ''}${diff}（${selfBase.scopeLabel} ${selfVal}）`,
      note: level === 'fair' ? '和历史持平' : (level === 'good' ? (lowerBetter ? '比历史更小' : '比历史更高') : (lowerBetter ? '比历史更大' : '比历史更低')),
      band,
      self: { value: selfVal, n: (selfBase.counts || {})[metricId] || selfBase.n, label: selfBase.scopeLabel },
      direction: dir,
    };
  }

  if (band) {
    const j = judge(value, band, dir);
    return {
      kind: 'band',
      value: band.mid,
      level: j.level,
      // 主行只放区间，判定短语走 note，避免「铂金 18–27% · 正好在 18–27% 区间」这种重复。
      text: `${band.rankLabel} ${band.low}–${band.high}${band.unit}`,
      note: j.text,
      band,
      self: null,
      direction: dir,
    };
  }

  return { kind: 'none', value: null, level: 'none', text: '没有同类对照', note: '', band: null, self: null, direction: dir };
}

/** 分组统计：每组几条、平均有没有问题，给 Tab 上的角标用。 */
function groupSummary(metrics) {
  const list = Array.isArray(metrics) ? metrics : [];
  const byId = new Map(list.map((m) => [m.id, m]));
  return METRIC_GROUPS.map((g) => {
    const items = g.ids.map((id) => byId.get(id)).filter(Boolean);
    const poor = items.filter((m) => m.ref && m.ref.level === 'poor').length;
    const good = items.filter((m) => m.ref && m.ref.level === 'good').length;
    return {
      key: g.key, label: g.label, hint: g.hint,
      total: items.length, poor, good,
      ids: g.ids.slice(),
    };
  });
}

/** 参考带图例文案：告诉用户这行字凭什么标「估计」。 */
function basisNote(band) {
  if (!band) return '';
  return band.basis === 'public'
    ? '公开战绩统计（分段位 K/D、爆头率、ADR 一类），与本工具口径一致。'
    : '按分段常见水平估的区间，不是官方或统计出来的精确均值，只看方向。';
}

const valoReferenceApi = {
  REF_VERSION,
  METRIC_DIRECTION,
  METRIC_GROUPS,
  RANKS,
  REF_BANDS,
  DIRECTION_TEXT,
  bandFor,
  judge,
  archiveBaseline,
  referenceFor,
  groupSummary,
  basisNote,
  rRound,
};

if (typeof module !== 'undefined' && module.exports) module.exports = valoReferenceApi;
if (typeof window !== 'undefined') window.ValoReference = valoReferenceApi;
