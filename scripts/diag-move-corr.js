'use strict';
/** 玩家移动输入(0x18) ↔ 角色实际位移 */
const fs = require('node:fs');
(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);
  const walk = new Map(); // guid -> Map(sec -> 移动帧数)
  const key = new Map();  // pid  -> Map(sec -> 0x18 次数)
  const lastPos = new Map();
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
      const sec = Math.floor(this.currentFrameTimeSeconds);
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
        if (name === 'InputEventData' && bytes && bytes[0] === 0x18 && pid !== null) {
          if (!key.has(pid)) key.set(pid, new Map());
          const m = key.get(pid);
          m.set(sec, (m.get(sec) || 0) + 1);
        }
      }
      return { ok: true };
    }
    onExportRead(channelIndex, group) {
      try { super.onExportRead(channelIndex, group); } catch (_) {}
      if (!group) return;
      if (group.constructor?.name !== 'ReplaysClientReceiveRemoteCharacterUpdatesSingleArrayNoAutonomous') return;
      const sec = Math.floor(this.currentFrameTimeSeconds);
      for (const u of group.RemoteCharacterUpdates || []) {
        const guid = String(u.ShooterCharacterNetGuidValue ?? '');
        const stream = u.ComponentDataStream;
        if (!stream || !Array.isArray(stream.Moves)) continue;
        if (!walk.has(guid)) { walk.set(guid, new Map()); lastPos.set(guid, null); }
        const m = walk.get(guid);
        let prev = lastPos.get(guid);
        for (const mv of stream.Moves) {
          const p = mv.Position;
          if (!p || !Number.isFinite(p.X)) continue;
          if (prev) {
            const dx = p.X - prev.X, dy = p.Y - prev.Y;
            const d = Math.sqrt(dx * dx + dy * dy);
            if (d > 30) m.set(sec, (m.get(sec) || 0) + 1); // 单位是厘米 → 30cm
          }
          prev = { X: p.X, Y: p.Y };
        }
        lastPos.set(guid, prev);
      }
    }
  };
  new Probe(null, ParseMode.Full).readReplay(u8);
  let maxT = 0;
  for (const m of [...walk.values(), ...key.values()]) for (const k of m.keys()) if (k > maxT) maxT = k;
  const nb = maxT + 2;
  const vec = (m) => { const v = new Float64Array(nb); for (const [b, n] of m) if (b >= 0 && b < nb) v[b] = n; return v; };
  const corr = (a, b) => {
    const n = a.length; let sa = 0, sb = 0;
    for (let i = 0; i < n; i += 1) { sa += a[i]; sb += b[i]; }
    const ma = sa / n, mb = sb / n; let num = 0, da = 0, db = 0;
    for (let i = 0; i < n; i += 1) { const x = a[i] - ma, y = b[i] - mb; num += x * y; da += x * x; db += y * y; }
    return da && db ? num / Math.sqrt(da * db) : 0;
  };
  const guids = [...walk.keys()];
  const pids = [...key.keys()];
  console.log(`时长 ${nb}s | 角色 ${guids.length} | 玩家 ${pids.length}`);
  const score = [];
  for (const p of pids) for (const g of guids) score.push({ p, g, r: corr(vec(key.get(p)), vec(walk.get(g))) });
  score.sort((a, b) => b.r - a.r);
  // 完整矩阵：每行（玩家）看谁最像
  console.log('\n=== 矩阵（行=玩家，列=角色） ===');
  const hdr = 'pid\\guid ' + guids.map((g) => String(g).padStart(7)).join('');
  console.log(hdr);
  for (const p of pids) {
    const cells = guids.map((g) => {
      const hit = score.find((x) => x.p === p && x.g === g);
      return (hit ? hit.r.toFixed(2) : '-').padStart(7);
    });
    const best = score.filter((x) => x.p === p).sort((a, b) => b.r - a.r)[0];
    console.log(String(p).padStart(8) + cells.join('') + `   → ${best.g} (${best.r.toFixed(3)})`);
  }
  console.log('\n=== 反向：每个角色最像谁 ===');
  for (const g of guids) {
    const best = score.filter((x) => x.g === g).sort((a, b) => b.r - a.r)[0];
    console.log(`  guid ${String(g).padStart(6)} → pid ${best.p} (${best.r.toFixed(3)})`);
  }
})();
