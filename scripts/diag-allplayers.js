'use strict';
const fs = require('node:fs');
(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);
  const seen = new Map();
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
      if (t !== 'OwnerExclusivePlayerInfo') return;
      const arr = group.AllPlayersObfuscatedPlayerInformation;
      if (!Array.isArray(arr) || !arr.length) return;
      const key = arr.map((x) => String(x.SubjectUniqueId)).sort().join('|');
      if (seen.has(key)) return;
      seen.set(key, {
        ch: channelIndex,
        rows: arr.map((x) => ({ SubjectUniqueId: x.SubjectUniqueId, bIsAfk: x.bIsAfk, ConnectionStatus: x.ConnectionStatus })),
      });
    }
  };
  new Probe(null, ParseMode.Full).readReplay(u8);
  let i = 0;
  for (const [k, v] of seen) {
    console.log(`\n=== 分组 #${++i}（channel ${v.ch}） ===`);
    for (const r of v.rows) console.log('  ', JSON.stringify(r));
    if (i >= 3) break;
  }
  console.log(`\n共 ${seen.size} 组不同名单`);
})();
