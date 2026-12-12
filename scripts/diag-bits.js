'use strict';
/** 0x52 事件的位级分析：哪些位在变、哪些是常量 */
const fs = require('node:fs');
(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);
  const seq = new Map(); // pid -> [hex...]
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
        const name = f?.Name || '';
        let bytes = null;
        try { bytes = Buffer.from(archive.readBits(numBits)); } catch (_) {}
        if (name === 'PlayerID' && bytes) pid = bytes[0];
        if (name === 'InputEventData' && bytes && bytes[0] === 0x52 && pid !== null) {
          if (!seq.has(pid)) seq.set(pid, []);
          const arr = seq.get(pid);
          if (arr.length < 3000) arr.push(bytes);
        }
      }
      return { ok: true };
    }
  };
  new Probe(null, ParseMode.Full).readReplay(u8);
  for (const pid of seq.keys()) {
    const arr = seq.get(pid);
    if (arr.length < 50) continue;
    const bits = arr[0].length * 8;
    const flip = new Array(bits).fill(0);
    for (let i = 1; i < arr.length; i += 1) {
      for (let b = 0; b < bits; b += 1) {
        const byte = b >> 3, off = 7 - (b & 7); // 按 msb-first 编号（与 readBits 一致）
        const a = (arr[i - 1][byte] >> off) & 1;
        const c = (arr[i][byte] >> off) & 1;
        if (a !== c) flip[b] += 1;
      }
    }
    const rate = flip.map((n) => (n / (arr.length - 1)));
    const bar = rate.map((r) => (r > 0.5 ? '#' : r > 0.25 ? '+' : r > 0.1 ? ':' : r > 0.02 ? '.' : '_')).join('');
    console.log(`\n=== pid ${pid}（${arr.length} 条，${bits} 位） ===`);
    console.log('位翻转率（#高 → _几乎不变）：');
    console.log('  ' + bar);
    // 头部（type 之后）找连续低翻转段
    const seg = [];
    let start = -1;
    for (let b = 8; b < bits; b += 1) {
      if (rate[b] < 0.25) { if (start < 0) start = b; }
      else if (start >= 0) { seg.push([start, b - 1]); start = -1; }
    }
    if (start >= 0) seg.push([start, bits - 1]);
    console.log('  稳定段（翻转<25%）:', seg.map(([a, b]) => `${a}-${b}(${b - a + 1}位)`).join(' '));
    console.log('  样例:', arr.slice(0, 6).map((x) => x.toString('hex')).join(' '));
  }
})();
