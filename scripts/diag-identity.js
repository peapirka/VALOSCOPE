'use strict';
// 身份绑定诊断：把「谁是我」的所有可能线索一次打全。
// 目标：找出能把 ShooterCharacterNetGuid 绑到 subject/账号的那条字段。
const fs = require('node:fs');
const { parseVrf } = require('../core/vrf');

(async () => {
  const file = process.argv[2];
  const t0 = Date.now();
  const p = await parseVrf(fs.readFileSync(file), { debug: true });
  console.log(`解析 ${Date.now() - t0}ms ok=${p.ok}`);
  const rp = p.replay;
  if (!rp) { console.log('no data', p.error); return; }
  const moves = rp.moves || [];
  console.log(`总帧 ${moves.length}`);
  // 按 guid 聚合
  const by = new Map();
  for (const m of moves) {
    const k = String(m.guid);
    if (!by.has(k)) by.set(k, { n: 0, view: 0, first: m.t, last: m.t, ch: new Set() });
    const e = by.get(k);
    e.n += 1;
    if (m.yaw !== null && m.yaw !== undefined) e.view += 1;
    e.first = Math.min(e.first, m.t);
    e.last = Math.max(e.last, m.t);
    if (m.ch !== undefined) e.ch.add(m.ch);
  }
  console.log(`不同角色 guid：${by.size}`);
  const rows = [...by.entries()].map(([g, e]) => ({ guid: g, n: e.n, view: e.view, first: e.first, last: e.last }));
  rows.sort((a, b) => b.view - a.view);
  for (const r of rows) console.log(`  ${r.guid}  帧${r.n}  视角${r.view}  t=${r.first}..${r.last}`);
  console.log(`视角帧占比：${rows.filter((r) => r.view > 0).length} 个角色带视角`);
  console.log('players:', JSON.stringify(rp.players || [], null, 1).slice(0, 1500));
  console.log('meta:', JSON.stringify(rp.meta));
  for (const k of ['shots', 'kills', 'damage', 'abilities', 'economy', 'bomb', 'rounds']) {
    console.log(`${k}: ${(rp[k] || []).length}`);
  }
  if ((rp.shots || [])[0]) console.log('shot sample:', JSON.stringify(rp.shots[0]).slice(0, 500));
  if ((rp.kills || [])[0]) console.log('kill sample:', JSON.stringify(rp.kills[0]).slice(0, 500));
})();
