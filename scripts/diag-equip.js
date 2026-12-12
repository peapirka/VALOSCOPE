'use strict';
const fs = require('node:fs');
(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);
  const eq = [];
  const attr = [];
  const inputTypes = new Map();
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
      if (t === 'EquippableStateMachineComponent' && eq.length < 25) {
        eq.push({ ch: channelIndex, time: group.AuthStartWorldTime, frame: this.currentFrameTimeSeconds });
      }
      if (t === 'AresAttributeSet') {
        const o = { ch: channelIndex, frame: this.currentFrameTimeSeconds };
        for (const k of Object.keys(group)) {
          if (k.startsWith('_')) continue;
          const v = group[k];
          if (v === undefined || v === null) continue;
          if (Array.isArray(v)) o[k] = `arr×${v.length}`;
          else if (typeof v === 'object') o[k] = JSON.stringify(v).slice(0, 60);
          else o[k] = v;
        }
        if (attr.length < 12) attr.push(o);
      }
    }
    receiveProperties(archive, group, channelIndex, enablePropertyChecksum = true, netDeltaUpdate = false) {
      const path = String(group?.PathName || '');
      if (!/ClientReplayReceiveInputEventProcessingCapture$/.test(path)) {
        return super.receiveProperties(archive, group, channelIndex, enablePropertyChecksum, netDeltaUpdate);
      }
      if (enablePropertyChecksum) archive.readBit();
      for (;;) {
        let handle = archive.readIntPacked();
        if (handle === 0) break;
        handle -= 1;
        const numBits = archive.readIntPacked();
        if (numBits === 0) continue;
        const f = group.NetFieldExports?.[handle];
        if (f?.Name !== 'InputEventData') continue;
        let bytes = null;
        try { bytes = Buffer.from(archive.readBits(numBits)); } catch (_) {}
        if (bytes) {
          const k = bytes.toString('hex');
          inputTypes.set(k, (inputTypes.get(k) || 0) + 1);
        }
      }
      return { ok: true };
    }
  };
  new Probe(null, ParseMode.Full).readReplay(u8);
  console.log('=== EquippableStateMachineComponent 样例（AuthStartWorldTime / 帧时间） ===');
  for (const x of eq.slice(0, 12)) console.log('  ', JSON.stringify(x));
  console.log('\n=== AresAttributeSet 样例 ===');
  for (const x of attr.slice(0, 6)) console.log('  ', JSON.stringify(x));
  const top = [...inputTypes.entries()].sort((a, b) => b[1] - a[1]);
  console.log(`\n=== 输入事件去重后 ${top.length} 种（前 15） ===`);
  for (const [hex, n] of top.slice(0, 15)) console.log(`   ${String(n).padStart(5)} × ${hex}`);
})();
