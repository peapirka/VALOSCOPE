'use strict';

// 录像分析核心：把一份「标准化回放数据」拆成尽可能细的决策与枪法诊断。
// 纯函数——不读盘、不发请求、不依赖 Electron；缺失字段一律降级为 null，
// 渲染层负责显示「—」。所有分类都是启发式规则，界面必须标注「推断」。
//
// 输入 schema（normalizeReplay 产出，也接受同形状的裸对象）：
//   meta:   { source, version, branch, lengthMs, map, agent, mapId }
//   players:[{ guid, subject, name, agent, team, isSelf }]
//   rounds: [{ index, side, win, startMs, endMs, result, plantMs, defuseMs }]
//   moves:  [{ guid, t, x, y, z, yaw, pitch }]          视角与位置，t 为毫秒
//   shots:  [{ guid, t, x, y, yaw, pitch, weapon, hit, headshot, damage, victim, wallbang }]
//   kills:  [{ t, killer, victim, weapon, x, y, deathX, deathY, headshot }]
//   damage: [{ t, attacker, victim, amount, headshot, wallbang }]
//   abilities:[{ t, guid, kind, x, y }]                 kind: flash/smoke/recon/...
//   economy:[{ t, guid, spend, weapon }]
//   bomb:   [{ t, action, guid }]
//
// 口径纪律（继承 core/deep.js）：
// - yaw/pitch 是弧度（Unreal 原始角度）；角度展示统一转度。
// - 头部高度约 1.6m（角色站立），用 pitch 反推准星在给定距离上的高度。
// - 没有 yaw/pitch 就不算准星类指标，绝不拿位置硬凑。
// - 结果不等于决策质量：所有结论只在「当时能看到的信息」里评判。

const HEAD_HEIGHT = 1.6;          // 角色头部离地高度（米），用于头线推算
const EYE_HEIGHT = 1.55;          // 视点高度
const DEG = 180 / Math.PI;
const RAD = Math.PI / 180;
const FLICK_WINDOW = 900;        // ms：开火前回溯多久算「一次拉枪」
const PREAIM_HOLD = 350;          // ms：准星在同一角度带内稳定多久算「已架好」
const PREAIM_TOL = 6;             // 度：角度带容差
const TRADE_WINDOW = 4000;        // ms：队友换掉凶手算 Trade 的窗口
const HEAD_BAND_DEG = 4;          // 度：准星俯仰落在头线附近的容差
const CLOSE_M = 8;                // 米以内算近距
const MID_M = 18;                 // 米以内算中距

