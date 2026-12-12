'use strict';
const fs = require('node:fs');
(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);
  const samples = [];
  const Probe = class extends ValorantReplayReader {
    receivedReplicatorBunch(bunch, archive, repObject, bHasRepLayout) {
      const branch = String(this.replay?.Header?.Branch || '');
      const ver = CN && CN.chinaVersionOf(branch);
      const ok = ver && CN.supportedChinaVersions.indexOf(ver) >= 0;
      if (!ok) return super.receivedReplicatorBunch(bunch, archive, repObject, bHasRepLayout);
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
    onExportRead(channelIndex, group) {
      try { super.onExportRead(channelIndex, group); } catch (_) {}
      if (!group) return;
      const type = group.constructor?.name || '';
      if (type !== 'OwnerExclusivePlayerInfo') return;
      if (samples.length >= 6) return;
      const o = { ch: channelIndex };
      for (const k of Object.keys(group)) {
        if (k.startsWith('_')) continue;
        const v = group[k];
        if (v === undefined || v === null) continue;
        if (Array.isArray(v)) { o[k] = `[数组 ×${v.length}]`; continue; }
        if (typeof v === 'object') {
          if (v instanceof Uint8Array) { o[k] = `<bytes ${v.length}>`; continue; }
          o[k] = JSON.parse(JSON.stringify(v, (key, val) => (val instanceof Uint8Array ? `<bytes ${val.length}>` : val)));
        } else o[k] = v;
      }
      samples.push(o);
    }
  };
  new Probe(null, ParseMode.Full).readReplay(u8);
  console.log(JSON.stringify(samples, null, 1).slice(0, 4000));
})();
