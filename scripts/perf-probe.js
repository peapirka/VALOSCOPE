/* 一次性性能探针（node 侧）：只读本机真实数据，不改任何文件。
 * 运行：node scripts/perf-probe.js
 * 目的：量出启动/存盘的各个环节耗时，为优化提供基线。 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const A = require('../core/analytics');
const deep = require('../core/deep');

const dataPath = path.join(process.env.APPDATA || '', 'VALOSCOPE 无畏档案', 'accounts', 'local', 'valoscope-data.json');
const assetDir = path.join(__dirname, '..', 'assets');
const list = (j) => (Array.isArray(j) ? j : j.data || []);

function ms(label, fn) {
  const t0 = process.hrtime.bigint();
  const out = fn();
  const t1 = process.hrtime.bigint();
  const d = Number(t1 - t0) / 1e6;
  console.log(`${label.padEnd(34)} ${d.toFixed(1).padStart(8)} ms`);
  return { out, d };
}

console.log('数据文件:', dataPath, (fs.statSync(dataPath).size / 1024 / 1024).toFixed(2), 'MB\n');

const { out: text } = ms('readFileSync 6.5MB', () => fs.readFileSync(dataPath, 'utf8'));

const { out: data } = ms('JSON.parse', () => JSON.parse(text));
console.log('  对局数:', data.matches.length, '| 顶点对象数:', Object.keys(data).length);

const agentNames = new Map(list(JSON.parse(fs.readFileSync(path.join(assetDir, 'agents.json'), 'utf8')))
  .filter((a) => a && a.uuid && a.displayName).map((a) => [String(a.uuid), String(a.displayName)]));

ms('repairWegameScoreboards', () => A.repairWegameScoreboards(data.matches, agentNames));
ms('migrateStoredMatches', () => A.migrateStoredMatches(data.matches));

const matches = data.matches;
ms('filterMatches(默认筛选)', () => A.filterMatches(matches, { days: 180, mode: 'all', season: 'all', map: 'all', agent: 'all', query: '' }));
const { d: summarizeMs } = ms('summarize(全量 120 场)', () => A.summarize(A.filterMatches(matches, { days: 180, mode: 'all', season: 'all', map: 'all', agent: 'all', query: '' })));
ms('mapAgentBreakdown', () => A.mapAgentBreakdown(matches));
ms('timeline', () => A.timeline(matches));
ms('deep.analyze(全量)', () => {
  if (typeof deep.analyzeDeep === 'function') return deep.analyzeDeep(matches, {});
  return null;
});

const indent2 = ms('JSON.stringify(indent 2)', () => JSON.stringify(data, null, 2));
console.log(`  体积: ${(indent2.out.length / 1024 / 1024).toFixed(2)} MB`);
const compact = ms('JSON.stringify(紧凑)', () => JSON.stringify(data));
console.log(`  体积: ${(compact.out.length / 1024 / 1024).toFixed(2)} MB  (省 ${(100 * (1 - compact.out.length / indent2.out.length)).toFixed(0)}%)`);

const tmp = path.join(os.tmpdir(), 'valoscope-perf-write.json');
ms('writeFileSync(indent 2)', () => fs.writeFileSync(tmp, indent2.out, 'utf8'));
ms('writeFileSync(紧凑)', () => fs.writeFileSync(tmp, compact.out, 'utf8'));
try { fs.unlinkSync(tmp); } catch { /* ignore */ }

// 反复存盘的累计代价：同步流程里每次 saveState 都要走一遍
const N = 5;
const t0 = process.hrtime.bigint();
for (let i = 0; i < N; i++) fs.writeFileSync(path.join(os.tmpdir(), 'valoscope-perf-write2.json'), JSON.stringify(data, null, 2), 'utf8');
console.log(`${N} 次「序列化 + 写盘」累计 ${(Number(process.hrtime.bigint() - t0) / 1e6).toFixed(1)} ms  → 单次约 ${(Number(process.hrtime.bigint() - t0) / 1e6 / N).toFixed(0)} ms`);
try { fs.unlinkSync(path.join(os.tmpdir(), 'valoscope-perf-write2.json')); } catch { /* ignore */ }
