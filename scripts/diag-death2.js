'use strict';
// 诊断：验证「角色位置流在回合中段停止 = 该角色已阵亡」这条假设。
// 逐 guid 统计每回合最后一条位置帧的时刻；若明显早于回合结束，且到下一回合
// 才恢复，就说明这个角色在该时刻消失（复活式消失 = 死亡）。
// 用法：node scripts/diag-death2.js <file.vrf>
const fs = require('node:fs');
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
    byGuid.get(m.guid).push(m.ft);
  }
  for (const list of byGuid.values()) list.sort((a, b) => a - b);
  const guids = [...byGuid.entries()].filter(([, l]) => l.length > 5000).map(([g, l]) => ({ g, n: l.length, list: l }));
  console.log('高频角色（>5000 帧）:', guids.length);
  console.log('帧率估算:', guids.map((x) => (x.n / (rep.meta.lengthMs / 1000)).toFixed(0)).join(', '), 'fps');

  let totalDeaths = 0;
  const rows = [];
  for (const w of wins) {
    const cStart = w.combatStartMs / 1000;
    const cEnd = w.endMs / 1000;
    const gone = [];
    for (const { g, list } of guids) {
      const inside = list.filter((t) => t >= cStart && t <= cEnd);
      if (!inside.length) continue;
      const last = inside[inside.length - 1];
      const early = cEnd - last;
      // 早于回合结束 4 秒以上 = 中段消失
      if (early > 4) gone.push({ g: g.slice(-6), at: last, early: early.toFixed(1), n: inside.length });
    }
    totalDeaths += gone.length;
    rows.push(`回合 ${String(w.index).padStart(2)}  中段消失 ${gone.length} 人 | ${gone.map((x) => `${x.g}@${x.at.toFixed(0)}s(+${x.early}s后死?)`).join(' ')}`);
  }
  console.log(rows.join('\n'));
  console.log('\n合计中段消失:', totalDeaths, '| 回合数:', wins.length, '| 平均每回合:', (totalDeaths / wins.length).toFixed(1));
})();
