// 诊断：本人位置里有多少是「拿不到坐标」的零值帧；官方 multiplier 公式 + 各朝向的命中率
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');
const FILE = process.argv[2]
  || 'E:/WeGameApps/rail_apps/无畏契约（异变轮战上线） (2001715)/live/ShooterGame/Saved/Demos/d0626c16-3b88-413c-a86c-df391f142c8b.vrf';

const { parseVrf } = require(path.join(ROOT, 'core', 'vrf.js'));
const R = require(path.join(ROOT, 'core', 'replay.js'));

(async () => {
  const parsed = await parseVrf(fs.readFileSync(FILE));
  const replay = parsed.replay;
  const byGuid = new Map();
  for (const m of replay.moves) byGuid.set(m.guid, (byGuid.get(m.guid) || 0) + 1);
  const best = replay.slots.slice().sort((a, b) => (byGuid.get(b.guid) || 0) - (byGuid.get(a.guid) || 0))[0];
  const mine = replay.moves.filter((m) => m.guid === best.guid);
  console.log('本人帧:', mine.length);
  const near0 = mine.filter((m) => Math.abs(m.x) < 200 && Math.abs(m.y) < 200);
  console.log('近原点(|x|,|y|<200)帧:', near0.length, `(${(near0.length / mine.length * 100).toFixed(1)}%)`);
  const t0 = mine.length ? mine[0].t : 0;
  if (near0.length) {
    console.log('近原点时间范围(s):', ((near0[0].t - t0) / 1000).toFixed(0), '..', ((near0[near0.length - 1].t - t0) / 1000).toFixed(0));
  }
  // 时间分布：按 30 秒分桶，看零值帧集中在哪
  const buckets = new Map();
  for (const m of near0) {
    const k = Math.floor((m.t - t0) / 30000);
    buckets.set(k, (buckets.get(k) || 0) + 1);
  }
  console.log('近原点按30s分桶:', [...buckets.entries()].sort((a, b) => a[0] - b[0]).slice(0, 20));

  const analysis = R.analyzeReplay(Object.assign({}, replay, { selfGuid: best.guid }));
  console.log('cells:', (analysis.position && analysis.position.cells || []).length, 'samples:', analysis.position && analysis.position.samples);
})();
