'use strict';
/** 按「事件类型首字节」统计，看每个玩家的事件构成 */
const fs = require('node:fs');
(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);
  const perPlayer = new Map(); // pid -> Map(type -> {n, bits:[], samples})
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
    receiveProperties(archive, group, channelIndex, enablePropertyChecksum = true, netDeltaUpdate = false) {
      const path = String(group?.PathName || '');
      if (!/ClientReplayReceiveInputEventProcessingCapture$/.test(path)) {
        return super.receiveProperties(archive, group, channelIndex, enablePropertyChecksum, netDeltaUpdate);
      }
      if (enablePropertyChecksum) archive.readBit();
      let pid = null;
      for (;;) {
        let handle = archive.readIntPacked();
        if (handle === 0) break;
        handle -= 1;
        const f = group.NetFieldExports?.[handle];
        const numBits = archive.readIntPacked();
        if (numBits === 0) continue;
        const name = f?.Name || `#${handle}`;
        let bytes = null;
        try { bytes = Buffer.from(archive.readBits(numBits)); } catch (_) {}
        if (name === 'PlayerID' && bytes) pid = bytes.length >= 2 ? bytes[0] : null;
        if (name === 'InputEventData' && bytes && pid !== null) {
          const type = bytes[0];
          if (!perPlayer.has(pid)) perPlayer.set(pid, new Map());
          const m = perPlayer.get(pid);
          if (!m.has(type)) m.set(type, { n: 0, bits: new Set(), samples: [] });
          const e = m.get(type);
          e.n += 1;
          e.bits.add(numBits);
          if (e.samples.length < 2) e.samples.push(bytes.toString('hex'));
        }
      }
      return { ok: true };
    }
  };
  new Probe(null, ParseMode.Full).readReplay(u8);
  for (const [pid, types] of [...perPlayer.entries()]) {
    const total = [...types.values()].reduce((a, b) => a + b.n, 0);
    console.log(`\n=== 玩家码 ${pid}（共 ${total} 条，${types.size} 种类型） ===`);
    for (const [type, e] of [...types.entries()].sort((a, b) => b[1].n - a[1].n)) {
      console.log(`   0x${type.toString(16).padStart(2, '0')} ×${String(e.n).padStart(4)}  位[${[...e.bits].join(',')}]  ${e.samples[0]}`);
    }
  }
})();
