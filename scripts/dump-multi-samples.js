// 批量导出国服回放的本人位置采样（用于验证「世界坐标 → 小地图」的朝向是否跨图一致）
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'promo', 'shots', '_samples.json');
const DIR = 'E:/WeGameApps/rail_apps/无畏契约（异变轮战上线） (2001715)/live/ShooterGame/Saved/Demos';

const { parseVrf } = require(path.join(ROOT, 'core', 'vrf.js'));

(async () => {
  const files = process.argv.slice(2).filter((a) => /\.vrf$/i.test(a));
  const list = files.length ? files : fs.readdirSync(DIR).filter((f) => /\.vrf$/i.test(f)).slice(0, 6).map((f) => path.join(DIR, f));
  const out = [];
  for (const f of list) {
    try {
      const parsed = await parseVrf(fs.readFileSync(f));
      if (!parsed.ok) { console.log(path.basename(f), '解析失败'); continue; }
      const replay = parsed.replay;
      const byGuid = new Map();
      for (const m of replay.moves) byGuid.set(m.guid, (byGuid.get(m.guid) || 0) + 1);
      const best = replay.slots.slice().sort((a, b) => (byGuid.get(b.guid) || 0) - (byGuid.get(a.guid) || 0))[0];
      const mine = replay.moves.filter((m) => m.guid === best.guid && Number.isFinite(m.x) && Number.isFinite(m.y));
      const step = Math.max(1, Math.ceil(mine.length / 4000));
      const sample = [];
      for (let i = 0; i < mine.length; i += step) sample.push([Math.round(mine[i].x), Math.round(mine[i].y)]);
      console.log(path.basename(f), '| map:', replay.meta.mapId, '| 帧:', mine.length, '| 采样:', sample.length);
      out.push({ file: path.basename(f), mapId: replay.meta.mapId, sample });
    } catch (err) {
      console.log(path.basename(f), 'ERROR', err.message);
    }
  }
  fs.writeFileSync(OUT, JSON.stringify(out), 'utf8');
  console.log('WROTE', OUT);
})();
