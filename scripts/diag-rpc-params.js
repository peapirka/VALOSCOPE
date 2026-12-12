'use strict';
// 探针：把开火类 RPC 的参数字段表与原始位流打出来。
// 目的是确认「FiringState.* 这些 tag 到底有没有下发」，而不是继续猜。
const fs = require('node:fs');
(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const u8 = new Uint8Array(fs.readFileSync(file));

  const interested = /ReplayPlayContinuousEffectAtLocation$|MulticastPlayContinuousEffectFromClient$|ReplayPlayOneShotEffectAtLocation$/;
  const seen = new Map();
  const rawDump = [];
  let calls = 0;

  const Probe = class extends ValorantReplayReader {
    receivedRPC(reader, group, channelIndex) {
      if (!group || !interested.test(String(group.PathName || ''))) {
        return super.receivedRPC(reader, group, channelIndex);
      }
      calls += 1;
      const path = String(group.PathName || '');
      if (!seen.has(path)) {
        const names = [];
        const n = group.NetFieldExportsLength || group.NetFieldExports?.length || 0;
        for (let i = 0; i < n; i += 1) {
          const f = group.NetFieldExports[i];
          names.push({ i, name: f && f.Name, type: f && f.Type });
        }
        seen.set(path, { count: 0, names });
      }
      const rec = seen.get(path);
      rec.count += 1;

      // 抓前若干条原始位流：handle / numBits / payload
      if (rawDump.length < 12) {
        const bitsLeft = reader.getBitsLeft();
        try {
          const copy = reader.readBits(bitsLeft);
          const hex = Buffer.from(copy).toString('hex');
          rawDump.push({ path: path.split(':').pop(), ch: channelIndex, bits: bitsLeft, hex: hex.slice(0, 260) });
        } catch (_) { /* ignore */ }
        // readBits 已经把游标推走，这条 RPC 后面会被判错，但不影响统计
        return false;
      }
      return super.receivedRPC(reader, group, channelIndex);
    }
  };

  new Probe(null, ParseMode.Full).readReplay(u8);

  console.log('开火类 RPC 调用总数:', calls);
  for (const [path, rec] of seen.entries()) {
    console.log(`\n=== ${path} × ${rec.count} ===`);
    console.log('字段表长度:', rec.names.length);
    for (const x of rec.names.slice(0, 60)) console.log(`  [${x.i}] ${x.name}`);
  }
  console.log('\n--- 原始位流样例 ---');
  for (const r of rawDump) console.log(r.path, 'ch' + r.ch, 'bits' + r.bits, r.hex);
})();
