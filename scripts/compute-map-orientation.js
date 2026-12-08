// 计算每张地图小地图素材应旋转的角度，让包点横向排列、守方在下、攻方在上。
// 依据官方 callouts：A/B/C 区质心 + 攻方/守方出生点，全部是真值，不靠人工猜。
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const MAPS_FILE = path.join(ROOT, 'assets', 'maps.json');

const ROTATIONS = {
  none: (x, y) => [x, y],
  cw: (x, y) => [1 - y, x],
  ccw: (x, y) => [y, 1 - x],
  r180: (x, y) => [1 - x, 1 - y],
};

function loadMaps() {
  return JSON.parse(fs.readFileSync(MAPS_FILE, 'utf8')).data;
}

function boundsOf(callouts) {
  const pts = callouts.map((c) => c.location).filter((l) => l && Number.isFinite(Number(l.x)) && Number.isFinite(Number(l.y)));
  if (pts.length < 2) return null;
  const xs = pts.map((p) => Number(p.x));
  const ys = pts.map((p) => Number(p.y));
  const xmin = Math.min(...xs); const xmax = Math.max(...xs);
  const ymin = Math.min(...ys); const ymax = Math.max(...ys);
  if (xmax <= xmin || ymax <= ymin) return null;
  const padX = (xmax - xmin) * 0.02;
  const padY = (ymax - ymin) * 0.02;
  return { xmin: xmin - padX, xmax: xmax + padX, ymin: ymin - padY, ymax: ymax + padY };
}

// 与 analytics.mapPoint 当前口径一致：先按 callouts 边界归一化，再反对角翻转。
function currentPoint(loc, b) {
  const nx = (Number(loc.x) - b.xmin) / (b.xmax - b.xmin);
  const ny = 1 - (Number(loc.y) - b.ymin) / (b.ymax - b.ymin);
  return [1 - ny, 1 - nx];
}

function centroid(callouts, region) {
  const pts = callouts.filter((c) => c.superRegionName === region).map((c) => c.location);
  if (!pts.length) return null;
  return [pts.reduce((s, p) => s + Number(p.x), 0) / pts.length, pts.reduce((s, p) => s + Number(p.y), 0) / pts.length];
}

function evaluate(map) {
  const callouts = (map.callouts || []).filter((c) => c.location);
  const b = boundsOf(callouts);
  if (!b) return { rotation: 'none', score: 0, meta: { reason: 'no callouts' } };
  const sites = ['A区', 'B区', 'C区'].map((r) => centroid(callouts, r)).filter(Boolean).map((c) => currentPoint({ x: c[0], y: c[1] }, b));
  const atk = centroid(callouts, '攻方');
  const def = centroid(callouts, '守方');
  const atkP = atk ? currentPoint({ x: atk[0], y: atk[1] }, b) : null;
  const defP = def ? currentPoint({ x: def[0], y: def[1] }, b) : null;

  let best = { rotation: 'none', score: -Infinity, meta: {} };
  for (const [name, fn] of Object.entries(ROTATIONS)) {
    const s = sites.map(([x, y]) => fn(x, y));
    let score = 0;
    const meta = {};
    if (s.length >= 2) {
      const sx = Math.max(...s.map((p) => p[0])) - Math.min(...s.map((p) => p[0]));
      const sy = Math.max(...s.map((p) => p[1])) - Math.min(...s.map((p) => p[1]));
      meta.spreadX = sx; meta.spreadY = sy;
      if (sx > sy * 1.25) score += 3;
      else if (sy > sx * 1.25) score -= 3;
    }
    if (atkP && defP) {
      const a = fn(...atkP); const d = fn(...defP);
      meta.defY = d[1]; meta.atkY = a[1];
      // 只有攻守出生点分得够开时才采信，避免中心点重合的噪声。
      if (Math.abs(a[1] - d[1]) > 0.12) {
        if (d[1] > a[1] + 0.06) score += 2;
        else score -= 2;
      }
      if (Math.abs(a[0] - d[0]) > 0.12) {
        // 常见战术板：攻方在上、守方在下，横向左右不强制。
        if (d[1] > a[1]) score += 0.5;
      }
    }
    if (s.length >= 2) {
      const aSite = s[0];
      const bSite = s[1];
      if (Math.abs(aSite[0] - bSite[0]) > 0.1) {
        if (aSite[0] < bSite[0]) score += 1;
        else score -= 1;
      }
    }
    if (score > best.score) best = { rotation: name, score, meta };
  }
  return best;
}

function main() {
  const maps = loadMaps();
  const write = process.argv.includes('--write');
  const rows = [];
  for (const map of maps) {
    if (!map.uuid) continue;
    const result = evaluate(map);
    rows.push({ name: map.displayName, uuid: map.uuid, rotation: result.rotation, score: result.score, meta: result.meta });
    if (write) map.orientation = result.rotation;
  }
  console.table(rows.map((r) => ({
    map: r.name, rotation: r.rotation, score: r.score,
    spread: r.meta.spreadX ? `${r.meta.spreadX.toFixed(2)} x ${r.meta.spreadY.toFixed(2)}` : '-',
    defY: r.meta.defY ? r.meta.defY.toFixed(2) : '-',
    atkY: r.meta.atkY ? r.meta.atkY.toFixed(2) : '-',
  })));
  if (write) {
    const payload = JSON.parse(fs.readFileSync(MAPS_FILE, 'utf8'));
    const byUuid = new Map(maps.map((m) => [m.uuid, m]));
    payload.data = payload.data.map((m) => byUuid.get(m.uuid) || m);
    fs.writeFileSync(MAPS_FILE, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    console.log(`written ${MAPS_FILE}`);
  }
}

if (require.main === module) main();
module.exports = { evaluate, ROTATIONS, boundsOf, currentPoint };
