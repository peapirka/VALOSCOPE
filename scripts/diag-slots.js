'use strict';
/** 槽位顺序 / 账号 / 英雄 三表对齐 */
const fs = require('node:fs');
(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);
  const arrOrder = [];
  const groups = [];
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
      if (t === 'ReplaysClientReceiveRemoteCharacterUpdatesSingleArrayNoAutonomous') {
        for (const u of group.RemoteCharacterUpdates || []) {
          const g = String(u.ShooterCharacterNetGuidValue ?? '');
          if (g && !arrOrder.includes(g)) arrOrder.push(g);
        }
      }
      if (t === 'OwnerExclusivePlayerInfo') {
        const arr = group.AllPlayersObfuscatedPlayerInformation;
        if (!Array.isArray(arr) || !arr.length) return;
        const key = arr.map((x) => String(x.SubjectUniqueId)).join('|');
        if (groups.some((x) => x.key === key)) return;
        groups.push({ key, ch: channelIndex, subs: arr.map((x) => String(x.SubjectUniqueId)) });
      }
    }
  };
  new Probe(null, ParseMode.Full).readReplay(u8);
  // 头部 loadouts
  const p = new ValorantReplayReader(null, ParseMode.EventsOnly).readReplay(u8);
  const gsd = p.Header.GameSpecificData;
  let loadouts = [];
  const scan = (v) => {
    if (typeof v === 'string') {
      const s = v.trim();
      if (s.length > 100 && s[0] === '{') { try { const j = JSON.parse(s); if (j.playerLoadouts) loadouts = j.playerLoadouts; } catch (_) {} }
    }
  };
  (Array.isArray(gsd) ? gsd : [gsd]).forEach(scan);
  console.log('=== 角色数组顺序（共 ' + arrOrder.length + '） ===');
  arrOrder.forEach((g, i) => console.log(`  #${i}  guid ${g}`));
  console.log('\n=== 头部 playerLoadouts 顺序（共 ' + loadouts.length + '） ===');
  loadouts.forEach((l, i) => console.log(`  #${i}  ${l.subject}  ${l.characterId}`));
  console.log('\n=== 两组账号名单 ===');
  for (const g of groups) {
    console.log(`  ch${g.ch}: ${g.subs.map((s) => s.slice(0, 8)).join(', ')}`);
  }
  // 交叉：每个 loadout 的 slot 与 guid
  console.log('\n=== 若 loadouts 顺序 = 数组顺序 ===');
  for (let i = 0; i < Math.min(loadouts.length, arrOrder.length); i += 1) {
    const grp = groups.findIndex((g) => g.subs.includes(loadouts[i].subject));
    console.log(`  slot#${i}  guid ${String(arrOrder[i]).padStart(6)}  ${loadouts[i].subject.slice(0, 8)}  agent ${loadouts[i].characterId.slice(0, 8)}  队${grp >= 0 ? grp + 1 : '?'}`);
  }
})();
