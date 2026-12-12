'use strict';
// 实验五：把 ObjectValues 这个动态数组真解开（元素＝{Name(标签), Object(对象引用)}）。
// 这是这条 RPC 里唯一可能承载「开火参数」的地方。
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

(async () => {
  const file = process.argv[2];
  const mod = await import('@windowsedd/valo-replay-parser');
  const { ValorantReplayReader, ParseMode } = mod;
  const base = path.join(__dirname, '..', 'node_modules', '@windowsedd', 'valo-replay-parser', 'dist');
  const { registry } = await import(pathToFileURL(path.join(base, 'unreal/registry.js')).href);
  const { RepLayoutCmdType } = await import(pathToFileURL(path.join(base, 'unreal/enums.js')).href);

  const RPC = '/Script/ShooterGame.AresEquippable:MulticastPlayContinuousEffectFromClient';
  class EffCall { constructor() { this.ObjectValues = null; this.Rotation = null; this.Translation = null; this.EffectID = null; } }
  class EffObj { constructor() { this.tag = null; this.obj = null; } }

  registry.registerGroup({
    path: RPC, minimalParseMode: ParseMode.Full, factory: () => new EffCall(), usesHandles: false,
    properties: [
      { name: 'EffectManagerComponent', key: 'emc', type: RepLayoutCmdType.Ignore },
      { name: 'EffectContainer', key: 'ec', type: RepLayoutCmdType.Ignore },
      { name: 'WaitOnReplicationActor', key: 'wa', type: RepLayoutCmdType.Ignore },
      { name: 'ObjectValues', key: 'ObjectValues', type: RepLayoutCmdType.DynamicArray, elementFactory: () => new EffObj(), elementType: RepLayoutCmdType.Ignore },
      { name: 'Name', key: 'tag', type: RepLayoutCmdType.PropertyName },
      { name: 'Object', key: 'obj', type: RepLayoutCmdType.PropertyObject },
      { name: 'Rotation', key: 'Rotation', type: RepLayoutCmdType.PropertyRotator },
      { name: 'Translation', key: 'Translation', type: RepLayoutCmdType.PropertyVector },
      { name: 'Scale3D', key: 'Scale3D', type: RepLayoutCmdType.PropertyVector },
      { name: 'EffectID', key: 'EffectID', type: RepLayoutCmdType.PropertyUInt64 },
      { name: 'SourceID', key: 'SourceID', type: RepLayoutCmdType.PropertyString },
      { name: 'bLocalEffect', key: 'bLocalEffect', type: RepLayoutCmdType.PropertyBool },
      { name: 'bTransient', key: 'bTransient', type: RepLayoutCmdType.PropertyBool },
      { name: 'ClientControllerThatTriggered', key: 'ctrl', type: RepLayoutCmdType.PropertyObject },
      { name: 'StartMovementTime', key: 'StartMovementTime', type: RepLayoutCmdType.PropertyFloat },
      { name: 'AllianceFilter', key: 'AllianceFilter', type: RepLayoutCmdType.Enum },
    ],
  });

  const rows = [];
  const Probe = class extends ValorantReplayReader {
    onExportRead(channelIndex, obj) {
      if (obj instanceof EffCall && rows.length < 4000) {
        const ov = Array.isArray(obj.ObjectValues)
          ? obj.ObjectValues.filter(Boolean).map((e) => ({ tag: e.tag == null ? null : (e.tag.Index ?? e.tag), obj: e.obj && typeof e.obj === 'object' ? (e.obj.constructor ? e.obj.constructor.name : 'o') : e.obj }))
          : null;
        rows.push({
          ch: channelIndex, t: Number(this.currentFrameTimeSeconds || 0),
          nObj: Array.isArray(obj.ObjectValues) ? obj.ObjectValues.length : -1,
          ov, rot: obj.Rotation, pos: obj.Translation, id: obj.EffectID == null ? null : String(obj.EffectID),
        });
      }
      return super.onExportRead(channelIndex, obj);
    }
  };

  new Probe(null, ParseMode.Full).readReplay(new Uint8Array(fs.readFileSync(file)));

  console.log('call 数:', rows.length);
  console.log('带 ObjectValues 数组的:', rows.filter((r) => r.nObj > 0).length, '| 数组元素总数:', rows.reduce((a, r) => a + Math.max(0, r.nObj), 0));
  const withOv = rows.filter((r) => r.ov && r.ov.length);
  console.log('\n前 8 条带内容的:');
  for (const r of withOv.slice(0, 8)) console.log(JSON.stringify(r).slice(0, 400));
  if (!withOv.length) {
    console.log('\n所有 call 的字段情况（前 10）:');
    for (const r of rows.slice(0, 10)) console.log(JSON.stringify({ ch: r.ch, t: +r.t.toFixed(2), nObj: r.nObj, rot: r.rot, pos: r.pos, id: r.id }));
  }
})();
