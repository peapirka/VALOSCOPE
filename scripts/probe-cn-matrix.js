// 矩阵探针：解码族 × 常数三件套，共 16 组，在一份真实回放上看哪组能把它解开。
// 判断依旧看客观结果：解出的导出类型数量、位置帧数、十人槽位——不是「没报错」。
// 用法：node scripts/probe-cn-matrix.js <file.vrf>
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const CN = require(path.join(ROOT, 'core', 'vrf-transform-cn.js'));
const { parseVrf } = require(path.join(ROOT, 'core', 'vrf.js'));

const FAMILIES = CN.decoderFamilies;
const CONSTANTS = CN.constantSets;

(async () => {
  const file = process.argv[2];
  if (!file) { console.log('用法：node scripts/probe-cn-matrix.js <file.vrf>'); return; }
  const buf = fs.readFileSync(file);
  const origApply = CN.applyChinaTransform;
  const origVersionOf = CN.chinaVersionOf;
  CN.chinaVersionOf = () => '13.99'; // 只为让国服分支接管，真正的算法由 applyChinaTransform 换成组合
  console.log(`=== ${path.basename(file)} ===`);
  const rows = [];
  for (const fam of FAMILIES) {
    for (const cst of CONSTANTS) {
      CN.applyChinaTransform = (payload, bits, seed) => CN.applyWithSpec(payload, bits, seed, fam, cst);
      let kinds = 0;
      let exports = 0;
      let moveCount = 0;
      let slots = 0;
      let ok = false;
      try {
        const r = await parseVrf(buf, { debug: true });
        const tc = (r.debug && r.debug.typeCounts) || {};
        kinds = Object.keys(tc).length;
        exports = Object.values(tc).reduce((a, b) => a + b, 0);
        ok = Boolean(r.ok);
        moveCount = r.replay ? (r.replay.moves || []).length : 0;
        slots = r.replay ? (r.replay.slots || []).filter((s) => s.agentId).length : 0;
      } catch (err) {
        kinds = -1;
      }
      rows.push({ fam, cst, kinds, exports, ok, moveCount, slots });
      console.log(`  族 ${fam} / 常数 ${cst}: ${ok ? '✅' : kinds === -1 ? '💥' : '  '} 导出 ${kinds} 类/${exports} 条 · 位置 ${moveCount} 帧 · 槽位 ${slots}`);
    }
  }
  CN.applyChinaTransform = origApply;
  CN.chinaVersionOf = origVersionOf;
  const best = rows.filter((r) => r.ok).sort((a, b) => b.moveCount - a.moveCount)[0];
  console.log(best ? `\n最佳：族 ${best.fam} / 常数 ${best.cst}（位置 ${best.moveCount} 帧）` : '\n没有一组能解开。');
})();
