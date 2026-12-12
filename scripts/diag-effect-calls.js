'use strict';
// 实验：修正 MulticastPlayContinuousEffectFromClient 的字段注册（补 Rotation、ClientController），
// 然后看这 516 条 call 到底带不带「位置 + 朝向 + 效果 ID」。不猜，直接打出来。
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

(async () => {
  const file = process.argv[2];
  const mod = await import('@windowsedd/valo-replay-parser');
  const { ValorantReplayReader, ParseMode } = mod;
  // exports 只放 "."，深路径只能按实体目录拼
  const base = path.join(__dirname, '..', 'node_modules', '@windowsedd', 'valo-replay-parser', 'dist');
  const { registry } = await import(pathToFileURL(path.join(base, 'unreal/registry.js')).href);
  const { RepLayoutCmdType } = await import(pathToFileURL(path.join(base, 'unreal/enums.js')).href);
  console.log('RepLayoutCmdType 键:', Object.keys(RepLayoutCmdType).join(','));

  class EffectCall {
    constructor() {
      this.EffectManagerComponent = null; this.EffectContainer = null; this.WaitOnReplicationActor = null;
      this.ObjectValues = null; this.Name = null; this.Object = null;
      this.Rotation = null; this.Translation = null; this.Scale3D = null;
      this.EffectID = null; this.SourceID = null; this.bLocalEffect = null; this.bTransient = null;
      this.ClientControllerThatTriggered = null; this.StartMovementTime = null; this.AllianceFilter = null;
    }
  }

  const RPC = '/Script/ShooterGame.AresEquippable:MulticastPlayContinuousEffectFromClient';
  registry.registerGroup({
    path: RPC,
    minimalParseMode: ParseMode.Full,
    factory: () => new EffectCall(),
    usesHandles: false,
    properties: [
      { name: 'EffectManagerComponent', key: 'EffectManagerComponent', type: RepLayoutCmdType.Ignore },
      { name: 'EffectContainer', key: 'EffectContainer', type: RepLayoutCmdType.Ignore },
      { name: 'WaitOnReplicationActor', key: 'WaitOnReplicationActor', type: RepLayoutCmdType.Ignore },
      { name: 'ObjectValues', key: 'ObjectValues', type: RepLayoutCmdType.Ignore },
      { name: 'Name', key: 'Name', type: RepLayoutCmdType.Ignore },
      { name: 'Object', key: 'Object', type: RepLayoutCmdType.Ignore },
      // 库原来这里把 name 写成了 "Translation"，导致 handle 23 的 Rotation 永远匹配不到而整段作废
      { name: 'Rotation', key: 'Rotation', type: RepLayoutCmdType.PropertyRotator },
      { name: 'Translation', key: 'Translation', type: RepLayoutCmdType.PropertyVector },
      { name: 'Scale3D', key: 'Scale3D', type: RepLayoutCmdType.PropertyVector },
      { name: 'EffectID', key: 'EffectID', type: RepLayoutCmdType.PropertyUInt64 },
      { name: 'SourceID', key: 'SourceID', type: RepLayoutCmdType.PropertyString },
      { name: 'bLocalEffect', key: 'bLocalEffect', type: RepLayoutCmdType.PropertyBool },
      { name: 'bTransient', key: 'bTransient', type: RepLayoutCmdType.PropertyBool },
      { name: 'ClientControllerThatTriggered', key: 'ClientControllerThatTriggered', type: RepLayoutCmdType.PropertyObject },
      { name: 'StartMovementTime', key: 'StartMovementTime', type: RepLayoutCmdType.PropertyFloat },
      { name: 'AllianceFilter', key: 'AllianceFilter', type: RepLayoutCmdType.Enum },
    ],
  });

  const rows = [];
  const Probe = class extends ValorantReplayReader {
    onExportRead(channelIndex, obj) {
      if (obj && obj instanceof EffectCall) {
        rows.push({
          ch: channelIndex,
          t: Number(this.currentFrameTimeSeconds || 0),
          effectId: obj.EffectID == null ? null : String(obj.EffectID),
          src: obj.SourceID == null ? null : String(obj.SourceID).slice(0, 28),
          rot: obj.Rotation && typeof obj.Rotation === 'object'
            ? [obj.Rotation.Pitch, obj.Rotation.Yaw, obj.Rotation.Roll].map((v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v))
            : obj.Rotation,
          pos: obj.Translation && typeof obj.Translation === 'object'
            ? [obj.Translation.X, obj.Translation.Y, obj.Translation.Z].map((v) => (typeof v === 'number' ? Math.round(v) : v))
            : obj.Translation,
          local: obj.bLocalEffect, trans: obj.bTransient,
          start: obj.StartMovementTime,
          ctrl: obj.ClientControllerThatTriggered && typeof obj.ClientControllerThatTriggered === 'object'
            ? JSON.stringify(obj.ClientControllerThatTriggered).slice(0, 60) : obj.ClientControllerThatTriggered,
        });
      }
      return super.onExportRead(channelIndex, obj);
    }
  };

  new Probe(null, ParseMode.Full).readReplay(new Uint8Array(fs.readFileSync(file)));

  console.log('\n解出 call 数:', rows.length);
  const byId = new Map();
  for (const r of rows) byId.set(r.effectId, (byId.get(r.effectId) || 0) + 1);
  console.log('EffectID 分布:', [...byId.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, n]) => k + '×' + n).join(' '));
  const rotOk = rows.filter((r) => Array.isArray(r.rot) && r.rot.every((v) => typeof v === 'number'));
  const posOk = rows.filter((r) => Array.isArray(r.pos) && r.pos.every((v) => typeof v === 'number' && Number.isFinite(v)));
  console.log('带合法 Rotation:', rotOk.length, '| 带合法 Translation:', posOk.length);
  const srcOk = rows.filter((r) => r.src);
  console.log('带 SourceID:', srcOk.length, '样例:', [...new Set(srcOk.map((r) => r.src))].slice(0, 6).join(' | '));
  console.log('\n前 18 条:');
  for (const r of rows.slice(0, 18)) console.log(JSON.stringify(r));
})();
