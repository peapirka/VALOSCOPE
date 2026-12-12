'use strict';
// 实验二：不改注册表，直接替换 NetFieldParser.readField，对开火类 RPC 按字段名手工解码。
// 这样不会因为某个字段读错而让整条 bunch 作废。
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

(async () => {
  const file = process.argv[2];
  const mod = await import('@windowsedd/valo-replay-parser');
  const { ValorantReplayReader, ParseMode } = mod;
  const base = path.join(__dirname, '..', 'node_modules', '@windowsedd', 'valo-replay-parser', 'dist');
  const { NetFieldParser } = await import(pathToFileURL(path.join(base, 'unreal/net-field-parser.js')).href);
  const { registry } = await import(pathToFileURL(path.join(base, 'unreal/registry.js')).href);
  const { RepLayoutCmdType } = await import(pathToFileURL(path.join(base, 'unreal/enums.js')).href);

  // 先把 factory 换成自己的类，字段全部登记成 Ignore（真正的解码在 readField 里手工做）
  const RPC = '/Script/ShooterGame.AresEquippable:MulticastPlayContinuousEffectFromClient';
  const ignoreNames = ['EffectManagerComponent','EffectContainer','WaitOnReplicationActor','ObjectValues','Name','Object','Rotation','Translation','Scale3D','EffectID','SourceID','bLocalEffect','bTransient','ClientControllerThatTriggered','StartMovementTime','AllianceFilter'];
  class EffectCall { constructor() { this.EffectID = null; this.Rotation = null; this.Translation = null; } }
  registry.registerGroup({
    path: RPC, minimalParseMode: ParseMode.Full, factory: () => new EffectCall(), usesHandles: false,
    properties: ignoreNames.map((n) => ({ name: n, key: n, type: RepLayoutCmdType.Ignore })),
  });

  const rows = [];
  const orig = NetFieldParser.prototype.readField;

  NetFieldParser.prototype.readField = function (obj, exportField, handle, exportGroup, reader) {
    if (exportGroup.PathName !== RPC) return orig.call(this, obj, exportField, handle, exportGroup, reader);
    const name = exportField && exportField.Name;
    const drain = () => { const n = reader.getBitsLeft(); if (n > 0) reader.readBits(n); return true; };
    try {
      switch (name) {
        case 'Rotation': {
          const r = reader.readRotationShort();
          obj.Rotation = r;
          this._last = obj;
          return reader.IsError ? drain() : true;
        }
        case 'Translation': obj.Translation = reader.serializePropertyVector(); return true;
        case 'Scale3D': obj.Scale3D = reader.serializePropertyVector(); return true;
        case 'EffectID': obj.EffectID = reader.readUInt64(); return true;
        case 'SourceID': obj.SourceID = reader.serializePropertyString(); return true;
        case 'bLocalEffect': obj.bLocalEffect = reader.serializePropertyBool(); return true;
        case 'bTransient': obj.bTransient = reader.serializePropertyBool(); return true;
        case 'ClientControllerThatTriggered': obj.ClientControllerThatTriggered = reader.serializePropertyObject(); return true;
        case 'StartMovementTime': obj.StartMovementTime = reader.serializePropertyFloat(); return true;
        case 'AllianceFilter': obj.AllianceFilter = reader.serializePropertyEnum(); return true;
        case 'EffectManagerComponent':
        case 'EffectContainer':
        case 'WaitOnReplicationActor': obj[name] = reader.serializePropertyObject(); return true;
        default: return drain();
      }
    } catch (_) {
      return drain();
    }
  };

  const Probe = class extends ValorantReplayReader {
    onExportRead(channelIndex, obj) {
      if (obj && obj instanceof EffectCall) {
        rows.push({
          ch: channelIndex,
          t: Number(this.currentFrameTimeSeconds || 0),
          effectId: obj.EffectID == null ? null : String(obj.EffectID),
          rot: obj.Rotation, pos: obj.Translation,
          local: obj.bLocalEffect, trans: obj.bTransient, start: obj.StartMovementTime,
        });
      }
      return super.onExportRead(channelIndex, obj);
    }
  };

  new Probe(null, ParseMode.Full).readReplay(new Uint8Array(fs.readFileSync(file)));

  console.log('解出 call 数:', rows.length);
  const byId = new Map();
  for (const r of rows) byId.set(r.effectId, (byId.get(r.effectId) || 0) + 1);
  console.log('EffectID 分布:', [...byId.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, n]) => k + '×' + n).join(' '));
  const okRot = rows.filter((r) => r.rot && Number.isFinite(r.rot.Pitch));
  const okPos = rows.filter((r) => r.pos && Number.isFinite(r.pos.X));
  console.log('Rotation 合法:', okRot.length, '| Translation 合法:', okPos.length);
  console.log('前 12 条:');
  for (const r of rows.slice(0, 12)) console.log(JSON.stringify(r));
})();
