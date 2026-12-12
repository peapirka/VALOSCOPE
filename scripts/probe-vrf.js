'use strict';

// 回放可行性探针：不解业务，只回答「这个 .vrf 到底能解出什么」。
// 用法：node scripts/probe-vrf.js "C:/path/to/match.vrf"
//
// 输出：
//   - 头部（branch / 版本 / 时长 / 地图）
//   - 位置样本数（含视角的多少条）
//   - 所有 export group 的 type 计数
//   - 每个 type 的第一条字段名 + 样例值（用来判断有没有开枪/击杀/经济字段）
//
// 纯 node，不需要 Electron。任何异常都打印后退出码 1。

const fs = require('node:fs');
const path = require('node:path');

function fmtVal(v) {
  if (v === null || v === undefined) return String(v);
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(3);
  if (typeof v === 'string') return v.length > 40 ? JSON.stringify(v.slice(0, 40) + '…') : JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.length} 项]`;
  if (typeof v === 'object') {
    const keys = Object.keys(v);
    return `{${keys.slice(0, 6).join(',')}${keys.length > 6 ? ',…' : ''}}`;
  }
  return String(v);
}

async function main() {
  const file = process.argv[2];
  if (!file) {
    console.error('用法: node scripts/probe-vrf.js <match.vrf>');
    process.exit(1);
  }
  const abs = path.resolve(file);
  if (!fs.existsSync(abs)) {
    console.error('文件不存在:', abs);
    process.exit(1);
  }
  const stat = fs.statSync(abs);
  console.log('文件:', abs);
  console.log('大小:', (stat.size / 1048576).toFixed(2), 'MB');

  const mod = await import('@windowsedd/valo-replay-parser');
  const bytes = new Uint8Array(fs.readFileSync(abs));

  let out;
  try {
    out = mod.parseReplayForApp(bytes, { mode: mod.ParseMode.Full });
  } catch (error) {
    console.error('解析失败:', String(error?.message || error));
    process.exit(1);
  }

  const { replay, exportRecords, channelOpens, movement } = out;
  const info = replay?.Info || {};
  const header = replay?.Header || {};

  console.log('\n=== 头部 ===');
  console.log('分支:', header.Branch || '(空)');
  console.log('友好名:', info.FriendlyName || '(空)');
  console.log('时长:', info.LengthInMs ? (info.LengthInMs / 60000).toFixed(1) + ' 分钟' : '(空)');
  console.log('网络版本:', info.NetworkVersion ?? '(空)', '| 引擎网络历史:', info.EngineNetworkVersion ?? '(空)');

  console.log('\n=== 数据量 ===');
  console.log('export 记录:', exportRecords.length);
  console.log('通道开启:', channelOpens.length);
  console.log('位置样本:', movement.length);
  const withView = movement.filter((m) => Number.isFinite(m.yaw) || Number.isFinite(m.yaw ?? NaN)).length;
  console.log('  含视角:', withView, '（若为 0，准星/头线/拉枪全部无法算）');
  if (movement.length) {
    const s = movement[0];
    console.log('  首条样例:', JSON.stringify({ t: s.t, x: s.x, y: s.y, z: s.z, yaw: s.yaw }));
  }

  console.log('\n=== export type 计数 ===');
  const byType = new Map();
  for (const rec of exportRecords) {
    const t = rec.type || '(unknown)';
    if (!byType.has(t)) byType.set(t, { count: 0, sample: rec });
    byType.get(t).count += 1;
  }
  const rows = [...byType.entries()].sort((a, b) => b[1].count - a[1].count);
  for (const [type, info2] of rows) {
    console.log(`${String(info2.count).padStart(6)}  ${type}`);
    const fields = (info2.sample?.fields || []).filter((f) => f.Value !== null && f.Value !== undefined);
    if (fields.length) {
      const preview = fields.slice(0, 8).map((f) => `${f.Name}=${fmtVal(f.Value)}`).join('  ');
      console.log(`         └ ${preview}${fields.length > 8 ? '  …' : ''}`);
    }
  }

  console.log('\n=== 关键词命中（判断能否做击杀/枪法分析） ===');
  const types = rows.map((r) => r[0]);
  const keys = ['Kill', 'Damage', 'Shot', 'Fire', 'Hit', 'Death', 'Input', 'RemoteCharacter', 'PlayerInfo', 'Bomb', 'Purchased', 'Ability'];
  for (const k of keys) {
    const hit = types.filter((t) => new RegExp(k, 'i').test(t));
    console.log(`${k.padEnd(16)} ${hit.length ? hit.join(' | ') : '—'}`);
  }

  console.log('\n完成。把以上输出整段发回即可判断可行性。');
}

main().catch((error) => {
  console.error('异常:', String(error?.stack || error).slice(0, 500));
  process.exit(1);
});
