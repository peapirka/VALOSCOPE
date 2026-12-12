// 诊断：真实回放位置坐标 vs 小地图 callouts 边界，看投影是否可行
const path = require('path');
const ROOT = path.join(__dirname, '..');
const FILE = process.argv[2]
  || 'E:/WeGameApps/rail_apps/无畏契约（异变轮战上线） (2001715)/live/ShooterGame/Saved/Demos/d0626c16-3b88-413c-a86c-df391f142c8b.vrf';

const { parseVrf } = require(path.join(ROOT, 'core', 'vrf.js'));
const A = require(path.join(ROOT, 'core', 'analytics.js'));
const fs = require('fs');

const maps = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'maps.json'), 'utf8')).data || [];
const byCode = new Map();
for (const row of maps) {
  const m = String(row.assetPath || '').match(/\/Maps\/([^/]+)\//i);
  if (m) byCode.set(m[1].toLowerCase(), row);
}

(async () => {
  const raw = fs.readFileSync(FILE);
  const res = await parseVrf(raw);
  const replay = res.replay || {};
  const moves = replay.moves || [];
  console.log('mapId:', replay.meta && replay.meta.mapId, '| moves:', moves.length);

  const finite = moves.filter((m) => Number.isFinite(m.x) && Number.isFinite(m.y));
  const mm = (arr) => arr.reduce((a, v) => ({ lo: Math.min(a.lo, v), hi: Math.max(a.hi, v) }), { lo: Infinity, hi: -Infinity });
  const rx = mm(finite.map((m) => m.x));
  const ry = mm(finite.map((m) => m.y));
  console.log('replay X:', rx.lo.toFixed(1), '..', rx.hi.toFixed(1));
  console.log('replay Y:', ry.lo.toFixed(1), '..', ry.hi.toFixed(1));

  const code = String((replay.meta && replay.meta.mapId) || '').toLowerCase();
  const row = byCode.get(code);
  if (!row) { console.log('!! 地图代号未匹配', code); return; }

  const co = row.callouts || [];
  console.log('callouts:', co.length, '| orientation:', row.orientation);
  if (co.length) {
    const cxb = mm(co.map((c) => Number(c.location.x)));
    const cyb = mm(co.map((c) => Number(c.location.y)));
    console.log('callout X:', cxb.lo.toFixed(1), '..', cxb.hi.toFixed(1));
    console.log('callout Y:', cyb.lo.toFixed(1), '..', cyb.hi.toFixed(1));
  }
  const bounds = A.mapBounds(row);
  console.log('bounds:', bounds);

  // 直接按 bounds 归一，看落在 0..1 的比例（不做翻转/旋转）
  let inX = 0; let inY = 0;
  for (const m of finite) {
    const nx = (m.x - bounds.xmin) / (bounds.xmax - bounds.xmin);
    const ny = (m.y - bounds.ymin) / (bounds.ymax - bounds.ymin);
    if (nx >= 0 && nx <= 1) inX += 1;
    if (ny >= 0 && ny <= 1) inY += 1;
  }
  console.log('x 在界内:', inX, '/', finite.length, '| y 在界内:', inY, '/', finite.length);

  // 最终 mapPoint 能出多少点
  let ok = 0;
  const sample = [];
  for (const m of finite) {
    const p = A.mapPoint(m.x, m.y, row);
    if (p) { ok += 1; if (sample.length < 5) sample.push(p); }
  }
  console.log('mapPoint 有效:', ok, '/', finite.length);
  console.log('样例:', sample);

  // 归一后 nx/ny 的实际跨度
  const nxb = mm(finite.map((m) => (m.x - bounds.xmin) / (bounds.xmax - bounds.xmin)));
  const nyb = mm(finite.map((m) => (m.y - bounds.ymin) / (bounds.ymax - bounds.ymin)));
  console.log('nx 跨度:', nxb.lo.toFixed(3), '..', nxb.hi.toFixed(3));
  console.log('ny 跨度:', nyb.lo.toFixed(3), '..', nyb.hi.toFixed(3));

  // 停留区（和 app.js 一样：按秒聚合）
  const cells = (replay.positions && replay.positions.cells) || [];
  console.log('positions.cells:', cells.length);
  if (cells.length) console.log('cell 样例:', cells[0]);
})();
