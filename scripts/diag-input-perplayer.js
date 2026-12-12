'use strict';
/** 每个 PlayerID 的输入事件条数 + 通道分布 */
const fs = require('node:fs');
(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);
  const perPlayer = new Map();
  const perChannel = new Map();
  const Probe = class extends ValorantReplayReader {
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
    onExportRead(channelIndex, group) {
      try { super.onExportRead(channelIndex, group); } catch (_) {}
      if (!group) return;
      const type = group.constructor?.name || '';
      if (type !== 'ClientReplayReceiveInputEventProcessingCapture') return;
      const pid = String(group.PlayerID);
      perPlayer.set(pid, (perPlayer.get(pid) || 0) + 1);
      const k = `${pid}@ch${channelIndex}`;
      perChannel.set(k, (perChannel.get(k) || 0) + 1);
    }
  };
  new Probe(null, ParseMode.Full).readReplay(u8);
  console.log('PlayerID 条数：');
  for (const [pid, n] of [...perPlayer.entries()].sort((a, b) => b[1] - a[1])) {
    console.log('  ', pid, '×', n);
  }
  console.log('\nPlayerID@通道：');
  for (const [k, n] of [...perChannel.entries()].sort((a, b) => b[1] - a[1])) console.log('  ', k, '×', n);
})();
