// 探测 GetBattleList / GetBattleReport 是否能按赛幕或游标翻出更早对局。
const { app, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
app.setPath('userData', path.join(process.env.APPDATA, 'VALOSCOPE 无畏档案'));
app.whenReady().then(async () => {
  const out = [];
  const log = (...a) => out.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x, null, 2))).join(' '));
  const file = path.join(app.getPath('userData'), 'accounts', 'local', 'valoscope-wegame-session.bin');
  const credential = JSON.parse(safeStorage.decryptString(fs.readFileSync(file)).toString('utf8'));
  const W = require('../core/wegame');
  const post = async (name, body) => {
    try { return await W.apiPost(credential, `wegame.pallas.game.ValBattle/${name}`, body, { accountKey: 'local' }); }
    catch (e) { log(name, 'ERROR', e.message); return null; }
  };
  const role = await post('GetRoleInfo', {});
  const subject = role?.role_info?.subject || role?.subject;
  const seasons = await W.loadSeasons();
  log('seasons', seasons.map((s) => ({ sid: s.sid, name: s.name })));

  // 1) GetBattleList 带 sid / seasonId
  for (const key of ['sid', 'seasonId']) {
    for (const season of seasons.slice(0, 4)) {
      const r = await post('GetBattleList', { subject, queueID: 'competitive', size: 10, [key]: season.sid });
      const times = (r?.battles || []).map((b) => b.dtEventTime);
      log(`list ${key}=${season.name}`, 'count', times.length, 'range', times[0], times.at(-1));
    }
  }
  // 2) 各种 after 取值
  const list = await post('GetBattleList', { subject, queueID: 'competitive', size: 10 });
  log('list top keys', Object.keys(list || {}));
  log('list non-battle values', JSON.stringify(Object.fromEntries(Object.entries(list || {}).filter(([k]) => k !== 'battles' && k !== 'result')), null, 2));
  const last = list?.battles?.at(-1);
  log('last battle', JSON.stringify(last, null, 2).slice(0, 2000));
  for (const after of [last?.apEventId, last?.gameStartMillis, '10', '0', '']) {
    const r = await post('GetBattleList', { subject, queueID: 'competitive', size: 10, after });
    log('after', JSON.stringify(after), 'count', r?.battles?.length, 'first', r?.battles?.[0]?.dtEventTime);
  }
  // 3) GetBattleReport 原始字段，看是否有对局明细数组
  const season = seasons[0];
  const report = await post('GetBattleReport', { sid: season.sid, queueID: 'competitive', subject });
  log('report top keys', Object.keys(report || {}));
  log('report raw', JSON.stringify(report, null, 2).slice(0, 12000));
  fs.writeFileSync(path.join(app.getPath('temp'), 'wegame-pagination-probe.txt'), out.join('\n'), 'utf8');
  console.log('written');
  app.exit(0);
});
