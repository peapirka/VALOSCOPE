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
      // ft = 全场统一的绝对帧时间（秒）。m.t 是每个角色各自自增的序号，
      // 只能用来排先后，对不上回合；ft 才能和回合窗口比。
      ft: num(m.ft),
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
    // 真实回放的 players 名单解不出来（字段不下发），「我是谁」是主进程按战绩认出来、
    // 直接写在 raw.selfGuid 上的。这里必须以它为准，否则会被 selfPlayer 覆盖成空，
    // 整页分析全空 —— 这个坑踩过一次，别再改回去。
    selfGuid: guidStr(raw.selfGuid) || (selfPlayer ? selfPlayer.guid : ''),
    selfSlot: raw.selfSlot === undefined ? null : raw.selfSlot,
    slots: (Array.isArray(raw.slots) ? raw.slots : []).map((s) => ({
      slot: num(s.slot),
      guid: guidStr(s.guid),
      subject: guidStr(s.subject),
      agentId: guidStr(s.agentId),
      agent: String(s.agent || ''),
      team: String(s.team || ''),
    })),
    // 回合边界（买枪/战斗/结算窗口）。这条不依赖击杀事件，是回放里唯一
    // 能拿准的「哪段时间在打」，逐回合击杀复盘（rounds）仍需要击杀才能填。
    roundWindows: (Array.isArray(raw.roundWindows) ? raw.roundWindows : [])
      .map((w, i) => ({
        index: num(w.index) ?? i + 1,
        startMs: num(w.startMs),
        combatStartMs: num(w.combatStartMs),
        combatEndMs: num(w.combatEndMs),
        endMs: num(w.endMs),
      }))
      .filter((w) => w.startMs !== null && w.combatEndMs !== null)
      .sort((a, b) => a.index - b.index),
    rounds, moves, shots, kills, damage, abilities, economy, bomb,
    // 几何层（core/replay-geo.js）的结果：有它且没有逐发事件时走「交火口径」。
    // 必须透传，否则 normalizeReplay 一洗就没了，分析又会退回空表。
    geo: raw.geo && raw.geo.ok ? raw.geo : null,
    roundWindows: Array.isArray(raw.roundWindows) ? raw.roundWindows : [],
    // 与官方战绩对齐后的真值（core/replay-join.js）。有它才谈得上回合胜负、
    // 攻防归属、K/D、爆头率、ADR；没有就不给，绝不按「最近一场」猜。
    join: raw.join && raw.join.ok ? raw.join : null,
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
    // 开火瞬间以「开火事件自带的视角」为准，取不到才退回最近的移动帧。
    // 移动帧的朝向是采样点，和真正扣扳机那一下可能差很多，不能优先用。
    const yaw = num(shot.yaw) ?? num(sm.yaw);
    const pitch = num(shot.pitch) ?? num(sm.pitch);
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

    const shotRound = roundAt(replay, shot.t);
    out.entries.push({
      t: shot.t,
      // 回合锚点：文字结论、逐枪表、回合时间线靠这个字段对齐，别在渲染层再猜。
      round: shotRound ? shotRound.index : null,
      side: shotRound ? shotRound.side : null,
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
    // 逐回合留档：归因要能回答「哪一边没架、架好的回合赢没赢」，只给一个总比例不够。
    out.byRound = [];
    for (const round of replay.rounds) {
      const inRound = myShots.filter((s) => round.startMs === null || (s.t >= round.startMs && s.t <= (round.endMs ?? Infinity)));
      if (!inRound.length) continue;
      const firstShot = inRound[0];
      const before = withView.filter((m) => m.t <= firstShot.t && m.t >= firstShot.t - 1000);
      if (before.length < 2) continue;
      const held = before[before.length - 1].t - before[0].t;
      const stable = before.every((m) => Math.abs(angleDeltaDeg(m.yaw * DEG, before[before.length - 1].yaw * DEG) || 0) <= PREAIM_TOL);
      const ok = stable && held >= PREAIM_HOLD;
      counted += 1;
      if (ok) aimed += 1;
      out.byRound.push({
        round: round.index, side: round.side, win: round.win === true,
        aimed: ok, heldMs: Math.round(held), org: before[0].yaw === null ? null : Math.round(before[0].yaw * DEG),
      });
    }
    out.counted = counted;
    out.aimed = aimed;
    out.firstDuelPreAimed = roundN(share(aimed, counted));
  }
  return out;
}

// ---------- 3. 首接触 / 补枪 ----------

