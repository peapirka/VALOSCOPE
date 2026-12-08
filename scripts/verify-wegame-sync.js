// 端到端验证：用本机真实票据跑一次 syncBattles，检查新字段是否落位。
// 不写入用户档案，只把结果摘要写到临时文件。
const { app, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
app.setPath('userData', path.join(process.env.APPDATA, 'VALOSCOPE 无畏档案'));
app.whenReady().then(async () => {
  const out = [];
  const log = (...a) => out.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
  try {
    const file = path.join(app.getPath('userData'), 'accounts', 'local', 'valoscope-wegame-session.bin');
    const credential = JSON.parse(safeStorage.decryptString(fs.readFileSync(file)).toString('utf8'));
    const W = require('../core/wegame');
    const localAssets = {
      agents: JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'assets', 'agents.json'), 'utf8')).data || [],
      maps: JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'assets', 'maps.json'), 'utf8')).data || [],
    };
    const result = await W.syncBattles(credential, { size: 10, roundDetailLimit: 10, localAssets, accountKey: 'local' });
    log('matches', result.matches.length);
    log('battleDetails', result.battleDetails?.length);
    const m = result.matches[0];
    log('first match fields', JSON.stringify({
      id: m.id, acs: m.acs, adr: m.adr, hs: m.hs, kast: m.kast,
      firstKills: m.firstKills, plants: m.plants, defuses: m.defuses, clutch: m.clutch,
      tier: m.tier, score: m.score, season: m.season,
    }));
    log('matches with acs', result.matches.filter((x) => x.acs !== null).length);
    log('matches with hs', result.matches.filter((x) => x.hs !== null).length);
    log('matches with adr', result.matches.filter((x) => x.adr !== null).length);
    log('matches with detail', result.matches.filter((x) => x.detail?.players?.length).length);
    log('details with events', result.details.filter((x) => x.events?.length).length);
    const totalEvents = result.details.reduce((s, d) => s + (d.events?.length || 0), 0);
    log('total kill events', totalEvents);
    const A = require('../core/analytics');
    const maps = localAssets.maps;
    let mapped = 0;
    let total = 0;
    const byName = new Map(maps.map((x) => [x.displayName, x]));
    for (const d of result.details) {
      const match = result.matches.find((x) => x.id === d.id);
      const meta = byName.get(match?.map);
      if (!meta) continue;
      for (const e of d.events || []) {
        total++;
        if (A.mapPoint(e.x, e.y, meta)) mapped++;
      }
    }
    log('kill events mapped inside map', mapped + '/' + total);
    const detail = result.battleDetails?.[0]?.detail;
    log('sample player true fields', JSON.stringify(detail?.players?.[0] ? {
      name: detail.players[0].name,
      totalDamage: detail.players[0].totalDamage,
      totalHeadshots: detail.players[0].totalHeadshots,
      firstKillCount: detail.players[0].firstKillCount,
      competitiveTier: detail.players[0].competitiveTier,
      kast: detail.players[0].kast,
    } : null));
  } catch (error) {
    log('ERROR', error.stack || error.message);
  }
  fs.writeFileSync(path.join(app.getPath('temp'), 'wegame-sync-verify.txt'), out.join('\n'), 'utf8');
  console.log('written:', path.join(app.getPath('temp'), 'wegame-sync-verify.txt'));
  app.exit(0);
});
