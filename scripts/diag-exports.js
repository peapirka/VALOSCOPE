// 诊断：把一份能解开的回放里所有导出类型、条数、以及每类的首条样本结构打印出来。
// 目的不是解析，而是查清「除了位置与视角，这份文件里还带着哪些可用的世界状态」——
// 特别是回合边界、击杀、伤害、经济这几层有没有独立于 InputEventData 的来源。
// 用法：node scripts/diag-exports.js <file.vrf>
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const { parseVrf } = require(path.join(ROOT, 'core', 'vrf.js'));

function shape(v, depth = 0, seen = new Set()) {
  if (v === null || v === undefined) return String(v);
  if (typeof v !== 'object') return typeof v === 'string' ? JSON.stringify(v.slice(0, 40)) : String(v);
  if (seen.has(v) || depth > 3) return '…';
  seen.add(v);
  if (Array.isArray(v)) {
    if (!v.length) return '[]';
    return `[${v.length}× ${shape(v[0], depth + 1, seen)}]`;
  }
  const keys = Object.keys(v).slice(0, 14);
  return `{${keys.map((k) => `${k}: ${shape(v[k], depth + 1, seen)}`).join(', ')}}`;
}

(async () => {
  const file = process.argv[2];
  if (!file) { console.log('用法：node scripts/diag-exports.js <file.vrf>'); return; }
  const buf = fs.readFileSync(file);
  const r = await parseVrf(buf, { debug: true });
  console.log('ok:', r.ok, '| 分支:', r.info?.branch || '?', '| 地图:', r.info?.mapId || '?');
  if (!r.debug) { console.log('没有 debug 数据'); return; }
  const counts = r.debug.typeCounts || {};
  const samples = r.debug.typeSamples || {};
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  console.log(`\n共 ${rows.length} 类导出，总计 ${rows.reduce((a, b) => a + b[1], 0)} 条\n`);
  for (const [type, n] of rows) {
    console.log(`--- ${type} ×${n}`);
    const s = samples[type];
    if (s && typeof s === 'object') {
      const keys = Object.keys(s);
      console.log('    keys:', keys.join(', '));
      for (const k of keys.slice(0, 10)) {
        console.log(`    ${k} = ${shape(s[k])}`);
      }
    } else {
      console.log('    样本:', shape(s));
    }
  }
  // 顺带报一下库里默认处理器的产出，确认哪些确实是空的
  const rep = r.replay || {};
  console.log('\n默认处理器产出：');
  for (const k of ['moves', 'shots', 'kills', 'damage', 'abilities', 'economy', 'bomb']) {
    const v = rep[k];
    console.log(`  ${k}: ${Array.isArray(v) ? v.length : typeof v}`);
  }
})();