/**
 * 首杀、首死、补枪——基于击杀时间线，不依赖视角。
 *
 * 补枪要能解释「为什么慢」，所以每条补枪记录额外算三个量：
 *   - gapM         ：队友阵亡点到补枪者开火位置的水平距离（能不能够得着）
 *   - nearestMateM ：阵亡那一刻到最近存活队友的距离（有没有人能补）
 *   - delayMs      ：阵亡到凶手被换掉的时间差（反应还是没人在看）
 * 三者都为 null 时，简报层不许对「为什么没补上」下结论。
 */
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
  const byGuid = movesByGuid(replay);
  const mateGuids = replay.players
    .filter((p) => p.guid && p.guid !== self && (myTeam ? p.team === myTeam : false))
    .map((p) => p.guid);

  const deathPointOf = (k) => {
    const x = num(k.deathX) ?? null;
    const y = num(k.deathY) ?? null;
    if (x !== null && y !== null) return { x, y };
    const vm = moveNear(byGuid.get(k.victim) || [], k.t, 1500);
    return vm && vm.x !== null ? { x: vm.x, y: vm.y } : null;
  };
  const mateAt = (guid, t) => {
    const m = moveNear(byGuid.get(guid) || [], t, 1500);
    return m && m.x !== null ? { x: m.x, y: m.y } : null;
  };

  const out = {
    rounds: 0, firstKills: 0, firstDeaths: 0, firstDeathsEarly: 0,
    trades: 0, tradeChances: 0, tradesForMe: 0, tradeDelayMs: [], tradeGapMs: [],
    entries: [], tradeEntries: [],
  };

  for (const round of replay.rounds) {
    const inRound = replay.kills
      .filter((k) => round.startMs === null || (k.t >= round.startMs && k.t <= (round.endMs ?? Infinity)))
      .sort((a, b) => a.t - b.t);
    out.rounds += 1;
    const rec = {
      round: round.index, index: round.index, side: round.side, win: round.win,
      startMs: round.startMs, endMs: round.endMs,
      kills: inRound.length,
      firstT: null, firstIsOurs: false, firstVictimIsSelf: false, firstDtMs: null,
      tradeChances: 0, trades: 0, deaths: [],
    };
    if (!inRound.length) { out.entries.push(rec); continue; }

    const first = inRound[0];
    rec.firstT = first.t;
    rec.firstIsOurs = isOurKill(first);
    rec.firstVictimIsSelf = first.victim === self;
    rec.firstDtMs = round.startMs === null ? null : Math.round(first.t - round.startMs);
    if (rec.firstIsOurs) out.firstKills += 1;
    if (isOurDeath(first)) {
      out.firstDeaths += 1;
      if (rec.firstDtMs !== null && rec.firstDtMs <= 15000) out.firstDeathsEarly += 1;
    }

    const deadSoFar = new Set();
    for (let i = 0; i < inRound.length; i += 1) {
      const death = inRound[i];
      deadSoFar.add(death.victim);
      if (!isOurDeath(death)) continue;
      const point = deathPointOf(death);
      // 阵亡那一刻最近的队友：没人靠近 = 站位脱节，不是「没人想补」。
      let nearestMateM = null;
      if (point) {
        for (const g of mateGuids) {
          if (deadSoFar.has(g)) continue;
          const p = mateAt(g, death.t);
          if (!p) continue;
          const d = distM(point, p);
          if (d !== null && (nearestMateM === null || d < nearestMateM)) nearestMateM = d;
        }
      }
      const entry = {
        round: round.index, side: round.side, t: death.t, killer: death.killer,
        victim: death.victim, victimIsSelf: death.victim === self,
        weapon: death.weapon || null,
        x: point ? Math.round(point.x) : null, y: point ? Math.round(point.y) : null,
        nearestMateM: roundN(nearestMateM), delayMs: null, gapM: null, revengeT: null,
      };

      out.tradeChances += 1;
      rec.tradeChances += 1;
      const killer = death.killer;
      const revenge = inRound.slice(i + 1)
        .find((k) => k.killer && k.victim === killer && k.t - death.t <= TRADE_WINDOW);
      if (revenge) {
        out.trades += 1;
        rec.trades += 1;
        entry.delayMs = Math.round(revenge.t - death.t);
        entry.revengeT = revenge.t;
        const avenger = { x: revenge.x, y: revenge.y };
        const gap = point && revenge.x !== null ? distM(point, avenger) : null;
        entry.gapM = roundN(gap);
        out.tradeDelayMs.push(entry.delayMs);
        if (entry.gapM !== null) out.tradeGapMs.push(entry.gapM);
        if (death.victim === self) out.tradesForMe += 1;
      }
      rec.deaths.push(entry);
      out.tradeEntries.push(entry);
    }
    out.entries.push(rec);
  }

  out.tradeRate = roundN(share(out.trades, out.tradeChances));
  out.tradeDelay = out.tradeDelayMs.length ? Math.round(avg(out.tradeDelayMs)) : null;
  out.tradeGap = out.tradeGapMs.length ? roundN(avg(out.tradeGapMs)) : null;
  out.firstDeathRate = roundN(share(out.firstDeaths, out.rounds));
  delete out.tradeDelayMs;
  delete out.tradeGapMs;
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
  const byGuid = movesByGuid(replay);
  const mine = byGuid.get(self) || [];
  // 队伍人数按 players 表推，不硬编码 5v5（残局/自定义局人数会不同）。
  const teamSize = (myTeam
    ? replay.players.filter((p) => p.team === myTeam).length
    : replay.players.filter((p) => p.guid === self || p.team === teamOf(self)).length) || 5;
  const enemySize = replay.players.filter((p) => p.team && myTeam && p.team !== myTeam).length || 5;

  const out = { rounds: 0, found: [], total: 0, won: 0, forcedDuels: 0, lateAggression: 0, planted: 0, saved: 0 };

  for (const round of replay.rounds) {
    const inRound = replay.kills
      .filter((k) => round.startMs === null || (k.t >= round.startMs && k.t <= (round.endMs ?? Infinity)))
      .sort((a, b) => a.t - b.t);
    if (!inRound.length) continue;

    // 逐击杀推演存活数，找「我方只剩本人、对方≥2」的第一刻。
    let aliveUs = teamSize;
    let aliveThem = enemySize;
    const dead = new Set();
    const deadAll = new Set();
    let clutchAt = null;
    let enemiesAlive = 0;
    for (const k of inRound) {
      if (k.victim && !deadAll.has(k.victim)) {
        deadAll.add(k.victim);
        const isOurs = myTeam ? teamOf(k.victim) === myTeam : k.victim === self;
        if (isOurs) aliveUs -= 1; else aliveThem -= 1;
      }
      if (clutchAt === null && aliveUs === 1 && aliveThem >= 2 && !deadAll.has(self)) {
        clutchAt = k.t;
        enemiesAlive = aliveThem;
        for (const g of deadAll) dead.add(g);
      }
    }
    if (clutchAt === null) continue;
    out.total += 1;

    const roundEnd = round.endMs ?? (replay.meta.lengthMs || clutchAt + 60000);
    const timeLeft = roundEnd - clutchAt;
    const plantEvt = replay.bomb.find((b) => b.action === 'plant' && round.startMs !== null && b.t >= round.startMs && b.t <= roundEnd);
    const plantT = plantEvt ? plantEvt.t : null;
    const defuseEvt = replay.bomb.find((b) => b.action === 'defuse' && round.startMs !== null && b.t >= round.startMs && b.t <= roundEnd);
    const myShots = replay.shots.filter((s) => s.guid === self && s.t >= clutchAt && s.t <= roundEnd).sort((a, b) => a.t - b.t);
    const firstFireT = myShots.length ? myShots[0].t : null;
    const myKills = inRound.filter((k) => k.killer === self && k.t >= clutchAt);
    const selfPos = moveNear(mine, clutchAt, 3000);

    // 敌方最后位置：残局开始那一刻还在的对手，取最近一帧；解不出就留空。
    const enemySeen = [];
    for (const p of replay.players) {
      if (!p.guid || p.guid === self) continue;
      if (myTeam && teamOf(p.guid) === myTeam) continue;
      if (dead.has(p.guid)) continue;
      const m = moveNear(byGuid.get(p.guid) || [], clutchAt, 3000);
      if (!m || m.x === null) continue;
      enemySeen.push({
        guid: p.guid, name: p.name || '对手', agent: p.agent || '',
        x: Math.round(m.x), y: Math.round(m.y),
        distM: selfPos && selfPos.x !== null ? roundN(distM(selfPos, m)) : null,
      });
    }
    enemySeen.sort((a, b) => (a.distM ?? 999) - (b.distM ?? 999));

    // 打完一个人有没有换位：首杀后 3 秒内移动超过 5 米。
    let movedAfterKill = null;
    if (myKills.length) {
      const kt = myKills[0].t;
      const a = moveNear(mine, kt + 200, 1200);
      const b2 = moveNear(mine, kt + 3000, 1500);
      if (a && b2) movedAfterKill = roundN(distM(a, b2)) ?? null;
    }

    const earlyFire = firstFireT !== null && firstFireT - clutchAt <= 1500;
    if (earlyFire && plantT === null) out.forcedDuels += 1;
    if (firstFireT !== null && timeLeft - (firstFireT - clutchAt) <= 15000) out.lateAggression += 1;
    if (plantT !== null) out.planted += 1;
    if (round.win) out.won += 1;
    const survived = !deadAll.has(self);
    if (!round.win && survived) out.saved += 1;

    out.found.push({
      round: round.index,
      side: round.side,
      startT: clutchAt,
      enemies: enemiesAlive,
      timeLeftSec: roundN(timeLeft / 1000),
      planted: plantT !== null,
      plantT,
      defused: Boolean(defuseEvt),
      earlyFire,
      firstFireT,
      firstFireDelayMs: firstFireT === null ? null : Math.round(firstFireT - clutchAt),
      shots: myShots.length,
      kills: myKills.length,
      killTs: myKills.map((k) => k.t),
      survived,
      movedAfterKill,
      enemySeen,
      win: round.win,
      verdict: verdictOfClutch({ enemiesAlive, timeLeft, plant: plantT !== null, earlyFire }),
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
  const myDamage = replay.damage.filter((d) => d.attacker === self);
  const out = {
    used: mine.length, byKind: {}, flashAssist: null, avgToContactMs: null, entries: [],
    followUp: { casts: 0, withDamage: 0, share: null, avgDamage: null, totalDamage: 0 },
  };
  const counts = new Map();
  for (const a of mine) counts.set(a.kind, (counts.get(a.kind) || 0) + 1);
  out.byKind = Object.fromEntries([...counts.entries()].sort((a, b) => b[1] - a[1]));

  const delays = [];
  const followDamages = [];
  for (const a of mine) {
    const nextKill = replay.kills.find((k) => k.t >= a.t && k.t - a.t <= 5000);
    const delay = nextKill ? nextKill.t - a.t : null;
    if (delay !== null) delays.push(delay);
    // 道具后换血：交出技能后 5 秒内本人造成的伤害合计。
    // 这段窗口打得出来，说明道具换到了空间；一点伤害都没有，等于技能白交。
    const dmg = myDamage
      .filter((d) => d.t >= a.t && d.t <= a.t + 5000)
      .reduce((sum, d) => sum + (num(d.amount) || 0), 0);
    followDamages.push(dmg);
    if (dmg > 0) out.followUp.withDamage += 1;
    out.followUp.totalDamage += dmg;
    const r = roundAt(replay, a.t);
    out.entries.push({
      t: a.t, kind: a.kind, x: a.x, y: a.y,
      round: r ? r.index : null, side: r ? r.side : null,
      toKillMs: delay === null ? null : Math.round(delay),
      followDamage: Math.round(dmg),
    });
  }
  out.avgToContactMs = delays.length ? Math.round(avg(delays)) : null;
  out.followUp.casts = mine.length;
  out.followUp.share = roundN(share(out.followUp.withDamage, mine.length));
  out.followUp.avgDamage = followDamages.length ? Math.round(avg(followDamages)) : null;
  return out;
}

// ---------- 7. 站位热力 / 死亡点 ----------

function gridCells(list, gridSize, top) {
  const heat = new Map();
  for (const m of list) {
    const key = `${Math.round(m.x / gridSize)}:${Math.round(m.y / gridSize)}`;
    heat.set(key, (heat.get(key) || 0) + 1);
  }
  const max = Math.max(1, ...heat.values());
  return [...heat.entries()].map(([key, count]) => {
    const [gx, gy] = key.split(':').map(Number);
    return { x: gx * gridSize, y: gy * gridSize, count, level: roundN(count / max, 3) };
  }).sort((a, b) => b.count - a.count).slice(0, top);
}

function positionProfile(replay) {
  const self = replay.selfGuid;
  const byGuid = movesByGuid(replay);
  const mine = byGuid.get(self) || [];
  const valid = mine.filter((m) => m.x !== null && m.y !== null);
  const gridSize = 800;
  const cells = gridCells(valid, gridSize, 40);

  // 只看战斗阶段：买枪阶段跑位会把热力图糊成一条「从出生点出发的线」，
  // 把出枪、架点这些真正关心的站位盖掉。这里用绝对帧时间对回合窗口切一刀，
  // 没有回合窗口或帧时间的文件就不给这条，界面也不会假装有。
  const windows = Array.isArray(replay.roundWindows) ? replay.roundWindows : [];
  // 这个模块是双环境的（主进程 require、渲染层 <script> 都可能加载），
  // 不能在这里 require 回合模块，判断就地写死成同一口径。
  const inCombatWindow = (sec) => windows.some((w) =>
    w.combatStartMs !== null && w.combatEndMs !== null
    && sec >= w.combatStartMs / 1000 && sec <= w.combatEndMs / 1000);
  const timed = windows.length ? valid.filter((m) => m.ft !== null) : [];
  const combat = timed.filter((m) => inCombatWindow(m.ft));
  const combatCells = combat.length ? gridCells(combat, gridSize, 40) : [];

  const deaths = replay.kills.filter((k) => k.victim === self)
    .map((k) => ({ t: k.t, x: num(k.deathX) ?? k.x, y: num(k.deathY) ?? k.y, killer: k.killer, weapon: k.weapon }));
  return {
    samples: valid.length, cells, deaths, gridSize,
    combatSamples: combat.length, combatCells,
    combatRounds: windows.length,
  };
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
      startMs: r.startMs,
      endMs: r.endMs,
      durationSec: r.startMs !== null && r.endMs !== null ? roundN((r.endMs - r.startMs) / 1000) : null,
      kills: inRound.length,
      myKills: inRound.filter((k) => k.killer === replay.selfGuid).length,
      tags,
    };
  });
}

