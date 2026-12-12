'use strict';
const fs = require('node:fs');
(async () => {
  const mod = await import('@windowsedd/valo-replay-parser');
  const u8 = new Uint8Array(fs.readFileSync(process.argv[2]));
  const p = new mod.ValorantReplayReader(null, mod.ParseMode.EventsOnly).readReplay(u8);
  const gsd = p.Header.GameSpecificData;
  const walk = (v, depth) => {
    if (depth > 6) return;
    if (typeof v === 'string') {
      const s = v.trim();
      if (s.length > 1 && (s[0] === '{' || s[0] === '[')) {
        try { const j = JSON.parse(s); console.log('   → JSON 解析成功，长度', s.length); walk(j, depth + 1); return; } catch (_) {}
      }
      console.log('   字符串:', s.slice(0, 200));
      return;
    }
    if (Array.isArray(v)) { console.log(`   数组 ×${v.length}`); v.slice(0, 3).forEach((x) => walk(x, depth + 1)); return; }
    if (v && typeof v === 'object') {
      for (const [k, val] of Object.entries(v)) {
        console.log('   ', ' '.repeat(depth * 2) + k, ':', typeof val === 'object' ? JSON.stringify(val).slice(0, 160) : String(val).slice(0, 160));
        if (typeof val === 'object' && val !== null) walk(val, depth + 1);
      }
    }
  };
  console.log('=== GameSpecificData 全量 ===');
  walk(gsd, 0);
})();
