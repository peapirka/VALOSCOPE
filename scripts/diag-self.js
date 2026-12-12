'use strict';
/** 用「谁引用了本人的控制器」反推本人的 PlayerState 通道 */
const fs = require('node:fs');
(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);
  const ctrl = [];      // BaseReplayController 上的 PlayerState 引用
  const owners = [];    // OwnerExclusivePlayerInfo 上的 AresController 引用
  const guidVal = (o) => (o && typeof o === 'object' ? o.Value ?? o.value ?? null : (typeof o === 'number' ? o : null));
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
      if (t === 'BaseReplayController') {
        ctrl.push({ ch: channelIndex, PlayerState: guidVal(group.PlayerState), raw: JSON.stringify(group.PlayerState) });
      }
      if (t === 'OwnerExclusivePlayerInfo') {
        const v = guidVal(group.AresController);
        if (v !== null) owners.push({ ch: channelIndex, AresController: v, raw: JSON.stringify(group.AresController) });
      }
    }
  };
  const r = new Probe(null, ParseMode.Full);
  r.readReplay(u8);
  const chGuid = new Map();
  for (let i = 0; i < r.channels.length; i += 1) {
    const c = r.channels[i];
    if (!c) continue;
    const g = c.Actor?.ActorNetGUID?.Value;
    if (g !== undefined && g !== null) chGuid.set(Number(g), i);
  }
  console.log('本人控制器（ch1）:', JSON.stringify(ctrl));
  const ch1Guid = chGuid.get(1) ?? null;
  console.log('ch1 的 actor NetGUID:', chGuid.size ? [...chGuid.entries()].find(([, v]) => v === 1)?.[0] ?? '(未登记)' : '(无)');
  console.log('\n各通道 OwnerExclusivePlayerInfo 的 AresController 引用：');
  const uniq = new Map();
  for (const o of owners) if (!uniq.has(o.ch + ':' + o.AresController)) uniq.set(o.ch + ':' + o.AresController, o);
  for (const o of [...uniq.values()].sort((a, b) => a.ch - b.ch)) console.log('  ch' + o.ch, '→ AresController', o.AresController);
  const ctrlGuid = ctrl[0] ? ctrl[0].PlayerState : null;
  console.log('\n本人控制器的 PlayerState 引用 =', ctrlGuid);
  if (ctrlGuid !== null) console.log('  该引用对应的通道 =', chGuid.get(Number(ctrlGuid)) ?? '(找不到)');
})();