// ---------- 9. 急停 / 开火时停稳 ----------

/**
 * 急停：开火前有没有把速度降下来。
 *
 * 回放里没有键盘输入，所以**算不出**「有没有按反向键」；能算的是物理结果——
 * 开火那一刻人还在不在动。口径分三档：
 *   - 本来就没动（开火前 500ms 一直低于 NEED_STOP_SPEED）：不需要急停，不进分母
 *   - 需要停并且停住了（开火瞬间 <= STOP_SPEED）：成功
 *   - 需要停但没停住：失败，并记下开火时还带着多少速度、停稳了多久
 * 速度用相邻位置帧求差（坐标单位是厘米，先 /100 转米）；帧间隔超过
 * LOW_FPS_MS 的样本标精度不足，不参与比例计算。
 */
const STOP_SPEED = 0.6;        // m/s：开火瞬间低于这个算「停稳了」
const NEED_STOP_SPEED = 1.2;   // m/s：开火前 500ms 内超过这个才算「本来在跑，需要停」
const STOP_LOOKBACK = 500;     // ms：往回看多久判断「本来在不在动」
const LOW_FPS_MS = 200;        // ms：帧间隔超过这个，速度误差太大

function counterStrafeProfile(replay) {
  const byGuid = movesByGuid(replay);
  const mine = (byGuid.get(replay.selfGuid) || [])
    .filter((m) => num(m.t) !== null && num(m.x) !== null && num(m.y) !== null)
    .sort((a, b) => a.t - b.t);
  const out = {
    available: false, total: 0, needStop: 0, stopped: 0, moving: 0, noNeed: 0,
    successRate: null, lowPrecision: 0, frameMs: null, stillMsMedian: null,
    bySide: { attack: { needStop: 0, stopped: 0 }, defense: { needStop: 0, stopped: 0 } },
    byRound: [], samples: [],
  };
  if (mine.length < 3) return out;
  out.available = true;

  // 帧间隔中位数：决定速度估计能不能信
  const gaps = [];
  for (let i = 1; i < mine.length; i += 1) {
    const d = mine[i].t - mine[i - 1].t;
    if (d > 0 && d < 60000) gaps.push(d);
  }
  gaps.sort((a, b) => a - b);
  out.frameMs = gaps.length ? Math.round(gaps[Math.floor(gaps.length / 2)]) : null;

  // 每一段相邻帧的平均速度（m/s）
  const segs = [];
  for (let i = 1; i < mine.length; i += 1) {
    const a = mine[i - 1];
    const b = mine[i];
    const dt = (b.t - a.t) / 1000;
    if (!(dt > 0) || dt > 10) continue;
    const dist = Math.hypot(b.x - a.x, b.y - a.y) / 100;
    segs.push({ t0: a.t, t1: b.t, v: dist / dt });
  }
  if (!segs.length) return out;

  const segAt = (t) => segs.find((s) => t >= s.t0 && t <= s.t1) || null;
  const segsBefore = (t, ms) => segs.filter((s) => s.t1 <= t && s.t1 >= t - ms);

  const sideKey = (side) => (side === 'defense' ? 'defense' : (side === 'attack' ? 'attack' : null));
  const roundOf = (t) => (replay.rounds || []).find((r) => t >= r.startMs && t <= (r.endMs ?? Infinity)) || null;

  const shots = (replay.shots || [])
    .filter((s) => s.guid === replay.selfGuid && num(s.t) !== null)
    .sort((a, b) => a.t - b.t);

  const perRound = new Map();
  for (const shot of shots) {
    // 开火瞬间速度：取跨过开火点的那一段；取不到就退到最近一段
    let seg = segAt(shot.t);
    let lowPrecision = false;
    if (!seg) {
      const nearest = segs.reduce((best, s) => (Math.abs((s.t0 + s.t1) / 2 - shot.t) < Math.abs((best.t0 + best.t1) / 2 - shot.t) ? s : best), segs[0]);
      seg = nearest;
      lowPrecision = true;
    }
    if (seg.t1 - seg.t0 > LOW_FPS_MS) lowPrecision = true;
    const vShot = roundN(seg.v);

    // 开火前这段时间里的最高速度：判断「本来在不在跑」
    const before = segsBefore(shot.t, STOP_LOOKBACK);
    const vBefore = before.length ? roundN(Math.max(...before.map((s) => s.v))) : vShot;
    const needStop = vBefore !== null && vBefore >= NEED_STOP_SPEED;
    const stopped = vShot !== null && vShot <= STOP_SPEED;

    // 已经静止了多久：从开火往前数，连续低于 STOP_SPEED 的时长
    let stillMs = 0;
    for (let i = before.length - 1; i >= 0; i -= 1) {
      if (before[i].v > STOP_SPEED) break;
      stillMs += before[i].t1 - before[i].t0;
    }
    if (stopped && seg) stillMs += Math.max(0, Math.min(shot.t - seg.t0, seg.t1 - seg.t0));
    stillMs = Math.round(stillMs);

    const r = roundOf(shot.t);
    const row = {
      t: shot.t, round: r ? r.index : null, side: r ? r.side : null,
      vShot, vBefore, needStop, stopped, stillMs, lowPrecision,
      headshot: shot.headshot === true, hit: shot.hit === true,
    };
    out.samples.push(row);

    if (!needStop) out.noNeed += 1;
    else {
      out.needStop += 1;
      const key = sideKey(row.side);
      if (key) out.bySide[key].needStop += 1;
      if (stopped) {
        out.stopped += 1;
        if (key) out.bySide[key].stopped += 1;
      } else out.moving += 1;
    }
    if (lowPrecision) out.lowPrecision += 1;

    if (row.round !== null) {
      if (!perRound.has(row.round)) perRound.set(row.round, { round: row.round, side: row.side, needStop: 0, stopped: 0, moving: 0 });
      const pr = perRound.get(row.round);
      if (row.needStop) { pr.needStop += 1; if (row.stopped) pr.stopped += 1; else pr.moving += 1; }
    }
  }

  out.total = out.samples.length;
  out.successRate = out.needStop ? roundN(share(out.stopped, out.needStop)) : null;
  const stills = out.samples.filter((s) => s.needStop && s.stopped).map((s) => s.stillMs).sort((a, b) => a - b);
  out.stillMsMedian = stills.length ? stills[Math.floor(stills.length / 2)] : null;
  out.byRound = [...perRound.values()].sort((a, b) => a.round - b.round);
  return out;
}