function num(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function roundN(value, digits = 1) {
  const n = num(value);
  if (n === null) return null;
  const p = 10 ** digits;
  return Math.round(n * p) / p;
}

function avg(list) {
  const nums = (list || []).map(num).filter((n) => n !== null);
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function share(part, total) {
  if (!total) return null;
  return (part / total) * 100;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function guidStr(g) {
  return g === null || g === undefined ? '' : String(g);
}

/** 角度差（度），取最短方向，结果落在 [-180, 180]。 */
function angleDeltaDeg(a, b) {
  const av = num(a);
  const bv = num(b);
  if (av === null || bv === null) return null;
  let d = (((av - bv) % 360) + 540) % 360 - 180;
  return d;
}

function angDeg(rad) {
  const n = num(rad);
  return n === null ? null : n * DEG;
}

/** 两点水平距离（米，坐标按「厘米」量级处理：/100）。 */
function distM(a, b) {
  if (!a || !b) return null;
  const ax = num(a.x), ay = num(a.y), bx = num(b.x), by = num(b.y);
  if ([ax, ay, bx, by].some((v) => v === null)) return null;
  return Math.hypot(ax - bx, ay - by) / 100;
}

function rangeLabel(m) {
  if (m === null) return '—';
  if (m <= CLOSE_M) return '近距';
  if (m <= MID_M) return '中距';
  return '远距';
}

/** 把Unreal 视角（弧度）里的 pitch 转成「准星在 distance 米处的离地高度」。 */
function crosshairHeightAt(pitchRad, distanceM) {
  const pitch = num(pitchRad);
  const d = num(distanceM);
  if (pitch === null || d === null || d <= 0) return null;
  // Unreal：pitch 为正通常朝下，投掷高度 = 眼高 - tan(pitch)*距离
  return EYE_HEIGHT - Math.tan(pitch) * d;
}

// ---------- 标准化：把解析器的裸数据整理成稳定 schema ----------

/** 入参可以是 parseVrf 的输出，也可以是手工构造的对象；缺字段一律补空数组。 */
function normalizeReplay(raw = {}) {
  const meta = raw.meta || {};
  const players = (Array.isArray(raw.players) ? raw.players : []).map((p, i) => ({
    guid: guidStr(p.guid ?? p.netGuid ?? i),
    subject: guidStr(p.subject),
    name: String(p.name || ''),
    agent: String(p.agent || p.characterId || ''),
    team: String(p.team || p.teamId || ''),
    isSelf: Boolean(p.isSelf),
  }));
  const selfPlayer = players.find((p) => p.isSelf) || players[0] || null;

  const moves = (Array.isArray(raw.moves) ? raw.moves : [])
    .map((m) => ({
      guid: guidStr(m.guid),
      t: num(m.t ?? m.timestamp),
      x: num(m.x), y: num(m.y), z: num(m.z),
      yaw: num(m.yaw), pitch: num(m.pitch),
    }))
    .filter((m) => m.t !== null);

  const shots = (Array.isArray(raw.shots) ? raw.shots : [])
    .map((s) => ({
      guid: guidStr(s.guid ?? s.shooter),
      t: num(s.t), x: num(s.x), y: num(s.y),
      yaw: num(s.yaw), pitch: num(s.pitch),
      weapon: String(s.weapon || ''),
      hit: Boolean(s.hit), headshot: Boolean(s.headshot),
      damage: num(s.damage), victim: guidStr(s.victim), wallbang: Boolean(s.wallbang),
    }))
    .filter((s) => s.t !== null);

  const kills = (Array.isArray(raw.kills) ? raw.kills : [])
    .map((k) => ({
      t: num(k.t), killer: guidStr(k.killer), victim: guidStr(k.victim),
      weapon: String(k.weapon || ''), x: num(k.x), y: num(k.y),
      deathX: num(k.deathX), deathY: num(k.deathY), headshot: Boolean(k.headshot),
    }))
    .filter((k) => k.t !== null);

  const damage = (Array.isArray(raw.damage) ? raw.damage : [])
    .map((d) => ({
      t: num(d.t), attacker: guidStr(d.attacker), victim: guidStr(d.victim),
      amount: num(d.amount), headshot: Boolean(d.headshot), wallbang: Boolean(d.wallbang),
    }))
    .filter((d) => d.t !== null);

  const abilities = (Array.isArray(raw.abilities) ? raw.abilities : [])
    .map((a) => ({
      t: num(a.t), guid: guidStr(a.guid), kind: String(a.kind || a.type || ''),
      x: num(a.x), y: num(a.y),
    }))
    .filter((a) => a.t !== null);

  const economy = (Array.isArray(raw.economy) ? raw.economy : [])
    .map((e) => ({ t: num(e.t), guid: guidStr(e.guid), spend: num(e.spend), weapon: String(e.weapon || '') }))
    .filter((e) => e.t !== null);

  const bomb = (Array.isArray(raw.bomb) ? raw.bomb : [])
    .map((b) => ({ t: num(b.t), action: String(b.action || ''), guid: guidStr(b.guid) }))
    .filter((b) => b.t !== null);

  const rounds = (Array.isArray(raw.rounds) ? raw.rounds : [])
    .map((r, i) => ({
      index: num(r.index) ?? i,
      side: String(r.side || (num(r.is_attack) === 1 ? 'attack' : 'defense')),
      win: Boolean(r.win ?? num(r.is_win) === 1),
      startMs: num(r.startMs), endMs: num(r.endMs),
      result: r.result || null,
      plantMs: num(r.plantMs), defuseMs: num(r.defuseMs),
    }))
    .sort((a, b) => a.index - b.index);

  return {
    meta: {
      source: String(meta.source || 'replay'),
      version: meta.version || null,
      branch: meta.branch || null,
      lengthMs: num(meta.lengthMs),
      map: String(meta.map || ''),
      mapId: String(meta.mapId || ''),
      agent: String(meta.agent || ''),
    },
    players,
    selfGuid: selfPlayer ? selfPlayer.guid : '',
    rounds, moves, shots, kills, damage, abilities, economy, bomb,
  };
}

function movesByGuid(replay) {
  const map = new Map();
  for (const m of replay.moves) {
    if (!map.has(m.guid)) map.set(m.guid, []);
    map.get(m.guid).push(m);
  }
  for (const list of map.values()) list.sort((a, b) => a.t - b.t);
  return map;
}

/** 在某一时刻附近取最接近的一帧（用于开火瞬间视角）。 */
function moveNear(list, t, maxGap = 200) {
  if (!list || !list.length || t === null) return null;
  let best = null;
  let bestGap = Infinity;
  for (const m of list) {
    const gap = Math.abs(m.t - t);
    if (gap < bestGap) { bestGap = gap; best = m; }
  }
  return bestGap <= maxGap ? best : null;
}

function roundAt(replay, t) {
  if (t === null) return null;
  for (const r of replay.rounds) {
    if (r.startMs !== null && r.endMs !== null && t >= r.startMs && t <= r.endMs) return r;
  }
  return null;
}

// ---------- 1. 枪法：准星摆放 / 头线 / 拉枪 ----------

/**
 * 准星摆放与拉枪：以本人每次开火为锚点。
 * - 目标点用同一时刻的受害者位置（若有），否则用最近的击杀受害者。
 * - 拉枪幅度 = 开火前 FLICK_WINDOW 内 yaw 的最大变化。
 * - 过冲/欠冲 = 拉枪终点相对目标方向的角度误差符号与大小。
 */
function aimProfile(replay) {
  const self = replay.selfGuid;
  const byGuid = movesByGuid(replay);
  const mine = byGuid.get(self) || [];
  const shots = replay.shots.filter((s) => s.guid === self);
  const hasView = mine.some((m) => m.yaw !== null) && shots.some((s) => s.yaw !== null);
  const out = {
    available: hasView,
    shots: shots.length,
    samples: 0,
    crosshairErrorYaw: null,
    crosshairErrorPitch: null,
    crosshairErrorAbs: null,
    headLineRate: null,
    flickSize: null,
    overshootRate: null,
    correctionMs: null,
    preAimRate: null,
    entries: [],
  };
  if (!hasView) {
    out.note = '该回放未解出视角（yaw/pitch），准星、头线、拉枪三项不做，不用位置硬凑。';
    return out;
  }

  const victimPosAt = (shot) => {
    if (shot.victim) {
      const victimMoves = byGuid.get(shot.victim) || [];
      const vm = moveNear(victimMoves, shot.t, 400);
      if (vm && vm.x !== null) return vm;
    }
    return null;
  };

  const errYaw = [];
  const errPitch = [];
  const errAbs = [];
  const flicks = [];
  const overs = [];
  const corrections = [];
  const preAimed = [];

  for (const shot of shots) {
    const sm = moveNear(mine, shot.t, 150) || shot;
    if (sm.yaw === null && shot.yaw === null) continue;
    const yaw = num(sm.yaw) ?? shot.yaw;
    const pitch = num(sm.pitch) ?? shot.pitch;
    const target = victimPosAt(shot);
    let errYawDeg = null;
    let errPitchDeg = null;
    let distance = null;

    if (target && target.x !== null && sm.x !== null) {
      distance = distM({ x: sm.x, y: sm.y }, target);
      // 目标方位角（弧度）：Unreal 中 yaw 通常 atan2(dy, dx)
      const desiredYaw = Math.atan2(target.y - sm.y, target.x - sm.x) * DEG;
      errYawDeg = angleDeltaDeg(yaw * DEG, desiredYaw);
      if (target.z !== null) {
        const dz = (target.z - (sm.z ?? 0)) / 100 + HEAD_HEIGHT - EYE_HEIGHT;
        const desiredPitch = Math.atan2(-dz, distance || 1) * DEG;
        errPitchDeg = angleDeltaDeg(pitch * DEG, desiredPitch);
      }
    }

    // 拉枪：开火前 FLICK_WINDOW 内 yaw 跨度
    let flickDeg = null;
    let overshot = null;
    let correctionMs = null;
    let heldMs = null;
    const before = mine.filter((m) => m.t <= shot.t && m.t >= shot.t - FLICK_WINDOW && m.yaw !== null);
    if (before.length >= 2) {
      const first = before[0];
      const last = before[before.length - 1];
      flickDeg = Math.abs(angleDeltaDeg(last.yaw * DEG, first.yaw * DEG) || 0);
      // 稳定段：最后连续落在 PREAIM_TOL 度内的时长
      let holdStart = last.t;
      for (let i = before.length - 2; i >= 0; i -= 1) {
        const d = Math.abs(angleDeltaDeg(last.yaw * DEG, before[i].yaw * DEG) || 0);
        if (d <= PREAIM_TOL) holdStart = before[i].t; else break;
      }
      heldMs = last.t - holdStart;
      if (errYawDeg !== null && flickDeg > PREAIM_TOL) {
        // 若误差与拉枪方向相反，视为过冲（拉过头）
        const dir = Math.sign(angleDeltaDeg(last.yaw * DEG, first.yaw * DEG) || 0);
        overshot = Math.sign(errYawDeg) === -dir;
      }
      correctionMs = shot.t - last.t;
    }

    const headBand = errPitchDeg !== null && Math.abs(errPitchDeg) <= HEAD_BAND_DEG;
    if (errYawDeg !== null) { errYaw.push(errYawDeg); errAbs.push(Math.abs(errYawDeg)); }
    if (errPitchDeg !== null) errPitch.push(errPitchDeg);
    if (errPitchDeg !== null) preAimed.push(headBand);
    if (flickDeg !== null && flickDeg > PREAIM_TOL) {
      flicks.push(flickDeg);
      if (overshot !== null) overs.push(overshot);
      if (correctionMs !== null && correctionMs >= 0) corrections.push(correctionMs);
    }
    if (heldMs !== null && heldMs >= PREAIM_HOLD && errYawDeg !== null && Math.abs(errYawDeg) <= PREAIM_TOL) {
      // 已架好且方向正确，计入预瞄命中
      if (!out._preAimHit) out._preAimHit = 0;
      out._preAimHit += 1;
    }

    out.entries.push({
      t: shot.t,
      weapon: shot.weapon || null,
      distance: roundN(distance),
      range: rangeLabel(distance),
      errYaw: roundN(errYawDeg),
      errPitch: roundN(errPitchDeg),
      headBand,
      flickDeg: roundN(flickDeg),
      overshot,
      correctionMs: correctionMs === null ? null : Math.round(correctionMs),
      heldMs: heldMs === null ? null : Math.round(heldMs),
      hit: shot.hit,
      headshot: shot.headshot,
      wallbang: shot.wallbang,
    });
  }

  out.samples = errAbs.length;
  out.crosshairErrorYaw = roundN(avg(errYaw));
  out.crosshairErrorPitch = roundN(avg(errPitch));
  out.crosshairErrorAbs = roundN(avg(errAbs));
  out.headLineRate = roundN(share(preAimed.filter(Boolean).length, preAimed.length));
  out.flickSize = roundN(avg(flicks));
  out.overshootRate = roundN(share(overs.filter(Boolean).length, overs.length));
  out.correctionMs = corrections.length ? Math.round(avg(corrections)) : null;
  out.preAimRate = roundN(share(out._preAimHit || 0, shots.length));
  delete out._preAimHit;
  out.entries.sort((a, b) => a.t - b.t);
  return out;
}

// ---------- 2. 预瞄 / 架点 ----------

/**
 * 架点分析：统计本人在每一回合里「长时间停留的朝向」，找主要架枪角度，
 * 以及第一次交火前 1 秒是否已有稳定朝向（预瞄习惯）。
 */
function preAimProfile(replay) {
  const self = replay.selfGuid;
  const byGuid = movesByGuid(replay);
  const mine = byGuid.get(self) || [];
  const withView = mine.filter((m) => m.yaw !== null);
  const out = { available: withView.length > 0, angles: [], firstDuelPreAimed: null, samples: 0 };

  if (!withView.length) {
    out.note = '无视角数据，架点分析不可用。';
    return out;
  }

  // 把 yaw 分桶（每 15 度），统计停留时间
  const buckets = new Map();
  for (let i = 1; i < withView.length; i += 1) {
    const yaw = withView[i].yaw * DEG;
    const key = Math.round(yaw / 15) * 15;
    const dt = withView[i].t - withView[i - 1].t;
    if (dt < 0 || dt > 1000) continue;
    buckets.set(key, (buckets.get(key) || 0) + dt);
  }
  const totalHold = [...buckets.values()].reduce((a, b) => a + b, 0);
  out.angles = [...buckets.entries()]
    .map(([angle, holdMs]) => ({ angle, holdMs: Math.round(holdMs), share: roundN(share(holdMs, totalHold)) }))
    .sort((a, b) => b.holdMs - a.holdMs)
    .slice(0, 6);
  out.samples = withView.length;

  const myShots = replay.shots.filter((s) => s.guid === self);
  if (myShots.length) {
    let aimed = 0;
    let counted = 0;
    for (const round of replay.rounds) {
      const inRound = myShots.filter((s) => round.startMs === null || (s.t >= round.startMs && s.t <= (round.endMs ?? Infinity)));
      if (!inRound.length) continue;
      const firstShot = inRound[0];
      const before = withView.filter((m) => m.t <= firstShot.t && m.t >= firstShot.t - 1000);
      if (before.length < 2) continue;
      const held = before[before.length - 1].t - before[0].t;
      const stable = before.every((m) => Math.abs(angleDeltaDeg(m.yaw * DEG, before[before.length - 1].yaw * DEG) || 0) <= PREAIM_TOL);
      counted += 1;
      if (stable && held >= PREAIM_HOLD) aimed += 1;
    }
    out.firstDuelPreAimed = roundN(share(aimed, counted));
  }
  return out;
}

// ---------- 3. 首接触 / 补枪 ----------

/** 首杀、首死、Trade、补枪延迟——基于击杀时间线，不依赖视角。 */
function contactProfile(replay) {
  const self = replay.selfGuid;
  const me = replay.players.find((p) => p.guid === self);
  const teamOf = (guid) => {
    const p = replay.players.find((x) => x.guid === guidStr(guid));
    return p ? p.team : '';
  };
  const myTeam = me ? me.team : '';
  const isOurKill = (k) => (myTeam ? teamOf(k.killer) === myTeam : k.killer === self);
  const isOurDeath = (k) => (myTeam ? teamOf(k.victim) === myTeam : k.victim === self);

  const out = { rounds: 0, firstKills: 0, firstDeaths: 0, trades: 0, tradeChances: 0, tradesForMe: 0, tradeDelayMs: [], entries: [] };
  for (const round of replay.rounds) {
    const inRound = replay.kills.filter((k) => round.startMs === null || (k.t >= round.startMs && k.t <= (round.endMs ?? Infinity)))
      .sort((a, b) => a.t - b.t);
    out.rounds += 1;
    if (!inRound.length) continue;
    const first = inRound[0];
    if (isOurKill(first)) out.firstKills += 1;
    if (isOurDeath(first)) out.firstDeaths += 1;

    // 我方有人阵亡后，队友在窗口内换掉凶手 = Trade
    for (let i = 0; i < inRound.length; i += 1) {
      const death = inRound[i];
      if (!isOurDeath(death)) continue;
      out.tradeChances += 1;
      const killer = death.killer;
      const revenge = inRound.slice(i + 1).find((k) => k.killer && k.victim === killer && k.t - death.t <= TRADE_WINDOW);
      if (revenge) {
        out.trades += 1;
        out.tradeDelayMs.push(revenge.t - death.t);
        if (death.victim === self) out.tradesForMe += 1;
      }
    }
    out.entries.push({
      round: round.index,
      side: round.side,
      firstKiller: first.killer,
      firstVictim: first.victim,
      firstIsOurs: isOurKill(first),
      kills: inRound.length,
    });
  }
  out.tradeRate = roundN(share(out.trades, out.tradeChances));
  out.tradeDelay = out.tradeDelayMs.length ? Math.round(avg(out.tradeDelayMs)) : null;
  delete out.tradeDelayMs;
  return out;
}

// ---------- 4. 残局决策 ----------

/**
 * 残局：人数、时间、包状态三类牌面 → 决策质量。
 * 只评价「当时能看到的信息」，不因结果倒推。
 */
function clutchProfile(replay) {
  const self = replay.selfGuid;
  const me = replay.players.find((p) => p.guid === self);
  const myTeam = me ? me.team : '';
  const teamOf = (g) => (replay.players.find((p) => p.guid === guidStr(g)) || {}).team || '';
  const out = { rounds: 0, found: [], total: 0, won: 0, forcedDuels: 0, lateAggression: 0, planted: 0, saved: 0 };

  for (const round of replay.rounds) {
    const inRound = replay.kills.filter((k) => round.startMs === null || (k.t >= round.startMs && k.t <= (round.endMs ?? Infinity))).sort((a, b) => a.t - b.t);
    if (!inRound.length) continue;
    // 找到「我方只剩本人存活、对方至少 2 人」的时刻
    let aliveUs = 5, aliveThem = 5;
    const dead = new Set();
    let clutchAt = null;
    let enemiesAlive = 0;
    for (const k of inRound) {
      if (k.victim && !dead.has(k.victim)) {
        dead.add(k.victim);
        const t = teamOf(k.victim);
        if (myTeam ? t === myTeam : k.victim === self) aliveUs -= 1; else aliveThem -= 1;
      }
      if (aliveUs <= 1 && aliveThem >= 2 && !dead.has(self)) {
        clutchAt = k.t;
        enemiesAlive = aliveThem;
        break;
      }
    }
    if (clutchAt === null) continue;
    out.total += 1;

    const roundEnd = round.endMs ?? (replay.meta.lengthMs || clutchAt + 60000);
    const timeLeft = roundEnd - clutchAt;
    const plant = replay.bomb.find((b) => b.action === 'plant' && round.startMs !== null && b.t >= round.startMs && b.t <= roundEnd);
    const myShots = replay.shots.filter((s) => s.guid === self && s.t >= clutchAt && s.t <= roundEnd);
    const myKills = inRound.filter((k) => k.killer === self && k.t >= clutchAt);

    // 硬冲：残局开始 1.5s 内就开火且未下包 → 主动找人，牌面上风险高
    const earlyFire = myShots.some((s) => s.t - clutchAt <= 1500);
    if (earlyFire && !plant) out.forcedDuels += 1;
    // 时间管理：剩余不到 15s 才第一次开火，通常已经来不及
    if (myShots.length && timeLeft - (myShots[0].t - clutchAt) <= 15000) out.lateAggression += 1;
    if (plant) out.planted += 1;
    if (round.win) out.won += 1;
    // 保枪：残局认输且本人存活到最后（击杀时间线里没出现本人阵亡）
    if (!round.win && !dead.has(self)) out.saved += 1;

    out.found.push({
      round: round.index,
      side: round.side,
      enemies: enemiesAlive,
      timeLeftSec: roundN(timeLeft / 1000),
      planted: Boolean(plant),
      earlyFire,
      shots: myShots.length,
      kills: myKills.length,
      win: round.win,
      verdict: verdictOfClutch({ enemiesAlive, timeLeft, plant: Boolean(plant), earlyFire }),
    });
  }
  out.rounds = out.found.length;
  out.winRate = roundN(share(out.won, out.total));
  return out;
}

function verdictOfClutch({ enemiesAlive, timeLeft, plant, earlyFire }) {
  // 只有 1v1 且时间充裕，主动找人才是正解；1v3 还硬冲属于低期望。
  if (enemiesAlive >= 3 && earlyFire && !plant) {
    return { tone: 'bad', label: '低期望强开', why: '1v3+ 未下包就主动找人，牌面上胜率很低；先骗信息或等队友时间更划算。' };
  }
  if (timeLeft <= 15000 && plant && !earlyFire) {
    return { tone: 'warn', label: '时间偏紧', why: '包已下但接近读秒，提前卡时间比最后 15 秒才动更稳。' };
  }
  if (enemiesAlive === 1 && earlyFire) {
    return { tone: 'good', label: '主动接战', why: '1v1 时间在你这边，主动找人对齐期望。' };
  }
  if (plant && !earlyFire) {
    return { tone: 'good', label: '守包架点', why: '已下包，让对手来摸点，架枪比乱跑收益高。' };
  }
  return { tone: 'muted', label: '信息不足', why: '回放没有声音与报点，无法判断当时是否掌握对手位置，不下结论。' };
}

// ---------- 5. 经济决策 ----------

function economyProfile(replay) {
  const self = replay.selfGuid;
  const out = { rounds: 0, fullBuy: 0, halfBuy: 0, eco: 0, save: 0, byRound: [] };
  const mySpend = new Map();
  for (const e of replay.economy) {
    if (e.guid !== self) continue;
    const r = roundAt(replay, e.t);
    const key = r ? r.index : 'unknown';
    mySpend.set(key, (mySpend.get(key) || 0) + (e.spend || 0));
  }
  for (const round of replay.rounds) {
    const spend = mySpend.get(round.index) ?? null;
    if (spend === null) continue;
    let tag = 'save';
    if (spend >= 4000) { tag = 'fullBuy'; out.fullBuy += 1; }
    else if (spend >= 1800) { tag = 'halfBuy'; out.halfBuy += 1; }
    else if (spend > 0) { tag = 'eco'; out.eco += 1; }
    else out.save += 1;
    out.rounds += 1;
    out.byRound.push({ round: round.index, spend, tag, win: round.win, side: round.side });
  }
  const winOf = (tag) => {
    const rows = out.byRound.filter((r) => r.tag === tag);
    return roundN(share(rows.filter((r) => r.win).length, rows.length));
  };
  out.fullBuyWin = winOf('fullBuy');
  out.halfBuyWin = winOf('halfBuy');
  out.ecoWin = winOf('eco');
  return out;
}

// ---------- 6. 道具时序 ----------

function utilityProfile(replay) {
  const self = replay.selfGuid;
  const mine = replay.abilities.filter((a) => a.guid === self);
  const out = { used: mine.length, byKind: {}, flashAssist: null, avgToContactMs: null, entries: [] };
  const counts = new Map();
  for (const a of mine) counts.set(a.kind, (counts.get(a.kind) || 0) + 1);
  out.byKind = Object.fromEntries([...counts.entries()].sort((a, b) => b[1] - a[1]));

  const delays = [];
  for (const a of mine) {
    const nextKill = replay.kills.find((k) => k.t >= a.t && k.t - a.t <= 5000);
    const delay = nextKill ? nextKill.t - a.t : null;
    if (delay !== null) delays.push(delay);
    out.entries.push({ t: a.t, kind: a.kind, x: a.x, y: a.y, toKillMs: delay === null ? null : Math.round(delay) });
  }
  out.avgToContactMs = delays.length ? Math.round(avg(delays)) : null;
  return out;
}

// ---------- 7. 站位热力 / 死亡点 ----------

function positionProfile(replay) {
  const self = replay.selfGuid;
  const byGuid = movesByGuid(replay);
  const mine = byGuid.get(self) || [];
  const valid = mine.filter((m) => m.x !== null && m.y !== null);
  const gridSize = 800;
  const heat = new Map();
  for (const m of valid) {
    const key = `${Math.round(m.x / gridSize)}:${Math.round(m.y / gridSize)}`;
    heat.set(key, (heat.get(key) || 0) + 1);
  }
  const max = Math.max(1, ...heat.values());
  const cells = [...heat.entries()].map(([key, count]) => {
    const [gx, gy] = key.split(':').map(Number);
    return { x: gx * gridSize, y: gy * gridSize, count, level: roundN(count / max, 3) };
  }).sort((a, b) => b.count - a.count);

  const deaths = replay.kills.filter((k) => k.victim === self)
    .map((k) => ({ t: k.t, x: num(k.deathX) ?? k.x, y: num(k.deathY) ?? k.y, killer: k.killer, weapon: k.weapon }));
  return { samples: valid.length, cells: cells.slice(0, 40), deaths, gridSize };
}

// ---------- 8. 回合时间线（带决策标签） ----------

function timeline(replay) {
  return replay.rounds.map((r) => {
    const inRound = replay.kills.filter((k) => r.startMs === null || (k.t >= r.startMs && k.t <= (r.endMs ?? Infinity)));
    const tags = [];
    const myShots = replay.shots.filter((s) => s.guid === replay.selfGuid && (r.startMs === null || (s.t >= r.startMs && s.t <= (r.endMs ?? Infinity))));
    if (myShots.length) tags.push(`${myShots.length} 次开火`);
    if (inRound.some((k) => k.killer === replay.selfGuid && k.headshot)) tags.push('爆头击杀');
    if (replay.bomb.some((b) => b.action === 'plant' && r.startMs !== null && b.t >= r.startMs && b.t <= (r.endMs ?? Infinity))) tags.push('下包');
    return {
      round: r.index + 1,
      index: r.index,
      side: r.side,
      win: r.win,
      result: r.result,
      durationSec: r.startMs !== null && r.endMs !== null ? roundN((r.endMs - r.startMs) / 1000) : null,
      kills: inRound.length,
      myKills: inRound.filter((k) => k.killer === replay.selfGuid).length,
      tags,
    };
  });
}

// ---------- 9. 下一场目标 ----------

function targetsFrom(view) {
  const out = [];
  const aim = view.aim || {};
  const contact = view.contact || {};
  const clutch = view.clutch || {};
  if (aim.available && num(aim.headLineRate) !== null && aim.headLineRate < 45) {
    out.push({ key: 'headline', label: '抬高准星到头线', current: aim.headLineRate, goal: roundN(Math.min(65, aim.headLineRate + 12)), unit: '%', direction: 'up',
      why: `开火瞬间准星落在头线附近的占比 ${aim.headLineRate}%，先把它抬起来。` });
  }
  if (num(contact.tradeRate) !== null && contact.tradeRate < 55) {
    out.push({ key: 'trade', label: '提高队友补枪率', current: contact.tradeRate, goal: roundN(Math.min(70, contact.tradeRate + 10)), unit: '%', direction: 'up',
      why: `阵亡后被换掉的比例 ${contact.tradeRate}%，倒地前先报点、卡住交叉火力。` });
  }
  if (num(clutch.winRate) !== null && clutch.total >= 2 && clutch.winRate < 35) {
    out.push({ key: 'clutch', label: '改善残局处理', current: clutch.winRate, goal: roundN(Math.min(50, clutch.winRate + 10)), unit: '%', direction: 'up',
      why: `残局胜率 ${clutch.winRate}%，重点看「弱开」标签的回合，先骗信息再接战。` });
  }
  if (aim.available && num(aim.overshootRate) !== null && aim.overshootRate > 35) {
    out.push({ key: 'overshoot', label: '减少拉枪过冲', current: aim.overshootRate, goal: roundN(Math.max(20, aim.overshootRate - 10)), unit: '%', direction: 'down',
      why: `拉枪过冲占 ${aim.overshootRate}%，收枪幅度练「到位即停」。` });
  }
  return out.slice(0, 4);
}

// ---------- 入口 ----------

/** 一次算完整份回放的所有分析。 */
function analyzeReplay(raw = {}) {
  const replay = normalizeReplay(raw);
  const aim = aimProfile(replay);
  const preAim = preAimProfile(replay);
  const contact = contactProfile(replay);
  const clutch = clutchProfile(replay);
  const economy = economyProfile(replay);
  const utility = utilityProfile(replay);
  const position = positionProfile(replay);
  const rounds = timeline(replay);
  const view = {
    meta: replay.meta,
    players: replay.players,
    samples: {
      moves: replay.moves.length,
      shots: replay.shots.length,
      kills: replay.kills.length,
      damage: replay.damage.length,
      rounds: replay.rounds.length,
      viewAvailable: aim.available,
    },
    aim, preAim, contact, clutch, economy, utility, position, rounds,
  };
  view.targets = targetsFrom(view);
  return view;
}

// 名字不能叫 api —— app.js 在全局顶层也声明了 const api，两个 <script> 会冲突。
const replayApi = {
  HEAD_HEIGHT, EYE_HEIGHT, FLICK_WINDOW, PREAIM_HOLD, TRADE_WINDOW,
  num, roundN, avg, share, clamp, angleDeltaDeg, angDeg, distM, rangeLabel,
  crosshairHeightAt, normalizeReplay, analyzeReplay,
  aimProfile, preAimProfile, contactProfile, clutchProfile,
  economyProfile, utilityProfile, positionProfile, timeline, targetsFrom,
};

if (typeof module !== 'undefined' && module.exports) module.exports = replayApi;
if (typeof window !== 'undefined') window.ValoReplay = replayApi;
