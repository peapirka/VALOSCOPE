// 诊断：本人视角的位置簇是否落在莲华古城小地图范围内
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');
const FILE = process.argv[2]
  || 'E:/WeGameApps/rail_apps/无畏契约（异变轮战上线） (2001715)/live/ShooterGame/Saved/Demos/d0626c16-3b88-413c-a86c-df391f142c8b.vrf';

const { parseVrf } = require(path.join(ROOT, 'core', 'vrf.js'));
const R = require(path.join(ROOT, 'core', 'replay.js'));
const A = require(path.join(ROOT, 'core', 'analytics.js'));

const maps = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'maps.json'), 'utf8')).data || [];
const row = maps.find((x) => /\/Maps\/Jam\//i.test(x.assetPath || ''));

const rng = (arr) => arr.reduce((a, v) => ({ lo: Math.min(a.lo, v), hi: Math.max(a.hi, v) }), { lo: Infinity, hi: -Infinity });

(async () => {
  const parsed = await parseVrf(fs.readFileSync(FILE));
  const replay = parsed.replay;
  const byGuid = new Map();
  for (const m of replay.moves) byGuid.set(m.guid, (byGuid.get(m.guid) || 0) + 1);
  const best = replay.slots.slice().sort((a, b) => (byGuid.get(b.guid) || 0) - (byGuid.get(a.guid) || 0))[0];
  replay.selfGuid = best.guid;
  replay.selfSlot = best.slot;
  console.log('self slot:', best.slot, 'guid:', best.guid, 'frames:', byGuid.get(best.guid));

  const mine = replay.moves.filter((m) => m.guid === best.guid && Number.isFinite(m.x) && Number.isFinite(m.y));
  const mx = rng(mine.map((m) => m.x));
  const my = rng(mine.map((m) => m.y));
  console.log('本人在位 X:', mx.lo.toFixed(0), '..', mx.hi.toFixed(0), '| Y:', my.lo.toFixed(0), '..', my.hi.toFixed(0));
  console.log('本人帧数:', mine.length);

  const analysis = R.analyzeReplay(replay);
  const cells = (analysis.position && analysis.position.cells) || [];
  console.log('cells:', cells.length, 'samples:', analysis.position && analysis.position.samples);
  const bounds = A.mapBounds(row);
  console.log('bounds:', bounds);
  let ok = 0; const pts = [];
  for (const c of cells) {
    const p = A.mapPoint(c.x, c.y, row);
    if (p) { ok += 1; pts.push({ count: c.count, x: +p.x.toFixed(3), y: +p.y.toFixed(3) }); }
    else pts.push({ count: c.count, x: null, y: null, rawX: c.x, rawY: c.y });
  }
  console.log('落在小地图内:', ok, '/', cells.length);
  console.log(pts.slice(0, 12));

  // 底图素材是否存在
  const img = path.join(ROOT, 'assets', 'minimaps', row.uuid + '.png');
  console.log('底图:', img, fs.existsSync(img) ? '存在 ' + (fs.statSync(img).size / 1024).toFixed(0) + 'KB' : '缺失');
})();
