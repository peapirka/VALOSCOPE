'use strict';
// 实验三：原样 dump 开火类 RPC 的每个字段（名字 / 位宽 / 十六进制），不做任何解码。
// 目的：判断这些字段到底是什么，位宽够不够承载位置与朝向。
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const RPC = '/Script/ShooterGame.AresEquippable:MulticastPlayContinuousEffectFromClient';
  const calls = [];

  const Probe = class extends ValorantReplayReader {
    receiveProperties(archive, group, channelIndex, enablePropertyChecksum = true, netDeltaUpdate = false) {
      if (!group || String(group.PathName) !== RPC) {
        return super.receiveProperties(archive, group, channelIndex, enablePropertyChecksum, netDeltaUpdate);
      }
      const fields = [];
      try {
        if (enablePropertyChecksum) archive.readBit();
        for (;;) {
          let handle = archive.readIntPacked();
          if (handle === 0) break;
          handle -= 1;
          const f = group.NetFieldExports[handle];
          const numBits = archive.readIntPacked();
          if (numBits === 0) { fields.push({ h: handle, name: f && f.Name, numBits: 0, hex: '' }); continue; }
          let hex = '';
          try { hex = Buffer.from(archive.readBits(numBits)).toString('hex'); } catch (_) { hex = 'ERR'; }
          fields.push({ h: handle, name: f && f.Name, numBits, hex });
        }
      } catch (_) { /* ignore */ }
      if (calls.length < 6) calls.push({ ch: channelIndex, t: Number(this.currentFrameTimeSeconds || 0), fields });
      return { ok: true };
    }
  };

  new Probe(null, ParseMode.Full).readReplay(new Uint8Array(fs.readFileSync(file)));

  console.log('抓到样例 call 数:', calls.length);
  for (const c of calls.slice(0, 5)) {
    console.log(`\n--- ch${c.ch} t=${c.t.toFixed(2)} 字段 ${c.fields.length} 个 ---`);
    for (const f of c.fields) {
      console.log(`  [${f.h}] ${String(f.name).padEnd(30)} ${String(f.numBits).padStart(6)}bit  ${f.hex.slice(0, 64)}`);
    }
  }
})();
