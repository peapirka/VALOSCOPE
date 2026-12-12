/**
 * 国服 .vrf 诊断探针（只读，不改文件）
 *
 * 目的：定位「解不出角色位置」到底卡在哪一层
 *   1) 文件头部声明的导出组有哪些（尤其 ReplayPlayerController 的 ClassNetCache）
 *   2) 该类缓存里 RPC 函数的真实索引顺序，与国际版注册表是否一致
 *   3) payload 反混淆算法选对没选对（用玩家名可读性做判据）
 *
 * 用法：node scripts/diag-china.js "<file.vrf>"
 */
import fs from 'node:fs';
import * as mod from '@windowsedd/valo-replay-parser';

const { ValorantReplayReader, ParseMode } = mod;

function readWith(file, version, mode) {
  const reader = new ValorantReplayReader(version, mode);
  const groups = new Map();
  const origCleanup = reader.cleanup.bind(reader);
  reader.cleanup = () => {
    for (const [k, v] of reader.netGuidCache.NetFieldExportGroupMap) groups.set(k, v);
    origCleanup();
  };
  const bytes = new Uint8Array(fs.readFileSync(file));
  try {
    const replay = reader.readReplay(bytes);
    return { ok: true, replay, reader, groups };
  } catch (e) {
    return { ok: false, error: e.message, groups };
  }
}

const file = process.argv[2];
if (!file) {
  console.log('用法: node scripts/diag-china.js "<file.vrf>"');
  process.exit(1);
}

console.log('文件:', file);

// --- 1. 默认分支（走文件头里的 release-china-13.11）---
const a = readWith(file, null, ParseMode.Full);
console.log('\n=== 1. 默认分支解析 ===');
console.log('ok:', a.ok, a.ok ? '' : ('| error: ' + a.error));
if (a.ok) {
  const h = a.replay.Header || {};
  console.log('branch:', h.Branch, '| networkVersion:', h.NetworkVersion, '| engineNetVer:', h.EngineNetworkVersion);
}
console.log('导出组数量:', a.groups.size);

const paths = [...a.groups.keys()];
const interesting = paths.filter((p) => /Character|Replay|Player|ClassNetCache|ShooterGame/i.test(p));
console.log('与角色/玩家相关的组:', interesting.length ? '' : '（无）');
for (const p of interesting) console.log('   ', p);

// --- 2. ClassNetCache 里的 RPC 函数索引顺序 ---
console.log('\n=== 2. ReplayPlayerController 类缓存里的函数索引 ===');
const cacheKeys = paths.filter((p) => /ReplayPlayerController.*ClassNetCache|BaseReplayController.*ClassNetCache/i.test(p));
if (!cacheKeys.length) {
  console.log('文件中没有找到 ReplayPlayerController 的 ClassNetCache 组');
  console.log('全部组名（前 40）:');
  for (const p of paths.slice(0, 40)) console.log('   ', p);
} else {
  for (const key of cacheKeys) {
    const g = a.groups.get(key);
    console.log('组:', key, '| 声明字段数:', g.NetFieldExportsLength);
    const rows = [];
    for (const e of g.NetFieldExports) {
      if (e) rows.push({ handle: e.Handle, name: e.Name, type: e.Type });
    }
    rows.sort((x, y) => x.handle - y.handle);
    for (const r of rows) console.log(`   [${r.handle}] ${r.name}${r.type ? ' : ' + r.type : ''}`);
  }
}

// --- 3. 反混淆算法是否选对：用 BombPlayerState 的玩家名判 ---
console.log('\n=== 3. BombPlayerState 字段可读性（判反混淆对不对）===');
function samplePlayerNames(res) {
  if (!res.ok) return [];
  const exports = (res.reader.replay && res.reader.replay.exports) || [];
  const out = [];
  for (const e of exports) {
    if (e.type !== 'BombPlayerState') continue;
    const f = e.fields || {};
    out.push({ name: f.ProfileName, pid: f.PlayerId, tier: f.CompetitiveTier });
  }
  return out;
}
const namesA = samplePlayerNames(a);
console.log('BombPlayerState 条数:', namesA.length);
const printable = (s) => typeof s === 'string' && s.length > 0 && /^[\x20-\x7e]{2,}$/.test(s);
console.log('其中名字可打印:', namesA.filter((x) => printable(x.name)).length);
for (const x of namesA.slice(0, 6)) {
  console.log('   name=' + JSON.stringify(x.name), '| id=' + x.pid, '| tier=' + x.tier);
}

// --- 4. 强制按 12.11 / 13.11 算法再解一次，比较名字可读性 ---
console.log('\n=== 4. 强制不同反混淆版本对比 ===');
for (const ver of ['12.10', '12.11', '13.11']) {
  const r = readWith(file, ver, ParseMode.Full);
  const ns = samplePlayerNames(r);
  const okNames = ns.filter((x) => printable(x.name)).length;
  console.log(`version=${ver} | 解析:${r.ok ? 'ok' : r.error} | BombPlayerState:${ns.length} | 名字可读:${okNames}`);
}

// --- 5. 国际版 vs 国服：RPC 名字差异 ---
console.log('\n=== 5. 已注册的国际版 RPC 索引（供对比）===');
const models = fs.readFileSync('node_modules/@windowsedd/valo-replay-parser/dist/valorant/models.js', 'utf8');
const seg = models.split('BaseReplayController_C_ClassNetCache')[1] || '';
const names = [...seg.slice(0, 3000).matchAll(/name: "([^"]+)"/g)].map((m) => m[1]);
names.forEach((n, i) => console.log(`   [${i}] ${n}`));
