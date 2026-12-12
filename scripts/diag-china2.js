/**
 * 国服 .vrf 第二层诊断：RPC 分发链路逐环节计数
 * 目的是找出「角色位置更新」在哪一步被静默丢弃。
 */
import fs from 'node:fs';
import * as mod from '@windowsedd/valo-replay-parser';

const { ValorantReplayReader, ParseMode } = mod;

const file = process.argv[2];
const reader = new ValorantReplayReader(null, ParseMode.Full);
const stat = {
  replBunch: 0,
  groupByGuidNull: 0,
  classNetCacheNull: 0,
  fieldHeaders: 0,
  fieldNameEmpty: 0,
  unknownFieldNames: new Map(),
  rpcByName: new Map(),
  rpcCalled: 0,
  exportRead: new Map(),
};

// 1) 包一层 receivedReplicatorBunch
const origRepl = reader.receivedReplicatorBunch.bind(reader);
reader.receivedReplicatorBunch = (bunch, archive, repObject, bHasRepLayout) => {
  stat.replBunch++;
  return origRepl(bunch, archive, repObject, bHasRepLayout);
};

// 2) 记录 guid → 组 解析失败
const cache = reader.netGuidCache;
const origByGuid = cache.getNetFieldExportGroupByGuid.bind(cache);
cache.getNetFieldExportGroupByGuid = (g) => {
  const r = origByGuid(g);
  if (r == null) stat.groupByGuidNull++;
  return r;
};
const origClassCache = cache.tryGetClassNetCache.bind(cache);
cache.tryGetClassNetCache = (group, full) => {
  const r = origClassCache(group, full);
  if (r == null) stat.classNetCacheNull++;
  return r;
};

// 3) 记录类缓存属性名命中情况
const nfp = reader.netFieldParser;
const origProp = nfp.tryGetClassNetCacheProperty.bind(nfp);
nfp.tryGetClassNetCacheProperty = (name, group) => {
  const r = origProp(name, group);
  const key = String(name || '(空)');
  if (!r) stat.unknownFieldNames.set(key, (stat.unknownFieldNames.get(key) || 0) + 1);
  else stat.rpcByName.set(key, (stat.rpcByName.get(key) || 0) + 1);
  return r;
};

// 4) 记录 RPC 实际调用
const origRpc = reader.receivedRPC.bind(reader);
reader.receivedRPC = (archive, functionGroup, chIndex) => {
  stat.rpcCalled++;
  const k = (functionGroup && functionGroup.PathName) || '(null group)';
  stat.rpcByName.set('RPC→' + k.split(':').pop(), (stat.rpcByName.get('RPC→' + k.split(':').pop()) || 0) + 1);
  return origRpc(archive, functionGroup, chIndex);
};

// 5) 记录 export 类型计数
const origExport = reader.onExportRead.bind(reader);
reader.onExportRead = (ch, g) => {
  if (g) {
    const t = g.constructor?.name || 'Object';
    stat.exportRead.set(t, (stat.exportRead.get(t) || 0) + 1);
  }
  return origExport(ch, g);
};

const bytes = new Uint8Array(fs.readFileSync(file));
const replay = reader.readReplay(bytes);

console.log('=== RPC 分发链路计数 ===');
console.log('replicatorBunch 进入:', stat.replBunch);
console.log('  guid 解析不到导出组:', stat.groupByGuidNull);
console.log('  类缓存取不到:', stat.classNetCacheNull);
console.log('  RPC 实际触发:', stat.rpcCalled);

const fmt = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]);
console.log('\n=== 字段名命中（类缓存属性表）===');
for (const [k, v] of fmt(stat.rpcByName)) console.log(String(v).padStart(6), k);
console.log('\n=== 属性表里查不到的名字（国服新增/改名）===');
for (const [k, v] of fmt(stat.unknownFieldNames).slice(0, 40)) console.log(String(v).padStart(6), k);

console.log('\n=== 解析出的导出对象类型 ===');
for (const [k, v] of fmt(stat.exportRead).slice(0, 30)) console.log(String(v).padStart(6), k);
