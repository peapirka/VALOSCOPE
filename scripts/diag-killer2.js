'use strict';
// 诊断升级版：阵亡时刻「准星扫过死者头部」的最小角误差 + 分队一致性联合搜索。
// 1) 不再只看死亡瞬间那一帧，而是看死亡前 400ms 窗口内的最小角误差（开火后准星会跳）。
// 2) 枚举 C(10,5)/2 种 5v5 分队，选「所有阵亡都能被敌方某人解释得最好」的那一组。
// 若最优分队下大量阵亡的最小角误差落在 0-4°，则凶手可以可靠反推。
// 用法：node scripts/diag-killer2.js <file.vrf>
const fs = require('node:fs');
const { parseVrf } = require('../core/vrf');

const file = process.argv[2];
const DEG = 180 / Math.PI;
const WIN_MS = 400;

function angDelta(a, b) { return ((a - b) % 360 + 540) % 360 - 180; }

const nearIdx = (l, t) => {
  let lo = 0, hi = l.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (l[mid].ft < t) lo = mid + 1; else hi = mid; }
  return lo;
};

(async () => {
  const r = await parseVrf(fs.readFileSync(file));
  if (!r.ok) { console.log('解析失败', r.error); return; }
  const rep = r.replay;
  const wins = rep.roundWindows || [];
  const byGuid = new Map();
  for (const m of rep.moves) {
    if (!byGuid.has(m.guid)) byGuid.set(m.guid, []);
    byGuid.get(m.guid).push(m);
  }
  for (const l of byGuid.values()) l.sort((a, b) => a.ft - b.ft);
  const guids = [...byGuid.entries()].filter(([, l]) => l.length > 5000).map(([g, l]) => ({ g, l }));
  console.log('角色', guids.length, '回合', wins.length);

  // 阵亡
  const deaths = [];
  for (const w of wins) {
    const cStart = w.combatStartMs / 1000, cEnd = w.endMs / 1000;
    for (const { g, l } of guids) {
      const i0 = nearIdx(l, cStart), i1 = nearIdx(l, cEnd);
      // i1 是「第一个 >= cEnd 的帧」，必须排除：它已经落在结算阶段，会把阵亡判定冲掉
      const inside = l.slice(i0, Math.max(i0, i1));
      if (!inside.length) continue;
      const last = inside[inside.length - 1];
      if (cEnd - last.ft > 4) deaths.push({ round: w.index, g, t: last.ft, pos: last });
    }
  }
  console.log('推定阵亡', deaths.length);

  // 每个 (death, 候选人) 的最小角误差、距离
  const cache = new Map();
  for (const d of deaths) {
    const arr = [];
    for (const { g, l } of guids) {
      if (g === d.g) continue;
      const i = nearIdx(l, d.t);
      let best = { err: Infinity };
      for (let k = Math.max(0, i - 60); k < Math.min(l.length, i + 8); k += 1) {
        const m = l[k];
        if (m.ft < d.t - WIN_MS / 1000 || m.ft > d.t + 0.08) continue;
        if (m.yaw === null) continue;
        const dx = d.pos.x - m.x, dy = d.pos.y - m.y, dz = (d.pos.z ?? 0) - (m.z ?? 0);
        const distCm = Math.hypot(dx, dy);
        const eYaw = Math.abs(angDelta(m.yaw * DEG, Math.atan2(dy, dx) * DEG));
        const ePitch = Math.abs(angDelta(m.pitch * DEG, Math.atan2(dz + 5, distCm) * DEG));
        const err = Math.hypot(eYaw, ePitch * 1.5);
        if (err < best.err) best = { err, eYaw, ePitch, distM: distCm / 100, at: m.ft };
      }
      arr.push({ g, ...best });
    }
    cache.set(d, arr);
  }

  // 枚举 5v5 分队（固定第一个 guid 在 A 队，避免对称重复）
  const G = guids.map((x) => x.g);
  const combos = [];
  const pick = (start, chosen) => {
    if (chosen.length === 5) { combos.push(chosen.slice()); return; }
    for (let i = start; i < G.length; i += 1) { chosen.push(G[i]); pick(i + 1, chosen); chosen.pop(); }
  };
  pick(1, [G[0]]);

  let bestPart = null;
  for (const A of combos) {
    const setA = new Set(A);
    let sum = 0, ok = 0;
    for (const d of deaths) {
      const arr = cache.get(d);
      let best = Infinity;
      for (const c of arr) {
        const cInA = setA.has(c.g);
        const dInA = setA.has(d.g);
        if (cInA === dInA) continue; // 同队不算
        if (c.err < best) best = c.err;
      }
      if (best < Infinity) { sum += Math.min(best, 30); ok += 1; }
    }
    const score = sum / ok;
    if (!bestPart || score < bestPart.score) bestPart = { A, score, ok };
  }
  const setA = new Set(bestPart.A);
  console.log('\n最优分队: A =', [...setA].map((x) => x.slice(-6)).join(','), '| 平均最小角误差', bestPart.score.toFixed(2), '°');

  const errs = [];
  const rows = [];
  for (const d of deaths) {
    const arr = cache.get(d).filter((c) => setA.has(c.g) !== setA.has(d.g) && c.err < Infinity).sort((a, b) => a.err - b.err);
    const t1 = arr[0], t2 = arr[1];
    if (!t1) continue;
    errs.push(t1.err);
    rows.push(`R${String(d.round).padStart(2)} ${d.g.slice(-6)}@${d.t.toFixed(0)}s 凶手?${t1.g.slice(-6)} 距${t1.distM.toFixed(0)}m err${t1.err.toFixed(1)}°(yaw${t1.eYaw.toFixed(1)}/pit${t1.ePitch.toFixed(1)}) 次选err${t2 ? t2.err.toFixed(1) : '-'}`);
  }
  console.log(rows.slice(0, 25).join('\n'));
  errs.sort((a, b) => a - b);
  const q = (p) => errs[Math.floor(errs.length * p)].toFixed(1);
  console.log(`\n最小角误差分位：p25 ${q(0.25)}° p50 ${q(0.5)}° p75 ${q(0.75)}° p90 ${q(0.9)}°`);
  console.log('<3°:', errs.filter((x) => x < 3).length, '| <5°:', errs.filter((x) => x < 5).length, '| <8°:', errs.filter((x) => x < 8).length, '| 合计', errs.length);
})();
