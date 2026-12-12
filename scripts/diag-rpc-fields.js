'use strict';
const fs = require('node:fs');
(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const CN = require('../core/vrf-transform-cn.js');
  const u8 = new Uint8Array(fs.readFileSync(file));
  const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);
  const seen = new Map();
  const allPlayers = [];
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
    receiveProperties(archive, group, channelIndex, enablePropertyChecksum, netDeltaUpdate) {
      if (group) {
        const p = group.PathName || '';
        if (!seen.has(p)) {
          const names = [];
          for (let i = 0; i < (group.NetFieldExportsLength || 0); i += 1) {
            const f = group.NetFieldExports?.[i];
            if (f) names.push(f.Name);
          }
          seen.set(p, names);
        }
      }
      return super.receiveProperties(archive, group, channelIndex, enablePropertyChecksum, netDeltaUpdate);
    }
    onExportRead(channelIndex, group) {
      try { super.onExportRead(channelIndex, group); } catch (_) {}
      const type = group?.constructor?.name || '';
      if (type === 'OwnerExclusivePlayerInfo' && group.AllPlayersObfuscatedPlayerInformation) {
        const arr = group.AllPlayersObfuscatedPlayerInformation;
        if (Array.isArray(arr) && arr.length && allPlayers.length < 3) {
          allPlayers.push(arr.map((x) => {
            const o = {};
            for (const k of Object.keys(x || {})) {
              if (k.startsWith('_')) continue;
              const v = x[k];
              o[k] = (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Uint8Array))
                ? '{' + Object.keys(v).slice(0, 6).join(',') + '}'
                : v;
            }
            return o;
          }));
        }
      }
    }
  };
  new Probe(null, ParseMode.Full).readReplay(u8);
  console.log('=== 各 group 的字段名（RPC 实际下发的） ===');
  for (const [p, names] of seen) {
    if (/Input|PlayerState|PlayerInfo|Controller/i.test(p)) console.log(p, '->', names.join(', '));
  }
  console.log('\n=== AllPlayersObfuscatedPlayerInformation 样例 ===');
  console.log(JSON.stringify(allPlayers[0] || null, null, 1).slice(0, 2500));
})();
