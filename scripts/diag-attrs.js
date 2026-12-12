// 诊断：AresAttributeSet 里到底有没有「会变的生命值」。
// 这是目前唯一可能承载伤害的通用导出（三个可解版本都有），
// 若 CurrentValue 随事件变化，就能反推掉血时刻 → 伤害、击杀归属的一条路。
// 用法：node scripts/diag-attrs.js <file.vrf>
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const { parseVrf } = require(path.join(ROOT, 'core', 'vrf.js'));

const WANT = ['AresAttributeSet', 'AresAbilitySystemComponent'];

(async () => {
  const file = process.argv[2];
  if (!file) { console.log('用法：node scripts/diag-attrs.js <file.vrf>'); return; }
  const buf = fs.readFileSync(file);
  const r = await parseVrf(buf, { debug: true, keepTypes: WANT });
  if (!r.ok) { console.log('解析失败:', r.error); return; }
  const events = (r.debug?.typeEvents || []).filter((e) => e.type === 'AresAttributeSet');
  console.log('AresAttributeSet 条数:', events.length, '| 地图:', r.info?.mapId, '| 时长:', r.info?.lengthMs);

  // 1) 汇总所有出现过的属性名，以及它们的取值是否在变
  const names = new Map(); // name -> {count, values:Set, changes}
  const perChannel = new Map(); // ch -> Map(name -> [values])
  for (const e of events) {
    const attrs = e.data?.Attributes;
    if (!Array.isArray(attrs)) continue;
    if (!perChannel.has(e.ch)) perChannel.set(e.ch, { t: [], snap: [] });
    const ch = perChannel.get(e.ch);
    ch.t.push(e.t);
    const snap = {};
    for (const a of attrs) {
      const name = String(a?.AttributeName || '');
      if (!name) continue;
      const cur = a.CurrentValue;
      if (cur === undefined || cur === null) continue;
      snap[name] = cur;
      let rec = names.get(name);
      if (!rec) { rec = { count: 0, values: new Map() }; names.set(name, rec); }
      rec.count += 1;
      rec.values.set(String(cur), (rec.values.get(String(cur)) || 0) + 1);
    }
    ch.snap.push(snap);
    if (!ch.firstKeys) ch.firstKeys = Object.keys(snap);
  }

  console.log('\n属性名（按出现次数）：');
  const rows = [...names.entries()].sort((a, b) => b[1].count - a[1].count);
  for (const [name, rec] of rows) {
    const distinct = rec.values.size;
    const sample = [...rec.values.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)
      .map(([v, n]) => `${v}×${n}`).join(' ');
    console.log(`  ${name.padEnd(34)} 出现 ${String(rec.count).padStart(4)} 次 / ${String(distinct).padStart(3)} 种取值 | ${sample}`);
  }

  // 2) 只看生命/护甲/伤害相关，逐通道打印变化轨迹
  const RE = /health|armor|damage|shield/i;
  const interesting = rows.filter(([n]) => RE.test(n)).map(([n]) => n);
  console.log('\n生命/护甲/伤害相关属性：', interesting.length ? interesting.join(', ') : '（一个都没有）');

  for (const [ch, rec] of [...perChannel.entries()].slice(0, 12)) {
    console.log(`\n-- 通道 ch=${ch}，共 ${rec.t.length} 条，属性 ${(rec.firstKeys || []).length} 项`);
    for (const name of interesting) {
      const seq = rec.snap.map((s) => (s[name] === undefined ? null : s[name]));
      if (seq.every((v) => v === null)) continue;
      const compact = [];
      for (const v of seq) {
        if (!compact.length || compact[compact.length - 1][0] !== v) compact.push([v, 1]);
        else compact[compact.length - 1][1] += 1;
      }
      console.log(`   ${name}: ${compact.map(([v, n]) => `${v}×${n}`).join(' → ')}`);
    }
  }
})();
