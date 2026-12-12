'use strict';
/** 用时间轴互相关，把「玩家输入流」与「角色视角」配对 */
const fs = require('node:fs');
(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);
  const BUCKET_SEC = 1;
  const turn = new Map();   // guid -> Map(bucket -> 大幅转向次数)
  const cam = new Map();    // pid  -> Map(bucket -> 0x52 次数)
  const lastYaw = new Map();
  let tick = 0;
  const Probe = class extends ValorantReplayReader {
    receivedReplicatorBunch(bunch, archive, repObject, bHasRepLayout) {
      tick += 1;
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
      const b = Math.floor(this.currentFrameTimeSeconds / BUCKET_SEC);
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
          if (!cam.has(pid)) cam.set(pid, new Map());
          const m = cam.get(pid);
          m.set(b, (m.get(b) || 0) + 1);
        }
      }
      return { ok: true };
    }
    onExportRead(channelIndex, group) {
      try { super.onExportRead(channelIndex, group); } catch (_) {}
      if (!group) return;
      if (group.constructor?.name !== 'ReplaysClientReceiveRemoteCharacterUpdatesSingleArrayNoAutonomous') return;
      const b = Math.floor(this.currentFrameTimeSeconds / BUCKET_SEC);
      for (const u of group.RemoteCharacterUpdates || []) {
        const guid = String(u.ShooterCharacterNetGuidValue ?? '');
        const stream = u.ComponentDataStream;
        if (!stream || !Array.isArray(stream.Moves)) continue;
        if (!turn.has(guid)) { turn.set(guid, new Map()); lastYaw.set(guid, null); }
        const m = turn.get(guid);
        let prev = lastYaw.get(guid);
        for (const mv of stream.Moves) {
          if (mv.Yaw === null || mv.Yaw === undefined) continue;
          if (prev !== null) {
            let d = mv.Yaw - prev;
            while (d > 180) d -= 360;
            while (d < -180) d += 360;
            if (Math.abs(d) > 3) m.set(b, (m.get(b) || 0) + 1);
          }
          prev = mv.Yaw;
        }
        lastYaw.set(guid, prev);
      }
    }
  };
  new Probe(null, ParseMode.Full).readReplay(u8);

  let maxT = 0; for (const m of [...turn.values(), ...cam.values()]) for (const k of m.keys()) if (k > maxT) maxT = k;
  const nb = maxT + 2;
  const vec = (m) => { const v = new Float64Array(nb); for (const [b, n] of m) if (b < nb) v[b] = n; return v; };
  const corr = (a, b) => {
    const n = a.length;
    let sa = 0, sb = 0;
    for (let i = 0; i < n; i += 1) { sa += a[i]; sb += b[i]; }
    const ma = sa / n, mb = sb / n;
    let num = 0, da = 0, db = 0;
    for (let i = 0; i < n; i += 1) {
      const x = a[i] - ma, y = b[i] - mb;
      num += x * y; da += x * x; db += y * y;
    }
    return da && db ? num / Math.sqrt(da * db) : 0;
  };
  const guids = [...turn.keys()].filter((g) => [...turn.get(g).values()].reduce((a, c) => a + c, 0) > 100);
  const pids = [...cam.keys()];
  console.log(`桶数 ${nb}，角色 ${guids.length}，玩家 ${pids.length}`);
  const score = [];
  for (const p of pids) for (const g of guids) score.push({ p, g, r: corr(vec(cam.get(p)), vec(turn.get(g))) });
  score.sort((a, b) => b.r - a.r);
  console.log('\n最佳组合（相关系数）：');
  const usedP = new Set(), usedG = new Set();
  for (const s of score) {
    if (usedP.has(s.p) || usedG.has(s.g)) continue;
    if (s.r < 0.01) break;
    usedP.add(s.p); usedG.add(s.g);
    console.log(`  pid ${s.p} ↔ guid ${s.g}    r=${s.r.toFixed(3)}`);
  }
})();
