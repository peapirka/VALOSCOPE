'use strict';
const fs = require('node:fs');
(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);
  const m = new Map();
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
      const t = group.constructor?.name || '';
      if (!t) return;
      const k = 'ch' + channelIndex;
      if (!m.has(k)) m.set(k, new Map());
      const mm = m.get(k);
      mm.set(t, (mm.get(t) || 0) + 1);
      if ((channelIndex === 49 || channelIndex === 2) && samples.length < 4) {
        const o = {};
        for (const key of Object.keys(group)) {
          if (key.startsWith('_')) continue;
          const v = group[key];
          if (v === undefined || v === null) continue;
          o[key] = (v && typeof v === 'object' && !Array.isArray(v)) ? JSON.stringify(v).slice(0, 80) : v;
        }
        samples.push({ ch: channelIndex, type: t, fields: o });
      }
    }
  };
  new Probe(null, ParseMode.Full).readReplay(u8);
  for (const ch of ['ch49', 'ch2', 'ch3']) {
    const mm = m.get(ch);
    console.log(`\n=== ${ch} ===`, mm ? [...mm.entries()].map(([t, n]) => `${t}×${n}`).join(', ') : '(空)');
  }
  console.log('\n=== 样例 ===');
  console.log(JSON.stringify(samples, null, 1).slice(0, 1800));
})();
