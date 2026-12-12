// 探针：拿真实 .vrf 逐个候选变换试解，看哪一套真能把这份文件解开。
// 判据不看「没报错」，而看解出来的东西像不像真的：位置帧数量、十人槽位、地图代号、
// 坐标是否落在合理量级（|x|、|y| 在万级以内），以及「到底解出了多少种导出类型」——
// 变换算错时几乎每个 bunch 都会抛异常，只剩零星两三种能活，这个数量一眼就能分出来。
// 用法：node scripts/probe-cn-versions.js <file.vrf> [file2.vrf ...]
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const CN = require(path.join(ROOT, 'core', 'vrf-transform-cn.js'));
const { parseVrf } = require(path.join(ROOT, 'core', 'vrf.js'));

const CANDIDATES = ['13.05', '13.09', '13.10', '13.11'];

function sane(replay) {
  if (!replay) return { ok: false, why: '没有 replay' };
  const moves = (replay.moves || []).filter((m) => Number.isFinite(m.x) && Number.isFinite(m.y));
  const slots = (replay.slots || []).filter((s) => s.guid || s.subject);
  if (!moves.length) return { ok: false, why: '零位置帧' };
  let bad = 0;
  for (const m of moves) if (Math.abs(m.x) > 50000 || Math.abs(m.y) > 50000) bad += 1;
  const badRate = bad / moves.length;
  const agents = slots.filter((s) => s.agentId).length;
  return {
    ok: moves.length > 1000 && badRate < 0.05 && agents >= 8,
    why: `位置 ${moves.length} 帧 / 越界 ${(badRate * 100).toFixed(1)}% / 有英雄的槽位 ${agents} / 地图 ${replay.meta?.mapId || '?'}`,
  };
}

(async () => {
  const files = process.argv.slice(2).filter((a) => /\.vrf$/i.test(a));
  if (!files.length) { console.log('用法：node scripts/probe-cn-versions.js <file.vrf> ...'); return; }
  const origVersionOf = CN.chinaVersionOf;
  const origApply = CN.applyChinaTransform;
  for (const file of files) {
    const buf = fs.readFileSync(file);
    console.log(`\n=== ${path.basename(file)} (${(buf.length / 1048576).toFixed(0)}MB) ===`);
    for (const ver of CANDIDATES) {
      // 必须同时改两处：chinaVersionOf 管「让不让进国服分支」，
      // applyChinaTransform 内部还自己解析了分支字符串（改它才能真的换算法）
      CN.chinaVersionOf = () => ver;
      CN.applyChinaTransform = (payload, bits, seed) => origApply(payload, bits, seed, `++Ares-Core+release-china-${ver}`);
      let line = `  ${ver}: `;
      try {
        const r = await parseVrf(buf, { debug: true });
        const tc = (r.debug && r.debug.typeCounts) || {};
        const kinds = Object.keys(tc).length;
        const exports = Object.values(tc).reduce((a, b) => a + b, 0);
        const verdict = sane(r.replay);
        line += r.ok
          ? `${verdict.ok ? '✅ 解开' : '⚠️ 解出但不像真的'} — ${verdict.why} · 导出 ${kinds} 类/${exports} 条`
          : `❌ ${r.error} · 导出 ${kinds} 类/${exports} 条`;
      } catch (err) {
        line += `💥 ${err.message}`;
      }
      console.log(line);
    }
  }
  CN.chinaVersionOf = origVersionOf;
  CN.applyChinaTransform = origApply;
})();

