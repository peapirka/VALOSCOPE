'use strict';
// 端到端验证「回放 ↔ 战绩」对齐：解文件 → 算几何 → 认局 → 分析 → 简报。
// 输出对齐了哪一场（吻合率）、指标从几项涨到几项，以及每一项的值。

const fs = require('fs');
const path = require('path');
const { parseVrf } = require('../core/vrf');
const R = require('../core/replay.js');
const GEO = require('../core/replay-geo.js');
const JOIN = require('../core/replay-join.js');
const B = require('../core/brief.js');

const maps = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'assets', 'maps.json'), 'utf8')).data || [];
function mapNameOf(code) {
  if (!code) return '';
  const hit = maps.find((r) => String(r.assetPath || '').toLowerCase().includes(String(code).toLowerCase()));
  return hit ? hit.displayName : '';
}

function loadMatches() {
  const f = path.join(process.env.APPDATA || '', 'VALOSCOPE 无畏档案', 'valoscope-data.json');
  if (!fs.existsSync(f)) return [];
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  return Array.isArray(j.matches) ? j.matches : [];
}

(async () => {
  const files = process.argv.slice(2);
  const matches = loadMatches();
  console.log(`本地战绩 ${matches.length} 场（其中带回合明细 ${matches.filter((m) => (m.roundLog || []).length).length} 场）`);
  for (const file of files) {
    const parsed = await parseVrf(fs.readFileSync(file));
    if (!parsed.ok) {
      console.log(`\n${path.basename(file).slice(0, 8)}  ✗ ${parsed.error}`);
      continue;
    }
    const rep = parsed.replay;
    // 身份：这份回放的本人是 guid 末尾 1498 的那个槽位；认不出就不接
    const self = rep.moves.find((m) => String(m.guid).endsWith('1498'));
    if (!self) {
      console.log(`\n${path.basename(file).slice(0, 8)}  ✗ 没有可用身份，跳过`);
      continue;
    }
    rep.selfGuid = String(self.guid);
    rep.geo = GEO.buildGeo(rep);
    const mapName = mapNameOf(rep.meta.mapId);
    const res = JOIN.buildJoin(rep, matches, mapName);
    const name = path.basename(file).slice(0, 8);
    console.log(`\n${name}  ${mapName} · ${(rep.roundWindows || []).length} 回合 · 位置 ${rep.moves.length} 帧`);
    if (!res.ok) {
      console.log(`  对齐：未接上（${res.reason}，候选 ${res.candidates || 0} 次）`);
    } else {
      console.log(`  对齐：${res.note}`);
      console.log(`  吻合率 ${res.agreement} · 置信 ${res.confidence} · 官方 K/D/A ${res.stats.kills}/${res.stats.deaths}/${res.stats.assists} · 首杀 ${res.stats.firstKills}`);
    }
    rep.join = res.ok ? res : null;
    const view = R.analyzeReplay(rep);
    const brief = B.buildBrief(view, {});
    const filled = brief.metrics.filter((m) => m.value !== null && m.value !== undefined);
    console.log(`  指标 ${filled.length}/${brief.metrics.length} · 覆盖 ${brief.score.coverage}% · 总分 ${brief.score.value}`);
    console.log(`  ${filled.map((m) => `${m.id}=${m.value}${m.unit || ''}`).join('  ')}`);
    const empty = brief.metrics.filter((m) => m.value === null || m.value === undefined).map((m) => m.id);
    console.log(`  仍空：${empty.join(' ') || '无'}`);
    console.log(`  回合表：胜 ${brief.rounds.filter((r) => r.win === true).length} / 负 ${brief.rounds.filter((r) => r.win === false).length} / 未知 ${brief.rounds.filter((r) => r.win === null).length}`);
    console.log(`  攻防：进攻 ${brief.sides.attack.rounds} 回合（${brief.sides.attack.status}）/ 防守 ${brief.sides.defense.rounds} 回合（${brief.sides.defense.status}）`);
    console.log(`  残局：${view.clutch.available ? `${view.clutch.won}/${view.clutch.total} 次` : '无'} · 首屏「${String(brief.headline.text || '').slice(0, 40)}」`);
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
