'use strict';
/** 找出哪个键码事件与「敌人就在附近」高度相关 —— 那基本就是开火/交火 */
const fs = require('node:fs');
(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);
  // 每秒每个角色的位置
  const posBySec = new Map(); // sec -> Map(guid -> {x,y})
  const teamOf = new Map();   // guid -> team
  const keys = [];            // {sec, hex}
  const Probe = class extends ValorantReplayReader {
    receivedReplicatorBunch(bunch, archive, repObject, bHasRepLayout) {
      const branch = String(this.replay?.Header?.Branch || '');
      const ver = CN && CN.chinaVersionOf(branch);
      if (!(ver && CN.supportedChinaVersions.indexOf(ver) >= 0)) return super.receivedReplicatorBunch(bunch, archive, repObject, bHasRepLayout);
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
      const sec = Math.round(this.currentFrameTimeSeconds);
      for (const u of group.RemoteCharacterUpdates || []) {
        const guid = String(u.ShooterCharacterNetGuidValue ?? '');
        const stream = u.ComponentDataStream;
        if (!stream || !Array.isArray(stream.Moves)) continue;
        for (const m of stream.Moves) {
          const p = m.Position;
          if (!p || !Number.isFinite(p.X)) continue;
          if (!posBySec.has(sec)) posBySec.set(sec, new Map());
          posBySec.get(sec).set(guid, { x: p.X, y: p.Y });
        }
      }
    }
    receiveProperties(archive, group, channelIndex, enablePropertyChecksum = true, netDeltaUpdate = false) {
      const path = String(group?.PathName || '');
      if (!/ClientReplayReceiveInputEventProcessingCapture$/.test(path)) {
        return super.receiveProperties(archive, group, channelIndex, enablePropertyChecksum, netDeltaUpdate);
      }
      if (enablePropertyChecksum) archive.readBit();
      const sec = Math.round(this.currentFrameTimeSeconds);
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
        if (bytes && bytes[0] === 0x1e) keys.push({ sec, hex: bytes.toString('hex') });
      }
      return { ok: true };
    }
  };
  new Probe(null, ParseMode.Full).readReplay(u8);

  // 敌我最近距离（按秒）
  // 队伍来自回放槽位表（本例已核实：B 队 596/920/1024/1346/1558，A 队 708/816/1116/1240/1452）
  const TEAM = new Map();
  for (const g of ['596', '920', '1024', '1346', '1558']) TEAM.set(g, 'B');
  for (const g of ['708', '816', '1116', '1240', '1452']) TEAM.set(g, 'A');
  const nearBySec = new Map();
  for (const [sec, m] of posBySec) {
    const arr = [...m.entries()].filter(([g]) => TEAM.has(g));
    let best = Infinity;
    for (let i = 0; i < arr.length; i += 1) {
      for (let j = i + 1; j < arr.length; j += 1) {
        const [g1, p1] = arr[i];
        const [g2, p2] = arr[j];
        if (TEAM.get(g1) === TEAM.get(g2)) continue; // 队友不算
        const d = Math.hypot(p1.x - p2.x, p1.y - p2.y) / 100;
        if (d < best) best = d;
      }
    }
    if (best < Infinity) nearBySec.set(sec, best);
  }
  const nearSecs = [...nearBySec.values()];
  const secTotal = nearBySec.size;
  console.log(`有敌方信息的秒数 ${secTotal}，其中 ≤3m 的 ${nearSecs.filter((d) => d <= 3).length} 秒（${(nearSecs.filter((d) => d <= 3).length / (secTotal || 1) * 100).toFixed(0)}%），≥15m 的 ${nearSecs.filter((d) => d >= 15).length} 秒`);

  const byCode = new Map();
  for (const k of keys) {
    const code = k.hex.slice(2, 3); // 第二字节
    if (!byCode.has(code)) byCode.set(code, { n: 0, near: 0, far: 0 });
    const e = byCode.get(code);
    e.n += 1;
    const d = nearBySec.get(k.sec);
    if (d === undefined) continue;
    // 3 米内算「贴身交火」，15 米外算「没事干」
    if (d <= 3) e.near += 1;
    else if (d >= 15) e.far += 1;
  }
  const rows = [...byCode.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 14);
  console.log('键码  次数   贴身(≤3m)   远处(≥15m)   贴身占比');
  for (const [code, e] of rows) {
    const tot = e.near + e.far;
    const pct = tot ? (e.near / tot * 100) : 0;
    console.log(`  0x${code}  ${String(e.n).padStart(5)}  ${String(e.near).padStart(6)}  ${String(e.far).padStart(8)}   ${pct.toFixed(0)}%`);
  }
})();
