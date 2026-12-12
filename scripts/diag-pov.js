'use strict';
/** 判断「哪个角色 guid 是本人的第一人称视角」：看俯仰角的分布广度 */
const fs = require('node:fs');

const RAD = 180 / Math.PI;
const toDeg = (rad) => (Number(rad) || 0) * RAD;
// 回放里 Pitch 用 0..360 编码，>180 要减 360 才是真实俯仰
const normPitch = (rad) => {
  let d = toDeg(rad) % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
};

(async () => {
  const file = process.argv[2];
  const { parseVrf } = require('../core/vrf');
  const r = await parseVrf(fs.readFileSync(file), { debug: true });
  const moves = (r.replay && r.replay.moves) || [];
  const byGuid = new Map();
  for (const m of moves) {
    if (m.yaw === null || m.yaw === undefined) continue;
    let s = byGuid.get(m.guid);
    if (!s) { s = { n: 0, pitch: [], yawMin: Infinity, yawMax: -Infinity }; byGuid.set(m.guid, s); }
    s.n += 1;
    s.pitch.push(normPitch(m.pitch));
    s.yawMin = Math.min(s.yawMin, m.yaw);
    s.yawMax = Math.max(s.yawMax, m.yaw);
  }
  const rows = [...byGuid.entries()].map(([guid, s]) => {
    const p = s.pitch.filter((x) => Number.isFinite(x));
    const mean = p.reduce((a, b) => a + b, 0) / (p.length || 1);
    const varr = p.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (p.length || 1);
    const sorted = [...p].sort((a, b) => a - b);
    return {
      guid, n: s.n,
      pitchMin: sorted[0] ?? 0,
      pitchMax: sorted[sorted.length - 1] ?? 0,
      pitchStd: Math.sqrt(varr),
      yawSpan: toDeg(s.yawMax - s.yawMin),
      flatRatio: p.length ? p.filter((x) => Math.abs(x) < 3).length / p.length : 0,
    };
  }).sort((a, b) => b.n - a.n);
  console.log('guid'.padEnd(10), '帧数'.padStart(8), 'pitch最小'.padStart(9), 'pitch最大'.padStart(9), 'pitch标准差'.padStart(10), 'yaw跨度'.padStart(8), '近水平'.padStart(7));
  for (const x of rows) {
    console.log(
      String(x.guid).padEnd(10),
      String(x.n).padStart(8),
      x.pitchMin.toFixed(1).padStart(9),
      x.pitchMax.toFixed(1).padStart(9),
      x.pitchStd.toFixed(1).padStart(10),
      x.yawSpan.toFixed(0).padStart(8),
      (x.flatRatio * 100).toFixed(0).padStart(6) + '%',
    );
  }
})();
