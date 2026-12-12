'use strict';
// 诊断：验证「角色通道关闭 = 该角色死亡」这条假设。
// 逐条记录 channel open/close（带 archetype 路径与 actor guid），
// 再看关闭时刻是否落在回合中段、每个 guid 每回合最多关一次、
// 以及关闭后是否在下一回合重新打开（复活）。
// 用法：node scripts/diag-death.js <file.vrf>
const fs = require('node:fs');
const { parseVrf } = require('../core/vrf');
const { deriveRounds } = require('../core/replay-rounds');

const file = process.argv[2];

(async () => {
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);

  const opens = [];
  const closes = [];
  const charPaths = new Map();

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
        const ch = this.channels[bunch.ChIndex];
        if (ch && ch.ActorId !== undefined && ch.ActorId !== null) seed = (seed ^ Number(ch.ActorId)) >>> 0;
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
    onChannelOpened(i, actor) {
      try {
        const ch = this.channels[i];
        const path = ch && ch.ArchetypeId !== undefined ? (this.netGuidCache.tryGetPathName(ch.ArchetypeId) || '') : '';
        const g = actor && actor.Value !== undefined ? String(actor.Value) : String(actor);
        if (/Character|ShooterCharacter/i.test(path)) charPaths.set(g, path);
        opens.push({ t: Number(this.currentFrameTimeSeconds) || 0, g, path: String(path).slice(-40) });
      } catch (_) {}
    }
    onChannelClosed(i, actor) {
      try {
        const g = actor && actor.Value !== undefined ? String(actor.Value) : String(actor);
        closes.push({ t: Number(this.currentFrameTimeSeconds) || 0, g, path: String(charPaths.get(g) || '').slice(-40) });
      } catch (_) {}
    }
  };
  new Probe(null, ParseMode.Full).readReplay(u8);

  console.log('opens', opens.length, 'closes', closes.length);
  const byPath = {};
  for (const o of opens) byPath[o.path] = (byPath[o.path] || 0) + 1;
  console.log('\n=== open 路径分布 ===');
  for (const [p, n] of Object.entries(byPath).sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(n, p);
  console.log('\n=== close 路径分布 ===');
  const byPathC = {};
  for (const c of closes) byPathC[c.path] = (byPathC[c.path] || 0) + 1;
  for (const [p, n] of Object.entries(byPathC).sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(n, p);

  // 用回合窗口判断「关闭是否发生在战斗阶段」
  const r = await parseVrf(fs.readFileSync(file), { debug: true });
  const wins = r.replay.roundWindows || [];
  const inCombat = (t) => wins.some((w) => t * 1000 >= w.combatStartMs && t * 1000 <= w.endMs);
  const charCloses = closes.filter((c) => c.path);
  console.log('\n角色通道关闭数:', charCloses.length, '| 其中落在回合内:', charCloses.filter((c) => inCombat(c.t)).length);
  const perRound = new Map();
  for (const c of charCloses) {
    const w = wins.find((x) => c.t * 1000 >= x.startMs && c.t * 1000 <= x.endMs);
    const k = w ? w.index : 'out';
    if (!perRound.has(k)) perRound.set(k, []);
    perRound.get(k).push(c.t.toFixed(1));
  }
  console.log('\n每回合角色关闭次数:', [...perRound.entries()].map(([k, v]) => `${k}:${v.length}`).join(' '));
  console.log('\n前 20 个关闭:', charCloses.slice(0, 20).map((c) => `${c.t.toFixed(1)}s ${c.g.slice(-6)}`).join(' | '));
})();
