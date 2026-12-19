// 验证：GetRoundDetail players[].score 是否为官方逐回合战斗分（ACS 基石）。
// 汇总一场全部回合的本人 score / 回合数，对比 battle 的 performanceScore / statsScore / rounds。
// 运行：env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/probe-round-score.js
const { app, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

app.setPath('userData', path.join(process.env.APPDATA, 'VALOSCOPE 无畏档案'));

app.whenReady().then(async () => {
  const out = [];
  const log = (...args) => out.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
  let credential;
  try {
    const file = path.join(app.getPath('userData'), 'accounts', 'local', 'valoscope-wegame-session.bin');
    credential = JSON.parse(safeStorage.decryptString(fs.readFileSync(file)).toString('utf8'));
  } catch (error) { log('CREDENTIAL_ERROR ' + error.message); return finish(); }
  const wegame = require('../core/wegame');
  const post = async (name, body) => {
    try {
      return await wegame.apiPost(credential, `wegame.pallas.game.ValBattle/${name}`, body, {
        onCredentialUpdate: (next) => { credential = next; }, accountKey: 'local',
      });
    } catch (error) { log(`${name} ERROR ${error.message}`); return null; }
  };

  const role = await post('GetRoleInfo', {});
  const subject = role?.role_info?.subject || role?.subject;
  log('SUBJECT=' + subject);
  const list = await post('GetBattleList', { subject, queueID: 'competitive', size: 6 });
  const battles = (list?.battles || []).slice(0, 3);

  for (const b of battles) {
    const apEventId = b.apEventId;
    const detail = await post('GetBattleDetail', { apEventId, subject });
    const meDetail = (detail?.battle_detail?.players || []).find((p) => String(p.subject) === String(subject)) || {};
    const rl = await post('GetRoundList', { apEventId, subject });
    const rounds = rl?.rounds || [];
    let sumScore = 0, sumKill = 0, sumAssist = 0, got = 0;
    const perRound = [];
    for (const r of rounds) {
      const rd = await post('GetRoundDetail', { apEventId, roundNum: r.roundNum, subject });
      const me = (rd?.players || []).find((p) => String(p.subject) === String(subject));
      if (!me) continue;
      const score = Number(me.score) || 0;
      sumScore += score;
      sumKill += Number(me.kill) || 0;
      sumAssist += Number(me.assist) || 0;
      got += 1;
      perRound.push(score);
    }
    const roundsPlayed = Number(b.roundsPlayed || b.statsRoundsPlayed) || got;
    log(`\n=== ${apEventId} map=${b.mapId} ===`);
    log(`rounds: list=${rounds.length} gotScore=${got} roundsPlayed=${roundsPlayed}`);
    log(`sum(score)=${sumScore}  sum/roundsPlayed=${(sumScore / roundsPlayed).toFixed(2)}  sum/got=${(sumScore / got).toFixed(2)}`);
    log(`sum(kill)=${sumKill} sum(assist)=${sumAssist}  battle.statsKills=${b.statsKills} battle.statsAssists=${b.statsAssists}`);
    log(`detail.totalDamage=${meDetail.totalDamage} detail.statsScore=${meDetail.statsScore} detail.performanceScore=${Number(meDetail.performanceScore).toFixed(2)}`);
    log(`detail.statsKills=${meDetail.statsKills} detail.statsAssists=${meDetail.statsAssists} detail.statsRoundsPlayed=${meDetail.statsRoundsPlayed}`);
    log(`perRound scores=[${perRound.join(',')}]`);
  }
  finish();

  function finish() {
    const p = path.join(app.getPath('temp'), 'round-score-probe.txt');
    fs.writeFileSync(p, out.join('\n'), 'utf8');
    console.log('written:', p);
    app.exit(0);
  }
});
