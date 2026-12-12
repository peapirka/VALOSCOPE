'use strict';
// 真实回放端到端体检：探测目录 → 解析 .vrf → 分析 → 逐层报告哪一层有数据。
// 用法：node scripts/verify-real-vrf.js [文件路径]
const fs = require('node:fs');
const path = require('node:path');
const D = require('../core/demo-dir');
const { parseVrf } = require('../core/vrf');
const R = require('../core/replay');

function bytesOf(n) {
  if (!n) return '0';
  if (n > 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.round(n / 1024)} KB`;
}

(async () => {
  let file = process.argv[2];
  if (!file) {
    const dirs = D.discoverDemoDirs({
      readDir: (d) => fs.readdirSync(d),
      statFile: (f) => fs.statSync(f),
      existsDir: (d) => { try { return fs.statSync(d).isDirectory(); } catch { return false; } },
      drives: D.listDrives(), env: process.env,
    });
    if (!dirs.length) { console.log('FAIL 没找到任何回放目录'); process.exit(1); }
    file = dirs[0].newestFile;
    console.log(`目录：${dirs[0].dir}（${dirs[0].count} 个回放）`);
  }
  console.log(`文件：${path.basename(file)} · ${bytesOf(fs.statSync(file).size)}`);
  const t0 = Date.now();
  const parsed = await parseVrf(fs.readFileSync(file));
  const ms = Date.now() - t0;
  console.log(`解析：${ms}ms · ok=${parsed.ok}`);
  if (!parsed.ok) {
    console.log('error:', parsed.error);
    console.log('hint:', parsed.hint);
    process.exit(2);
  }
  const info = parsed.info || {};
  console.log('info:', JSON.stringify(info));
  const rp = parsed.replay;
  console.log(`玩家：${(rp.players || []).length} 名 · 移动帧 ${(rp.moves || []).length} · 带视角 ${(rp.moves || []).filter((m) => m.yaw !== null && m.yaw !== undefined).length}`);
  console.log(`回合：${(rp.rounds || []).length} · 击杀事件 ${(rp.kills || []).length} · 购买 ${(rp.purchases || []).length}`);
  const sample = (rp.moves || [])[0];
  if (sample) console.log('首帧样例:', JSON.stringify(sample));
  const a = R.analyzeReplay(rp);
  const s = a.samples || {};
  console.log('分析 samples:', JSON.stringify(s));
  console.log(`分析：击杀记录 ${(a.kills || []).length} · 残局 ${(a.clutches || []).length} · 回合复盘 ${(a.rounds || []).length} · 逐枪 ${(a.shots || []).length}`);
  const selfShots = (a.shots || []).filter((x) => x.isSelf !== false);
  console.log(`本人开枪样本：${selfShots.length}`);
  if (selfShots[0]) console.log('首个开枪样本:', JSON.stringify(selfShots[0]).slice(0, 400));
  console.log(selfShots.length ? 'RESULT: 端到端有射击数据' : 'RESULT: 端到端无射击数据（身份未绑定或事件流缺失）');
})();
