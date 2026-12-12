'use strict';
/** 每角色的 move 元数据分布（MoveType / ModeFlags / RotationYawMultiplier / 帧间隔） */
const fs = require('node:fs');
(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);
  const perGuid = new Map();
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
      if (group.constructor?.name !== 'ReplaysClientReceiveRemoteCharacterUpdatesSingleArrayNoAutonomous') return;
      for (const u of group.RemoteCharacterUpdates || []) {
        const guid = String(u.ShooterCharacterNetGuidValue ?? '');
        const stream = u.ComponentDataStream;
        if (!stream || !Array.isArray(stream.Moves)) continue;
        if (!perGuid.has(guid)) perGuid.set(guid, { n: 0, moveType: new Map(), modeFlags: new Map(), mult: new Map(), trailing: 0, err: null });
        const s = perGuid.get(guid);
        if (stream.TrailingComponentBitCount) s.trailing += 1;
        if (stream.MovementParseError && !s.err) s.err = stream.MovementParseError;
        for (const m of stream.Moves) {
          s.n += 1;
          s.moveType.set(m.MoveType, (s.moveType.get(m.MoveType) || 0) + 1);
          s.modeFlags.set(m.ModeFlags, (s.modeFlags.get(m.ModeFlags) || 0) + 1);
          s.mult.set(m.RotationYawMultiplier, (s.mult.get(m.RotationYawMultiplier) || 0) + 1);
        }
      }
    }
  };
  new Probe(null, ParseMode.Full).readReplay(u8);
  const top = [...perGuid.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 12);
  for (const [guid, s] of top) {
    const f = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${k}×${n}`).join(' ');
    console.log(`guid ${guid.padStart(6)} 帧${String(s.n).padStart(6)} | MoveType ${f(s.moveType)} | ModeFlags ${f(s.modeFlags)} | YawMult ${f(s.mult)} | 带尾部数据 ${s.trailing}${s.err ? ' | 错误: ' + s.err : ''}`);
  }
})();
