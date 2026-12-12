// 把真实回放的停留簇导出成 JSON，供离线核对是否落在小地图的可行走区域内
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');
const FILE = process.argv[2]
  || 'E:/WeGameApps/rail_apps/无畏契约（异变轮战上线） (2001715)/live/ShooterGame/Saved/Demos/d0626c16-3b88-413c-a86c-df391f142c8b.vrf';
const OUT = path.join(ROOT, 'promo', 'shots', '_cells.json');

const { parseVrf } = require(path.join(ROOT, 'core', 'vrf.js'));
const R = require(path.join(ROOT, 'core', 'replay.js'));

(async () => {
  const parsed = await parseVrf(fs.readFileSync(FILE));
  const replay = parsed.replay;
  const byGuid = new Map();
  for (const m of replay.moves) byGuid.set(m.guid, (byGuid.get(m.guid) || 0) + 1);
  const best = replay.slots.slice().sort((a, b) => (byGuid.get(b.guid) || 0) - (byGuid.get(a.guid) || 0))[0];
  replay.selfGuid = best.guid;
  const analysis = R.analyzeReplay(replay);
  const cells = (analysis.position && analysis.position.cells) || [];
  const selfMoves = replay.moves.filter((m) => m.guid === best.guid && Number.isFinite(m.x) && Number.isFinite(m.y));
  const step = Math.max(1, Math.ceil(selfMoves.length / 30000));
  const sample = [];
  for (let i = 0; i < selfMoves.length; i += step) sample.push([Math.round(selfMoves[i].x), Math.round(selfMoves[i].y)]);
  fs.writeFileSync(OUT, JSON.stringify({ mapId: replay.meta.mapId, cells, selfSample: sample }, null, 0), 'utf8');
  console.log('WROTE', OUT, 'cells:', cells.length, '| sample:', sample.length);
})();