// ---------- 10. 击杀流水与本人统计 ----------

/** 每条击杀带回合锚点与阵营标记，供简报层直接把结论指回回合。 */
function killLog(replay) {
  const self = replay.selfGuid;
  const me = replay.players.find((p) => p.guid === self);
  const myTeam = me ? me.team : '';
  const teamOf = (g) => (replay.players.find((p) => p.guid === guidStr(g)) || {}).team || '';
  return replay.kills
    .map((k) => {
      const r = roundAt(replay, k.t);
      const killerOurs = myTeam ? teamOf(k.killer) === myTeam : k.killer === self;
      const victimOurs = myTeam ? teamOf(k.victim) === myTeam : k.victim === self;
      return {
        t: k.t,
        round: r ? r.index : null,
        side: r ? r.side : null,
        killer: k.killer, victim: k.victim,
        killerIsSelf: k.killer === self,
        victimIsSelf: k.victim === self,
        killerOurs, victimOurs,
        headshot: Boolean(k.headshot),
        weapon: k.weapon || null,
      };
    })
    .sort((a, b) => a.t - b.t);
}

/** 本人击杀/阵亡/爆头/伤害，供 KD、爆头率、ADR 与历史基线对照。 */
function selfStats(replay) {
  const self = replay.selfGuid;
  const kills = replay.kills.filter((k) => k.killer === self);
  const deaths = replay.kills.filter((k) => k.victim === self);
  const damage = replay.damage.filter((d) => d.attacker === self)
    .reduce((sum, d) => sum + (num(d.amount) || 0), 0);
  const rounds = replay.rounds.length;
  return {
    kills: kills.length,
    deaths: deaths.length,
    headshotKills: kills.filter((k) => k.headshot).length,
    headshotRate: roundN(share(kills.filter((k) => k.headshot).length, kills.length)),
    kd: deaths.length ? roundN(kills.length / deaths.length, 2) : (kills.length ? roundN(kills.length, 2) : null),
    damage,
    adr: rounds ? roundN(damage / rounds) : null,
    rounds,
  };
}

