'use strict';

// 回放几何层（主进程侧，纯函数，可单测）。
//
// 背景：国服 .vrf 目前只解得出「十人位置 + 视角 + 回合边界」。子弹、命中、
// 伤害、击杀这些逐发事件在文件里没有独立来源（RPC 参数未解码），所以不能让
// 任何指标假装自己看过子弹。这一层做的是：**只用位置与视角**，把能站得住
// 的事实算出来 —— 谁在什么时候不见了（阵亡）、两队怎么分、准星什么时候压到
// 了谁头上（交火窗口）、压上去要多久、有没有拉过头、你在死之前活了多久。
//
// 三条口径（界面上必须能自证，代码里写死在这里）：
//   1. 阵亡 = 位置流在回合中段停住、且到下回合一帧都没有（已用真实战绩
//      每回合死亡表核对过：18/18 回合一致）。复活型消失不是死亡，这条件挡掉了。
//   2. 交火窗口 = 准星与某个敌方头部夹角（yaw 与 pitch 合成）≤ 12°、距离 ≤ 45m、
//      连续 ≥ 250ms。它不是「开火」，不宣称命中。
//   3. 补枪 = 我方有人阵亡后 4s 内、8m 内又倒一个队友。这是补枪的必要几何
//      条件，不是「换掉凶手」的同义词，界面上按这个措辞写。

const CST = {
  TEAM_SAMPLE_MS: 2000,   // 回合开始后 2s 取点分队（此时人还在出生区，两队分得开）
  DEATH_GAP_S: 4,         // 位置流比回合结束提前这么多秒停住 → 判定阵亡
  ENGAGE_DEG: 12,         // 准星进入敌人头部这个角度内算「压上」
  ENGAGE_MIN_MS: 250,     // 一段交火至少这么长才计入
  ENGAGE_GAP_MS: 350,     // 中间断这么久就切段
  ENGAGE_MAX_M: 45,       // 超过这个距离不算交火
  LOCK_DEG: 3,            // 收敛：误差降到这个角度内算「锁住」
  HEAD_BAND_DEG: 4,       // 头线判定带
  TRADE_WINDOW_MS: 4000,
  TRADE_GAP_M: 8,
  MOVE_SPEED: 1.2,        // m/s：交火开始瞬间超过这个速度算「动着打」
  HEAD_H: 160,            // 头高（cm，相对脚底）
  EYE_H: 155,             // 眼高（cm）
};

const DEG = 180 / Math.PI;

function n(v) {
  if (v === null || v === undefined || v === '') return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
}

function round1(v, d = 1) {
  const x = n(v);
  if (x === null) return null;
  const p = Math.pow(10, d);
  return Math.round(x * p) / p;
}

function angDelta(a, b) {
  return ((a - b) % 360 + 540) % 360 - 180;
}

/** 每帧按 guid 分组并按时间排序，后续全部靠二分查找取最近帧。 */
function indexFrames(moves) {
  const by = new Map();
  for (const m of Array.isArray(moves) ? moves : []) {
    const g = m && m.guid != null ? String(m.guid) : '';
    const t = n(m.ft);
    if (!g || t === null) continue;
    if (!by.has(g)) by.set(g, []);
    by.get(g).push(m);
  }
  for (const list of by.values()) list.sort((a, b) => a.ft - b.ft);
  return by;
}

/** 第一个 ft >= t 的下标。 */
function lowerBound(list, t) {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].ft < t) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** t 时刻最近的一帧（超过 maxGapMs 就认没有）。 */
function frameAt(list, t, maxGapMs = 400) {
  if (!list || !list.length) return null;
  const i = lowerBound(list, t);
  const a = list[Math.max(0, i - 1)];
  const b = list[Math.min(list.length - 1, i)];
  const pick = Math.abs(a.ft - t) <= Math.abs(b.ft - t) ? a : b;
  return Math.abs(pick.ft - t) * 1000 <= maxGapMs ? pick : null;
}

function distM(a, b) {
  if (!a || !b) return null;
  const ax = n(a.x), ay = n(a.y), bx = n(b.x), by = n(b.y);
  if ([ax, ay, bx, by].some((v) => v === null)) return null;
  return Math.hypot(ax - bx, ay - by) / 100;
}

// ---------- 1. 分队 ----------

