'use strict';
const fs = require('node:fs');
(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);
  const byCh = new Map();
  const chList = new Set();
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
      chList.add(channelIndex);
      if (!byCh.has(channelIndex)) byCh.set(channelIndex, new Map());
      const m = byCh.get(channelIndex);
      m.set(t, (m.get(t) || 0) + 1);
    }
  };
  new Probe(null, ParseMode.Full).readReplay(u8);
  const chs = [...byCh.keys()].sort((a, b) => a - b);
  console.log('通道总数:', chs.length, '→', chs.join(','));
  for (const ch of chs) {
    const m = byCh.get(ch);
    const rows = [...m.entries()].sort((a, b) => b[1] - a[1]);
    const total = rows.reduce((a, b) => a + b[1], 0);
    if (total < 5 && ch > 12) continue;
    console.log(`\n--- ch${ch}（${total} 条） ---`);
    for (const [t, n] of rows.slice(0, 6)) console.log('   ', String(n).padStart(6), t);
  }
})();
