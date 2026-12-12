'use strict';
// 逐项对照：演示数据能出的指标 vs 真实国服回放能出的指标。
// 输出一张表，用于回答「演示里的功能到底实现了多少」。

const fs = require('fs');
const path = require('path');
const { parseVrf } = require('../core/vrf');
const R = require('../core/replay.js');
const GEO = require('../core/replay-geo.js');
const B = require('../core/brief.js');
const DEMO = require('../core/replay-demo.js');

function summarize(tag, view, brief) {
  const rows = new Map();
  for (const m of brief.metrics) {
    rows.set(m.id, { label: m.label, value: m.value, unit: m.unit });
  }
  const aux = {
    aimSamples: view.aim ? view.aim.samples : 0,
    kills: view.samples.kills,
    damage: view.samples.damage,
    rounds: view.rounds.length,
    clutches: view.clutch ? (view.clutch.total || 0) : 0,
    economyRounds: view.economy ? (view.economy.rounds || []).length : 0,
    utility: view.utility && view.utility.used !== null ? view.utility.used : null,
    sides: brief.sides && brief.sides.attack && brief.sides.attack.rounds ? brief.sides.attack.rounds : 0,
    score: brief.score.value,
    coverage: brief.score.coverage,
    radar: (brief.score.parts || []).filter((p) => p.score !== null && p.score !== undefined).length,
  };
  return { tag, rows, aux };
}

(async () => {
  const demoRaw = DEMO.buildDemoReplay();
  const demoView = R.analyzeReplay(demoRaw);
  const demoBrief = B.buildBrief(demoView, {});
  const demo = summarize('demo', demoView, demoBrief);

  const file = process.argv[2];
  const parsed = await parseVrf(fs.readFileSync(file));
  const rep = parsed.replay;
  // 用已知槽位（这份回放本人是 1498 结尾的那个 guid）
  const selfGuid = String(rep.moves.find((m) => String(m.guid).endsWith('1498')).guid);
  rep.selfGuid = selfGuid;
  rep.geo = GEO.buildGeo(rep);
  const realView = R.analyzeReplay(rep);
  const realBrief = B.buildBrief(realView, {});
  const real = summarize('real', realView, realBrief);

  const keys = [...demo.rows.keys()];
  console.log('ID\t指标\t演示\t真实');
  let okCount = 0;
  for (const k of keys) {
    const d = demo.rows.get(k);
    const r = real.rows.get(k);
    const dv = d.value === null || d.value === undefined ? '—' : `${d.value}${d.unit || ''}`;
    const rv = r && r.value !== null && r.value !== undefined ? `${r.value}${r.unit || ''}` : '—';
    const ok = r && r.value !== null && r.value !== undefined;
    if (ok) okCount += 1;
    console.log(`${k}\t${r ? r.label : '?'}\t${dv}\t${rv}\t${ok ? '有' : '空'}`);
  }
  console.log('');
  console.log(`指标项：演示 ${keys.length} 项，真实出数 ${okCount} 项 (${Math.round((okCount / keys.length) * 100)}%)`);
  console.log('演示 aux', JSON.stringify(demo.aux));
  console.log('真实 aux', JSON.stringify(real.aux));
  console.log('真实 basis', realView.basis, '| 演示 basis', demoView.basis || 'shots');
  console.log('演示总分维度', (demoBrief.score.parts || []).map((p) => `${p.label}=${p.score}`).join(' '));
  console.log('真实总分维度', (realBrief.score.parts || []).map((p) => `${p.label}=${p.score}`).join(' '));
  console.log('演示 headline', JSON.stringify(demoBrief.headline).slice(0, 200));
  console.log('真实 headline', JSON.stringify(realBrief.headline).slice(0, 200));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
