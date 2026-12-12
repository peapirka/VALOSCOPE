'use strict';
const fs = require('node:fs');
(async () => {
  const file = process.argv[2];
  const mod = await import('@windowsedd/valo-replay-parser');
  const { ValorantReplayReader, ParseMode } = mod;
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);
  const logs = [];
  const Probe = class extends ValorantReplayReader {
    constructor(...a) {
      super(...a);
      const parser = this.netFieldParser;
      const orig = parser.readArrayField.bind(parser);
      parser.readArrayField = (exportGroup, fieldInfo, groupDesc, reader) => {
        if (logs.length < 8 && /InputEvent/.test(String(fieldInfo.key || '') + String(fieldInfo.name || ''))) {
          const before = reader.getBitsLeft();
          const bits = reader.readBits(64).toString('hex');
          reader.seek(-64, 1);
          logs.push({ group: exportGroup.PathName, key: fieldInfo.key, name: fieldInfo.name, elementType: fieldInfo.elementType, bitsLeft: before, head: bits });
        }
        return orig(exportGroup, fieldInfo, groupDesc, reader);
      };
    }
    receivedReplicatorBunch(bunch, archive, repObject, bHasRepLayout) {
      const branch = String(this.replay?.Header?.Branch || '');
      const ver = CN && CN.chinaVersionOf(branch);
      const supported = ver && CN.supportedChinaVersions.indexOf(ver) >= 0;
      if (!supported) return super.receivedReplicatorBunch(bunch, archive, repObject, bHasRepLayout);
      const payloadBits = archive.getBitsLeft();
      if (payloadBits <= 0) return super.receivedReplicatorBunch(bunch, archive, repObject, bHasRepLayout);
      try {
        const raw = this.copyPayload(archive, payloadBits);
        let seed = payloadBits >>> 0;
        const channel = this.channels[bunch.ChIndex];
        if (channel && channel.ActorId !== undefined && channel.ActorId !== null) seed = (seed ^ Number(channel.ActorId)) >>> 0;
        const t = CN.applyChinaTransform(raw, payloadBits, seed, branch);
        if (!t) return super.receivedReplicatorBunch(bunch, archive, repObject, bHasRepLayout);
        const r2 = this.createReader(t, payloadBits, archive);
        const b2 = Object.create(Object.getPrototypeOf(bunch));
        Object.assign(b2, bunch);
        b2.Archive = r2;
        return ValoBase.receivedReplicatorBunch.call(this, b2, r2, repObject, bHasRepLayout);
      } catch (_) {
        return super.receivedReplicatorBunch(bunch, archive, repObject, bHasRepLayout);
      }
    }
  };
  const r = new Probe(null, ParseMode.Full);
  r.readReplay(u8);
  console.log('InputEventData 数组解析现场:', JSON.stringify(logs, null, 1));
})();
