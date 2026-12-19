// 用真实存档验证新 ACS 口径：对每场 resolveAcs，统计来源分布与数值范围。
const fs = require('node:fs');
const path = require('node:path');
const ACS = require('../core/acs');

const file = path.join(process.env.APPDATA, 'VALOSCOPE 无畏档案', 'accounts', 'local', 'valoscope-data.json');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const matches = data.matches || [];
const bySource = {};
let bad = 0;
for (const m of matches) {
  const r = ACS.resolveAcs(m);
  bySource[r.source] = (bySource[r.source] || 0) + 1;
  // null 是合法的"数据不足留空"，不算异常；只把真正的非法数值当异常。
  const invalid = r.acs !== null && (!Number.isFinite(r.acs) || r.acs < 0 || r.acs > 1000);
  if (invalid) bad += 1;
  if (m.roundLog && m.roundLog.length && r.source === 'legacy-rounds') {
    // 抽样打印前几场
    if (bySource['legacy-rounds'] <= 5) {
      console.log(`${m.map} 旧ACS=${m.acs} 新ACS=${r.acs} source=${r.source} rounds=${r.rounds}`);
    }
  }
}
console.log('\n=== 来源分布 ===');
console.log(JSON.stringify(bySource, null, 2));
console.log('总场次:', matches.length, '异常值:', bad);
const acsVals = matches.map((m) => ACS.resolveAcs(m).acs).filter((v) => Number.isFinite(v));
console.log('新 ACS 范围:', Math.min(...acsVals), '-', Math.max(...acsVals));
console.log('算术平均:', ACS.averageAcs(matches.map((m) => ({ acs: ACS.resolveAcs(m).acs }))).toFixed(1));