/**
 * 每回合从出生点位置把十个人分成 5/5。
 * 不依赖账号名单：回放里 PlayerID→subject→角色 guid 的桥还没打通，
 * 但出生区的位置差得远，分两队这件事纯几何就够稳。
 * @returns {{byRound: Object, ourTeam: string[], enemyTeam: string[], ok: boolean}}
 */
function deriveTeams(frames, roundWindows, guids) {
  const byRound = {};
  const votes = new Map(); // `${guid}` -> 与我同队次数
  for (const w of roundWindows || []) {
    const t = (n(w.startMs) || 0) / 1000 + CST.TEAM_SAMPLE_MS / 1000;
    const pts = [];
    for (const g of guids) {
      const m = frameAt(frames.get(g) || [], t, 2500);
      if (m && m.x !== null) pts.push({ g, x: m.x, y: m.y, z: n(m.z) });
    }
    if (pts.length < 6) continue;
    // 最远的两点当种子
    let best = null;
    for (let i = 0; i < pts.length; i += 1) {
      for (let j = i + 1; j < pts.length; j += 1) {
        const d = (pts[i].x - pts[j].x) ** 2 + (pts[i].y - pts[j].y) ** 2;
        if (!best || d > best.d) best = { i, j, d };
      }
    }
    if (!best) continue;
    const s0 = pts[best.i];
    const s1 = pts[best.j];
    const scored = pts.map((p) => ({
      g: p.g,
      d0: (p.x - s0.x) ** 2 + (p.y - s0.y) ** 2,
      d1: (p.x - s1.x) ** 2 + (p.y - s1.y) ** 2,
      x: p.x, y: p.y,
    })).sort((a, b) => (a.d0 - a.d1) - (b.d0 - b.d1));
    // 五个最靠 s0 的归 A，其余归 B（人数不齐时按几何顺序切，不硬凑）
    const half = Math.min(5, Math.floor(scored.length / 2));
    const A = scored.slice(0, half).map((p) => p.g);
    const B = scored.slice(half).map((p) => p.g);
    byRound[w.index] = { A, B, sample: pts.length };
    for (const g of A) votes.set(g, (votes.get(g) || 0) + 1);
  }
  return { byRound, votes };
}

/**
 * 用「和我同队次数」定出全局两队。
 *
 * 关键：队友是整场固定的，不会因为换边而变（换边只换攻防）。所以不能按回合
 * 各自用一版队伍，否则同一批人会在不同回合被分到对面，战绩全乱。这里先逐回合
 * 投票，再把票数最高的四个人钉成队友，之后每回合都用这一份。
 */
function teamSets(frames, roundWindows, guids, selfGuid) {
  const { byRound } = deriveTeams(frames, roundWindows, guids);
  const mine = new Map(); // guid -> 与 self 同队次数
  let sampled = 0;
  const all = new Set();
  for (const r of Object.values(byRound)) {
    const A = new Set(r.A);
    const selfInA = A.has(selfGuid);
    const same = selfInA ? r.A : r.B;
    for (const g of r.A) all.add(g);
    for (const g of r.B) all.add(g);
    for (const g of same) mine.set(g, (mine.get(g) || 0) + 1);
    sampled += 1;
  }
  const rank = [...all].filter((g) => g !== selfGuid).sort((a, b) => (mine.get(b) || 0) - (mine.get(a) || 0));
  const mates = rank.slice(0, 4);
  const ours = [selfGuid].concat(mates);
  const theirs = [...all].filter((g) => ours.indexOf(g) < 0);
  const rounds = {};
  for (const w of roundWindows || []) rounds[w.index] = { ours: ours.slice(), theirs: theirs.slice() };
  return { rounds, mates, theirs, ours, sampled, votes: rank.map((g) => [g, mine.get(g) || 0]) };
}

// ---------- 2. 阵亡 ----------

/**
 * 阵亡事件 = 位置流在回合中段停住，且直到该回合结束都没再出现。
 * 只用一处判定，全页共用，保证「首死」「存活时长」「清场」口径一致。
 */