// ---------- 10. 下一场目标 ----------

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


// ---------- 几何口径（回放没有子弹事件时的替代口径） ----------
//
// 国服 .vrf 目前解不出逐发子弹与命中，所以「开火瞬间准星偏差」这类指标没有
// 原始事件可用。这里的做法不是编，而是换口径：以「准星压在某个敌方头上」
// 的交火窗口作为采样点（core/replay-geo.js 算的），同一套偏差/收敛/锁定口径
// 照样成立，只是把「每一枪」换成「每一次交火」。界面上必须写明是哪一种口径。

/** 交火窗口 → 与 aimProfile 同构的对象，渲染层和 brief 不用改。 */
function aimProfileGeo(geo) {
  const e = (geo && geo.engage) || {};
  const entries = Array.isArray(e.entries) ? e.entries.slice() : [];
  const out = {
    available: entries.length > 0,
    basis: 'engage',
    shots: entries.length,
    samples: entries.length,
    crosshairErrorYaw: num(e.yawMinAbs),
    crosshairErrorPitch: num(e.pitchMinAbs),
    crosshairErrorAbs: num(e.errMinAbs),
    headLineRate: num(e.headBandRate),
    flickSize: roundN(avg(entries.map((x) => x.flickDeg))),
    overshootRate: null,
    correctionMs: num(e.lockMs) === null ? null : Math.round(e.lockMs),
    lockRate: num(e.lockRate),
    preAimRate: null,
    movingRate: num(e.movingRate),
    coverMs: num(e.coverMs) === null ? null : Math.round(e.coverMs),
    distM: num(e.distM),
    entries,
  };
  if (!out.available) out.note = '没有算出一段交火：整局准星都没压到过任何敌方头部 12° 以内。';
  return out;
}

