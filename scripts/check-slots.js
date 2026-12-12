'use strict';
const fs = require('node:fs');
const { parseVrf } = require('../core/vrf');
(async () => {
  const p = await parseVrf(fs.readFileSync(process.argv[2]));
  console.log('ok:', p.ok, '| needSelf:', p.needSelf);
  console.log('info:', JSON.stringify(p.info));
  if (!p.ok) return;
  console.log('slots:');
  for (const s of p.replay.slots) console.log('  ', JSON.stringify(s));
  let mn = 1e9, mx = -1e9, n = 0;
  for (const v of p.replay.moves) {
    if (v.pitch === null) continue;
    const d = v.pitch * 180 / Math.PI;
    if (d < mn) mn = d;
    if (d > mx) mx = d;
    n += 1;
  }
  console.log(`pitch 归一化后范围: ${mn.toFixed(1)} .. ${mx.toFixed(1)}（${n} 帧）`);
})();
