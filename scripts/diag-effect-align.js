'use strict';
// 实验四：把开火 RPC 的 payload 单独拿出来，试不同起始位偏移，看哪种能读出合理的 handle 序列。
// 这一步只判断「结构从第几位开始」，不解值。
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const file = process.argv[2];
  const { ValorantReplayReader, ParseMode } = await import('@windowsedd/valo-replay-parser');
  const base = path.join(__dirname, '..', 'node_modules', '@windowsedd', 'valo-replay-parser', 'dist');
  const RPC = '/Script/ShooterGame.AresEquippable:MulticastPlayContinuousEffectFromClient';
  const picked = [];

  const Probe = class extends ValorantReplayReader {
    receivedRPC(reader, group, channelIndex) {
      if (!group || String(group.PathName) !== RPC) return super.receivedRPC(reader, group, channelIndex);
      if (picked.length < 3) {
        const bits = reader.getBitsLeft();
        if (bits > 40 && bits < 2000) {
          const payload = this.copyPayload(reader, bits);
          const attempts = [];
          for (const skip of [0, 1, 2, 3]) {
            try {
              const r2 = this.createReader(payload, bits, reader);
              for (let i = 0; i < skip; i += 1) r2.readBit();
              const seq = [];
              for (let i = 0; i < 10; i += 1) {
                let h = r2.readIntPacked();
                if (h === 0) { seq.push('END'); break; }
                h -= 1;
                const nb = r2.readIntPacked();
                seq.push(`${h}:${nb}`);
                if (nb > 0) r2.readBits(nb);
                if (r2.IsError) { seq.push('ERR'); break; }
              }
              attempts.push({ skip, seq: seq.join(' '), err: r2.IsError });
            } catch (e) { attempts.push({ skip, seq: 'EX ' + e.message, err: true }); }
          }
          picked.push({ ch: channelIndex, bits, attempts, hex: Buffer.from(payload).toString('hex').slice(0, 120) });
        }
      }
      return super.receivedRPC(reader, group, channelIndex);
    }
  };

  new Probe(null, ParseMode.Full).readReplay(new Uint8Array(fs.readFileSync(file)));

  for (const p of picked) {
    console.log(`\n=== ch${p.ch} bits=${p.bits} ===`);
    console.log('hex:', p.hex);
    for (const a of p.attempts) console.log(`  skip${a.skip} err=${a.err} -> ${a.seq}`);
  }
})();