/** 阵亡/存活 → 与 contactProfile 同构的对象（首死率可算，补枪不可算）。 */
/** 对齐后的逐回合真值，按 0 基回合号索引。没有对齐就返回空表。 */
function joinRoundsByIndex(join) {
  const map = new Map();
  for (const r of (join && join.rounds) || []) {
    const idx = num(r.index);
    if (idx !== null) map.set(idx, r);
  }
  return map;
}

function contactProfileGeo(geo, join) {
  const s = (geo && geo.survival) || {};
  const byRound = Array.isArray(s.byRound) ? s.byRound : [];
  const jr = joinRoundsByIndex(join);
  const entries = byRound.map((r) => {
    const off = jr.get(r.round) || null;
    return {
    round: r.round + 1, index: r.round, side: off ? (off.attack ? 'attack' : 'defense') : null,
    win: off ? off.win === true : null,
    startMs: r.startMs, endMs: r.endMs,
    kills: (r.ourDeaths || 0) + (r.theirDeaths || 0),
    myKills: off ? off.kills : null,
    // 首个阵亡的时间就是「首接触」的时间锚点：没有击杀事件，但谁先倒是有真值的。
    firstT: r.firstDeathSec === null || r.startMs === null ? null : Math.round(r.startMs + r.firstDeathSec * 1000),
    firstIsOurs: r.firstDeathOurTeam === false,
    firstVictimIsSelf: r.firstDeathIsSelf === true,
    firstDtMs: r.firstDeathSec === null ? null : Math.round(r.firstDeathSec * 1000),
    firstKiller: null,
    tradeChances: null, trades: null,
    deaths: [],
    ourDeaths: r.ourDeaths, theirDeaths: r.theirDeaths,
    selfDied: r.selfDied, selfDeathSec: r.selfDeathSec, aliveSec: r.selfAliveSec,
    };
  });
  return {
    basis: 'geometry',
    rounds: entries.length,
    firstKills: null,
    firstDeaths: num(s.firstDeathOurs),
    firstDeathRate: num(s.firstDeathRate),
    tradeChances: null, trades: null, tradeRate: null, tradeDelay: null, tradeGap: null,
    selfDeaths: num(s.selfDeaths),
    selfDeathsPerRound: num(s.selfDeathsPerRound),
    avgAliveSec: num(s.avgAliveSec),
    theirWipes: num(s.theirWipes),
    ourWipes: num(s.ourWipes),
    wipeShare: num(s.wipeShare),
    entries,
    tradeEntries: [],
  };
}