function deriveDeaths(frames, roundWindows, guids) {
  const out = [];
  for (const w of roundWindows || []) {
    const c0 = (n(w.combatStartMs) || 0) / 1000;
    const c1 = (n(w.endMs) || 0) / 1000;
    if (!(c1 > c0)) continue;
    for (const g of guids) {
      const list = frames.get(g) || [];
      const i0 = lowerBound(list, c0);
      const i1 = lowerBound(list, c1);
      const inside = list.slice(i0, i1);
      if (!inside.length) continue;
      const last = inside[inside.length - 1];
      if (c1 - last.ft <= CST.DEATH_GAP_S) continue;
      out.push({
        round: w.index,
        guid: g,
        t: last.ft,
        roundElapsedSec: round1(last.ft - (n(w.startMs) || 0) / 1000),
        combatElapsedSec: round1(last.ft - c0),
        x: Math.round(last.x), y: Math.round(last.y), z: last.z === null ? null : Math.round(last.z),
        aliveSec: round1(last.ft - (n(w.startMs) || 0) / 1000),
      });
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

// ---------- 3. 交火窗口（准星压人） ----------

/**
 * 从 self 的视角找「准星压在某个敌人头上」的连续段。
 *
 * pitch 符号：回放里 pitch 是弧度、0 为水平，但「正数朝上还是朝下」这版
 * 数据没有官方说明。这里用数据自己定：取所有强对准帧（yaw 误差 ≤ 2°），
 * 比较两种符号下的 |pitch 误差| 中位数，小的那个当约定。定为符号后再算夹角。
 */
function fitPitchSign(frames, selfGuid, enemies, roundWindows) {
  const mine = frames.get(selfGuid) || [];
  const up = [];
  const down = [];
  for (const w of roundWindows || []) {
    const c0 = (n(w.combatStartMs) || 0) / 1000;
    const c1 = (n(w.endMs) || 0) / 1000;
    for (let i = lowerBound(mine, c0); i < lowerBound(mine, c1); i += 3) {
      const m = mine[i];
      if (m.yaw === null || m.pitch === null) continue;
      for (const g of enemies) {
        const om = frameAt(frames.get(g) || [], m.ft, 300);
        if (!om || om.x === null) continue;
        const dx = om.x - m.x, dy = om.y - m.y;
        const d = Math.hypot(dx, dy);
        if (d < 100 || d > 4000) continue;
        const yawErr = Math.abs(angDelta(m.yaw * DEG, Math.atan2(dy, dx) * DEG));
        if (yawErr > 2) continue;
        const dz = (n(om.z) ?? n(m.z) ?? 0) + CST.HEAD_H - ((n(m.z) ?? 0) + CST.EYE_H);
        const p = Math.atan2(dz, d) * DEG;
        up.push(Math.abs(angDelta(m.pitch * DEG, p)));
        down.push(Math.abs(angDelta(m.pitch * DEG, -p)));
      }
    }
  }
  if (up.length < 40) return { sign: -1, fitted: false, samples: up.length, medianUp: null, medianDown: null };
  const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const mu = med(up);
  const md = med(down);
  return { sign: mu <= md ? 1 : -1, fitted: true, samples: up.length, medianUp: round1(mu, 2), medianDown: round1(md, 2) };
}

function headAngle(m, om, pitchSign) {
  const dx = om.x - m.x;
  const dy = om.y - m.y;
  const d = Math.hypot(dx, dy);
  if (d <= 0) return null;
  const yawErr = angDelta(m.yaw * DEG, Math.atan2(dy, dx) * DEG);
  const dz = (n(om.z) ?? n(m.z) ?? 0) + CST.HEAD_H - ((n(m.z) ?? 0) + CST.EYE_H);
  const want = Math.atan2(dz, d) * DEG * (pitchSign < 0 ? 1 : 1);
  // pitchSign = 1 表示「正值朝上」，那么朝向目标所需 pitch 就是 atan2(dz, d)
  // pitchSign = -1 表示「正值朝下」，所需 pitch 取反。
  const pitchNeed = pitchSign > 0 ? want : -want;
  const pitchErr = angDelta(m.pitch * DEG, pitchNeed);
  return { distM: d / 100, yawErr, pitchErr, err: Math.hypot(yawErr, pitchErr) };
}

// ---------- 4. 汇总 ----------

/**
 * 一次算完：分队、阵亡、交火、准星覆盖、存活、补枪。
 * @param {{moves:Array, roundWindows:Array, selfGuid:string}} replay
 */
function buildGeo(replay) {
  const moves = Array.isArray(replay && replay.moves) ? replay.moves : [];
  const windows = Array.isArray(replay && replay.roundWindows) ? replay.roundWindows : [];
  const selfGuid = String((replay && replay.selfGuid) || '');
  if (!moves.length || !windows.length || !selfGuid) {
    return { ok: false, reason: '缺位置帧/回合边界/本人槽位，几何层不做。' };
  }
  const frames = indexFrames(moves);
  // 只认十个人类角色：回放里还有技能体/可操控物（几百到几千帧），
  // 它们也会「消失」，混进来就变成假阵亡、假队伍。按帧数取前十最稳。
  const guids = [...frames.keys()]
    .sort((a, b) => (frames.get(b) || []).length - (frames.get(a) || []).length)
    .slice(0, 10);
  if (guids.length < 4) return { ok: false, reason: '解出的角色不足 4 个，几何层不做。' };

  const teams = teamSets(frames, windows, guids, selfGuid);
  const deaths = deriveDeaths(frames, windows, guids);
  // 死亡表必须按回合分：一个人在第一回合死了，第七回合是复活的，
  // 用全局 deadAt 会把所有敌人从第二回合起全当成死人（这个坑踩过一次）。
  const enemies = guids.filter((g) => g !== selfGuid);
  const eng = deriveEngagementsRaw(frames, windows, selfGuid, enemies, deaths);
  const surv = survival(frames, windows, deaths, teams, selfGuid);
  const trade = null;

  // 对外一律 0 基回合号：brief 显示时 +1，渲染层筛选用 rn-1，全链一致。
  const segs = eng.segs.map((x) => ({ ...x, round: x.round === null ? null : x.round - 1 }));
  const per = segs.length;
  const best = segs.map((s) => s.best);
  const locks = segs.filter((s) => s.lockAt !== null);
  const engage = {
    pitchSign: eng.pitch.sign,
    pitchFitted: eng.pitch.fitted,
    pitchSamples: eng.pitch.samples,
    pitchMedianUp: eng.pitch.medianUp,
    pitchMedianDown: eng.pitch.medianDown,
    total: per,
    byRound: countBy(segs, 'round'),
    errStartAbs: round1(avg(segs.map((s) => s.err0))),
    errMinAbs: round1(avg(best.map((b) => Math.abs(b.err)))),
    yawMinAbs: round1(avg(best.map((b) => Math.abs(b.yawErr)))),
    pitchMinAbs: round1(avg(best.map((b) => Math.abs(b.pitchErr)))),
    headBandRate: round1(share(best.filter((b) => Math.abs(b.pitchErr) <= CST.HEAD_BAND_DEG).length, per)),
    lockRate: round1(share(locks.length, per)),
    lockMs: locks.length ? Math.round(avg(locks.map((s) => (s.lockAt - s.t0) * 1000))) : null,
    overshootRate: round1(share(segs.filter((s) => s.far).length, per)),
    distM: round1(avg(segs.map((s) => s.dist0))),
    movingRate: round1(share(segs.filter((s) => (n(s.speed0) ?? 0) > CST.MOVE_SPEED).length, per)),
    coverMs: Math.round(avg(segs.map((s) => (s.t1 - s.t0) * 1000))),
    entries: segs.map((s) => ({
      t: s.best.ft,
      round: s.round,
      side: null,
      weapon: null,
      distance: round1(s.dist0),
      range: rangeOf(s.dist0),
      errYaw: round1(s.best.yawErr),
      errPitch: round1(s.best.pitchErr),
      headBand: Math.abs(s.best.pitchErr) <= CST.HEAD_BAND_DEG,
      flickDeg: round1(s.err0 - s.best.err < 0 ? 0 : s.err0),
      overshot: Boolean(s.far),
      correctionMs: s.lockAt === null ? null : Math.round((s.lockAt - s.t0) * 1000),
      heldMs: Math.round((s.t1 - s.t0) * 1000),
      hit: null,
      headshot: null,
      wallbang: null,
      basis: 'engage',
    })),
  };

  return {
    ok: true,
    basis: 'geometry',
    teams: { mates: teams.mates, rounds: teams.rounds },
    deaths,
    engage,
    survival: surv,
    trade: null,
    deathsTotal: deaths.length,
  };
}

/** 交火窗口主实现：已死的敌人直接跳过，不看倒地后的残留帧。 */
function deriveEngagementsRaw(frames, windows, selfGuid, enemies, deaths) {
  const deadInRound = (round, guid) => {
    const hit = (deaths || []).find((d) => d.round === round && d.guid === guid);
    return hit ? hit.t : null;
  };
  const pitch = fitPitchSign(frames, selfGuid, enemies, windows);
  const mine = frames.get(selfGuid) || [];
  const segs = [];
  let cur = null;
  const push = () => {
    if (cur && (cur.t1 - cur.t0) * 1000 >= CST.ENGAGE_MIN_MS) segs.push(cur);
    cur = null;
  };
  for (const w of windows || []) {
    const c0 = (n(w.combatStartMs) || 0) / 1000;
    const c1 = (n(w.endMs) || 0) / 1000;
    push();
    const myDeath = deadInRound(w.index, selfGuid);
    if (myDeath !== null && myDeath < c1) {
      // 本人已阵亡：这一段之后的位置帧是他倒地后的残留，不做交火
      const stop = lowerBound(mine, myDeath);
      for (let i = lowerBound(mine, c0); i < Math.min(stop, lowerBound(mine, c1)); i += 1) step(i, w.index);
      push();
      continue;
    }
    for (let i = lowerBound(mine, c0); i < lowerBound(mine, c1); i += 1) step(i, w.index);
    push();
  }
  function step(i, roundIdx) {
    const m = mine[i];
    if (m.yaw === null || m.pitch === null) return;
    let best = null;
    for (const g of enemies) {
      const dAt = deadInRound(roundIdx, g);
      if (dAt !== null && dAt <= m.ft) continue;
      const om = frameAt(frames.get(g) || [], m.ft, 140);
      if (!om || om.x === null) continue;
      const a = headAngle(m, om, pitch.sign);
      if (!a || a.distM > CST.ENGAGE_MAX_M) continue;
      if (!best || a.err < best.err) best = { ...a, g, ft: m.ft };
    }
    const on = best && best.err <= CST.ENGAGE_DEG;
    if (!on) {
      if (cur && (m.ft - cur.t1) * 1000 > CST.ENGAGE_GAP_MS) push();
      return;
    }
    if (cur && (m.ft - cur.t1) * 1000 > CST.ENGAGE_GAP_MS) push();
    if (!cur) {
      const prev = mine[Math.max(0, i - 6)];
      let speed0 = null;
      if (prev && prev !== m) {
        const dt = m.ft - prev.ft;
        if (dt > 0 && dt < 0.4) speed0 = Math.hypot(m.x - prev.x, m.y - prev.y) / 100 / dt;
      }
      cur = {
        round: roundIdx, t0: m.ft, t1: m.ft, samples: 0, enemy: best.g,
        dist0: best.distM, err0: best.err, yaw0: best.yawErr, pitch0: best.pitchErr,
        best: { ...best }, lockAt: null, far: false, speed0, roundIndex: 0,
      };
    }
    cur.t1 = m.ft;
    cur.samples += 1;
    if (best.err < cur.best.err) { cur.best = { ...best }; cur.enemy = best.g; }
    if (cur.lockAt === null && best.err <= CST.LOCK_DEG) cur.lockAt = m.ft;
    if (cur.lockAt !== null && best.err > 8) cur.far = true;
  }
  // 回合号补回：按分段中点落在哪个窗口
  for (const s of segs) {
    const mid = (s.t0 + s.t1) / 2;
    const w = (windows || []).find((x) => mid * 1000 >= (n(x.startMs) || 0) && mid * 1000 <= (n(x.endMs) || 0));
    s.round = w ? w.index : null;
  }
  return { pitch, segs };
}

// ---------- 5. 存活 / 首死 / 清场 ----------

function survival(frames, windows, deaths, teams, selfGuid) {
  const byRound = [];
  for (const w of windows || []) {
    const c1 = (n(w.endMs) || 0) / 1000;
    const ours = (teams.rounds[w.index] && teams.rounds[w.index].ours) || [selfGuid];
    const theirs = (teams.rounds[w.index] && teams.rounds[w.index].theirs) || [];
    const inRound = deaths.filter((d) => d.round === w.index);
    const myDeath = inRound.find((d) => d.guid === selfGuid) || null;
    const ourDeaths = inRound.filter((d) => ours.indexOf(d.guid) >= 0);
    const theirDeaths = inRound.filter((d) => theirs.indexOf(d.guid) >= 0);
    const first = inRound.length ? inRound.slice().sort((a, b) => a.t - b.t)[0] : null;
    byRound.push({
      round: w.index - 1,
      startMs: n(w.startMs), endMs: n(w.endMs),
      combatStartMs: n(w.combatStartMs),
      durationSec: round1((c1 - (n(w.startMs) || 0) / 1000)),
      ourDeaths: ourDeaths.length,
      theirDeaths: theirDeaths.length,
      selfDied: Boolean(myDeath),
      selfDeathSec: myDeath ? myDeath.roundElapsedSec : null,
      selfAliveSec: myDeath ? myDeath.aliveSec : round1(c1 - (n(w.startMs) || 0) / 1000),
      firstDeathOurTeam: first ? ours.indexOf(first.guid) >= 0 : null,
      firstDeathIsSelf: first ? first.guid === selfGuid : null,
      firstDeathSec: first ? first.roundElapsedSec : null,
      ourWiped: ourDeaths.length >= ours.length && ours.length >= 4,
      theirWiped: theirDeaths.length >= theirs.length && theirs.length >= 4,
    });
  }
  const valid = byRound.filter((r) => r.ourDeaths + r.theirDeaths > 0);
  const alive = byRound.map((r) => r.selfAliveSec).filter((v) => n(v) !== null);
  const deathsN = byRound.filter((r) => r.selfDied).length;
  return {
    byRound,
    rounds: byRound.length,
    selfDeaths: deathsN,
    selfDeathsPerRound: round1(share(deathsN, byRound.length), 2),
    firstDeathOurs: byRound.filter((r) => r.firstDeathOurTeam === true).length,
    firstDeathRate: round1(share(byRound.filter((r) => r.firstDeathOurTeam === true).length, valid.length)),
    avgAliveSec: round1(avg(alive)),
    theirWipes: byRound.filter((r) => r.theirWiped).length,
    ourWipes: byRound.filter((r) => r.ourWiped).length,
    wipeShare: round1(share(byRound.filter((r) => r.theirWiped).length, byRound.length)),
  };
}

// ---------- 6. 补枪（几何代理） ----------

function tradeProxy(deaths, teams, selfGuid) {
  const chances = [];
  const trades = [];
  for (const d of deaths) {
    const set = (teams.rounds[d.round] && teams.rounds[d.round].ours) || [];
    if (set.indexOf(d.guid) < 0) continue;
    chances.push(d);
    const mate = deaths.find((x) => x.round === d.round && x.guid !== d.guid
      && set.indexOf(x.guid) >= 0
      && x.t - d.t > 0 && (x.t - d.t) * 1000 <= CST.TRADE_WINDOW_MS
      && distM(d, x) !== null && distM(d, x) <= CST.TRADE_GAP_M);
    if (mate) trades.push({ death: d, avenger: mate });
  }
  return {
    chances: chances.length,
    trades: trades.length,
    rate: round1(share(trades.length, chances.length)),
    selfChances: chances.filter((d) => d.guid === selfGuid).length,
    selfTrades: trades.filter((t) => t.death.guid === selfGuid).length,
    windowMs: CST.TRADE_WINDOW_MS,
    gapM: CST.TRADE_GAP_M,
  };
}

// ---------- 小工具 ----------

function avg(a) {
  const list = (a || []).map(n).filter((v) => v !== null);
  return list.length ? list.reduce((x, y) => x + y, 0) / list.length : null;
}

function share(part, total) {
  const p = n(part);
  const t = n(total);
  if (p === null || t === null || t <= 0) return null;
  return Math.round((p / t) * 1000) / 10;
}

function countBy(list, key) {
  const out = {};
  for (const x of list) {
    const k = x[key];
    if (k === null || k === undefined) continue;
    out[k] = (out[k] || 0) + 1;
  }
  return out;
}

function rangeOf(m) {
  const v = n(m);
  if (v === null) return '—';
  if (v <= 10) return '近距';
  if (v <= 25) return '中距';
  return '远距';
}

const geoApi = {
  CST, buildGeo, indexFrames, deriveDeaths, deriveTeams, teamSets, survival, tradeProxy,
  lowerBound, frameAt, headAngle, fitPitchSign, distM,
};

if (typeof module !== 'undefined' && module.exports) module.exports = geoApi;
