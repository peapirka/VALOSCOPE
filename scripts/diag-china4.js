/**
 * 国服 .vrf 第四层诊断：两种 payload 反混淆算法对比
 * 判据：能否产出 RemoteCharacterUpdates 数组 / 玩家名是否可读
 */
import fs from 'node:fs';
import * as mod from '@windowsedd/valo-replay-parser';

const { ValorantReplayReader, ParseMode } = mod;
const file = process.argv[2];
const bytes = new Uint8Array(fs.readFileSync(file));

function run(version) {
  const reader = new ValorantReplayReader(version, ParseMode.Full);
  const s = { types: new Map(), rcuObj: 0, rcuUpdates: 0, rcuMoves: 0, names: [], expCount: 0 };
  const orig = reader.onExportRead.bind(reader);
  reader.onExportRead = (ch, g) => {
    if (g) {
      s.expCount++;
      const t = g.constructor?.name || 'Object';
      s.types.set(t, (s.types.get(t) || 0) + 1);
      if (t.includes('RemoteCharacterUpdates')) {
        s.rcuObj++;
        const arr = g.RemoteCharacterUpdates || [];
        s.rcuUpdates += arr.length;
        for (const u of arr) {
          const st = u.ComponentDataStream;
          if (st && Array.isArray(st.Moves)) s.rcuMoves += st.Moves.length;
        }
      }
      if (t === 'BombPlayerState' && g.ProfileName) s.names.push(String(g.ProfileName));
    }
    return orig(ch, g);
  };
  try {
    reader.readReplay(bytes);
  } catch (e) {
    s.error = e.message;
  }
  return s;
}

for (const v of [null, '12.11']) {
  const label = v === null ? '默认（文件头 release-china-13.11 → 回退 12.10 算法）' : `强制 release-${v} 算法`;
  const s = run(v);
  console.log('\n=== version:', label, '===');
  if (s.error) console.log('  抛错:', s.error);
  console.log('  导出对象总数:', s.expCount);
  console.log('  RemoteCharacterUpdates 对象:', s.rcuObj, '| 更新条数:', s.rcuUpdates, '| 位置帧:', s.rcuMoves);
  const names = s.names.filter((x) => /^[\x20-\x7e]{2,}$/.test(x));
  console.log('  玩家名样例:', names.slice(0, 3).join(' / ') || '(无)');
  const top = [...s.types.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  console.log('  主要类型:', top.map(([k, n]) => `${k}×${n}`).join(', ') || '(无)');
}
