'use strict';
// 深挖：把指定导出类型的完整结构打印出来（含嵌套数组的第一项），
// 用来判断「开火/伤害/购买/死亡」这几层到底存在哪个导出里。
// 用法：node scripts/diag-deep-types.js <file.vrf> [类型名关键字...]
const fs = require('node:fs');
const { parseVrf } = require('../core/vrf');

const file = process.argv[2];
const wanted = process.argv.slice(3);

(async () => {
  if (!file) { console.log('用法：node scripts/diag-deep-types.js <file.vrf> [关键字...]'); return; }
  const buf = fs.readFileSync(file);
  const r = await parseVrf(buf, { debug: true });
  if (!r.ok) { console.log('解析失败:', r.error, r.hint || ''); return; }
  const counts = r.debug.typeCounts || {};
  const types = Object.keys(counts).filter((t) => !wanted.length || wanted.some((w) => t.includes(w)));
  const res = await parseVrf(buf, { debug: true, keepTypes: types });
  const ev = res.debug.typeEvents || [];
  for (const t of types) {
    const list = ev.filter((e) => e.type === t);
    console.log(`\n===== ${t} ×${counts[t]}（留存 ${list.length} 条）`);
    for (const e of list.slice(0, 3)) {
      console.log(`  t=${e.t.toFixed(2)}s ch=${e.ch}`);
      console.log('  ' + JSON.stringify(e.data).slice(0, 1800));
    }
  }
})();
