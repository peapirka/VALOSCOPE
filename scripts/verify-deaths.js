'use strict';
// 验证：用「已同步的真实战绩（每回合死亡）」去核对「位置流中断 = 阵亡」这条推断，
// 同时验证「按阵亡模式认人」是否可行。
// 用法：node scripts/verify-deaths.js <file.vrf>
const fs = require('node:fs');
const path = require('node:path');
const { parseVrf } = require('../core/vrf');

const file = process.argv[2];

(async () => {
  const r = await parseVrf(fs.readFileSync(file));
  if (!r.ok) { console.log('解析失败', r.error); return; }
  const rep = r.replay;
  const wins = rep.roundWindows || [];
  const byGuid = new Map();
  for (const m of rep.moves) {
    if (!byGuid.has(m.guid)) byGuid.set(m.guid, []);
    byGuid.get(m.guid).push(m);
  }
  for (const l of byGuid.values()) l.sort((a, b) => a.ft - b.ft);
  const guids = [...byGuid.entries()].filter(([, l]) => l.length > 5000).map(([g, l]) => ({ g, l }));

  const pat = new Map(); // guid -> '0101..'
  const deathTimes = new Map();
  for (const { g, l } of guids) {
    let s = '';
    for (const w of wins) {
      const c0 = w.combatStartMs / 1000, c1 = w.endMs / 1000;
      const inside = l.filter((m) => m.ft >= c0 && m.ft < c1);
      let died = false, at = null;
      if (inside.length && c1 - inside[inside.length - 1].ft > 4) { died = true; at = inside[inside.length - 1].ft; }
      s += died ? '1' : '0';
      if (died) deathTimes.set(`${g}|${w.index}`, at);
    }
    pat.set(g, s);
  }
  console.log('回放回合数', wins.length);

  // 真值
  const store = path.join(process.env.APPDATA || '', 'VALOSCOPE 无畏档案', 'valoscope-data.json');
  let truth = null;
  if (fs.existsSync(store)) {
    const j = JSON.parse(fs.readFileSync(store, 'utf8'));
    const cands = (j.matches || []).filter((m) => (m.roundLog || []).length === wins.length);
    for (const m of cands) {
      const t = m.roundLog.map((x) => (Number(x.deaths) > 0 ? '1' : '0')).join('');
      const score = [...pat.values()].reduce((acc, p) => {
        let same = 0;
        for (let i = 0; i < Math.min(p.length, t.length); i += 1) if (p[i] === t[i]) same += 1;
        return Math.max(acc, same);
      }, 0);
      if (!truth || score > truth.score) truth = { m, t, score };
    }
  }
  if (!truth) { console.log('本机没有可对照的同步战绩'); return; }
  console.log(`对照场次：${truth.m.map} ${new Date(truth.m.startedAt).toISOString().slice(0, 16)}  ${truth.m.kills}/${truth.m.deaths}`);
  console.log('真值死亡  :', truth.t);
  console.log('真值击杀  :', truth.m.roundLog.map((x) => Number(x.kills) || 0).join(''));
  console.log('真值攻/守 :', truth.m.roundLog.map((x) => Number(x.is_attack) || 0).join(''));
  const rows = [...pat.entries()].map(([g, p]) => {
    let same = 0;
    for (let i = 0; i < Math.min(p.length, truth.t.length); i += 1) if (p[i] === truth.t[i]) same += 1;
    return { g, p, same };
  }).sort((a, b) => b.same - a.same);
  console.log('\n各槽位死亡模式（按与真值一致位数排序）：');
  for (const row of rows) console.log(`  ${row.g.slice(-6)}  ${row.p}  一致 ${row.same}/${wins.length}`);
})();
