// 探测 WeGame 对局列表的全模式与翻页能力。
const { app, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
app.setPath('userData', path.join(process.env.APPDATA, 'VALOSCOPE 无畏档案'));
app.whenReady().then(async () => {
  const out = [];
  const log = (...a) => out.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
  const file = path.join(app.getPath('userData'), 'accounts', 'local', 'valoscope-wegame-session.bin');
  if (!fs.existsSync(file)) { console.log('no session'); app.exit(1); return; }
  const credential = JSON.parse(safeStorage.decryptString(fs.readFileSync(file)).toString('utf8'));
  const W = require('../core/wegame');
  const post = async (name, body) => {
    try { return await W.apiPost(credential, `wegame.pallas.game.ValBattle/${name}`, body, { accountKey: 'local' }); }
    catch (e) { log('  ERR', name, e.message); return null; }
  };
  const role = await post('GetRoleInfo', {});
  const subject = role?.role_info?.subject || role?.subject;
  log('subject', String(subject || '').slice(0, 8));

  const summarize = (r) => {
    const list = r?.battles;
    if (!Array.isArray(list)) return `keys=${Object.keys(r || {})}`;
    const modes = [...new Set(list.map((b) => b.queueId))];
    return `n=${list.length} modes=${modes.join(',')} range=${list[0]?.dtEventTime}~${list.at(-1)?.dtEventTime}`;
  };

  log('\n== queueID sweep, size=10 ==');
  for (const q of ['competitive', '', 'all', 'unrated', 'deathmatch', 'teamdeathmatch', 'spikerush', 'swiftplay', 'escalation', 'replication', 'hurm', 'premier', 'custom']) {
    const r = await post('GetBattleList', { subject, queueID: q, size: 10 });
    log(`queue=${JSON.stringify(q)}`, summarize(r));
  }

  log('\n== size sweep, queueID=competitive ==');
  for (const size of [10, 20, 50, 100, 200]) {
    const r = await post('GetBattleList', { subject, queueID: 'competitive', size });
    log(`size=${size}`, summarize(r));
  }
  log('\n== size sweep, queueID=all ==');
  for (const size of [10, 20, 50, 100, 200]) {
    const r = await post('GetBattleList', { subject, queueID: 'all', size });
    log(`size=${size}`, summarize(r));
  }

  log('\n== pagination field candidates (competitive) ==');
  const base = await post('GetBattleList', { subject, queueID: 'competitive', size: 10 });
  const ids = (base?.battles || []).map((b) => b.apEventId);
  log('page1 ids', ids.slice(0, 2).join(','), '...', ids.at(-1));
  const probeFields = [
    ['page', [1, 2, 3]],
    ['pageNo', [1, 2]],
    ['pageNum', [1, 2]],
    ['pageIndex', [0, 1]],
    ['offset', [0, 10, 20]],
    ['start', [0, 10]],
    ['skip', [0, 10]],
    ['cursor', [ids.at(-1)]],
    ['next', [ids.at(-1)]],
    ['lastApEventId', [ids.at(-1)]],
    ['before', [ids.at(-1)]],
    ['endTime', ['2026-10-31 00:00:00']],
    ['beginTime', ['2026-09-01 00:00:00']],
    ['startTime', ['2026-09-01 00:00:00']],
    ['from', [0]],
    ['count', [10]],
    ['limit', [10]],
  ];
  for (const [field, values] of probeFields) {
    for (const value of values) {
      const r = await post('GetBattleList', { subject, queueID: 'competitive', size: 10, [field]: value });
      const list = r?.battles;
      log(`  ${field}=${JSON.stringify(value)} -> ${list ? `n=${list.length} first=${list[0]?.dtEventTime}` : summarize(r)}`);
    }
  }

  log('\n== other method names ==');
  for (const name of ['GetBattleListV2', 'GetBattleHistory', 'GetBattleRecords', 'GetMatchList', 'GetMatchHistory', 'GetHistory', 'GetBattleSummary', 'GetWeaponStats', 'GetWeaponReport', 'GetPlayerWeaponStats', 'GetBattleListByPage']) {
    const r = await post(name, { subject, queueID: 'competitive', size: 10 });
    log(`  ${name} -> ${r ? summarize(r) : 'fail'}`);
  }

  const outFile = path.join(app.getPath('temp'), 'wegame-history-probe.txt');
  fs.writeFileSync(outFile, out.join('\n'), 'utf8');
  console.log('written', outFile);
  app.exit(0);
});
