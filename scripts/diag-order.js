'use strict';
/** 1) 角色数组顺序统计  2) 角色静止时段 vs 玩家输入静默时段 */
const fs = require('node:fs');
(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);
  const firstPos = new Map();
  const idleSec = new Map();   // guid -> Set(sec)
  const quietSec = new Map();  // pid -> Map(sec -> 事件数)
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
        const numBits = archive.readIntPacked();
        if (numBits === 0) continue;
        const f = group.NetFieldExports?.[handle];
        const name = f?.Name || '';
        let bytes = null;
        try { bytes = Buffer.from(archive.readBits(numBits)); } catch (_) {}
        if (name === 'PlayerID' && bytes) pid = bytes[0];
        if (name === 'InputEventData' && bytes && pid !== null) {
          if (!quietSec.has(pid)) quietSec.set(pid, new Map());
          const m = quietSec.get(pid);
          m.set(sec, (m.get(sec) || 0) + 1);
        }
      }
      return { ok: true };
    }
    onExportRead(channelIndex, group) {
      try { super.onExportRead(channelIndex, group); } catch (_) {}
      if (!group) return;
      if (group.constructor?.name !== 'ReplaysClientReceiveRemoteCharacterUpdatesSingleArrayNoAutonomous') return;
      const arr = group.RemoteCharacterUpdates || [];
      if (arr.length && firstPos.size < 3) {
        console.log('数组顺序样例:', arr.slice(0, 5).map((u) => u.ShooterCharacterNetGuidValue).join(' → '));
        firstPos.set(firstPos.size, true);
      }
      const sec = Math.floor(this.currentFrameTimeSeconds);
      for (const u of arr) {
        const guid = String(u.ShooterCharacterNetGuidValue ?? '');
        const stream = u.ComponentDataStream;
        if (!stream || !Array.isArray(stream.Moves)) continue;
        if (!idleSec.has(guid)) { idleSec.set(guid, new Set()); lastPos.set(guid, null); }
        let prev = lastPos.get(guid);
        let moved = false;
        for (const mv of stream.Moves) {
          const p = mv.Position;
          if (!p || !Number.isFinite(p.X)) continue;
          if (prev) {
            const dx = p.X - prev.X, dy = p.Y - prev.Y;
            if (Math.sqrt(dx * dx + dy * dy) > 30) moved = true;
          }
          prev = { X: p.X, Y: p.Y };
        }
        lastPos.set(guid, prev);
        if (!moved && stream.Moves.length) idleSec.get(guid).add(sec);
      }
    }
  };
  new Probe(null, ParseMode.Full).readReplay(u8);
  let maxT = 0;
  for (const s of [...idleSec.values(), ...quietSec.values()]) for (const k of s.keys()) if (k > maxT) maxT = k;
  // 静止 > 连续 3 秒的区间
  const runs = (set) => {
    const arr = [...set].sort((a, b) => a - b);
    const out = [];
    let s = null, p = null;
    for (const t of arr) {
      if (s === null) { s = t; p = t; continue; }
      if (t - p <= 2) { p = t; } else { if (p - s >= 2) out.push([s, p]); s = t; p = t; }
    }
    if (s !== null && p - s >= 2) out.push([s, p]);
    return out;
  };
  console.log(`\n时长 ${maxT}s`);
  for (const [guid] of [...idleSec.entries()]) {
    const r = runs(idleSec.get(guid));
    if (!r.length) continue;
    console.log(`guid ${guid.padStart(6)} 静止段 ${r.length} 个，最长 ${Math.max(...r.map(([a, b]) => b - a))}s，示例 ${r.slice(0, 4).map(([a, b]) => `${a}-${b}`).join(' ')}`);
  }
  console.log('\n各玩家「事件为空」的秒数（疑似死亡/挂机）：');
  for (const [pid, m] of [...quietSec.entries()].sort((a, b) => a[0] - b[0])) {
    const empty = [];
    let runStart = null;
    for (let t = 0; t <= maxT; t += 1) {
      const has = m.get(t);
      if (!has) { if (runStart === null) runStart = t; }
      else if (runStart !== null) { if (t - runStart >= 2) empty.push([runStart, t - 1]); runStart = null; }
    }
    console.log(`  pid ${pid}: ${empty.length} 段，示例 ${empty.slice(0, 5).map(([a, b]) => `${a}-${b}`).join(' ')}`);
  }
})();
