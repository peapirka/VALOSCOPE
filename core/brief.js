'use strict';

// 教练简报层 v3 —— VALOSCOPE 无畏档案 / 录像分析
//
// 唯一目标：不写复盘作文，只点最疼的一个问题，并当场给证据。
//
// 设计纪律（改之前先读）：
// 1. 首屏 5 项：一句话诊断、总分及变化（可展开构成）、最严重的 1 个问题、
//    2 条证据、下一场唯一目标。别的全部下沉。
// 2. 每条结论拆「事实 / 推断 / 建议」三型，事实必须带 anchors（回合号 + 毫秒
//    时间戳 + 回合内相对秒），界面据此跳到回合与逐枪。
// 3. 数字只从 view 已算好的字段取，不在这里重算第二套口径——文字与指标表引用
//    同一个对象，天然不会互相矛盾。
// 4. 没有对应数值就不生成结论：missing 记缺什么，pending 记「确认不了」。
// 5. 每个结论带 dataId，指向指标表同一行（D01–D21）。
// 6. 攻防各只留一个主问题 + 证据 + 可量化目标；样本 <3 回合不给结论。
// 7. 待核对项可被手动标记：未标记时依赖它的结论只能标「待核对」，不许当定论；
//    标记为「无法核对」时相关结论直接移除。
// 8. 纯函数、双环境可用。导出名 valoBriefApi，顶层不声明 num/api/round 等
//    容易和 app.js 撞车的全局名。

const BRIEF_KEY_ID = {
  score: 'D20',
  headline: 'D01', errYaw: 'D02', errPitch: 'D03', overshoot: 'D04', correction: 'D05',
  preaim: 'D06', firstKills: 'D07', firstDeaths: 'D08',
  tradeRate: 'D09', tradeDelay: 'D10', tradeGap: 'D11',
  clutchWin: 'D12', clutchForced: 'D13',
  utilityUses: 'D14', utilityFollow: 'D15', fullBuyWin: 'D16',
  kd: 'D17', hs: 'D18', adr: 'D19', counterStrafe: 'D22',
  openWin: 'D21',
};

// 口径常数：只在这里定义一次，指标口径文案与计算共用同一组值。
const CAL = {
  headBandDeg: 4,       // 头线判定带
  preaimTolDeg: 6,      // 首波预瞄朝向容差
  preaimHoldMs: 350,    // 首波预瞄最短停留
  preaimWindowMs: 1000, // 首枪前观察窗口
  flickWindowMs: 900,   // 拉枪窗口
  flickDeg: 6,          // 拉枪幅度门槛
  tradeWindowMs: 4000,  // 补枪窗口
  tradeGapM: 5,         // 米：有效补枪距离，超过这个距离基本来不及补
  closeM: 8,            // 近身
  midM: 18,             // 中距
  fullBuyCredits: 4000, // 全起门槛
  utilityWindowMs: 5000,// 道具后换血窗口
  clutchEarlyMs: 1500,  // 残局抢开判定窗口
  headM: 1.6,
  eyeM: 1.55,
  stopSpeed: 0.6,       // m/s：开火瞬间低于这个算停稳
  needStopSpeed: 1.2,  // m/s：开火前 500ms 内超过这个才算「本来在跑」
  stopLookbackMs: 500, // 判断「本来在不在动」的回溯窗口
  lowFpsMs: 200,       // 帧间隔超过这个，速度估计不可信
};

