'use strict';
/** 每角色 yaw 变化次数 vs 每玩家 0x52(相机类) 事件数 */
const fs = require('node:fs');
(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);
  const perGuid = new Map();
  const perPid = new Map();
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
      if (/ClientReplayReceiveInputEventProcessingCapture$/.test(path)) {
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
          if (name === 'InputEventData' && bytes && pid !== null) {
            if (!perPid.has(pid)) perPid.set(pid, { total: 0, cam: 0, byType: new Map() });
            const p = perPid.get(pid);
            p.total += 1;
            const ty = bytes[0];
            p.byType.set(ty, (p.byType.get(ty) || 0) + 1);
            if (ty === 0x52) p.cam += 1;
          }
        }
        return { ok: true };
      }
      return super.receiveProperties(archive, group, channelIndex, enablePropertyChecksum, netDeltaUpdate);
    }
    onExportRead(channelIndex, group) {
      try { super.onExportRead(channelIndex, group); } catch (_) {}
      if (!group) return;
      if (group.constructor?.name !== 'ReplaysClientReceiveRemoteCharacterUpdatesSingleArrayNoAutonomous') return;
      for (const u of group.RemoteCharacterUpdates || []) {
        const guid = String(u.ShooterCharacterNetGuidValue ?? '');
        const stream = u.ComponentDataStream;
        if (!stream || !Array.isArray(stream.Moves)) continue;
        if (!perGuid.has(guid)) perGuid.set(guid, { n: 0, prev: null, chg: 0, chgBig: 0, path: 0, yawMin: Infinity, yawMax: -Infinity });
        const s = perGuid.get(guid);
        for (const m of stream.Moves) {
          if (m.Yaw === null || m.Yaw === undefined) continue;
          s.n += 1;
          if (s.prev !== null) {
            let d = m.Yaw - s.prev;
            while (d > 180) d -= 360;
            while (d < -180) d += 360;
            if (Math.abs(d) > 0.05) s.chg += 1;
            if (Math.abs(d) > 3) s.chgBig += 1;
          }
          s.prev = m.Yaw;
          if (m.Yaw < s.yawMin) s.yawMin = m.Yaw;
          if (m.Yaw > s.yawMax) s.yawMax = m.Yaw;
        }
      }
    }
  };
  new Probe(null, ParseMode.Full).readReplay(u8);
  console.log('=== 角色：视角转动次数 ===');
  for (const [guid, s] of [...perGuid.entries()].sort((a, b) => b[1].chg - a[1].chg).slice(0, 10)) {
    console.log(`  guid ${guid.padStart(6)} 帧${String(s.n).padStart(6)} 变化${String(s.chg).padStart(6)} 大幅${String(s.chgBig).padStart(5)} (占比 ${(s.chg / s.n * 100).toFixed(0)}%)`);
  }
  console.log('\n=== 玩家：0x52 相机事件数 ===');
  for (const [pid, p] of [...perPid.entries()].sort((a, b) => b[1].cam - a[1].cam)) {
    console.log(`  pid ${pid} 总${String(p.total).padStart(5)} 相机${String(p.cam).padStart(5)} (占比 ${(p.cam / p.total * 100).toFixed(0)}%) 类型 [${[...p.byType.entries()].sort((a,b)=>b[1]-a[1]).map(([t,n])=>`0x${t.toString(16)}×${n}`).join(' ')}]`);
  }
})();
