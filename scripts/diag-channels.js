'use strict';
const fs = require('node:fs');
(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);
  const actorGuid = new Map();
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
      if (actorGuid.has(channelIndex)) return;
      const c = this.channels?.[channelIndex];
      if (!c) return;
      const a = c.Actor;
      actorGuid.set(channelIndex, {
        actorKeys: a ? Object.keys(a).slice(0, 10) : null,
        guid: a?.ActorNetGUID?.Value ?? null,
        archetype: a?.Archetype?.Value ?? null,
        path: a?.ActorNetGUID?.Value != null ? (this.netGuidCache?.NetGuidToPathName?.get(a.ActorNetGUID.Value) ?? null) : null,
      });
    }
  };
  const r = new Probe(null, ParseMode.Full);
  r.readReplay(u8);
  console.log('=== 前 30 个通道的 Actor 信息 ===');
  for (const [ch, v] of [...actorGuid.entries()].sort((a, b) => a[0] - b[0]).slice(0, 30)) {
    console.log(`ch${ch}`, JSON.stringify(v));
  }
  const paths = [...(r.netGuidCache?.NetGuidToPathName?.entries() || [])];
  console.log('\n=== NetGuidToPathName 里含 PlayerState/Controller 的（前 20） ===');
  let n = 0;
  for (const [g, p] of paths) {
    if (/PlayerState|PlayerController|ReplayController/i.test(String(p))) {
      console.log('  ', g, '→', p);
      if (++n >= 20) break;
    }
  }
})();
