'use strict';
// 对本地每一份可解回放跑一遍分析，统计指标填充率，确认「7/22」不是单文件偶然。
const fs = require('fs');
const path = require('path');
const { parseVrf } = require('../core/vrf');
const R = require('../core/replay.js');
const GEO = require('../core/replay-geo.js');
const B = require('../core/brief.js');

const DIR = process.argv[2];
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.vrf')).sort();

(async () => {
  const rows = [];
  for (const f of files) {
    const full = path.join(DIR, f);
    let parsed;
    try {
      parsed = await parseVrf(fs.readFileSync(full));
    } catch (e) {
      rows.push({ f, ok: false, why: 'parse-exception' });
      continue;
    }
    if (!parsed.ok) {
      rows.push({ f, ok: false, why: String(parsed.error || '').slice(0, 40) });
      continue;
    }
    const rep = parsed.replay;
    const byGuid = new Map();
    for (const m of rep.moves) {
      if (!byGuid.has(m.guid)) byGuid.set(m.guid, 0);
      byGuid.set(m.guid, byGuid.get(m.guid) + 1);
    }
    const top = [...byGuid.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
    if (!top.length) {
      rows.push({ f, ok: false, why: 'no-moves' });
      continue;
    }
    // 用帧数最多的角色当本人（只统计指标可用性，与身份无关）
    rep.selfGuid = String(top[0][0]);
    try {
      rep.geo = GEO.buildGeo(rep);
    } catch (e) {
      rows.push({ f, ok: false, why: 'geo-fail ' + String(e.message).slice(0, 30) });
      continue;
    }
    const view = R.analyzeReplay(rep);
    const brief = B.buildBrief(view, {});
    const filled = brief.metrics.filter((m) => m.value !== null && m.value !== undefined);
    rows.push({
      f,
      ok: true,
      ver: rep.meta.version,
      rounds: view.rounds.length,
      engage: view.aim.samples,
      deaths: (view.geo.deaths || []).length,
      filled: filled.length,
      total: brief.metrics.length,
      ids: filled.map((m) => m.id).join(','),
      score: brief.score.value,
      cov: brief.score.coverage,
    });
  }

  let parseOk = 0;
  let metricOk = 0;
  for (const r of rows) {
    if (!r.ok) {
      console.log(`${r.f.slice(0, 8)}  ✗ ${r.why}`);
      continue;
    }
    parseOk += 1;
    if (r.filled === 7 && r.ids === 'D01,D02,D03,D05,D07,D08,D20') metricOk += 1;
    console.log(
      `${r.f.slice(0, 8)}  ✅ ${String(r.ver).padEnd(6)} ${String(r.rounds).padStart(2)} 回合 ${String(r.engage).padStart(3)} 交火 ${String(r.deaths).padStart(3)} 阵亡  指标 ${r.filled}/${r.total}  覆盖 ${r.cov}%  分 ${r.score}`
    );
    console.log(`           ${r.ids}`);
  }
  console.log('');
  console.log(`可解 ${parseOk} / ${rows.length}；指标组合完全一致（同样 7 项）${metricOk} / ${parseOk}`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
