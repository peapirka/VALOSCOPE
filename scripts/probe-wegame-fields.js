// 临时诊断：用本机真实 WeGame 票据 dump 各接口原始字段，核实可用真值。
// 运行：env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/probe-wegame-fields.js
const { app, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

app.setPath('userData', path.join(process.env.APPDATA, 'VALOSCOPE 无畏档案'));

app.whenReady().then(async () => {
  const out = [];
  const log = (...args) => out.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a, null, 2))).join(' '));
  let credential;
  try {
    const file = path.join(app.getPath('userData'), 'accounts', 'local', 'valoscope-wegame-session.bin');
    credential = JSON.parse(safeStorage.decryptString(fs.readFileSync(file)).toString('utf8'));
    log('credential keys', Object.keys(credential));
  } catch (error) {
    log('CREDENTIAL ERROR', error.message);
    return finish();
  }
  const wegame = require('../core/wegame');
  const post = async (name, body) => {
    try {
      const data = await wegame.apiPost(credential, `wegame.pallas.game.ValBattle/${name}`, body, {
        onCredentialUpdate: (next) => { credential = next; },
        accountKey: 'local',
      });
      log(`\n===== ${name} =====`);
      log(JSON.stringify(data, null, 2).slice(0, 30000));
      return data;
    } catch (error) {
      log(`\n===== ${name} ERROR =====`, error.message);
      return null;
    }
  };
  const role = await post('GetRoleInfo', {});
  const subject = role?.role_info?.subject || role?.subject;
  log('\nSUBJECT', subject);
  const list = await post('GetBattleList', { subject, queueID: 'competitive', size: 10 });
  const battles = list?.battles || [];
  log('\nBATTLE KEYS', battles[0] ? Object.keys(battles[0]) : 'none');
  log('\nBATTLE LIST TOP', JSON.stringify(list && Object.fromEntries(Object.entries(list).map(([k, v]) => [k, Array.isArray(v) ? `array(${v.length})` : v])), null, 2));
  if (battles[0]) {
    const apEventId = battles[0].apEventId;
    const rounds = await post('GetRoundList', { apEventId, subject });
    log('\nROUND KEYS', rounds?.rounds?.[0] ? Object.keys(rounds.rounds[0]) : 'none');
    const detail = await post('GetRoundDetail', { apEventId, roundNum: 0, subject });
    log('\nDETAIL TOP KEYS', detail ? Object.keys(detail) : 'none');
    if (detail?.players?.[0]) log('\nDETAIL PLAYER KEYS', Object.keys(detail.players[0]));
    if (detail?.events?.[0]) log('\nDETAIL EVENT KEYS', Object.keys(detail.events[0]));
    // 尝试常见扩展接口名，确认是否存在更多字段
    for (const name of [
      'GetBattleDetail', 'GetBattleStats', 'GetPlayerBattleDetail', 'GetBattleReportDetail',
      'GetBattleRoundDetail', 'GetPlayerInfo', 'GetRoleDetail', 'GetBattleById',
    ]) {
      await post(name, { apEventId, subject });
    }
    // 翻页：尝试在列表里传 after / page / offset
    for (const extra of [
      { after: '1' }, { page: 2 }, { offset: 10 }, { size: 50 }, { queueID: '' },
    ]) {
      const r = await post('GetBattleList', { subject, queueID: 'competitive', size: 10, ...extra });
      log(`\nPAGINATION ${JSON.stringify(extra)} count`, r?.battles?.length, 'first', r?.battles?.[0]?.apEventId);
    }
  }
  finish();

  function finish() {
    fs.writeFileSync(path.join(app.getPath('temp'), 'wegame-field-probe.txt'), out.join('\n'), 'utf8');
    console.log('probe written:', path.join(app.getPath('temp'), 'wegame-field-probe.txt'));
    app.exit(0);
  }
});