/** 回合时间线：没有击杀事件就用阵亡补，标签按阵亡写。 */
function timelineGeo(geo, join) {
  const s = (geo && geo.survival) || {};
  const jr = joinRoundsByIndex(join);
  return (Array.isArray(s.byRound) ? s.byRound : []).map((r) => {
    const off = jr.get(r.round) || null;
    const tags = [];
    if (r.selfDied) tags.push('第 ' + Math.round(r.selfDeathSec) + 's 阵亡');
    if (r.firstDeathIsSelf) tags.push('首死');
    else if (r.firstDeathOurTeam === true) tags.push('队友首死');
    else if (r.firstDeathOurTeam === false) tags.push('首杀在我们');
    return {
      round: r.round + 1, index: r.round,
      side: off ? (off.attack ? 'attack' : 'defense') : null,
      win: off ? off.win === true : null,
      result: null,
      startMs: r.startMs, endMs: r.endMs,
      durationSec: r.durationSec,
      kills: (r.ourDeaths || 0) + (r.theirDeaths || 0),
      myKills: off ? off.kills : null,
      myDamage: off ? off.damage : null,
      ourDeaths: r.ourDeaths, theirDeaths: r.theirDeaths,
      selfAliveSec: r.selfAliveSec,
      tags,
    };
  });
}

// ---------- 入口 ----------

/** 一次算完整份回放的所有分析。 */
function analyzeReplay(raw = {}) {
  const replay = normalizeReplay(raw);
  const geo = replay.geo && replay.geo.ok ? replay.geo : null;
  // 有逐发事件就按逐发算（国际服），否则走几何交火口径（国服现状）。
  if (geo && !replay.shots.length) return analyzeReplayGeo(replay, geo);
  const aim = aimProfile(replay);
  const preAim = preAimProfile(replay);
  const contact = contactProfile(replay);
  const clutch = clutchProfile(replay);
  const economy = economyProfile(replay);
  const utility = utilityProfile(replay);
  const position = positionProfile(replay);
  const counterStrafe = counterStrafeProfile(replay);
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
    aim, preAim, contact, clutch, economy, utility, position, counterStrafe, rounds,
    killLog: killLog(replay),
    selfStats: selfStats(replay),
  };
  view.targets = targetsFrom(view);
  return view;
}

/**
 * 残局：本队只剩一个人时面对几个敌人。
 *
 * 人数是能从阵亡时序算的（谁在什么时刻倒），但「到底赢没赢」只能来自战绩——
 * 回放里没有炸弹与结算事件。所以对齐不上战绩时这一项不给数。
 */
