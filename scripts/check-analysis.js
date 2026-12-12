'use strict';
const fs = require('node:fs');
const { parseVrf } = require('../core/vrf');
const R = require('../core/replay');
const { buildBrief } = require('../core/brief');

(async () => {
  const file = process.argv[2];
  const slot = Number(process.argv[3] || 0);
  const p = await parseVrf(fs.readFileSync(file));
  if (!p.ok) { console.log('解析失败', p.error, p.hint); return; }
  const s = p.replay.slots[slot];
  p.replay.selfGuid = s.guid;
  p.replay.selfSlot = slot;
  p.replay.meta.agent = s.agentLabel || s.agent;
  console.log(`视角：slot ${slot} ${s.agentLabel || s.agent} guid ${s.guid}`);
  const a = R.analyzeReplay(p.replay);
  console.log('analysis 顶层键:', Object.keys(a).join(','));
  console.log('samples:', JSON.stringify(a.samples));
  console.log('rounds:', (a.rounds || []).length);
  console.log('shots:', (a.shots || []).length, 'kills:', (a.kills || []).length, 'deaths:', (a.deaths || []).length);
  const m = a.metrics || [];
  console.log(`指标 ${m.length} 条：`);
  for (const x of m) console.log('   ', x.id || x.key, '=', x.value, x.unit || '');
  try {
    const b = buildBrief(a, {});
    console.log('brief.headline:', b.headline);
    console.log('brief.score:', b.score, 'topIssue:', b.topIssue && b.topIssue.id);
    console.log('missing:', JSON.stringify(b.missing));
  } catch (e) { console.log('buildBrief 失败:', e.message); }
})();
