'use strict';
// 全量统计：每份可解回放能对齐到战绩的有几份、对齐后指标从几项涨到几项。
// 身份不靠猜：对十个角色逐个试指纹，取吻合率最高的那个（这正是「认人」该用的证据）。

const fs = require('fs');
const path = require('path');
const { parseVrf } = require('../core/vrf');
const R = require('../core/replay.js');
const GEO = require('../core/replay-geo.js');
const JOIN = require('../core/replay-join.js');
const B = require('../core/brief.js');

const DIR = process.argv[2];
const maps = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'assets', 'maps.json'), 'utf8')).data || [];
const mapNameOf = (code) => {
  const hit = maps.find((r) => String(r.assetPath || '').toLowerCase().includes(String(code || '').toLowerCase()));
  return hit ? hit.displayName : '';
};
const dataFile = path.join(process.env.APPDATA || '', 'VALOSCOPE 无畏档案', 'valoscope-data.json');
const matches = fs.existsSync(dataFile) ? JSON.parse(fs.readFileSync(dataFile, 'utf8')).matches || [] : [];

(async () => {
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.vrf')).sort();
  let parsedOk = 0;
  let joined = 0;
  let before = 0;
  let after = 0;
  for (const f of files) {
    const p = await parseVrf(fs.readFileSync(path.join(DIR, f)));
    const name = f.slice(0, 8);
    if (!p.ok) {
      console.log(`${name}  ✗ ${String(p.error || '').slice(0, 30)}`);
      continue;
    }
    parsedOk += 1;
    const rep = p.replay;
    const mapName = mapNameOf(rep.meta.mapId);
    const top = rep.moves.reduce((a, m) => { a.set(String(m.guid), (a.get(String(m.guid)) || 0) + 1); return a; }, new Map());
    const guids = [...top.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([g]) => g);
    if (!guids.length) { console.log(`${name}  ✗ 没有位置帧`); continue; }

    // 几何只算一次；身份靠指纹在十个角色里选
    rep.selfGuid = guids[0];
    rep.geo = GEO.buildGeo(rep);
    const winIdx = (rep.geo.survival.byRound || []).map((r) => r.round);
    let best = null;
    for (const g of guids) {
      const dead = new Set(rep.geo.deaths.filter((d) => String(d.guid) === g).map((d) => d.round));
      const probe = {
        roundWindows: rep.roundWindows,
        geo: { ok: true, survival: { byRound: winIdx.map((i) => ({ round: i, selfDied: dead.has(i), startMs: 0 })) } },
      };
      const res = JOIN.buildJoin(probe, matches, mapName);
      if (res.ok && (!best || res.agreement > best.agreement)) best = { ...res, guid: g };
    }

    rep.selfGuid = best ? best.guid : guids[0];
    rep.geo = best ? GEO.buildGeo(rep) : rep.geo;
    rep.join = best || null;

    const noJoinView = R.analyzeReplay(Object.assign({}, rep, { join: null }));
    const noJoinBrief = B.buildBrief(noJoinView, {});
    const withJoinView = R.analyzeReplay(rep);
    const withJoinBrief = B.buildBrief(withJoinView, {});

    before += noJoinBrief.metrics.length;
    after += withJoinBrief.metrics.length;
    if (best) joined += 1;

    console.log(`${name}  ${mapName} · ${(rep.roundWindows || []).length} 回合 · ${best ? `对齐 ${best.stats.kills}/${best.stats.deaths} 吻合 ${Math.round(best.agreement * 100)}%` : '未对齐'} · 指标 ${noJoinBrief.metrics.length} → ${withJoinBrief.metrics.length} · 覆盖 ${noJoinBrief.score.coverage}% → ${withJoinBrief.score.coverage}%`);
  }
  console.log('');
  console.log(`可解 ${parsedOk} / ${files.length}；对齐成功 ${joined} / ${parsedOk}`);
  console.log(`指标合计（分母 22 项 × ${parsedOk} 份）：未对齐 ${before} → 对齐后 ${after}，平均 ${(after / parsedOk).toFixed(1)} 项/份`);
})().catch((e) => { console.error(e); process.exit(1); });
