'use strict';
// 扫描所有 OwnerExclusivePlayerInfo / 输入事件，找出「有值的字段」到底有哪些。
const fs = require('node:fs');
const { parseVrf } = require('../core/vrf');

function shape(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') return String(v);
  if (typeof v === 'string') return JSON.stringify(v.length > 40 ? v.slice(0, 40) + '…' : v);
  if (Array.isArray(v)) return `Array(${v.length})`;
  if (v instanceof Uint8Array) return `Bytes(${v.length})`;
  return 'Object{' + Object.keys(v).slice(0, 8).join(',') + '}';
}

(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);

  const fieldStats = new Map(); // groupType -> Map(field -> {n, samples[]})
  const inputSamples = [];
  let inputCount = 0;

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
        if (channel && channel.ActorId !== undefined && channel.ActorId !== null) {
          seed = (seed ^ Number(channel.ActorId)) >>> 0;
        }
        const transformed = CN.applyChinaTransform(raw, payloadBits, seed, branch);
        if (!transformed) return super.receivedReplicatorBunch(bunch, archive, repObject, bHasRepLayout);
        const r2 = this.createReader(transformed, payloadBits, archive);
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
      if (type !== 'OwnerExclusivePlayerInfo' && type !== 'ClientReplayReceiveInputEventProcessingCapture') return;

      if (type === 'ClientReplayReceiveInputEventProcessingCapture') {
        inputCount += 1;
        if (inputSamples.length < 4) {
          inputSamples.push({ ch: channelIndex, pid: group.PlayerID, data: shape(group.InputEventData) });
        }
      }

      if (!fieldStats.has(type)) fieldStats.set(type, new Map());
      const m = fieldStats.get(type);
      for (const k of Object.keys(group)) {
        if (k.startsWith('_')) continue;
        const v = group[k];
        if (v === undefined || v === null) continue;
        if (!m.has(k)) m.set(k, { n: 0, samples: [] });
        const e = m.get(k);
        e.n += 1;
        if (e.samples.length < 3) e.samples.push(shape(v));
      }
    }
  };
  new Probe(null, ParseMode.Full).readReplay(u8);

  console.log(`输入事件总数 ${inputCount}`);
  console.log('输入事件样例:', JSON.stringify(inputSamples, null, 1));

  for (const [type, m] of fieldStats) {
    if (type === 'ClientReplayReceiveInputEventProcessingCapture') continue;
    console.log(`\n=== ${type} 有值字段 ===`);
    for (const [k, e] of [...m.entries()].sort((a, b) => b[1].n - a[1].n)) {
      console.log(`  ${k}: ${e.n} 次  ${e.samples.join(' | ')}`);
    }
  }
})();
