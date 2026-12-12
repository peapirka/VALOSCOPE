'use strict';
// 诊断：验证「阵亡瞬间，敌方某人的准星正对着死者头部」这条假设能否成立，
// 也就是能不能从纯几何反推凶手。
// 同时验证 pitch 正负号约定（UE 正=抬头 vs 正=低头）。
// 用法：node scripts/diag-killer.js <file.vrf>
const fs = require('node:fs');
const { parseVrf } = require('../core/vrf');

const file = process.argv[2];
const DEG = 180 / Math.PI;
const HEAD_H = 0.16; // 相对脚底的高度差（米）暂用 1.6m 头 - 1.55m 眼 ≈ 0.05，先给 0

function angDelta(a, b) {
  let d = ((a - b) % 360 + 540) % 360 - 180;
  return d;
}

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
  console.log('角色数', guids.length);

  const near = (l, t, win) => {
    // 二分近似：线性扫描够用（帧序有序）
    let lo = 0, hi = l.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (l[mid].ft < t) lo = mid + 1; else hi = mid; }
    const a = l[Math.max(0, lo - 1)], b = l[Math.min(l.length - 1, lo)];
    const pick = Math.abs(a.ft - t) <= Math.abs(b.ft - t) ? a : b;
    return Math.abs(pick.ft - t) <= win ? pick : null;
  };

  // 每回合开局位置 → 两队聚类（取买枪开始 +2s 的位置，最远两点为种子）
  const teamOf = new Map(); // `${round}|${guid}` -> 0/1
  for (const w of wins) {
    const t = w.startMs / 1000 + 2;
    const pts = guids.map(({ g, l }) => ({ g, m: near(l, t, 1500) })).filter((x) => x.m);
    if (pts.length < 8) continue;
    // 找最远的两个点做种子
    let best = null;
    for (let i = 0; i < pts.length; i += 1) for (let j = i + 1; j < pts.length; j += 1) {
      const d = (pts[i].m.x - pts[j].m.x) ** 2 + (pts[i].m.y - pts[j].m.y) ** 2;
      if (!best || d > best.d) best = { i, j, d };
    }
    const s0 = pts[best.i].m, s1 = pts[best.j].m;
    for (const p of pts) {
      const d0 = (p.m.x - s0.x) ** 2 + (p.m.y - s0.y) ** 2;
      const d1 = (p.m.x - s1.x) ** 2 + (p.m.y - s1.y) ** 2;
      teamOf.set(`${w.index}|${p.g}`, d0 <= d1 ? 0 : 1);
    }
  }

  // 阵亡：回合内最后一帧距结束 >4s
  const deaths = [];
  for (const w of wins) {
    const cStart = w.combatStartMs / 1000, cEnd = w.endMs / 1000;
    for (const { g, l } of guids) {
      const inside = l.filter((m) => m.ft >= cStart && m.ft <= cEnd);
      if (!inside.length) continue;
      const last = inside[inside.length - 1];
      if (cEnd - last.ft > 4) deaths.push({ round: w.index, g, t: last.ft, pos: last, team: teamOf.get(`${w.index}|${g}`) });
    }
  }
  console.log('推定阵亡', deaths.length);

  let n = 0, best1 = [], bestP = [], bestN = [];
  const samples = [];
  for (const d of deaths) {
    const cands = [];
    for (const { g, l } of guids) {
      if (g === d.g) continue;
      const m = near(l, d.t, 0.5);
      if (!m || m.yaw === null) continue;
      const tm = teamOf.get(`${d.round}|${g}`);
      const dx = d.pos.x - m.x, dy = d.pos.y - m.y, dz = (d.pos.z ?? 0) - (m.z ?? 0);
      const distCm = Math.hypot(dx, dy);
      const distM = distCm / 100;
      const yawDes = Math.atan2(dy, dx) * DEG;
      const eYaw = Math.abs(angDelta(m.yaw * DEG, yawDes));
      const pitchPos = Math.atan2(dz + 160 - 155, distCm) * DEG; // 正=抬头
      const pitchNeg = -pitchPos;
      const eP = Math.abs(angDelta(m.pitch * DEG, pitchPos));
      const eNe = Math.abs(angDelta(m.pitch * DEG, pitchNeg));
      cands.push({ g: g.slice(-6), team: tm, same: tm === d.team, distM: distM.toFixed(1), eYaw: eYaw.toFixed(1), eP: eP.toFixed(1), eNe: eNe.toFixed(1) });
    }
    cands.sort((a, b) => (+a.eYaw + +a.eP) - (+b.eYaw + +b.eP));
    const top = cands[0];
    if (!top) continue;
    n += 1;
    best1.push(+top.eYaw);
    bestP.push(+top.eP);
    bestN.push(+top.eNe);
    if (samples.length < 10) samples.push(`R${d.round} 死者…${d.g.slice(-6)}(队${d.team}) @${d.t.toFixed(0)}s 最近准星: ${top.g}(队${top.team}) 距${top.distM}m yaw差${top.eYaw}° pitch差(正=抬头)${top.eP}° pitch差(正=低头)${top.eNe}°`);
  }
  const mean = (a) => (a.reduce((x, y) => x + y, 0) / a.length).toFixed(2);
  console.log('\n样本（按 yaw+抬头假设 排序的第一名）：'); samples.forEach((s) => console.log(' ', s));
  console.log('\n平均 yaw 误差(第一名):', mean(best1), '° | 平均 pitch 误差 正=抬头:', mean(bestP), '° | 正=低头:', mean(bestN), '°');
  console.log('yaw<5° 占比:', (best1.filter((x) => x < 5).length / best1.length * 100).toFixed(0) + '%');
})();
