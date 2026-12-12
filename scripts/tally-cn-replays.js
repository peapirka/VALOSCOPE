// 逐个跑本地国服回放，统计「现在到底能解开多少份」——发版前必须看这张表。
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const { parseVrf } = require(path.join(ROOT, 'core', 'vrf.js'));

const DIR = 'E:/WeGameApps/rail_apps/无畏契约（异变轮战上线） (2001715)/live/ShooterGame/Saved/Demos';

(async () => {
  const files = fs.readdirSync(DIR).filter((f) => /\.vrf$/i.test(f)).sort();
  const rows = [];
  for (const f of files) {
    const r = await parseVrf(fs.readFileSync(path.join(DIR, f)));
    const v = (r.info && r.info.version) || ((/release-china-([\d.]+)/.exec((r.hint || '')) || [])[1] || '?');
    rows.push({
      file: f.slice(0, 8),
      version: v,
      ok: r.ok,
      moves: r.replay ? (r.replay.moves || []).length : 0,
      slots: r.replay ? (r.replay.slots || []).filter((s) => s.agentId).length : 0,
      map: (r.replay && r.replay.meta && r.replay.meta.mapId) || '',
    });
    const tag = r.ok ? '✅' : '❌';
    console.log(`${f.slice(0, 8)} ${String(v).padEnd(6)} ${tag} ${r.ok ? `位置 ${rows[rows.length - 1].moves} 帧 · 槽位 ${rows[rows.length - 1].slots} · 地图 ${rows[rows.length - 1].map}` : '解不出'}`);
  }
  const byVer = new Map();
  for (const r of rows) {
    const k = r.version;
    const o = byVer.get(k) || { ok: 0, total: 0 };
    o.total += 1;
    if (r.ok) o.ok += 1;
    byVer.set(k, o);
  }
  console.log('\n按版本：');
  for (const [k, o] of [...byVer.entries()].sort()) console.log(`  ${k}: ${o.ok}/${o.total} 可解`);
  const ok = rows.filter((r) => r.ok).length;
  console.log(`\n合计 ${ok}/${rows.length} 份可解`);
})();
