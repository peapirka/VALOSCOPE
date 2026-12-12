'use strict';
/** 把 InputEventData 原始字节按玩家 dump 出来，找结构 */
const fs = require('node:fs');
(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);
  const perPlayer = new Map();
  const bitHist = new Map();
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
        let raw = null;
        try { raw = Buffer.from(archive.readBits(numBits)).toString('hex'); } catch (_) { raw = 'ERR'; }
        if (name === 'PlayerID') pid = raw;
        if (name === 'InputEventData') {
          const k = String(pid);
          if (!perPlayer.has(k)) perPlayer.set(k, []);
          const list = perPlayer.get(k);
          if (list.length < 12) list.push({ bits: numBits, hex: raw });
          const hk = `${pid}:${numBits}`;
          bitHist.set(hk, (bitHist.get(hk) || 0) + 1);
        }
      }
      return { ok: true };
    }
  };
  new Probe(null, ParseMode.Full).readReplay(u8);
  console.log('=== 位数分布 ===');
  for (const [k, n] of [...bitHist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log('  ', k, '×', n);
  console.log('\n=== 每个玩家前几条字节 ===');
  for (const [pid, list] of [...perPlayer.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0])))) {
    console.log(`\nPlayerID ${pid}（${Buffer.from(list[0]?.hex || '00000000', 'hex').readInt32LE(0)}）`);
    for (const x of list.slice(0, 8)) console.log('   ', String(x.bits).padStart(3), x.hex);
  }
})();
