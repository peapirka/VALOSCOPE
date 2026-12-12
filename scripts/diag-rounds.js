// 诊断：把「回合边界 / 伤害属性 / 购买 / 炸弹状态」这几类导出逐条捞出来，
// 看它们到底带不带可用的世界状态。
// 目的：找一条不依赖 InputEventData 的路 —— 那份输入事件的位布局至今没解出来，
// 但回合、击杀、经济未必非得从输入事件里来。
// 用法：node scripts/diag-rounds.js <file.vrf>
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const { parseVrf } = require(path.join(ROOT, 'core', 'vrf.js'));

const WANT = [
  'ClientGamePhaseEnded',
  'AresAttributeSet',
  'PurchasedItemComponent',
  'TimedBomb',
  'EquipmentChargeComponent',
  'BaseReplayPlayerState',
  'AresAbilitySystemComponent',
  'BombTeamComponent',
];

function brief(v, depth = 0) {
  if (v === null || v === undefined) return String(v);
  if (typeof v !== 'object') return typeof v === 'string' ? JSON.stringify(v.slice(0, 30)) : String(v);
  if (depth > 2) return '…';
  if (Array.isArray(v)) return `[${v.length}× ${v.length ? brief(v[0], depth + 1) : ''}]`;
  const keys = Object.keys(v).slice(0, 8);
  return `{${keys.map((k) => `${k}:${brief(v[k], depth + 1)}`).join(',')}}`;
}

(async () => {
  const file = process.argv[2];
  if (!file) { console.log('用法：node scripts/diag-rounds.js <file.vrf>'); return; }
  const buf = fs.readFileSync(file);
  const r = await parseVrf(buf, { debug: true, keepTypes: WANT });
  console.log('ok:', r.ok, '| 分支:', r.info?.branch || '?', '| 地图:', r.info?.mapId || '?', '| 时长ms:', r.info?.lengthMs);
  if (!r.debug) { console.log('无 debug 输出'); return; }
  const events = r.debug.typeEvents || [];
  const byType = new Map();
  for (const e of events) {
    if (!byType.has(e.type)) byType.set(e.type, []);
    byType.get(e.type).push(e);
  }
  for (const type of WANT) {
    const list = byType.get(type) || [];
    console.log(`\n===== ${type} ×${list.length}`);
    if (!list.length) continue;
    // 时间范围
    const times = list.map((e) => e.t).filter((x) => x > 0);
    if (times.length) {
      console.log(`  帧时间 ${Math.min(...times).toFixed(1)}s .. ${Math.max(...times).toFixed(1)}s`);
    }
    // 前 4 条完整结构
    for (const e of list.slice(0, 4)) {
      console.log(`  [t=${e.t.toFixed(2)} ch=${e.ch}] ${JSON.stringify(e.data).slice(0, 420)}`);
    }
    // 全部去重后的键集合，用来判断有没有可用的枚举字段
    const keySet = new Set();
    for (const e of list) if (e.data && typeof e.data === 'object') Object.keys(e.data).forEach((k) => keySet.add(k));
    console.log('  出现的字段：', [...keySet].join(', '));
    // 若某个字段取值种类很少，多半是枚举，值得看分布
    for (const k of keySet) {
      const vals = new Map();
      for (const e of list) {
        const v = e.data?.[k];
        if (v === undefined || v === null || typeof v === 'object') continue;
        vals.set(String(v), (vals.get(String(v)) || 0) + 1);
      }
      if (vals.size && vals.size <= 12) {
        console.log(`    ${k} 取值分布：`, [...vals.entries()].sort((a, b) => b[1] - a[1]).map(([v, n]) => `${v}×${n}`).join(' '));
      }
    }
    if (type === 'ClientGamePhaseEnded' && list.length) {
      const seq = list.map((e) => `${e.t.toFixed(0)}s:${brief(e.data?.OldPhase)}`).join(' | ');
      console.log('  相位序列：', seq.slice(0, 900));
    }
  }
})();