function brNum(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function brRound(value, digits = 1) {
  const n = brNum(value);
  if (n === null) return null;
  const p = 10 ** digits;
  return Math.round(n * p) / p;
}

function brClamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function brShare(part, total) {
  if (!total) return null;
  return brRound((part / total) * 100, 1);
}

function brBand(score) {
  if (score >= 80) return '稳';
  if (score >= 65) return '合格';
  if (score >= 50) return '待修';
  return '差';
}

function brFrac(a, b) {
  const n = brNum(a);
  const d = brNum(b);
  if (n === null || d === null || d <= 0) return '—';
  return `${Math.round(n)}/${Math.round(d)}`;
}

function brPctOf(a, b) {
  const n = brNum(a);
  const d = brNum(b);
  if (n === null || d === null || d <= 0) return '—';
  return `${brShare(n, d)}%`;
}

// ---------------------------------------------------------------------------
// 回合记录：把各模块输出按回合拼起来，作为一切结论的锚点来源
// ---------------------------------------------------------------------------
function buildRounds(v) {
  const contactBy = new Map();
  for (const e of (v.contact || {}).entries || []) contactBy.set(e.index, e);
  const clutchBy = new Map();
  for (const f of (v.clutch || {}).found || []) clutchBy.set(f.round, f);
  const preBy = new Map();
  for (const p of (v.preAim || {}).byRound || []) preBy.set(p.round, p);
  const shotsBy = new Map();
  for (const s of (v.aim || {}).entries || []) {
    if (s.round === null || s.round === undefined) continue;
    if (!shotsBy.has(s.round)) shotsBy.set(s.round, []);
    shotsBy.get(s.round).push(s);
  }

  return (v.rounds || []).map((r) => {
    const c = contactBy.get(r.index) || {};
    const list = shotsBy.get(r.index) || [];
    const head = list.filter((s) => s.headBand).length;
    const clutch = clutchBy.get(r.index) || null;
    const pre = preBy.get(r.index) || null;
    const diedSelf = (v.contact.tradeEntries || []).some((d) => d.round === r.index && d.victimIsSelf);
    return {
      index: r.index,
      round: r.index + 1,
      side: r.side,
      // 三态：true 胜 / false 负 / null 没解出（回放只有阵亡，没有包与结算）。
      win: r.win === true ? true : (r.win === false ? false : null),
      startMs: brNum(r.startMs),
      endMs: brNum(r.endMs),
      durationSec: brNum(r.durationSec),
      shots: list.length,
      headShots: head,
      headRate: list.length ? brShare(head, list.length) : null,
      kills: brNum(c.kills) || 0,
      myKills: brNum(r.myKills) || 0,
      firstT: brNum(c.firstT),
      firstIsOurs: c.firstIsOurs === true,
      firstKiller: c.firstKiller || null,
      firstVictimIsSelf: c.firstVictimIsSelf === true,
      firstDtMs: brNum(c.firstDtMs),
      tradeChances: brNum(c.tradeChances) || 0,
      trades: brNum(c.trades) || 0,
      diedSelf: diedSelf || c.selfDied === true,
      selfAliveSec: brNum(r.selfAliveSec),
      preAimed: pre ? pre.aimed === true : null,
      clutch,
      tags: Array.isArray(r.tags) ? r.tags : [],
      flag: '',
    };
  });
}

/**
 * 逐回合的一句话小结。全部由该回合已有字段拼出来，不做解释、不带形容词：
 * 架没架好 → 首接触归谁 → 补枪换没换上 → 你死没死 → 残局人数 → 输赢。
 * 逐回合复盘靠它，不是靠再写一段散文。
 */
function roundLine(r) {
  const bits = [];
  if (r.preAimed === true) bits.push('架好点');
  else if (r.preAimed === false) bits.push('没架好');
  if (r.firstT === null || r.firstT === undefined) bits.push('没有首接触');
  else if (r.firstVictimIsSelf) bits.push('首死是你');
  else if (r.firstIsOurs) {
    const dt = brNum(r.firstDtMs);
    bits.push(dt === null ? '我方先拿首杀' : `我方先拿首杀 · ${(dt / 1000).toFixed(1)}s`);
  } else bits.push('首杀被对面拿走');
  if (r.tradeChances > 0) bits.push(`补枪 ${r.trades}/${r.tradeChances}`);
  if (r.diedSelf) bits.push('你阵亡');
  if (r.clutch) bits.push(`残局 1v${brNum(r.clutch.enemies) || '?'}${r.clutch.win ? ' 拿下' : ' 没拿下'}`);
  bits.push(r.win === null ? '结果未解出' : (r.win ? '赢下' : '丢掉'));
  return bits.join(' · ');
}

/** 回合标签卡：只留复盘用得上的，把「N 次开火」这种弱信息挤掉。 */
function roundChips(r) {
  const out = [];
  if (r.firstIsOurs) out.push('首杀');
  if (r.firstVictimIsSelf) out.push('首死');
  if (r.diedSelf) out.push('阵亡');
  if (r.tradeChances > 0) out.push(`补枪 ${r.trades}/${r.tradeChances}`);
  if (r.clutch) out.push(`残局 1v${brNum(r.clutch.enemies) || '?'}`);
  for (const t of (r.tags || [])) {
    if (t === '爆头击杀') out.push('爆头');
    else if (t === '下包') out.push('下包');
    else if (!/次开火/.test(t) && !out.includes(t)) out.push(t);
  }
  return out;
}

/**
 * 只突出少数几个回合：高光取击杀最多的 2 个，致命取「首死 + 阵亡 + 丢分」
 * 权重最高的 2 个，互不重叠。全都标等于没标。
 */
function markRounds(recs) {
  const scored = recs.map((r) => {
    const hi = r.myKills * 10
      + (r.clutch && r.clutch.win ? 25 : 0)
      + (r.myKills >= 3 && r.win ? 10 : 0)
      + (r.win ? 2 : 0);
    const bad = (r.firstVictimIsSelf ? 12 : 0)
      + (r.firstT !== null && !r.firstIsOurs ? 6 : 0)
      + (r.diedSelf ? 6 : 0)
      + (!r.win ? 8 : 0)
      + (r.clutch && r.clutch.verdict && r.clutch.verdict.tone === 'bad' ? 12 : 0);
    return { r, hi, bad };
  });
  const highlights = scored
    .filter((x) => x.hi >= 12)
    .sort((a, b) => b.hi - a.hi)
    .slice(0, 2);
  const used = new Set(highlights.map((x) => x.r.index));
  const fatals = scored
    .filter((x) => x.bad >= 14 && !used.has(x.r.index))
    .sort((a, b) => b.bad - a.bad)
    .slice(0, 2);
  for (const x of highlights) x.r.flag = 'highlight';
  for (const x of fatals) x.r.flag = 'fatal';
  return recs;
}

function mkAnchor(rec, t) {
  if (!rec) return null;
  const ms = brNum(t);
  const at = ms !== null && rec.startMs !== null ? brRound((ms - rec.startMs) / 1000) : null;
  return { round: rec.round, index: rec.index, t: ms, atSec: at };
}

function anchorList(recs, filterFn, limit = 3) {
  return recs.filter(filterFn).slice(0, limit).map((r) => mkAnchor(r, r.firstT ?? r.startMs));
}

function roundOf(recs, round) {
  return (recs || []).find((r) => r.index === round) || null;
}

// ---------------------------------------------------------------------------
// 总分：五个可核对的维度加权，缺项按可用权重归一，覆盖率如实标注
// ---------------------------------------------------------------------------
function computeScore(v) {
  const parts = [];
  const add = (key, label, score, weight, note) => {
    const n = brNum(score);
    if (n === null) return;
    parts.push({ key, label, score: Math.round(brClamp(n, 0, 100)), weight, note: note || '' });
  };
  const aim = v.aim || {};
  const rounds = (v.rounds || []).length;

  if (aim.available) {
    const hl = brNum(aim.headLineRate);
    const ov = brNum(aim.overshootRate);
    const ea = brNum(aim.crosshairErrorAbs);
    let sum = 0;
    let w = 0;
    if (hl !== null) { sum += brClamp((hl - 20) / 50, 0, 1) * 100 * 0.4; w += 0.4; }
    if (ov !== null) { sum += brClamp((60 - ov) / 45, 0, 1) * 100 * 0.3; w += 0.3; }
    if (ea !== null) { sum += brClamp((6 - ea) / 5, 0, 1) * 100 * 0.3; w += 0.3; }
    if (w > 0) add('aim', '枪法', sum / w, 0.34, `头线 ${hl === null ? '—' : `${hl}%`}`);
  }

  const con = v.contact || {};
  {
    let sum = 0;
    let w = 0;
    const fd = brNum(con.firstDeaths);
    const tr = brNum(con.tradeRate);
    if (rounds > 0 && fd !== null) { sum += brClamp((0.5 - fd / rounds) / 0.45, 0, 1) * 100 * 0.5; w += 0.5; }
    if (tr !== null) { sum += brClamp((tr - 25) / 45, 0, 1) * 100 * 0.5; w += 0.5; }
    if (w > 0) add('trade', '交火', sum / w, 0.26, `补枪 ${tr === null ? '—' : `${tr}%`}`);
  }

  const cl = v.clutch || {};
  if (brNum(cl.total) >= 2 && brNum(cl.winRate) !== null) {
    add('clutch', '残局', brClamp((cl.winRate - 10) / 60, 0, 1) * 100, 0.14, `${cl.won}/${cl.total}`);
  }

  const eco = v.economy || {};
  if (brNum(eco.fullBuy) >= 2 && brNum(eco.fullBuyWin) !== null) {
    add('economy', '经济', brClamp((eco.fullBuyWin - 30) / 50, 0, 1) * 100, 0.16, `全起 ${eco.fullBuy} 局`);
  }

  const ut = v.utility || {};
  const fu = ut.followUp || {};
  if (brNum(fu.casts) >= 3 && brNum(fu.share) !== null) {
    add('utility', '道具', brClamp((fu.share - 30) / 55, 0, 1) * 100, 0.1, `${fu.withDamage}/${fu.casts} 有换血`);
  }

  if (!parts.length) return { value: null, band: null, parts: [], coverage: 0 };
  const totalW = parts.reduce((s, p) => s + p.weight, 0);
  const value = Math.round(parts.reduce((s, p) => s + p.score * p.weight, 0) / totalW);
  // 贡献分：这个维度给总分贡献了多少分（已按可用权重归一）
  for (const p of parts) p.points = brRound((p.score * p.weight) / totalW, 1);
  return {
    value,
    band: brBand(value),
    parts,
    coverage: Math.round(totalW * 100),
  };
}

/**
 * 总分构成 + 与上一局的涨跌来源。
 * 每一分都能拆到「哪个维度、多少分、占多少权重、贡献几分」，以及比上一局差在哪。
 */
function buildScoreBreakdown(score, prev, metrics) {
  const parts = (score.parts || []).map((p) => {
    const map = { aim: 'headline', trade: 'tradeRate', clutch: 'clutchWin', economy: 'fullBuyWin', utility: 'utilityFollow' };
    const m = metricByKey(metrics, map[p.key] || p.key);
    return {
      key: p.key,
      label: p.label,
      score: p.score,
      weight: Math.round(p.weight * 100),
      points: p.points,
      note: p.note || '',
      dataId: m ? m.id : '',
      anchors: m ? (m.anchors || []).slice(0, 2) : [],
      provisional: Boolean(m && m.provisional),
    };
  });

  const used = new Set((score.parts || []).map((p) => p.key));
  const all = [
    ['aim', '枪法', '没有解出视角（yaw/pitch），枪法维度整体未计算。'],
    ['trade', '交火', '没有首接触/补枪事件，交火维度未计算。'],
    ['clutch', '残局', '本局没有进入 1vX 残局，残局维度未计算。'],
    ['economy', '经济', '全起回合不足 2 个，经济维度未计算。'],
    ['utility', '道具', '技能释放不足 3 次，道具维度未计算。'],
  ];
  const dropped = all.filter(([key]) => !used.has(key)).map(([key, label, why]) => ({ key, label, why }));

  const prevParts = (prev && Array.isArray(prev.parts)) ? prev.parts : null;
  let deltaParts = null;
  let deltaSource = '';
  if (prevParts && prevParts.length) {
    deltaParts = parts.map((p) => {
      const before = prevParts.find((x) => x.key === p.key);
      const from = before ? brNum(before.points) : 0;
      const to = brNum(p.points) || 0;
      return {
        key: p.key, label: p.label, from: from === null ? 0 : from, to, points: brRound(to - (from || 0), 1),
        note: before ? `${before.note || ''} → ${p.note || ''}`.replace(/^ → /, '') : '上一局没算这一项',
      };
    }).sort((a, b) => Math.abs(b.points) - Math.abs(a.points));
    const top = deltaParts.filter((x) => Math.abs(x.points) >= 0.1).slice(0, 2);
    deltaSource = top.length
      ? top.map((x) => `${x.label} ${x.points > 0 ? '+' : ''}${x.points}（${x.note}）`).join('；')
      : '各维度贡献与上一局基本持平';
  }

  return {
    formula: '总分 = Σ(维度分 × 权重) ÷ 可用权重和 · 权重：枪法 34 / 交火 26 / 经济 16 / 残局 14 / 道具 10',
    parts,
    dropped,
    coverage: score.coverage,
    total: score.value,
    delta: (prev && brNum(prev.value) !== null && score.value !== null) ? Math.round(score.value - brNum(prev.value)) : null,
    deltaParts,
    deltaSource,
  };
}

// ---------------------------------------------------------------------------
// 归因：四个核心指标各自拆开「为什么会这样」，不只报一个数
// ---------------------------------------------------------------------------
function attrBlock(title, dataId, rows, conclusion, anchors) {
  return {
    title,
    dataId,
    rows: rows.filter((r) => r && r.value !== '—'),
    conclusion: conclusion || '',
    anchors: anchors || [],
    provisional: false,
  };
}

// 首波已架好率：分阵营 + 架好与没架好的胜负差
/** 急停样本的时间是绝对毫秒，锚点要换算成「回合内第几秒」，否则跳转标签会显示全场时长。 */
function csAnchor(recs, roundIdx, t) {
  const rec = (recs || []).find((r) => r.index === roundIdx);
  if (!rec) return null;
  const at = rec.startMs === null || rec.startMs === undefined ? null : brRound((t - rec.startMs) / 1000);
  return { round: rec.round, index: rec.index, t, atSec: at };
}

/**
 * 急停归因：不解释「为什么没停」，只把「速度和结果」摆在一起。
 * 回放看不到按键，所以这里判的是「开火瞬间还在不在动」，不是「有没有按反向键」。
 */
function attrCounterStrafe(v, recs) {
  const cs = v.counterStrafe || {};
  const all = (cs.samples || []).filter((s) => s.needStop && s.vShot !== null);
  if (!cs.available || all.length < 3) return null;

  const rate = (rows) => (rows.length ? rows.filter((s) => s.hit).length / rows.length : null);
  const stopped = all.filter((s) => s.stopped);
  const rolling = all.filter((s) => !s.stopped);
  const slow = rolling.filter((s) => s.vShot <= 1.5);

  // 停稳时长：只对停住的枪有意义
  const still = (lo, hi) => stopped.filter((s) => s.stillMs >= lo && (hi === null || s.stillMs < hi));
  const st1 = still(0, 150);
  const st2 = still(150, 300);
  const st3 = still(300, null);

  const fmt = (rows) => (rows.length ? `${Math.round(rate(rows) * 100)}%` : '—');
  const frac = (rows) => `${rows.filter((s) => s.hit).length}/${rows.length}`;
  const rows = [
    { label: '停稳后开火命中', value: fmt(stopped), note: frac(stopped) },
    { label: '带速度开火命中', value: fmt(rolling), note: frac(rolling) },
    { label: '残留速度 ≤1.5m/s', value: fmt(slow), note: frac(slow) },
    { label: '停稳 <150ms 就开', value: fmt(st1), note: frac(st1) },
    { label: '停稳 ≥300ms 才开', value: fmt(st3), note: frac(st3) },
  ];

  const a = rate(stopped);
  const b = rate(rolling);
  const atk = cs.bySide && cs.bySide.attack;
  const def = cs.bySide && cs.bySide.defense;
  let conclusion;
  if (a !== null && b !== null && a - b >= 0.15) {
    conclusion = `停住的 ${stopped.length} 枪命中 ${frac(stopped)}，还在动的 ${rolling.length} 枪只中 ${frac(rolling)}：第一枪准不准，差在开火那一下人停没停。`;
  } else if (stopped.length && st2.length + st3.length > 0 && st1.length >= stopped.length / 2) {
    conclusion = `${st1.length} 枪是停稳不到 150ms 就开的：停了但没等准星真正稳下来，别抢那一下。`;
  } else if (atk && def && atk.needStop >= 3 && def.needStop >= 3
    && Math.abs(atk.stopped / atk.needStop - def.stopped / def.needStop) >= 0.2) {
    const worse = atk.stopped / atk.needStop < def.stopped / def.needStop ? '进攻' : '防守';
    conclusion = `${worse}这边急停成功率明显低：不是手感问题，是这边习惯先冲出去再开枪。`;
  } else if (rolling.length) {
    conclusion = `${rolling.length} 枪带着速度开，命中 ${frac(rolling)}，和停住的 ${frac(stopped)} 差得不算多——但第一枪的偏差会累积到后面几枪。`;
  } else {
    conclusion = `需要停的 ${all.length} 枪全部停稳了，这项不是短板。`;
  }
  const bad = rolling.filter((s) => s.round !== null).slice(0, 3)
    .map((s) => csAnchor(recs, s.round, s.t)).filter(Boolean);
  return attrBlock('急停与停稳归因', BRIEF_KEY_ID.counterStrafe, rows, conclusion, bad);
}

function attrPreAim(v, recs) {
  const list = (v.preAim || {}).byRound || [];
  if (list.length < 3) return null;
  const of = (side) => list.filter((r) => r.side === side);
  const aimed = list.filter((r) => r.aimed);
  const notAimed = list.filter((r) => !r.aimed);
  const winA = aimed.filter((r) => r.win).length;
  const winN = notAimed.filter((r) => r.win).length;
  const atk = of('attack');
  const def = of('defense');
  const rows = [
    { label: '进攻已架好', value: brPctOf(atk.filter((r) => r.aimed).length, atk.length), note: brFrac(atk.filter((r) => r.aimed).length, atk.length) },
    { label: '防守已架好', value: brPctOf(def.filter((r) => r.aimed).length, def.length), note: brFrac(def.filter((r) => r.aimed).length, def.length) },
    { label: '架好的回合胜率', value: brPctOf(winA, aimed.length), note: brFrac(winA, aimed.length) },
    { label: '没架好的回合胜率', value: brPctOf(winN, notAimed.length), note: brFrac(winN, notAimed.length) },
  ];
  const rate = (a, b) => (b ? a / b : null);
  const rA = rate(winA, aimed.length);
  const rN = rate(winN, notAimed.length);
  let conclusion;
  if (rA !== null && rN !== null && rA - rN >= 0.2) {
    conclusion = `架好的 ${aimed.length} 回合赢 ${winA}，没架好的 ${notAimed.length} 回合只赢 ${winN}：差距在开局有没有先把准星放到位。`;
  } else if (atk.length >= 3 && def.length >= 3 && rate(atk.filter((r) => r.aimed).length, atk.length) + 0.2 <= rate(def.filter((r) => r.aimed).length, def.length)) {
    conclusion = `进攻只有 ${brPctOf(atk.filter((r) => r.aimed).length, atk.length)} 架好，防守 ${brPctOf(def.filter((r) => r.aimed).length, def.length)}：问题压在进攻开局，不是全局手感。`;
  } else if (aimed.length === 0) {
    conclusion = `${list.length} 个回合没有一次在开第一枪前架稳：每一波都是看到人才转准星。`;
  } else {
    conclusion = `架好 ${aimed.length}/${list.length}，架好与没架好的胜率差 ${brRound(((rA || 0) - (rN || 0)) * 100)} 个点，暂不构成主因。`;
  }
  return attrBlock('首波已架好率归因', BRIEF_KEY_ID.preaim, rows, conclusion,
    recs.filter((r) => r.preAimed === false).slice(0, 3).map((r) => mkAnchor(r, r.firstT ?? r.startMs)));
}

// 首接触胜率：首接触赢的回合占比，按阵营与开局 15 秒拆
function attrOpenWin(v, recs) {
  const withFirst = recs.filter((r) => r.firstT !== null);
  if (withFirst.length < 3) return null;
  const winOf = (list) => list.filter((r) => r.firstIsOurs).length;
  const atk = withFirst.filter((r) => r.side === 'attack');
  const def = withFirst.filter((r) => r.side === 'defense');
  const early = withFirst.filter((r) => r.firstDtMs !== null && r.firstDtMs <= 15000);
  const late = withFirst.filter((r) => r.firstDtMs === null || r.firstDtMs > 15000);
  const rows = [
    { label: '进攻首接触', value: brPctOf(winOf(atk), atk.length), note: brFrac(winOf(atk), atk.length) },
    { label: '防守首接触', value: brPctOf(winOf(def), def.length), note: brFrac(winOf(def), def.length) },
    { label: '开局 15 秒内', value: brPctOf(winOf(early), early.length), note: brFrac(winOf(early), early.length) },
    { label: '15 秒之后', value: brPctOf(winOf(late), late.length), note: brFrac(winOf(late), late.length) },
  ];
  const lost = withFirst.filter((r) => !r.firstIsOurs);
  const lostEarly = lost.filter((r) => r.firstDtMs !== null && r.firstDtMs <= 15000);
  let conclusion;
  if (!lost.length) {
    conclusion = `${withFirst.length} 个回合的首接触全是你方拿的人头，这一项不是短板；别为保数据去抢不该抢的枪。`;
  } else if (lostEarly.length >= Math.ceil(lost.length / 2)) {
    conclusion = `丢的 ${lost.length} 次首接触里 ${lostEarly.length} 次在开局 15 秒内：先手权是在开局就交出去的。`;
  } else {
    const side = winOf(atk) / Math.max(1, atk.length) < winOf(def) / Math.max(1, def.length) ? '进攻' : '防守';
    conclusion = `${side}端首接触最差（${brPctOf(winOf(side === '进攻' ? atk : def), (side === '进攻' ? atk : def).length)}）：第一个接触的人要么没信息，要么没人接。`;
  }
  return attrBlock('首接触胜率归因', BRIEF_KEY_ID.openWin, rows, conclusion,
    lost.slice(0, 3).map((r) => mkAnchor(r, r.firstT)));
}

// 补枪延迟：分档 + 「够得着却没补上」的比例
function attrTradeDelay(v) {
  const con = v.contact || {};
  const entries = con.tradeEntries || [];
  const chances = brNum(con.tradeChances) || 0;
  if (chances < 3) return null;
  const done = entries.filter((e) => brNum(e.delayMs) !== null);
  const bucket = (lo, hi) => done.filter((e) => e.delayMs >= lo && e.delayMs < hi).length;
  const fast = bucket(0, 1000);
  const mid = bucket(1000, 2500);
  const slow = bucket(2500, CAL.tradeWindowMs + 1);
  const fails = entries.filter((e) => brNum(e.delayMs) === null);
  const reachableFails = fails.filter((e) => brNum(e.nearestMateM) !== null && e.nearestMateM <= 12);
  const farFails = fails.filter((e) => brNum(e.nearestMateM) !== null && e.nearestMateM > 12);
  const rows = [
    { label: '≤1 秒换掉', value: `${fast} 次`, note: fast ? '反应到位' : '没有一次在 1 秒内' },
    { label: '1–2.5 秒', value: `${mid} 次`, note: mid ? '对手开始退掩体' : '—' },
    { label: '>2.5 秒', value: `${slow} 次`, note: slow ? '基本算没补上' : '—' },
    { label: '够得着却没补', value: `${reachableFails.length} 次`, note: `最近队友 ≤12 米` },
    { label: '够不着', value: `${farFails.length} 次`, note: '最近队友 >12 米' },
  ];
  let conclusion;
  if (reachableFails.length >= Math.max(2, farFails.length)) {
    conclusion = `没补上的 ${fails.length} 次里 ${reachableFails.length} 次队友就在 12 米内：不是距离，是没人盯这条枪线。`;
  } else if (farFails.length > reachableFails.length) {
    conclusion = `没补上的 ${fails.length} 次里 ${farFails.length} 次最近队友超过 12 米：站位脱节，想补也赶不到。`;
  } else if (slow + mid > fast) {
    conclusion = `换掉的 ${done.length} 次里 ${mid + slow} 次超过 1 秒：凶手已经退回掩体才被换，等于白换。`;
  } else {
    conclusion = `延迟集中在 ${mid + slow} 次，样本还不足以定性，先按「先补枪再想别的」执行。`;
  }
  return attrBlock('补枪延迟归因', BRIEF_KEY_ID.tradeDelay, rows, conclusion,
    entries.filter((e) => brNum(e.delayMs) !== null && e.delayMs > 2500).slice(0, 3)
      .map((e) => mkAnchor(roundOf(recsOf(v), e.round), e.t)).filter(Boolean));
}

// 补枪距离：按「阵亡时最近队友距离」分桶，看每桶的补枪成功率
function attrTradeGap(v) {
  const entries = (v.contact || {}).tradeEntries || [];
  const withGap = entries.filter((e) => brNum(e.nearestMateM) !== null);
  if (withGap.length < 3) return null;
  const buckets = [
    { label: '≤5 米', test: (d) => d <= 5 },
    { label: '5–12 米', test: (d) => d > 5 && d <= 12 },
    { label: '>12 米', test: (d) => d > 12 },
  ];
  const rows = buckets.map((b) => {
    const list = withGap.filter((e) => b.test(e.nearestMateM));
    const ok = list.filter((e) => brNum(e.delayMs) !== null).length;
    return { label: b.label, value: brPctOf(ok, list.length), note: `${brFrac(ok, list.length)} 次机会换掉` };
  });
  const far = withGap.filter((e) => e.nearestMateM > 12);
  const farOk = far.filter((e) => brNum(e.delayMs) !== null).length;
  const close = withGap.filter((e) => e.nearestMateM <= 5);
  const closeOk = close.filter((e) => brNum(e.delayMs) !== null).length;
  let conclusion;
  if (far.length >= 2 && farOk === 0) {
    conclusion = `最近队友 >12 米的 ${far.length} 次机会一次也没补上：距离直接判死，站位要收到 12 米内。`;
  } else if (close.length >= 3 && closeOk / close.length < 0.5) {
    conclusion = `≤5 米的 ${close.length} 次机会只换掉 ${closeOk} 次：人就在旁边也没补，问题在反应和分工。`;
  } else {
    conclusion = `补枪成功与距离没有明显相关（≤5 米 ${brPctOf(closeOk, close.length)}），先按「听到交火立刻贴上去」执行。`;
  }
  return attrBlock('补枪距离归因', BRIEF_KEY_ID.tradeGap, rows, conclusion,
    withGap.filter((e) => brNum(e.delayMs) === null && e.nearestMateM > 12).slice(0, 3)
      .map((e) => mkAnchor(roundOf(recsOf(v), e.round), e.t)).filter(Boolean));
}

// 归因函数的锚点需要回合表；单独抽一个，避免把 recs 传进每个函数。
function recsOf(v) {
  return buildRounds(v);
}

// ---------------------------------------------------------------------------
// 指标表：口径（算法/常数/数据源）+ 人话 + 归因 + 历史对照 + 锚点
// ---------------------------------------------------------------------------
function buildMetrics(v, base, recs, score) {
  const out = [];
  const missing = [];
  const aim = v.aim || {};
  const pre = v.preAim || {};
  const con = v.contact || {};
  const cl = v.clutch || {};
  const eco = v.economy || {};
  const ut = v.utility || {};
  const ss = v.selfStats || {};
  const rounds = (v.rounds || []).length;

  const push = (m) => {
    if (m.value === null || m.value === undefined || Number.isNaN(m.value)) {
      missing.push({ key: m.key, label: m.label, reason: m.reason || '本份回放没有这项数据' });
      return;
    }
    out.push({
      id: BRIEF_KEY_ID[m.key] || '',
      status: m.baseline === null || m.baseline === undefined ? 'no-baseline' : 'ok',
      ...m,
      baseline: m.baseline === undefined ? null : m.baseline,
      attribution: m.attribution || null,
    });
  };

  const shotAnchors = (filterFn, limit = 3) => (aim.entries || [])
    .filter(filterFn)
    .slice(0, limit)
    .map((s) => {
      const rec = roundOf(recs, s.round);
      return rec ? mkAnchor(rec, s.t) : null;
    })
    .filter(Boolean);

  const attrs = {
    preaim: attrPreAim(v, recs),
    openWin: attrOpenWin(v, recs),
    tradeDelay: attrTradeDelay(v),
    tradeGap: attrTradeGap(v),
    counterStrafe: attrCounterStrafe(v, recs),
  };

  // 头线率
  const hl = brNum(aim.headLineRate);
  const pitch = brNum(aim.crosshairErrorPitch);
  // 交火口径：国服回放没有逐发子弹，采样点从「每一枪」换成「每一段交火」。
  // 同一套偏差/头线口径仍然成立，但标签必须跟着改，不能拿「开火」冒充。
  const geo = v.basis === 'geometry';
  push({
    key: 'headline', label: geo ? '交火头线率' : '开火头线率', value: hl, unit: '%', decimals: 0,
    definition: geo
      ? `算法：把准星压到某个敌方头部（yaw 与 pitch 合成夹角 ≤${CAL.headBandDeg + 8}°、距离 ≤45m、连续 ≥250ms）算一段交火；每段取误差最小的那一帧，俯仰误差 ≤${CAL.headBandDeg}° 的段数 ÷ 交火段数。头部按身高 ${CAL.headM}m、眼高 ${CAL.eyeM}m 折算。数据源：aim.headLineRate（交火口径）。`
      : `算法：开火瞬间准星俯仰与「准星→目标头部」俯仰之差 ≤${CAL.headBandDeg}° 的枪数 ÷ 有目标位置的枪数；头部按身高 ${CAL.headM}m、眼高 ${CAL.eyeM}m 折算。数据源：aim.headLineRate。`,
    plain: geo ? '跟人对上枪的过程中，准星最后有没有落在头上。' : '开枪那一下，准星是不是已经在头上。',
    baseline: null,
    cause: pitch === null ? null
      : (pitch >= 2.5 ? `准星平均低 ${brRound(pitch)}°，等于压着枪口看地`
        : (pitch <= -2.5 ? `准星平均高 ${brRound(Math.abs(pitch))}°，架在头顶上沿`
          : `高度偏差只有 ${brRound(pitch)}°，高度没问题，丢的是横向`)),
    anchors: shotAnchors((s) => s.headBand === false, 3),
  });

  // 水平偏差
  const errAbs = brNum(aim.crosshairErrorAbs);
  push({
    key: 'errYaw', label: '水平预瞄偏差', value: errAbs, unit: '°', decimals: 1,
    definition: geo
      ? '算法：每一段交火里误差最小的那一帧，准星朝向与「准星→目标头部」真实方位的水平夹角绝对值，再对全部交火段求均值。数据源：aim.crosshairErrorAbs（交火口径）。'
      : '算法：开火瞬间准星朝向与「准星→目标」真实方位的水平夹角，逐枪取绝对值后求均值。数据源：aim.crosshairErrorAbs。',
    plain: '开枪那一刻，准星横向偏了多少度。',
    baseline: null,
    cause: errAbs === null ? null : (errAbs >= 4 ? '横向偏得多，属于先找人再开枪' : '横向基本到位'),
    anchors: shotAnchors((s) => s.errYaw !== null && Math.abs(s.errYaw) >= 3, 3),
  });

  // 垂直偏差
  push({
    key: 'errPitch', label: '垂直预瞄偏差', value: brNum(aim.crosshairErrorPitch), unit: '°', decimals: 1,
    definition: geo
      ? `算法：每一段交火里误差最小的那一帧，准星俯仰 − 目标头部俯仰，带符号求均值；正值＝准星偏低。头部高度按 ${CAL.headM}m、眼高 ${CAL.eyeM}m 计算。数据源：aim.crosshairErrorPitch（交火口径）。`
      : `算法：开火瞬间准星俯仰 − 目标头部俯仰，带符号求均值；正值＝准星偏低。头部高度按 ${CAL.headM}m、眼高 ${CAL.eyeM}m 计算。数据源：aim.crosshairErrorPitch。`,
    plain: '准星压得低，还是抬得高。',
    baseline: null,
    cause: null,
    anchors: shotAnchors((s) => s.errPitch !== null && Math.abs(s.errPitch) >= 3, 3),
  });

  // 拉枪过冲
  const over = brNum(aim.overshootRate);
  push({
    key: 'overshoot', label: '拉枪过冲率', value: over, unit: '%', decimals: 0,
    definition: `算法：开火前 ${CAL.flickWindowMs}ms 内拉枪幅度 >${CAL.flickDeg}°、且落点越过目标（误差方向与拉枪方向相反）的枪 ÷ 该窗口内有过拉枪的枪。数据源：aim.overshootRate。`,
    plain: '甩过头再往回拉的比例。',
    baseline: null,
    cause: over === null ? null
      : (over >= 45 ? `平均一次拉 ${brRound(brNum(aim.flickSize) ?? 0, 0)}°，幅度越大越容易过` : '幅度控制得住'),
    anchors: shotAnchors((s) => s.overshot === true, 3),
  });

  // 到位到开火
  push({
    key: 'correction', label: geo ? '锁定耗时' : '停稳到开火', value: brNum(aim.correctionMs), unit: 'ms', decimals: 0,
    definition: geo
      ? '算法：每一段交火从准星进入 12° 门限，到误差收敛进 3° 的间隔，求均值。数据源：aim.correctionMs（交火口径）。'
      : `算法：准星最后一次进入目标 ±${CAL.preaimTolDeg}° 内，到实际开火的间隔，求均值。数据源：aim.correctionMs。`,
    plain: '停稳之后隔多久才开枪。',
    baseline: null,
    cause: null,
    anchors: [],
  });

  // 急停成功率（新）：回放没有键盘输入，只能算物理结果
  const cs = v.counterStrafe || {};
  const csRate = brNum(cs.successRate);
  const csSamples = cs.samples || [];
  push({
    key: 'counterStrafe', label: '急停成功率', value: csRate, unit: '%', decimals: 0,
    definition: `算法：开火前 ${CAL.stopLookbackMs}ms 内速度曾 ≥${CAL.needStopSpeed}m/s（本来在跑、需要停）的枪里，开火瞬间速度 ≤${CAL.stopSpeed}m/s 的比例。速度＝相邻位置帧位移÷时间（坐标厘米转米），帧间隔 >${CAL.lowFpsMs}ms 的样本剔除。数据源：counterStrafe.samples[].vShot / vBefore。`,
    plain: '跑起来之后，有没有停住再开枪。',
    baseline: null,
    cause: csRate === null ? null : (csRate < 50
      ? `${cs.moving} 枪是还在动的时候开的，等于边走边打`
      : (cs.stillMsMedian !== null && cs.stillMsMedian < 150
        ? `停是停了，但只停了 ${cs.stillMsMedian}ms 就开枪，贴着停稳边缘打`
        : `大部分枪停稳了，中位停 ${cs.stillMsMedian ?? '—'}ms 才开`)),
    note: cs.needStop ? `${cs.stopped}/${cs.needStop} 枪` : '没有需要停的枪',
    attribution: attrs.counterStrafe,
    anchors: csSamples.filter((s) => s.needStop && !s.stopped && s.round !== null)
      .slice(0, 3).map((s) => csAnchor(recs, s.round, s.t)).filter(Boolean),
  });

  // 首波预瞄率
  const pFirst = brNum(pre.firstDuelPreAimed);
  push({
    key: 'preaim', label: '首波已架好率', value: pFirst, unit: '%', decimals: 0,
    definition: `算法：每回合第一枪前 ${CAL.preaimWindowMs}ms 内，视角停留 ≥${CAL.preaimHoldMs}ms 且全程在 ±${CAL.preaimTolDeg}° 内 → 该回合记「已架好」÷ 可统计回合（前 ${CAL.preaimWindowMs}ms 视角帧 <2 的回合剔除）。数据源：preAim.firstDuelPreAimed。`,
    plain: '开打之前有没有先把准星架好。',
    baseline: null,
    cause: pFirst === null ? null : (pFirst < 40 ? '多数回合是看到人才开始转准星' : '多数回合先架好再打'),
    note: pre.counted ? `${pre.aimed || 0}/${pre.counted} 回合` : '',
    attribution: attrs.preaim,
    anchors: recs.filter((r) => r.preAimed === false).slice(0, 3).map((r) => mkAnchor(r, r.firstT ?? r.startMs)),
  });

  // 首接触胜率（首接触）
  const fk = brNum(con.firstKills);
  const fd = brNum(con.firstDeaths);
  const duelTotal = (fk === null || fd === null) ? null : fk + fd;
  push({
    key: 'openWin', label: '首接触胜率', value: duelTotal ? brShare(fk, duelTotal) : null, unit: '%', decimals: 0,
    definition: '算法：队伍第一个击杀由我方完成的回合数 ÷ 有首接触的回合数（= 首杀 ÷(首杀+首死)）。首接触＝双方第一个照面谁先倒。数据源：contact.firstKills / contact.firstDeaths。',
    plain: '第一个照面，人头是谁拿的。',
    baseline: null,
    cause: duelTotal ? `${fk} 次我方先倒人、${fd} 次对面先倒人` : null,
    note: `${brFrac(fk, duelTotal)} 回合`,
    attribution: attrs.openWin,
    anchors: recs.filter((r) => r.firstT !== null && !r.firstIsOurs).slice(0, 3).map((r) => mkAnchor(r, r.firstT)),
  });

  // 本人首杀
  // 首杀：交火口径下只知道「谁先倒」，不知道是谁开的枪，
  // 所以只能说「我方首杀回合」，不能说「本人首杀」——这一句错了整页都在骗人。
  // 对上官方战绩时，「本人首杀」有真值；没对上就只到队伍这一级（位置流反推）。
  const joinedFirstKills = v.join && v.join.ok && v.join.stats ? brNum(v.join.stats.firstKills) : null;
  const selfFirstKills = joinedFirstKills !== null ? joinedFirstKills : recs.filter((r) => r.firstIsOurs).length;
  push({
    key: 'firstKills', label: joinedFirstKills !== null ? '本人首杀' : (geo ? '我方首杀回合' : '本人首杀'), value: rounds ? selfFirstKills : null, unit: '次', decimals: 0,
    definition: joinedFirstKills !== null
      ? '算法：官方战绩里本局由本人完成的首杀次数。数据源：join.stats.firstKills（已与回放对齐的那一场）。'
      : (geo
        ? '算法：该回合第一个阵亡的人属于敌方 → 记「我方先拿到人数优势」。回放没有击杀归属，所以只到队伍这一级，不归到个人。数据源：contact.entries[].firstIsOurs（交火口径）。'
        : '算法：本局第一个击杀由我方完成的回合数；有 isSelf 标记时只算本人拿的。数据源：contact.entries[].firstIsOurs。'),
    plain: '谁先帮队伍拿到人数优势。',
    baseline: brNum(base && base.firstKills),
    cause: joinedFirstKills !== null
      ? (joinedFirstKills === 0 ? '官方战绩里这局本人一次首杀都没有，第一接触都不是你开的' : `官方战绩里这局你拿了 ${joinedFirstKills} 次首杀`)
      : (geo
      ? (selfFirstKills === 0 ? '一局下来没有一回合是敌方先倒，第一接触全被对面拿走' : `${rounds} 回合里 ${selfFirstKills} 回合是敌方先倒（队伍层面，不归到个人）`)
      : (selfFirstKills === 0
        ? '这局没抢到首杀，第一接触基本都是对面先手'
        : (selfFirstKills >= 3 && selfFirstKills >= (fk || 0)
          ? `队伍 ${fk ?? 0} 次首杀里 ${selfFirstKills} 次是你拿的：第一枪靠你开，代价是没人替你补第二枪`
          : `队伍 ${fk ?? 0} 次首杀，你占 ${selfFirstKills} 次`))),
    note: joinedFirstKills !== null ? '官方战绩真值' : (geo ? `${selfFirstKills} / ${rounds} 回合` : `队伍首杀 ${fk ?? 0} 次`),
    anchors: recs.filter((r) => r.firstIsOurs).slice(0, 3).map((r) => mkAnchor(r, r.firstT)),
  });

  // 首死
  const early = brNum(con.firstDeathsEarly) || 0;
  push({
    key: 'firstDeaths', label: '首死回合', value: fd, unit: '次', decimals: 0,
    definition: '算法：本局第一个击杀由对方完成的回合数（含队友先倒，不只算本人）。数据源：contact.firstDeaths。',
    plain: '开局第一个倒下的是我方（不一定是你）的回合数。',
    baseline: null,
    cause: fd === 0
      ? `这 ${rounds} 回合第一枪都是你方开的`
      : (early > 0 ? `其中 ${early} 次发生在开局 15 秒内` : '交人都在开局 15 秒之后'),
    note: `${rounds} 回合`,
    anchors: recs.filter((r) => r.firstT !== null && !r.firstIsOurs).slice(0, 3).map((r) => mkAnchor(r, r.firstT)),
  });

  // 补枪率
  const tr = brNum(con.tradeRate);
  const delay = brNum(con.tradeDelay);
  const gap = brNum(con.tradeGap);
  push({
    key: 'tradeRate', label: '补枪率', value: tr, unit: '%', decimals: 0,
    definition: `算法：队友阵亡后 ${CAL.tradeWindowMs}ms 内凶手被击杀的次数 ÷ 我方阵亡次数（每次阵亡都算一次补枪机会）。数据源：contact.tradeRate。`,
    plain: '人倒了，有没有人立刻把凶手换掉。',
    baseline: null,
    cause: tr === null ? null
      : (brNum(con.tradeChances) < 3 ? '机会太少，先看站位有没有人能补'
        : (tr < 55
          ? (delay !== null && delay > 2500 && gap !== null && gap > 12
            ? `不是没人补，是够不到：阵亡点离补枪位平均 ${brRound(gap)} 米，人还在路上`
            : (delay !== null && delay > 2500
              ? `位置够得着，但平均 ${delay}ms 才换掉，慢在反应和犹豫`
              : `距离和反应都够（${gap === null ? '—' : `${brRound(gap)} 米`} / ${delay === null ? '—' : `${delay}ms`}），问题是没人盯这条枪线：${con.tradeChances} 次机会只换掉 ${con.trades} 次`))
          : '交换基本跟得上')),
    note: `${con.trades ?? 0}/${con.tradeChances ?? 0} 次机会`,
    anchors: (con.tradeEntries || []).filter((d) => d.delayMs !== null && d.delayMs > 2000).slice(0, 3)
      .map((d) => mkAnchor(roundOf(recs, d.round), d.t)).filter(Boolean),
  });

  // 补枪延迟
  push({
    key: 'tradeDelay', label: '补枪延迟', value: delay, unit: 'ms', decimals: 0,
    definition: `算法：补枪成功时「凶手被击杀 − 队友阵亡」的间隔均值，只统计 ${CAL.tradeWindowMs}ms 内换成功的次数。数据源：contact.tradeDelay。`,
    plain: '换人换得及时不及时。',
    baseline: null,
    cause: delay === null ? null : (delay > 2500 ? '超过 2.5 秒，对手已经退回掩体' : '2.5 秒内换掉，节奏是对的'),
    attribution: attrs.tradeDelay,
    anchors: (con.tradeEntries || []).filter((d) => d.delayMs !== null).slice(0, 3)
      .map((d) => mkAnchor(roundOf(recs, d.round), d.revengeT)).filter(Boolean),
  });

  // 补枪距离
  push({
    key: 'tradeGap', label: '补枪距离', value: gap, unit: 'm', decimals: 1,
    definition: '算法：补枪成功时，补枪者开火位置与阵亡点的水平距离均值（回放坐标单位厘米 ÷100 得米）。归因里另用「阵亡时最近存活队友距离」统计全部阵亡。数据源：contact.tradeGap。',
    plain: '来补枪的人离尸体有多远。',
    baseline: null,
    cause: gap === null ? null : (gap > 12 ? '距离太远，赶不到就是没补上' : '距离够得着'),
    // 具象化：把米数直接对到「有效补枪线 5 米」上，别只报一个数。
    note: gap === null ? '' : (gap > CAL.tradeGapM
      ? `平均 ${brRound(gap)} 米，超出 ${CAL.tradeGapM} 米有效补枪线`
      : `平均 ${brRound(gap)} 米，在 ${CAL.tradeGapM} 米有效补枪线内`),
    attribution: attrs.tradeGap,
    anchors: [],
  });

  // 残局胜率
  push({
    key: 'clutchWin', label: '残局胜率', value: brNum(cl.winRate), unit: '%', decimals: 0,
    definition: '算法：本队只剩一个人、对面还有 ≥1 人的回合中赢下的比例；人数由阵亡时序推、胜负取官方战绩，不写死 5v5。数据源：clutch.winRate。',
    plain: '一个人扛住的比例。',
    baseline: null,
    cause: brNum(cl.total) ? `${cl.won ?? 0}/${cl.total} 局` : null,
    anchors: (cl.found || []).slice(0, 3).map((f) => mkAnchor(roundOf(recs, f.round), f.startT)).filter(Boolean),
  });

  // 低期望强开
  // 「低期望强开」要开火时刻与下包状态；这两个字段来自逐发事件，几何口径没有。
  // 缺字段时给 null，绝不因为「筛不出东西」就报 0 次。
  const hasForcedFields = (cl.found || []).some((f) => f.earlyFire !== undefined && f.planted !== undefined);
  const forcedList = hasForcedFields ? (cl.found || []).filter((f) => f.earlyFire && !f.planted && brNum(f.enemies) >= 3) : [];
  push({
    key: 'clutchForced', label: '低期望强开', value: hasForcedFields && brNum(cl.total) ? forcedList.length : null, unit: '次', decimals: 0,
    definition: `算法：残局开始 ${CAL.clutchEarlyMs}ms 内主动开火、包未下、人数 1v3 以上的次数。数据源：clutch.found[]。`,
    plain: '人数不够还先冲出去找人。',
    baseline: null,
    cause: !hasForcedFields ? '要开火时刻与下包状态才能判，这一局没有逐发事件' : (forcedList.length ? '牌面最差的时候主动开战' : '没有在劣势牌面硬开'),
    anchors: forcedList.slice(0, 3).map((f) => mkAnchor(roundOf(recs, f.round), f.startT)).filter(Boolean),
  });

  // 道具次数
  push({
    key: 'utilityUses', label: '技能释放', value: brNum(ut.used), unit: '次', decimals: 0,
    definition: '算法：回放 abilities 事件中本人释放的技能次数（解析器只区分烟/闪/侦查等粗类）。数据源：utility.used。',
    plain: '这一局你交了几次技能。',
    baseline: null,
    cause: brNum(ut.used) === 0 ? '整局没有技能记录，可能是没交，也可能是解析器没记到' : null,
    anchors: (ut.entries || []).slice(0, 3).map((e) => mkAnchor(roundOf(recs, e.round), e.t)).filter(Boolean),
  });

  // 道具后换血
  const fu = ut.followUp || {};
  push({
    key: 'utilityFollow', label: '道具后换血', value: brNum(fu.share), unit: '%', decimals: 0,
    definition: `算法：每次释放技能后 ${CAL.utilityWindowMs}ms 内本人造成伤害 >0 的次数 ÷ 释放次数；同时给这些次数的平均伤害。数据源：utility.followUp。`,
    plain: '交完技能有没有真的换到血。',
    baseline: null,
    cause: brNum(fu.share) === null ? null
      : (brNum(fu.share) < 40 ? '技能交完没打起来，等于白交' : '技能后面基本都跟得上输出'),
    note: fu.avgDamage === null ? '' : `${fu.withDamage ?? 0}/${fu.casts ?? 0} 次 · 均 ${fu.avgDamage} 伤害`,
    anchors: (ut.entries || []).filter((e) => (e.followDamage || 0) > 0).slice(0, 3)
      .map((e) => mkAnchor(roundOf(recs, e.round), e.t)).filter(Boolean),
  });

  // 全起胜率
  push({
    key: 'fullBuyWin', label: '全起胜率', value: brNum(eco.fullBuyWin), unit: '%', decimals: 0,
    definition: `算法：本人单回合消费 ≥${CAL.fullBuyCredits} 信用点的回合胜率（信用点取回放 economy 事件累计）。数据源：economy.fullBuyWin。`,
    plain: '装备买齐的回合有没有拿下。',
    baseline: null,
    cause: brNum(eco.fullBuyWin) === null ? null
      : (brNum(eco.fullBuyWin) < 40 ? '钱花出去了但没换成回合' : '装备优势用上了'),
    note: `${eco.fullBuy ?? 0} 局全起`,
    anchors: (eco.byRound || []).filter((r) => r.tag === 'fullBuy' && !r.win).slice(0, 3)
      .map((r) => mkAnchor(roundOf(recs, r.round), null)).filter(Boolean),
  });

  // KD / 爆头率 / ADR —— 这三项能和战绩历史对齐
  push({
    key: 'kd', label: 'K/D', value: brNum(ss.kd), unit: '', decimals: 2,
    definition: '算法：本人击杀 ÷ 本人阵亡，本份回放内合计。数据源：killLog 汇总（selfStats.kd）。',
    plain: '这场换人赚不赚。',
    baseline: brNum(base && base.kd),
    cause: null,
    note: `${ss.kills ?? 0} 杀 / ${ss.deaths ?? 0} 死`,
    anchors: [],
  });

  push({
    key: 'hs', label: '爆头率', value: brNum(ss.headshotRate), unit: '%', decimals: 0,
    definition: '算法：本人爆头击杀数 ÷ 本人全部击杀数（是击杀占比，不是命中率）。数据源：killLog 的 headshot 标记。',
    plain: '杀人靠不靠头。',
    baseline: brNum(base && base.hs),
    cause: null,
    note: `${ss.headshotKills ?? 0}/${ss.kills ?? 0} 杀`,
    anchors: [],
  });

  push({
    key: 'adr', label: 'ADR 每回合伤害', value: brNum(ss.adr), unit: '', decimals: 0,
    definition: '算法：本人造成的总伤害 ÷ 回合数，与战绩页 ADR 同口径。数据源：damage 事件合计 ÷ rounds。',
    plain: '每回合能打出多少伤害。',
    baseline: brNum(base && base.adr),
    cause: null,
    note: `${ss.damage ?? 0} 总伤害 / ${ss.rounds ?? 0} 回合`,
    anchors: [],
  });

  // 总分
  push({
    key: 'score', label: '综合评分', value: score.value, unit: '', decimals: 0,
    definition: '算法：枪法/交火/残局/经济/道具五项按 34/26/14/16/10 加权后除以可用权重和；缺项的权重剔除并标注覆盖率。点首屏分数可展开完整构成。数据源：其余各指标。',
    plain: '这局整体打得怎么样，一个数。',
    baseline: null,
    cause: null,
    note: `覆盖 ${score.coverage}%`,
    anchors: [],
  });

  return { list: out, missing };
}

function metricById(metrics, id) {
  return (metrics || []).find((m) => m.id === id) || null;
}

function metricByKey(metrics, key) {
  return (metrics || []).find((m) => m.key === key) || null;
}

// ---------------------------------------------------------------------------
// 基准线：给每条指标加一个 ref（自我历史 / 段位参考带 / 无）。
// 参考模块让调用方注入，没注入就按运行环境惰性取——这样单测、渲染层、
// 主进程三种加载方式都不用改 brief 的内部结构。
// ---------------------------------------------------------------------------
function referenceModule(options) {
  if (options && options.reference) return options.reference;
  if (typeof module !== 'undefined' && module.exports) {
    try { return require('./reference'); } catch (_) { return null; }
  }
  return typeof window !== 'undefined' ? window.ValoReference || null : null;
}

function attachReferences(metrics, options = {}) {
  const R = referenceModule(options);
  if (!R || typeof R.referenceFor !== 'function') return { metrics, groups: [], rank: null, self: null };
  const selfBase = options.selfBase || null;
  const rank = options.rank || 'plat';
  for (const m of metrics) {
    if (!m || !m.id) continue;
    m.ref = R.referenceFor(m.id, m.value, selfBase, rank);
  }
  return {
    metrics,
    groups: typeof R.groupSummary === 'function' ? R.groupSummary(metrics) : [],
    rank,
    rankLabel: (R.RANKS.find((r) => r.key === rank) || {}).label || '',
    self: selfBase && selfBase.available
      ? { n: selfBase.n, label: selfBase.scopeLabel, values: selfBase.values }
      : null,
  };
}

// ---------------------------------------------------------------------------
// 主问题候选（文案压缩成动作指令，不写解释套话）
// ---------------------------------------------------------------------------
function buildIssues(v, recs, metrics) {
  const aim = v.aim || {};
  const con = v.contact || {};
  const cl = v.clutch || {};
  const ut = v.utility || {};
  const eco = v.economy || {};
  const rounds = (v.rounds || []).length;
  const issues = [];

  const mTrade = metricByKey(metrics, 'tradeRate');
  const mDelay = metricByKey(metrics, 'tradeDelay');
  const mGap = metricByKey(metrics, 'tradeGap');
  const mFirstD = metricByKey(metrics, 'firstDeaths');
  const mHl = metricByKey(metrics, 'headline');
  const mPre = metricByKey(metrics, 'preaim');
  const mFollow = metricByKey(metrics, 'utilityFollow');
  const mFull = metricByKey(metrics, 'fullBuyWin');

  // 1. 补枪
  if (mTrade && brNum(con.tradeChances) >= 3 && brNum(con.tradeRate) < 55) {
    const slow = (con.tradeEntries || []).filter((d) => d.delayMs !== null && d.delayMs > 2000);
    issues.push({
      id: 'trade-slow', side: 'both',
      severity: (55 - brNum(con.tradeRate)) + (brNum(con.tradeDelay) > 2500 ? 8 : 0),
      title: '人倒了没人换',
      oneLine: `补枪率 ${mTrade.value}%：${con.tradeChances} 次机会只换掉 ${con.trades} 次。`,
      fact: {
        text: `队友阵亡 ${con.tradeChances} 次，${con.trades} 次在 4 秒内换掉凶手，补枪率 ${mTrade.value}%。`,
        anchors: slow.slice(0, 3).map((d) => mkAnchor(roundOf(recs, d.round), d.t)).filter(Boolean),
        dataId: mTrade.id,
      },
      inferred: mTrade.cause ? { text: mTrade.cause, dataId: [mDelay && mDelay.id, mGap && mGap.id].filter(Boolean).join(' / ') } : null,
      advice: { text: '听到队友交火立刻补枪，4 秒内没机会就退回架点，别追第二个人。' },
      dataIds: [mTrade.id, mDelay && mDelay.id, mGap && mGap.id].filter(Boolean),
    });
  }

  // 2. 首死
  if (mFirstD && brNum(con.firstDeaths) >= 3) {
    const early = brNum(con.firstDeathsEarly) || 0;
    issues.push({
      id: 'first-death-early', side: 'both',
      severity: (con.firstDeaths - 2) * 4 + (early / Math.max(1, con.firstDeaths) >= 0.5 ? 10 : 0),
      title: '开局先掉人',
      oneLine: `${rounds} 个回合首死 ${con.firstDeaths} 次${early ? `，${early} 次在开局 15 秒内` : ''}。`,
      fact: {
        text: `首死 ${con.firstDeaths} 次，占 ${brShare(con.firstDeaths, rounds)}% 的回合${early ? `；${early} 次发生在回合开始 15 秒内` : ''}。`,
        anchors: recs.filter((r) => r.firstT !== null && !r.firstIsOurs).slice(0, 3).map((r) => mkAnchor(r, r.firstT)),
        dataId: mFirstD.id,
      },
      inferred: early
        ? { text: '15 秒内交人＝进点前没信息、也没等队友到位。', dataId: mFirstD.id }
        : { text: '首死都在正面对枪，先手枪线没占住。', dataId: mFirstD.id },
      advice: { text: '开局 15 秒只做两件事：静音拿信息、等队友到位。' },
      dataIds: [mFirstD.id],
    });
  }

  // 3. 头线
  if (mHl && brNum(aim.headLineRate) < 45) {
    issues.push({
      id: 'headline-low', side: 'both',
      severity: (45 - brNum(aim.headLineRate)) + 6,
      title: '准星不在头上',
      oneLine: `${aim.samples} 枪里只有 ${mHl.value}% 开火时准星在头线 ±4° 内。`,
      fact: {
        text: `有目标位置的 ${aim.samples} 枪中，${mHl.value}% 开火瞬间准星落在头部 ±4° 内。`,
        anchors: (mHl.anchors || []).slice(0, 3),
        dataId: mHl.id,
      },
      inferred: mHl.cause ? { text: mHl.cause, dataId: [mHl.id, BRIEF_KEY_ID.errPitch].join(' / ') } : null,
      advice: { text: '靶场只练：移动→急停→准星贴头线两发点射。' },
      dataIds: [mHl.id, BRIEF_KEY_ID.errPitch],
    });
  }

  // 4. 预瞄
  if (mPre && brNum(aim.available) && brNum(aim.headLineRate) !== null && brNum(mPre.value) < 40) {
    issues.push({
      id: 'preaim-low', side: 'both',
      severity: (40 - brNum(mPre.value)) + 4,
      title: '开打才找架位',
      oneLine: `第一枪之前已经架好的回合只有 ${mPre.value}%。`,
      fact: {
        text: `统计的 ${(v.preAim || {}).counted || recs.length} 个回合里，第一枪前 1 秒准星已稳定在目标朝向的占 ${mPre.value}%。`,
        anchors: (mPre.anchors || []).slice(0, 3),
        dataId: mPre.id,
      },
      inferred: { text: '看到人才转准星，每一波都让对手先手。', dataId: mPre.id },
      advice: { text: '开局先把准星贴到常见架位高度，再推进。' },
      dataIds: [mPre.id],
    });
  }

  // 5. 残局强开
  const forced = (cl.found || []).filter((f) => f.earlyFire && !f.planted && brNum(f.enemies) >= 3);
  if (forced.length) {
    issues.push({
      id: 'clutch-forced', side: 'both',
      severity: forced.length * 8 + 5,
      title: '残局硬开',
      oneLine: `${forced.length} 次在包没下、1v3 以上的牌面里先冲出去找人。`,
      fact: {
        text: `${forced.length} 个残局在包未下、人数 1v3 以上时，残局开始 1.5 秒内就开火。`,
        anchors: forced.slice(0, 3).map((f) => mkAnchor(roundOf(recs, f.round), f.startT)).filter(Boolean),
        dataId: BRIEF_KEY_ID.clutchForced,
      },
      inferred: { text: '这种牌面对枪期望值最低，赢一次是运气。', dataId: BRIEF_KEY_ID.clutchWin },
      advice: { text: '残局先停两秒：数人数、看包、看时间，再决定打还是拖。' },
      dataIds: [BRIEF_KEY_ID.clutchForced, BRIEF_KEY_ID.clutchWin],
    });
  }

  // 6. 道具没换血
  if (mFollow && brNum(ut.followUp && ut.followUp.casts) >= 4 && brNum(mFollow.value) < 40) {
    issues.push({
      id: 'utility-no-followup', side: 'both',
      severity: (40 - brNum(mFollow.value)) + 3,
      title: '技能白交',
      oneLine: `${ut.followUp.casts} 次技能里只有 ${ut.followUp.withDamage} 次在 5 秒内打出伤害。`,
      fact: {
        text: `交出技能后 5 秒内造成伤害的次数 ${ut.followUp.withDamage}/${ut.followUp.casts}，占 ${mFollow.value}%。`,
        anchors: (mFollow.anchors || []).slice(0, 3),
        dataId: mFollow.id,
      },
      inferred: { text: '技能交完没人跟，那张牌等于打空。', dataId: mFollow.id },
      advice: { text: '交烟/闪前确认队友到位，交完立刻跟进去打。' },
      dataIds: [mFollow.id],
    });
  }

  // 7. 经济
  if (mFull && brNum(eco.fullBuy) >= 2 && brNum(eco.fullBuyWin) < 40) {
    issues.push({
      id: 'econ-fullbuy', side: 'both',
      severity: (40 - brNum(eco.fullBuyWin)) + 2,
      title: '全起没换成回合',
      oneLine: `${eco.fullBuy} 个全起回合只赢了 ${Math.round((eco.fullBuyWin / 100) * eco.fullBuy)} 个。`,
      fact: {
        text: `全起回合 ${eco.fullBuy} 个，胜率 ${mFull.value}%。`,
        anchors: (mFull.anchors || []).slice(0, 3),
        dataId: mFull.id,
      },
      inferred: { text: '装备优势没换成回合，通常是进点节奏拖到对手回防到位。', dataId: mFull.id },
      advice: { text: '全起回合提前 5 秒进点，先手道具开路。' },
      dataIds: [mFull.id],
    });
  }

  issues.sort((a, b) => b.severity - a.severity);
  return issues;
}

// ---------------------------------------------------------------------------
// 进攻复盘 / 防守复盘：各一个核心问题 + 2 条证据 + 一个可量化目标
// ---------------------------------------------------------------------------
const SIDE_GOAL = {
  'trade-slow': { key: 'tradeRate', dir: 'up', step: 15, how: '下一次每个人倒地，4 秒内必须有人补掉凶手。' },
  'first-death-early': { key: 'firstDeaths', dir: 'down', step: 1, how: '这条边的首死比本场少 1 次，开局 15 秒不主动对枪。' },
  'headline-low': { key: 'headRate', dir: 'up', step: 12, how: '这条边的交火前先把准星贴到墙角高度。' },
  'preaim-low': { key: 'preaim', dir: 'up', step: 1, how: '这条边每回合第一枪前先架好，打完数有几个回合是架好再打。' },
};

function sideReview(v, recs) {
  const build = (side) => {
    const list = recs.filter((r) => r.side === side);
    const rounds = list.length;
    const wins = list.filter((r) => r.win).length;
    const shots = list.reduce((s, r) => s + r.shots, 0);
    const headShots = list.reduce((s, r) => s + r.headShots, 0);
    const chances = list.reduce((s, r) => s + r.tradeChances, 0);
    const trades = list.reduce((s, r) => s + r.trades, 0);
    const firstDeaths = list.filter((r) => r.firstT !== null && !r.firstIsOurs).length;
    const firstKills = list.filter((r) => r.firstIsOurs).length;
    const earlyDeaths = list.filter((r) => r.firstT !== null && !r.firstIsOurs && r.firstDtMs !== null && r.firstDtMs <= 15000).length;
    const plants = list.filter((r) => (r.tags || []).some((t) => String(t).includes('下包'))).length;
    const headRate = shots ? brShare(headShots, shots) : null;
    const tradeRate = chances ? brShare(trades, chances) : null;
    const preAimed = list.filter((r) => r.preAimed !== null);
    const preaimRate = preAimed.length ? brShare(preAimed.filter((r) => r.preAimed).length, preAimed.length) : null;
    const firstTotal = firstKills + firstDeaths;
    const anchorsOf = (fn) => list.filter(fn).slice(0, 3).map((r) => mkAnchor(r, r.firstT ?? r.startMs));

    const stats = {
      rounds, wins, shots, headRate, tradeRate, tradeChances: chances, trades, headShots,
      firstDeaths, firstKills, earlyDeaths, plants,
      preaimRate, winRate: brShare(wins, rounds),
      openWin: firstTotal ? brShare(firstKills, firstTotal) : null,
    };
    if (rounds < 3) return { side, status: 'thin', rounds, wins, stats, issue: null, evidence: [], goal: null };

    let issue = null;
    // 「没下包」只有在真的解出了下包事件时才成立。几何口径下没有炸弹事件，
    // plants 恒为 0，直接据此判「一次没下包」就是拿缺数据编结论，必须挡住。
    const plantKnown = !(v.samples && v.samples.plantKnown === false);
    if (side === 'attack' && plantKnown && plants === 0 && rounds >= 3) {
      issue = {
        id: 'no-plant',
        title: '进攻一次没下包',
        fact: { text: `${rounds} 个进攻回合里没有一次下包记录。`, anchors: anchorsOf(() => true), dataId: BRIEF_KEY_ID.firstDeaths },
        inferred: { text: '没下包＝进攻始终没打到包点，或整队被清完才到。', dataId: BRIEF_KEY_ID.tradeRate },
        advice: { text: '进攻别在门口磨：先手道具开路，第一个人进去后面必须有人跟。' },
        dataIds: [BRIEF_KEY_ID.firstDeaths, BRIEF_KEY_ID.tradeRate],
      };
    } else if (chances >= 3 && tradeRate !== null && tradeRate < 45) {
      issue = {
        id: 'trade-slow',
        title: side === 'attack' ? '进攻换人亏' : '守点没人补枪',
        fact: { text: `${chances} 次阵亡只换掉 ${trades} 次，补枪率 ${tradeRate}%。`, anchors: anchorsOf((r) => r.tradeChances > r.trades), dataId: BRIEF_KEY_ID.tradeRate },
        inferred: {
          text: earlyDeaths > 0 ? `其中 ${earlyDeaths} 次首死发生在开局 15 秒内，先掉人再想补，位置已经散了。` : '两个人之间的距离不对：一个人死了，另一个够不到凶手。',
          dataId: BRIEF_KEY_ID.tradeGap,
        },
        advice: {
          text: side === 'attack'
            ? '两个进点位保持「一死就能看到凶手」的距离，第二个别落后超过一个身位。'
            : '守点别各守各的：一个人被打了，另一个人的准星要能马上补进来。',
        },
        dataIds: [BRIEF_KEY_ID.tradeRate, BRIEF_KEY_ID.tradeGap],
      };
    } else if (firstDeaths >= Math.ceil(rounds * 0.5)) {
      issue = {
        id: 'first-death-early',
        title: side === 'attack' ? '进攻先掉人' : '防守先被突破',
        fact: { text: `${rounds} 个${side === 'attack' ? '进攻' : '防守'}回合里首死 ${firstDeaths} 次${earlyDeaths ? `，${earlyDeaths} 次在 15 秒内` : ''}。`, anchors: anchorsOf((r) => r.firstT !== null && !r.firstIsOurs), dataId: BRIEF_KEY_ID.firstDeaths },
        inferred: { text: side === 'attack' ? '第一个人没信息也没掩护，等于替对面探路。' : '站位太靠前或没换位，被按常规位预瞄。', dataId: BRIEF_KEY_ID.preaim },
        advice: { text: side === 'attack' ? '第一个人进去前先用烟/闪切视野，别裸身探点。' : '架 20 秒没信息就换角度，前压要留撤路线。' },
        dataIds: [BRIEF_KEY_ID.firstDeaths, BRIEF_KEY_ID.preaim],
      };
    } else if (headRate !== null && headRate < 40 && shots >= 6) {
      issue = {
        id: 'headline-low',
        title: '枪线高度不对',
        fact: { text: `${shots} 枪里只有 ${headShots} 枪在头线（${headRate}%）。`, anchors: anchorsOf((r) => r.shots > 0), dataId: BRIEF_KEY_ID.headline },
        inferred: { text: '这边的交火准星偏低，是边跑边打、或者瞄着身体压枪。', dataId: BRIEF_KEY_ID.errPitch },
        advice: { text: '交火前先把准星摆到墙角高度，站住再打第一枪。' },
        dataIds: [BRIEF_KEY_ID.headline, BRIEF_KEY_ID.errPitch],
      };
    } else if (preAimed.length >= 3 && preaimRate !== null && preaimRate < 40) {
      issue = {
        id: 'preaim-low',
        title: '这边开打才找架位',
        fact: { text: `${preAimed.length} 个回合里，第一枪前架好的只有 ${preAimed.filter((r) => r.preAimed).length} 个（${preaimRate}%）。`, anchors: anchorsOf((r) => r.preAimed === false), dataId: BRIEF_KEY_ID.preaim },
        inferred: { text: '看到人才转准星，等于把先手让给对面。', dataId: BRIEF_KEY_ID.preaim },
        advice: { text: '开局先把准星贴到这边最常见的架位高度，再动。' },
        dataIds: [BRIEF_KEY_ID.preaim],
      };
    }

    // 证据：两条例边能直接对上的数，必须带全局值做参照，避免和指标表打架。
    const globalHead = brNum((v.aim || {}).headLineRate);
    const globalTrade = brNum((v.contact || {}).tradeRate);
    const globalPre = brNum((v.preAim || {}).firstDuelPreAimed);
    const evidence = [];
    if (tradeRate !== null) {
      evidence.push({
        dataId: BRIEF_KEY_ID.tradeRate, label: '这边补枪率', value: `${tradeRate}%`,
        note: `全局 ${globalTrade === null ? '—' : `${globalTrade}%`} · ${trades}/${chances} 次机会`,
        anchors: anchorsOf((r) => r.tradeChances > r.trades).slice(0, 1),
      });
    }
    if (headRate !== null) {
      evidence.push({
        dataId: BRIEF_KEY_ID.headline, label: '这边开火头线率', value: `${headRate}%`,
        note: `全局 ${globalHead === null ? '—' : `${globalHead}%`} · ${shots} 枪`,
        anchors: anchorsOf((r) => r.headRate !== null && r.headRate < 40).slice(0, 1),
      });
    }
    if (preaimRate !== null) {
      evidence.push({
        dataId: BRIEF_KEY_ID.preaim, label: '这边首波已架好率', value: `${preaimRate}%`,
        note: `全局 ${globalPre === null ? '—' : `${globalPre}%`} · ${preAimed.filter((r) => r.preAimed).length}/${preAimed.length} 回合`,
        anchors: anchorsOf((r) => r.preAimed === false).slice(0, 1),
      });
    }
    if (stats.openWin !== null) {
      evidence.push({
        dataId: BRIEF_KEY_ID.openWin, label: '这边首接触胜率', value: `${stats.openWin}%`,
        note: `${firstKills}/${firstTotal} 个首接触`,
        anchors: anchorsOf((r) => r.firstT !== null).slice(0, 1),
      });
    }

    const goal = buildSideGoal(side, issue, stats, list);
    return { side, status: 'ok', rounds, wins, stats, issue, evidence: evidence.slice(0, 2), goal };
  };

  return { attack: build('attack'), defense: build('defense') };
}

function buildSideGoal(side, issue, stats, list) {
  if (!issue) return null;
  const cfg = SIDE_GOAL[issue.id];
  if (!cfg) return null;
  const anchors = list.slice(0, 2).map((r) => mkAnchor(r, r.firstT ?? r.startMs));
  const pick = (v) => (v === null || v === undefined ? null : brNum(v));

  if (cfg.key === 'tradeRate') {
    const cur = pick(stats.tradeRate);
    if (cur === null) return null;
    const goal = brClamp(Math.round(cur + cfg.step), 0, 100);
    return {
      key: 'tradeRate', label: '这边补枪率', current: cur, goal, unit: '%', direction: 'up',
      how: cfg.how, dataId: BRIEF_KEY_ID.tradeRate,
      arithmetic: `${stats.tradeChances} 次机会里至少换掉 ${Math.ceil((stats.tradeChances * goal) / 100)} 次（本场 ${stats.trades} 次）`,
      anchors,
    };
  }
  if (cfg.key === 'firstDeaths') {
    const cur = pick(stats.firstDeaths);
    if (cur === null) return null;
    return {
      key: 'firstDeaths', label: '这边首死', current: cur, goal: Math.max(0, cur - cfg.step), unit: '次', direction: 'down',
      how: cfg.how, dataId: BRIEF_KEY_ID.firstDeaths,
      arithmetic: `${stats.rounds} 个回合里首死不超过 ${Math.max(0, cur - cfg.step)} 次（本场 ${cur} 次）`,
      anchors,
    };
  }
  if (cfg.key === 'headRate') {
    const cur = pick(stats.headRate);
    if (cur === null) return null;
    const goal = brClamp(Math.round(cur + cfg.step), 0, 100);
    const need = Math.ceil((stats.shots * goal) / 100);
    return {
      key: 'headRate', label: '这边开火头线率', current: cur, goal, unit: '%', direction: 'up',
      how: cfg.how, dataId: BRIEF_KEY_ID.headline,
      arithmetic: `${stats.shots} 枪里至少 ${need} 枪在头线（本场 ${stats.headShots} 枪）`,
      anchors,
    };
  }
  if (cfg.key === 'preaim') {
    const counted = list.filter((r) => r.preAimed !== null);
    if (!counted.length) return null;
    const cur = counted.filter((r) => r.preAimed).length;
    const goal = Math.min(counted.length, cur + cfg.step);
    return {
      key: 'preaim', label: '这边已架好回合', current: cur, goal, unit: '个', direction: 'up',
      how: cfg.how, dataId: BRIEF_KEY_ID.preaim,
      arithmetic: `${counted.length} 个可统计回合里至少 ${goal} 个是架好再打（本场 ${cur} 个）`,
      anchors,
    };
  }
  return null;
}

// ---------------------------------------------------------------------------
// 残局卡
// ---------------------------------------------------------------------------
function buildClutches(v, recs) {
  return (((v.clutch || {}).found) || []).map((f) => {
    const rec = roundOf(recs, f.round) || null;
    const enemies = Array.isArray(f.enemySeen) ? f.enemySeen : [];
    // 几何口径下只解出「本队什么时候只剩一个人」与胜负，没有开火时刻、包状态与敌方位置。
    // 这种卡片只记结果，不判决策——否则就是拿空字段编故事。
    const geoOnly = f.geo === true;
    const verdict = geoOnly
      ? { tone: 'muted', label: '结果来自官方战绩' }
      : (f.verdict || { tone: 'muted', label: '信息不足' });
    const right = [];
    const wrong = [];

    if (geoOnly) {
      // 不在这一层给「做对/做错」：判决策要的事件流没有
    } else {
      if (f.planted && !f.earlyFire) right.push('包已下，没急着找人，让对手来摸点');
      if (f.survived && !f.win) right.push('局面判死后保住枪，下回合有装备');
      if (brNum(f.movedAfterKill) !== null && brNum(f.movedAfterKill) > 5) right.push(`打完第一个换位 ${brRound(f.movedAfterKill)} 米`);
      if (f.win) right.push('按当时的牌面把回合拿下来了');
      if (!right.length) right.push('没有可从事件流确认的正确决策');

      if (f.earlyFire && !f.planted && brNum(f.enemies) >= 3) wrong.push(`包没下、1v${f.enemies}，残局开始就主动找人`);
      if (brNum(f.firstFireDelayMs) !== null && brNum(f.timeLeftSec) !== null
        && (f.timeLeftSec - f.firstFireDelayMs / 1000) <= 15) wrong.push(`剩 ${brRound(f.timeLeftSec - f.firstFireDelayMs / 1000)} 秒才第一次开火`);
      if (brNum(f.movedAfterKill) !== null && brNum(f.movedAfterKill) <= 1 && f.kills >= 1 && !f.win) wrong.push('击杀后原地不动，没换位');
      if (f.firstFireT === null && !f.win) wrong.push('整局没有开火记录，主动权完全交出去');
      if (!wrong.length) wrong.push('没有能从事件流确认的失误');
    }

    const decision = geoOnly
      ? '这一幕只记结果：人数由阵亡时序推，胜负取官方战绩。逐发开火、走位与包状态回放里没有，所以不判决策。'
      : (f.firstFireT === null
        ? '残局开始后没有开火记录，靠架点或直接放弃'
        : `残局开始 ${brRound((f.firstFireDelayMs ?? 0) / 1000)} 秒后第一次开火，剩 ${brRound(f.timeLeftSec)} 秒`);

    return {
      id: `C${f.round + 1}`,
      round: f.round + 1,
      index: f.round,
      side: f.side,
      geoOnly,
      enemies: f.enemies,
      timeLeftSec: geoOnly ? null : brNum(f.timeLeftSec),
      planted: geoOnly ? null : Boolean(f.planted),
      win: Boolean(f.win),
      survived: geoOnly ? f.selfAlive === true : Boolean(f.survived),
      verdict,
      enemySeen: enemies,
      enemyNote: enemies.length ? '' : '待核对：这份回放没有对手的位置帧',
      decision,
      right,
      wrong,
      anchors: [mkAnchor(rec, f.startT)].filter(Boolean),
    };
  });
}

// ---------------------------------------------------------------------------
// 下一场目标：只给一个，能数出来
// ---------------------------------------------------------------------------
const GOAL_BY_ISSUE = {
  'trade-slow': { key: 'tradeRate', dir: 'up', step: 10, how: '下一次每个人倒地，4 秒内必须有人把凶手换掉。' },
  'first-death-early': { key: 'firstDeaths', dir: 'down', step: 1, how: '下一场首死比这场少 1 次；开局 15 秒内不主动对枪。' },
  'headline-low': { key: 'headline', dir: 'up', step: 12, how: '靶场每组 20 枪，只练移动→急停→贴头线。' },
  'preaim-low': { key: 'preaim', dir: 'up', step: 15, how: '每回合第一枪前先架好，打完数「几个回合是架好再打」。' },
  'clutch-forced': { key: 'clutchForced', dir: 'down', step: 1, how: '人少先数人数看包，别在包没下时主动开战。' },
  'utility-no-followup': { key: 'utilityFollow', dir: 'up', step: 15, how: '交完烟/闪立刻跟进去打，别在烟后等。' },
  'econ-fullbuy': { key: 'fullBuyWin', dir: 'up', step: 15, how: '全起回合进点提前 5 秒，先手道具开路。' },
};

function buildGoal(issue, metrics, base, v) {
  const cfg = issue && GOAL_BY_ISSUE[issue.id];
  if (!cfg) return null;
  const m = metricByKey(metrics, cfg.key);
  if (!m || brNum(m.value) === null) return null;
  const cur = brNum(m.value);
  let goal;
  if (cfg.dir === 'up') goal = Math.min(100, Math.round(cur + cfg.step));
  else goal = Math.max(0, Math.round(cur - cfg.step));
  if (m.unit === '%') goal = brClamp(goal, 0, 100);

  let baselineNote = '';
  if (m.baseline !== null && m.baseline !== undefined) {
    baselineNote = `近 10 场 ${m.baseline}${m.unit || ''}`;
  }
  return {
    key: m.key,
    label: m.label,
    current: cur,
    goal,
    unit: m.unit || '',
    direction: cfg.dir,
    baseline: m.baseline === undefined ? null : m.baseline,
    baselineNote,
    how: cfg.how,
    dataId: m.id,
    anchors: (m.anchors || []).slice(0, 2),
    arithmetic: (() => {
      if (m.key === 'tradeRate' && brNum(v.contact?.tradeChances)) {
        const n = brNum(v.contact.tradeChances);
        return `${n} 次机会里至少换掉 ${Math.ceil((n * goal) / 100)} 次（本场 ${v.contact.trades ?? 0} 次）`;
      }
      if (m.key === 'firstDeaths') return `本场 ${cur} 次，下一场不超过 ${goal} 次`;
      return `${m.label} ${cur}${m.unit || ''} → ${goal}${m.unit || ''}`;
    })(),
  };
}

// ---------------------------------------------------------------------------
// 待核对：可手动标记，未标记前依赖它的结论不许当定论
// ---------------------------------------------------------------------------
const PENDING_DEFS = [
  {
    id: 'U1',
    title: '回放不含语音与报点',
    ask: '「当时知不知道对手位置」这类判断，回放里没有语音，只能靠推断。',
    how: '看该回合的小地图与队友视角，确认当时有没有报点。',
    affects: [
      { dataId: BRIEF_KEY_ID.tradeDelay, scope: 'attr', label: '补枪延迟的归因结论' },
      { dataId: BRIEF_KEY_ID.tradeGap, scope: 'attr', label: '补枪距离的归因结论' },
      { dataId: BRIEF_KEY_ID.tradeRate, scope: 'attr', label: '补枪问题的原因判断' },
    ],
    when: () => true,
  },
  {
    id: 'U2',
    title: '技能事件只有粗类',
    ask: '解析结果只区分烟/闪/侦查，判不了具体哪一发技能交得对不对。',
    how: '游戏内回放看这些技能的实际落点与队友位置。',
    affects: [
      { dataId: BRIEF_KEY_ID.utilityUses, scope: 'metric', label: '技能释放次数' },
      { dataId: BRIEF_KEY_ID.utilityFollow, scope: 'metric', label: '道具后换血' },
    ],
    when: (v) => brNum((v.utility || {}).used) !== null,
  },
  {
    id: 'U3',
    title: '残局缺对手位置帧',
    ask: '残局开始那一刻没有对手坐标，敌方位置只能标「待核对」。',
    how: '回放里逐帧看残局开局，手动确认对手站位。',
    affects: [
      { dataId: BRIEF_KEY_ID.clutchWin, scope: 'clutch', label: '残局卡的敌方位置' },
    ],
    when: (v) => ((v.clutch || {}).found || []).some((f) => !(f.enemySeen || []).length),
  },
  {
    id: 'U4',
    title: '没有解出视角（yaw/pitch）',
    ask: '没有视角数据，准星、头线、拉枪、首波架点全部无法计算。',
    how: '换一份含视角的完整回放，或确认解析器版本。',
    affects: [
      { dataId: BRIEF_KEY_ID.headline, scope: 'metric', label: '开火头线率' },
      { dataId: BRIEF_KEY_ID.preaim, scope: 'metric', label: '首波已架好率' },
    ],
    when: (v) => !(v.aim || {}).available,
  },
  {
    id: 'U5',
    title: '没有可用的历史对局',
    ask: '本机没同步到近 10 场，所有历史对照都留空。',
    how: '在数据页同步 WeGame 战绩后再看这一栏。',
    affects: [],
    when: (v, base) => !base || !base.available,
  },
];

function buildPending(v, base, checks, missing) {
  const out = [];
  for (const def of PENDING_DEFS) {
    let on = false;
    try { on = Boolean(def.when(v, base)); } catch (_) { on = false; }
    if (!on) continue;
    const status = (checks && checks[def.id]) || 'pending';
    out.push({
      id: def.id,
      title: def.title,
      ask: def.ask,
      how: def.how,
      affects: def.affects,
      status: ['confirmed', 'rejected'].includes(status) ? status : 'pending',
    });
  }
  // 缺项指标也进清单：写明缺什么，而不是悄悄留空。
  (missing || []).forEach((m, i) => {
    out.push({
      id: `M${i + 1}`,
      title: `${m.label} 未计算`,
      ask: m.reason,
      how: '换一份含该字段的回放，或等解析器补齐后再分析。',
      affects: [],
      status: 'pending',
      auto: true,
    });
  });
  return out;
}

/**
 * 把「待核对」标记落到结论上：
 * - pending（未标记）→ 依赖它的结论标 provisional，只能当待核对信息；
 * - confirmed → 解除标记，可当定论；
 * - rejected（无法核对）→ 依赖它的结论直接移除，并在 suppressed 里说明。
 */
function applyChecks(brief, checks) {
  const pending = brief.pending || [];
  const unresolved = [];
  const rejected = [];
  for (const p of pending) {
    if (p.status === 'rejected') rejected.push(...(p.affects || []));
    else if (p.status !== 'confirmed') unresolved.push(...(p.affects || []));
  }
  const hit = (list, scope, ids) => (list || []).some((a) => a.scope === scope && ids.includes(a.dataId));
  const idsOf = (stmt) => {
    const ids = [];
    if (stmt && stmt.dataId) ids.push(...String(stmt.dataId).split('/').map((s) => s.trim()));
    if (stmt && Array.isArray(stmt.dataIds)) ids.push(...stmt.dataIds);
    return ids.filter(Boolean);
  };

  brief.suppressed = [];

  const mark = (holder, scope) => {
    if (!holder) return 'ok';
    const ids = idsOf(holder);
    if (hit(rejected, scope, ids)) return 'drop';
    if (hit(unresolved, scope, ids)) return 'provisional';
    return 'ok';
  };
  // 口径分三层：metric＝数值本身、attr＝因果/归因结论、issue＝问题定性。
  // 事实只按 issue 判，推断同时按 attr + issue 判——因果先被质疑，别连坐数值。

  // 指标行
  for (const m of brief.metrics || []) {
    const state = mark({ dataId: m.id }, 'metric');
    m.provisional = state === 'provisional';
    m.dropped = state === 'drop';
    if (m.attribution) {
      const a = mark({ dataId: m.attribution.dataId || m.id }, 'attr');
      m.attribution.provisional = a === 'provisional';
      m.attribution.dropped = a === 'drop';
      if (a === 'drop') brief.suppressed.push(`${m.label}的归因结论依赖无法核对的数据，已撤下。`);
    }
  }

  // 总分：只要有一个维度建在待核对的数据上，分数本身也标待核对
  brief.score.provisional = (brief.metrics || []).some((m) => m.provisional);
  if (brief.score.breakdown) {
    for (const p of brief.score.breakdown.parts || []) {
      const m = metricById(brief.metrics, p.dataId);
      p.provisional = Boolean(m && m.provisional);
    }
  }

  // 主问题：被否决的直接换下一个干净的
  const issues = brief._issues || [];
  const usable = issues.filter((it) => mark({ dataIds: it.dataIds, dataId: it.fact && it.fact.dataId }, 'issue') !== 'drop');
  const top = usable[0] || null;
  if (top) {
    const factState = mark({ dataIds: top.dataIds, dataId: top.fact && top.fact.dataId }, 'issue');
    const inferState = top.inferred
      ? [mark({ dataId: top.inferred.dataId }, 'attr'), mark({ dataId: top.inferred.dataId }, 'issue')]
      : ['ok'];
    brief.topIssue = {
      id: top.id, title: top.title, fact: top.fact, inferred: top.inferred, advice: top.advice,
      dataIds: top.dataIds,
      // 事实来自事件流，只有整块被否掉才算不稳；原因判断单独标，别连坐事实。
      provisional: factState === 'provisional',
      inferredProvisional: inferState.includes('provisional'),
    };
    brief.headline = {
      text: top.oneLine, type: 'fact',
      anchors: (top.fact.anchors || []).slice(0, 2),
      dataId: top.fact.dataId,
      provisional: factState === 'provisional',
    };
  } else if (issues.length) {
    brief.topIssue = null;
    brief.headline = {
      text: '按你的核对结果，能定位到回合的问题都被排除了，剩下的只做数据展示。',
      type: 'fact', anchors: [], dataId: null, provisional: false,
    };
    brief.suppressed.push('主问题依赖的待核对项被标记为「无法核对」，已从结论里移除。');
  } else {
    brief.topIssue = null;
  }
  brief._top = top || null;

  // 攻防
  for (const key of ['attack', 'defense']) {
    const s = brief.sides && brief.sides[key];
    if (!s) continue;
    if (s.issue) {
      const factState = mark({ dataId: s.issue.fact && s.issue.fact.dataId, dataIds: s.issue.dataIds }, 'issue');
      const inferState = s.issue.inferred
        ? [mark({ dataId: s.issue.inferred.dataId }, 'attr'), mark({ dataId: s.issue.inferred.dataId }, 'issue')]
        : ['ok'];
      if (factState === 'drop') {
        brief.suppressed.push(`${key === 'attack' ? '进攻' : '防守'}复盘的问题依赖未核实数据，已移除。`);
        s.issue = null;
        s.goal = null;
      } else {
        s.issue.provisional = factState === 'provisional';
        s.issue.inferredProvisional = inferState.includes('provisional');
      }
    }
  }

  // 残局敌方位置
  for (const c of brief.clutches || []) {
    const state = mark({ dataId: BRIEF_KEY_ID.clutchWin }, 'clutch');
    c.enemyProvisional = state === 'provisional';
    c.enemyDropped = state === 'drop';
  }

  // 证据：被否决的换掉，不够就按指标补
  const evIds = (brief.evidence || []).map((e) => e.dataId);
  brief.evidence = (brief.evidence || [])
    .map((e) => {
      const state = mark({ dataId: e.dataId }, 'metric');
      if (state === 'drop') return null;
      return { ...e, provisional: state === 'provisional' };
    })
    .filter(Boolean);
  const FILL = ['headline', 'tradeRate', 'firstDeaths', 'preaim', 'overshoot', 'errYaw', 'openWin'];
  for (const key of FILL) {
    if (brief.evidence.length >= 2) break;
    const m = metricByKey(brief.metrics, key);
    if (!m || m.dropped || !(m.anchors || []).length || evIds.includes(m.id)) continue;
    evIds.push(m.id);
    brief.evidence.push({
      dataId: m.id, label: m.label, value: `${m.value}${m.unit || ''}`, note: m.note || '',
      anchors: (m.anchors || []).slice(0, 1), provisional: m.provisional,
    });
  }
  brief.evidence = brief.evidence.slice(0, 2);

  // 目标：依赖被否决数据的目标要撤掉
  if (brief.goal) {
    const m = metricById(brief.metrics, brief.goal.dataId);
    if (hit(rejected, 'metric', [brief.goal.dataId]) || (m && m.dropped)) {
      brief.suppressed.push(`「${brief.goal.label}」目标依赖无法核对的数据，已撤下。`);
      brief.goal = null;
    }
  }

  // 结论里出现过的 ID 与实际指标对齐，防止悬空引用
  brief.dataChips = [...new Set([
    ...(brief.topIssue ? brief.topIssue.dataIds : []),
    ...(brief.evidence || []).map((e) => e.dataId),
    ...(brief.goal ? [brief.goal.dataId] : []),
  ].filter(Boolean))];
  return brief;
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------
function buildBrief(view, options = {}) {
  const v = view || {};
  const base = options.baseline || null;
  const rawPrev = options.previous || null;
  const prev = (rawPrev && typeof rawPrev === 'object') ? rawPrev : (brNum(rawPrev) !== null ? { value: brNum(rawPrev) } : null);
  const checks = options.checks || null;
  const recs = markRounds(buildRounds(v));
  const score = computeScore(v);
  const builtMetrics = buildMetrics(v, base, recs, score);
  const metrics = builtMetrics.list;
  const missing = builtMetrics.missing;
  const refs = attachReferences(metrics, options);
  const issues = buildIssues(v, recs, metrics);
  const top = issues[0] || null;
  const sides = sideReview(v, recs);
  const clutches = buildClutches(v, recs);

  let delta = null;
  let deltaNote = '首次分析这份回放，没有上一局可对比';
  if (prev && brNum(prev.value) !== null && score.value !== null) {
    delta = Math.round(score.value - brNum(prev.value));
    deltaNote = `较上一局 ${delta > 0 ? '+' : ''}${delta}`;
  }

  const breakdown = buildScoreBreakdown(score, prev, metrics);

  // 首屏证据：主问题挂的指标优先，不够 2 条按相关性补，补的也必须有锚点。
  const FILL_ORDER = ['headline', 'tradeRate', 'firstDeaths', 'preaim', 'overshoot', 'errYaw', 'openWin'];
  let evidenceIds = top ? top.dataIds.slice() : [];
  for (const key of FILL_ORDER) {
    if (evidenceIds.length >= 2) break;
    const m = metricByKey(metrics, key);
    if (m && (m.anchors || []).length && !evidenceIds.includes(m.id)) evidenceIds.push(m.id);
  }
  const evidence = evidenceIds
    .map((id) => metricById(metrics, id))
    .filter(Boolean)
    .slice(0, 2)
    .map((m) => ({
      dataId: m.id, label: m.label, value: `${m.value}${m.unit || ''}`, note: m.note || '',
      anchors: (m.anchors || []).slice(0, 1),
    }));

  const goal = buildGoal(top, metrics, base, v);
  const pending = buildPending(v, base, checks, missing);

  const headline = top
    ? { text: top.oneLine, type: 'fact', anchors: (top.fact.anchors || []).slice(0, 2), dataId: top.fact.dataId }
    : {
      text: recs.length
        ? '这份回放算不出可判定的问题：击杀、视角或经济至少缺一项，先确认解析结果。'
        : '没有回合数据，无法分析。',
      type: 'fact', anchors: [], dataId: null,
    };

  const brief = {
    version: 3,
    source: (v.meta || {}).source || 'replay',
    headline,
    score: {
      value: score.value,
      band: score.band,
      parts: score.parts,
      coverage: score.coverage,
      delta,
      deltaNote,
      baselineNote: base && base.available ? `近 ${base.n} 场` : '',
      breakdown,
    },
    topIssue: top ? {
      id: top.id, title: top.title, fact: top.fact, inferred: top.inferred,
      advice: top.advice, dataIds: top.dataIds,
    } : null,
    evidence,
    goal,
    sides,
    metrics,
    missing,
    // 基准线：分组用于界面折叠，rank/self 说明这一屏的对照凭什么给。
    refs: {
      groups: refs.groups,
      rank: refs.rank,
      rankLabel: refs.rankLabel,
      self: refs.self,
      hasSelf: Boolean(refs.self),
    },
    clutches,
    // 逐回合复盘：字段全部来自事件流，渲染层不再自己推。
    rounds: recs.map((r) => ({
      index: r.index, round: r.round, side: r.side, win: r.win, flag: r.flag,
      shots: r.shots, myKills: r.myKills, tags: r.tags, durationSec: r.durationSec,
      headShots: r.headShots, headRate: r.headRate,
      firstT: r.firstT, firstIsOurs: r.firstIsOurs, firstVictimIsSelf: r.firstVictimIsSelf,
      firstDtMs: r.firstDtMs, diedSelf: r.diedSelf,
      tradeChances: r.tradeChances, trades: r.trades,
      preAimed: r.preAimed,
      clutch: r.clutch ? { enemies: brNum(r.clutch.enemies), win: r.clutch.win === true, verdict: (r.clutch.verdict || {}).tone || null } : null,
      line: roundLine(r),
      chips: roundChips(r),
      anchors: [mkAnchor(r, r.startMs)].filter(Boolean),
    })),
    pending,
    unverified: pending.map((p) => (p.auto ? `${p.title}：${p.ask}` : `${p.title}：${p.ask}`)),
    suppressed: [],
    disclaimer: '只写事件流里算得出来的东西：每个数字来自回放，每个结论挂着回合号和数据 ID。标「推断」的是真值加战术经验；标「待核对」的是回放确认不了的部分，核对前不当定论。判选择，不判结果。',
    _issues: issues,
  };

  return applyChecks(brief, checks);
}

const valoBriefApi = {
  buildBrief, computeScore, buildScoreBreakdown, buildRounds, buildMetrics, buildIssues,
  sideReview, buildClutches, buildPending, applyChecks,
  BRIEF_KEY_ID, PENDING_DEFS, CAL, brNum, brRound, brShare, brBand,
  attachReferences,
  attrPreAim, attrOpenWin, attrTradeDelay, attrTradeGap,
};

if (typeof module !== 'undefined' && module.exports) module.exports = valoBriefApi;
if (typeof window !== 'undefined') window.ValoBrief = valoBriefApi;
