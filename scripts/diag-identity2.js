'use strict';
// 深挖两个关键 group 的真实字段值：输入事件（射击）与 OwnerExclusivePlayerInfo（subject 绑定）。
// 用法：node scripts/diag-identity2.js <file.vrf>
const fs = require('node:fs');
const path = require('node:path');
const { parseVrf } = require('../core/vrf');

// 安全 dump：深度/数组长度限制，跳过以 _ 开头的内部字段，防循环引用
function dump(v, depth = 0, seen = new Set()) {
  if (v === null || v === undefined) return v;
  const t = typeof v;
  if (t === 'number' || t === 'string' || t === 'boolean') return v;
  if (t === 'bigint') return String(v);
  if (v instanceof Uint8Array || v instanceof ArrayBuffer) return `<bytes ${v.byteLength || v.length}>`;
  if (depth > 4) return `<${t}>`;
  if (typeof v === 'object') {
    if (seen.has(v)) return '<cycle>';
    seen.add(v);
    if (Array.isArray(v)) return v.slice(0, 4).map((x) => dump(x, depth + 1, seen));
    const out = {};
    for (const k of Object.keys(v)) {
      if (k.startsWith('_')) continue;
      out[k] = dump(v[k], depth + 1, seen);
      if (Object.keys(out).length >= 18) break;
    }
    seen.delete(v);
    return out;
  }
  return `<${t}>`;
}

(async () => {
  const file = process.argv[2];
  const p = await parseVrf(fs.readFileSync(file), { debug: true });
  console.log('ok=', p.ok, '总帧', (p.replay?.moves || []).length);

  // 用底层 reader 重跑一遍，只为了拿到原始 group 对象
  const mod = await import('@windowsedd/valo-replay-parser');
  const { ValorantReplayReader, ParseMode } = mod;
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);
  const hits = [];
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
      if (type === 'ClientReplayReceiveInputEventProcessingCapture') {
        hits.push({ ch: channelIndex, t: this.currentFrameTimeSeconds, type, data: dump(group) });
      } else if (type === 'OwnerExclusivePlayerInfo') {
        hits.push({ ch: channelIndex, t: this.currentFrameTimeSeconds, type, data: dump(group) });
      } else if (type === 'BaseReplayPlayerState') {
        hits.push({ ch: channelIndex, t: this.currentFrameTimeSeconds, type, data: dump(group) });
      }
    }
  };
  new Probe(null, ParseMode.Full).readReplay(u8);

  const input = hits.filter((h) => h.type === 'ClientReplayReceiveInputEventProcessingCapture');
  const owner = hits.filter((h) => h.type === 'OwnerExclusivePlayerInfo');
  const ps = hits.filter((h) => h.type === 'BaseReplayPlayerState');
  console.log(`\n=== 输入事件 ${input.length} 条 ===`);
  console.log(JSON.stringify(input.slice(0, 6), null, 1).slice(0, 3000));
  console.log(`\n=== OwnerExclusivePlayerInfo ${owner.length} 条 ===`);
  console.log(JSON.stringify(owner.slice(0, 3), null, 1).slice(0, 2500));
  console.log(`\n=== BaseReplayPlayerState ${ps.length} 条 ===`);
  console.log(JSON.stringify(ps, null, 1).slice(0, 2000));
})();
