'use strict';
const fs = require('node:fs');
(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);
  const rows = [];
  const inputIds = new Map();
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
      if (type === 'ClientReplayReceiveInputEventProcessingCapture') {
        const k = String(group.PlayerID);
        inputIds.set(k, (inputIds.get(k) || 0) + 1);
      }
      if (/PlayerState/i.test(type)) {
        const o = { type, ch: channelIndex };
        for (const k of Object.keys(group)) {
          if (k.startsWith('_')) continue;
          const v = group[k];
          if (v === undefined || v === null) continue;
          o[k] = (v && typeof v === 'object' && !Array.isArray(v)) ? ('{' + Object.keys(v).slice(0, 6).join(',') + '}') : v;
        }
        rows.push(o);
      }
    }
  };
  new Probe(null, ParseMode.Full).readReplay(u8);
  console.log('输入事件 PlayerID 分布:', [...inputIds.entries()].map(([k, n]) => `${k}×${n}`).join(', '));
  console.log(`PlayerState 实例 ${rows.length} 条，按类型分组：`);
  const byType = new Map();
  for (const r of rows) { if (!byType.has(r.type)) byType.set(r.type, []); byType.get(r.type).push(r); }
  for (const [t, list] of byType) {
    console.log(`\n--- ${t} ×${list.length} ---`);
    const withData = list.filter((x) => Object.keys(x).length > 2);
    for (const r of withData.slice(0, 4)) console.log(JSON.stringify(r).slice(0, 400));
    if (!withData.length) console.log('(全部只有空字段)', JSON.stringify(list[0]));
  }
})();
