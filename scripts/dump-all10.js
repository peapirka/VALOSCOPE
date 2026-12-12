// 导出全部 10 名玩家的位置采样（十人合起来才铺满整张地图，单看一个人会偏）
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'promo', 'shots', '_all10.json');
const FILE = process.argv[2]
  || 'E:/WeGameApps/rail_apps/无畏契约（异变轮战上线） (2001715)/live/ShooterGame/Saved/Demos/d0626c16-3b88-413c-a86c-df391f142c8b.vrf';

const { parseVrf } = require(path.join(ROOT, 'core', 'vrf.js'));

(async () => {
  const parsed = await parseVrf(fs.readFileSync(FILE));
  const replay = parsed.replay;
  const humanGuids = replay.slots.slice(0, 10).map((s) => String(s.guid));
  const mine = replay.moves.filter((m) => humanGuids.includes(String(m.guid)) && Number.isFinite(m.x) && Number.isFinite(m.y));
  const step = Math.max(1, Math.ceil(mine.length / 40000));
  const sample = [];
  for (let i = 0; i < mine.length; i += step) sample.push([Math.round(mine[i].x), Math.round(mine[i].y)]);
  const xs = sample.map((p) => p[0]); const ys = sample.map((p) => p[1]);
  console.log('十人帧:', mine.length, '| 采样:', sample.length);
  console.log('X:', Math.min(...xs), '..', Math.max(...xs), '| Y:', Math.min(...ys), '..', Math.max(...ys));
  fs.writeFileSync(OUT, JSON.stringify({ mapId: replay.meta.mapId, sample }), 'utf8');
  console.log('WROTE', OUT);
})();
