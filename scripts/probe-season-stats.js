// 探针：用本机已存票据调 GetBattleReport，把赛幕统计的原始字段全打印出来。
// 目的：确认 WeGame 赛幕汇总里到底有没有「总击杀 / 总死亡」这类能直接算 KD 的字段。
// 只读，不写任何文件、不改设置。
const path = require('node:path');
const { app, safeStorage } = require('electron');
const { AppStore } = require('../core/store');
const W = require('../core/wegame');

app.setPath('userData', path.join(process.env.APPDATA, 'VALOSCOPE 无畏档案'));

app.whenReady().then(async () => {
  try {
    const store = new AppStore(app.getPath('userData'), safeStorage);
    const cred = store.getWegameCredential();
    console.log('credential:', cred ? JSON.stringify({ hasTicket: !!cred.tgp_ticket, needsRelogin: !!cred.needsRelogin, savedAt: cred.savedAt }) : 'none');
    if (!cred) { app.exit(0); return; }
    let subject = null;
    try {
      const role = await W.getRoleInfo(cred);
      subject = role.subject;
      console.log('role:', role.name, subject);
    } catch (error) {
      console.log('roleErr:', error.message);
    }
    const seasons = await W.loadSeasons();
    console.log('seasons:', seasons.length);
    for (const season of seasons.slice(0, 3)) {
      const raw = await W.apiPost(cred, 'wegame.pallas.game.ValBattle/GetBattleReport', {
        sid: season.sid, queueID: 'competitive', subject,
      });
      console.log(`\n===== ${season.name} (${season.sid}) =====`);
      console.log('top keys:', Object.keys(raw || {}).join(','));
      console.log('season keys:', Object.keys(raw?.season || {}).join(','));
      console.log('stats:', JSON.stringify(raw?.season?.stats, null, 1));
      console.log('overview:', JSON.stringify(raw?.season?.overview, null, 1));
    }
  } catch (error) {
    console.log('ERR:', error.stack || error.message);
  }
  app.exit(0);
});
