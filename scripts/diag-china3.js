/**
 * 国服 .vrf 第三层诊断：RemoteCharacterUpdates 对象内部到底有什么
 */
import fs from 'node:fs';
import * as mod from '@windowsedd/valo-replay-parser';

const { ValorantReplayReader, ParseMode } = mod;
const file = process.argv[2];

const reader = new ValorantReplayReader(null, ParseMode.Full);
const seen = { rpcObj: 0, arrUndef: 0, arrEmpty: 0, arrTotal: 0, withGuid: 0, withStream: 0, withMoves: 0, moveCount: 0, sampleKeys: new Set(), samples: [] };

const origExport = reader.onExportRead.bind(reader);
reader.onExportRead = (ch, g) => {
  if (g && (g.constructor?.name || '').includes('RemoteCharacterUpdates')) {
    seen.rpcObj++;
    const arr = g.RemoteCharacterUpdates;
    if (!arr) seen.arrUndef++;
    else if (!arr.length) seen.arrEmpty++;
    else {
      seen.arrTotal += arr.length;
      for (const u of arr) {
        Object.keys(u).forEach((k) => seen.sampleKeys.add(k));
        if (u.ShooterCharacterNetGuidValue !== undefined) seen.withGuid++;
        const st = u.ComponentDataStream;
        if (st) {
          seen.withStream++;
          if (st.Moves) { seen.withMoves++; seen.moveCount += st.Moves.length; }
        }
        if (seen.samples.length < 3) {
          try {
            seen.samples.push({
              keys: Object.keys(u),
              guid: u.ShooterCharacterNetGuidValue && (u.ShooterCharacterNetGuidValue.Value ?? String(u.ShooterCharacterNetGuidValue)),
              streamKeys: st ? Object.keys(st) : null,
              moves: st && st.Moves ? st.Moves.length : null,
              raw: JSON.stringify(u).slice(0, 300),
            });
          } catch (_) { /* ignore */ }
        }
      }
    }
  }
  return origExport(ch, g);
};

reader.readReplay(new Uint8Array(fs.readFileSync(file)));

console.log('=== RemoteCharacterUpdates 对象内部 ===');
console.log('RPC 对象数:', seen.rpcObj);
console.log('  数组 undefined:', seen.arrUndef, '| 数组为空:', seen.arrEmpty, '| 数组总条数:', seen.arrTotal);
console.log('  带角色 GUID:', seen.withGuid, '| 带 ComponentDataStream:', seen.withStream, '| 带 Moves:', seen.withMoves, '| Move 总帧:', seen.moveCount);
console.log('  出现过的字段名:', [...seen.sampleKeys].join(', ') || '(无)');
console.log('\n=== 样例 ===');
for (const s of seen.samples) console.log(JSON.stringify(s, null, 1));
