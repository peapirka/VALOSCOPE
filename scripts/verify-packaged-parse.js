// 产物级验证：从打包后的 app.asar 里直接 require 解析器，解开真实回放。
// 只读不写，不改任何业务状态——目的是证明「装出来的这一版」真能解析，而不是源码能。
// 用法：env -u ELECTRON_RUN_AS_NODE npx electron scripts/verify-packaged-parse.js [ver]
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu');

const ROOT = path.join(__dirname, '..');
const VER = process.argv.find((a) => /^v\d+\.\d+\.\d+$/.test(a)) || '';
const ASAR = path.join(ROOT, 'dist', VER || 'v1.39.0', 'win-unpacked', 'resources', 'app.asar');
const DIR = 'E:/WeGameApps/rail_apps/无畏契约（异变轮战上线） (2001715)/live/ShooterGame/Saved/Demos';
const FILES = [
  'd0626c16-3b88-413c-a86c-df391f142c8b.vrf', // 13.11
  '3718e203-d84d-40e7-a3cf-d3b186292256.vrf', // 13.09
  '9f03d4b1-e1c2-47de-bafa-fd560315a8c2.vrf', // 13.10
  '0feeb297-a34f-4a96-8e95-49d2138a1509.vrf', // 13.08（预期失败）
];

app.whenReady().then(async () => {
  console.log('asar:', ASAR, fs.existsSync(ASAR) ? '存在' : '缺失');
  const { parseVrf } = require(path.join(ASAR, 'core', 'vrf.js'));
  const analytics = require(path.join(ASAR, 'core', 'analytics.js'));
  const calib = JSON.parse(fs.readFileSync(path.join(ASAR, 'assets', 'world-calib.json'), 'utf8')).maps;
  console.log('已标定地图:', Object.keys(calib).length, '张');

  for (const name of FILES) {
    const file = path.join(DIR, name);
    if (!fs.existsSync(file)) { console.log(name.slice(0, 8), '文件不存在，跳过'); continue; }
    const r = await parseVrf(fs.readFileSync(file));
    if (!r.ok) {
      console.log(`${name.slice(0, 8)} ❌ ${r.error}`);
      continue;
    }
    const rep = r.replay;
    const agents = (rep.slots || []).filter((s) => s.agentId).length;
    // 顺手验一次投影：拿一个停留簇走标定变换，看能不能落在 0..1
    const cells = (rep.positions && rep.positions.cells) || [];
    const maps = JSON.parse(fs.readFileSync(path.join(ASAR, 'assets', 'maps.json'), 'utf8')).data || [];
    const row = maps.find((m) => new RegExp(`/Maps/${rep.meta.mapId}/`, 'i').test(m.assetPath || ''));
    const c = row && calib[row.uuid];
    // 用真实位置探一次投影：取位置帧最多的那个角色的中位数坐标
    const byGuid = new Map();
    for (const m of rep.moves) byGuid.set(m.guid, (byGuid.get(m.guid) || 0) + 1);
    const topGuid = [...byGuid.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const own = rep.moves.filter((m) => m.guid === topGuid);
    const med = (key) => {
      const arr = own.map((m) => m[key]).filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
      return arr.length ? arr[Math.floor(arr.length / 2)] : 0;
    };
    const pt = row && c ? analytics.worldPoint(med('x'), med('y'), row, c) : null;
    console.log(`${name.slice(0, 8)} ✅ 版本 ${rep.meta.version} · 位置 ${rep.moves.length} 帧 · 槽位 ${agents} · 地图 ${rep.meta.mapId} · 标定 ${c ? c.orientation + ' ' + c.calloutHit + '/' + c.calloutTotal : '无'} · 投影 ${pt ? pt.x.toFixed(3) + ',' + pt.y.toFixed(3) : '无'}`);
    // 几何层：产物里也得能算出阵亡与交火，不然「能解析」和「有分析」是两回事。
    // 这里随便取帧数最多的角色当「我」，只为验证链路通，不对外报数。
    try {
      const GEO = require(path.join(ASAR, 'core', 'replay-geo.js'));
      const R = require(path.join(ASAR, 'core', 'replay.js'));
      rep.selfGuid = String(topGuid);
      rep.geo = GEO.buildGeo(rep);
      const view = R.analyzeReplay(rep);
      console.log(`         几何：阵亡 ${(rep.geo.deaths || []).length} · 交火 ${view.aim.samples} 段 · 回合 ${view.rounds.length} · 头线 ${view.aim.headLineRate ?? '—'}% · 首死 ${view.contact.firstDeaths}/${view.contact.rounds} · basis=${view.basis}`);
    } catch (error) {
      console.log('         ❌ 几何层失败:', String(error && error.message || error).slice(0, 160));
    }
  }
  app.quit();
});