function clutchGeo(geo, join, selfGuid) {
  if (!join || !join.ok) {
    return {
      available: false, total: 0, won: 0, winRate: null, found: [],
      note: '残局要判「这一局到底赢没赢」，回放里没有包与结算事件，只在对上官方战绩时给。',
    };
  }
  const deaths = Array.isArray(geo && geo.deaths) ? geo.deaths : [];
  const surv = (geo && geo.survival) || {};
  const survRounds = Array.isArray(surv.byRound) ? surv.byRound : [];
  const teamRounds = (geo && geo.teams && geo.teams.rounds) || {};
  const jr = joinRoundsByIndex(join);
  const found = [];
  for (const [idxStr, set] of Object.entries(teamRounds)) {
    const idx = Number(idxStr);
    const off = jr.get(idx);
    if (!off) continue;
    const ours = Array.isArray(set.ours) ? set.ours.map(String) : [];
    const theirs = Array.isArray(set.theirs) ? set.theirs.map(String) : [];
    if (!ours.length || !theirs.length) continue;
    const ourD = deaths
      .filter((d) => d.round === idx && ours.indexOf(String(d.guid)) >= 0)
      .sort((a, b) => a.t - b.t);
    const theirD = deaths
      .filter((d) => d.round === idx && theirs.indexOf(String(d.guid)) >= 0)
      .sort((a, b) => a.t - b.t);
    let best = null;
    ourD.forEach((d, k) => {
      const ourAlive = Math.max(0, ours.length - (k + 1));
      const deadEnemies = theirD.filter((x) => x.t <= d.t).length;
      const enemyAlive = Math.max(0, theirs.length - deadEnemies);
      if (ourAlive === 1 && enemyAlive >= 1) {
        if (!best || enemyAlive > best.enemies) best = { enemies: enemyAlive, at: d.t };
      }
    });
    if (!best) continue;
    // 锚点用「本队掉到只剩一人」的那一刻，界面上能直接跳到那一段。
    const winRow = survRounds.find((x) => x.round === idx) || null;
    found.push({
      round: idx + 1,
      index: idx,
      geo: true,
      enemies: best.enemies,
      startT: winRow && winRow.startMs !== null && winRow.startMs !== undefined && best.at !== null ? Math.round(winRow.startMs + best.at * 1000) : null,
      win: off.win === true,
      selfAlive: selfGuid ? !ourD.some((d) => String(d.guid) === String(selfGuid)) : null,
    });
  }
  const won = found.filter((f) => f.win).length;
  return {
    available: found.length > 0,
    total: found.length,
    won,
    winRate: found.length ? Math.round((won / found.length) * 100) : null,
    found,
    note: found.length
      ? `1vN 局面 ${found.length} 次、赢下 ${won} 次；人数来自阵亡时序，胜负来自官方战绩。`
      : '这局没有出现「本队只剩一个人」的局面。',
  };
}

/** 几何口径入口：只填位置/视角/阵亡能支撑的那些项，其余留空并说明为什么。 */
function analyzeReplayGeo(replay, geo) {
  const join = replay.join || null;
  const aim = aimProfileGeo(geo);
  const contact = contactProfileGeo(geo, join);
  const position = positionProfile(replay);
  const counterStrafe = counterStrafeProfile(replay);
  const rounds = timelineGeo(geo, join);
  const surv = geo.survival || {};
  const js = (join && join.stats) || null;
  const clutch = clutchGeo(geo, join, replay.selfGuid);
  const view = {
    meta: replay.meta,
    players: replay.players,
    basis: 'geometry',
    join,
    samples: {
      moves: replay.moves.length,
      shots: 0,
      // 回放里没有炸弹事件：下包次数不可用，界面与结论都不许据此判「没下包」。
      plantKnown: false,
      kills: (geo.deaths || []).length,
      damage: js ? js.damage : 0,
      rounds: rounds.length,
      viewAvailable: aim.available,
      engagements: aim.samples,
    },
    aim,
    preAim: { available: false, angles: [], firstDuelPreAimed: null, samples: 0, note: '架点角度要靠开火事件定位，这一版不算。' },
    contact,
    clutch,
    economy: {
      available: false, rounds: [], fullBuy: 0, fullBuyWin: null,
      note: js ? '官方战绩只给每回合剩余点数，不给购买金额，全起与否判不了。' : '回放不含购买事件，经济维度不算。',
    },
    utility: { available: false, used: null, followUp: {}, note: '回放不含技能释放事件，道具维度不算。' },
    position,
    counterStrafe,
    rounds,
    geo,
    killLog: [],
    selfStats: {
      kills: js ? js.kills : null,
      deaths: js ? js.deaths : num(surv.selfDeaths),
      headshotKills: null,
      headshotRate: js ? js.headshotRate : null,
      headshotEstimated: js ? js.headshotEstimated : false,
      kd: js ? js.kd : null,
      damage: js ? js.damage : null,
      adr: js ? js.adr : null,
      adrEstimated: js ? js.adrEstimated : false,
      kast: js ? js.kast : null,
      acs: js ? js.acs : null,
      firstKills: js ? js.firstKills : null,
      rounds: rounds.length,
      aliveSec: num(surv.avgAliveSec),
    },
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
  economyProfile, utilityProfile, positionProfile, counterStrafeProfile, timeline, targetsFrom,
  STOP_SPEED, NEED_STOP_SPEED,
  killLog, selfStats, aimProfileGeo, contactProfileGeo, timelineGeo, clutchGeo, joinRoundsByIndex,
};

if (typeof module !== 'undefined' && module.exports) module.exports = replayApi;
if (typeof window !== 'undefined') window.ValoReplay = replayApi;
