// 诊断：dump GetRoundDetail / GetBattleDetail 原始返回，专门找助攻明细与生存人数相关字段。
// 运行：env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/probe-assist-fields.js
// 输出：%TEMP%/assist-field-probe.txt（仅字段名与结构，不打印票据明文）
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
    log('CREDENTIAL_OK keys=' + Object.keys(credential).join(','));
  } catch (error) {
    log('CREDENTIAL_ERROR ' + error.message);
    return finish();
  }
  const wegame = require('../core/wegame');
  const post = async (name, body) => {
    try {
      const data = await wegame.apiPost(credential, `wegame.pallas.game.ValBattle/${name}`, body, {
        onCredentialUpdate: (next) => { credential = next; },
        accountKey: 'local',
      });
      log(`\n===== ${name} OK =====`);
      return data;
    } catch (error) {
      log(`\n===== ${name} ERROR ===== ${error.message}`);
      return null;
    }
  };

  const role = await post('GetRoleInfo', {});
  const subject = role?.role_info?.subject || role?.subject;
  log('SUBJECT=' + subject);
  if (!subject) return finish();

  const list = await post('GetBattleList', { subject, queueID: 'competitive', size: 12 });
  const battles = list?.battles || [];
  log('BATTLES=' + battles.length);
  if (!battles.length) return finish();

  // 扫所有字段名的通用递归：只记录键路径 + 值类型 + 标量样例
  const INTEREST = /assist|surviv|alive|remain|damage|health|shield|death|kill|score|acs|combat|contrib|round/i;
  function scan(obj, prefix, depth, hits, allKeys) {
    if (depth > 8 || obj == null) return;
    if (Array.isArray(obj)) {
      if (obj.length) scan(obj[0], prefix + '[0]', depth + 1, hits, allKeys);
      return;
    }
    if (typeof obj !== 'object') return;
    for (const [k, v] of Object.entries(obj)) {
      const key = prefix ? prefix + '.' + k : k;
      allKeys.add(k);
      if (INTEREST.test(k)) {
        const sample = (v == null || typeof v !== 'object')
          ? String(v).slice(0, 40)
          : (Array.isArray(v) ? `array(${v.length})` : `object{${Object.keys(v).slice(0, 8).join(',')}}`);
        hits.push(`${key} = ${sample}`);
      }
      if (v && typeof v === 'object') scan(v, key, depth + 1, hits, allKeys);
    }
  }

  const apEventId = battles[0].apEventId;
  log('FIRST_BATTLE=' + apEventId + ' map=' + (battles[0].mapId || ''));

  // GetBattleDetail 原始
  const detail = await post('GetBattleDetail', { apEventId, subject });
  {
    const hits = [], keys = new Set();
    scan(detail, '', 0, hits, keys);
    log('\n--- GetBattleDetail interest fields ---');
    hits.forEach((h) => log('  ' + h));
    log('  ALL_KEYS=' + [...keys].sort().join(','));
  }

  // GetRoundList 原始
  const rl = await post('GetRoundList', { apEventId, subject });
  {
    const hits = [], keys = new Set();
    scan(rl, '', 0, hits, keys);
    log('\n--- GetRoundList interest fields ---');
    hits.forEach((h) => log('  ' + h));
    log('  ALL_KEYS=' + [...keys].sort().join(','));
  }

  // 逐回合 GetRoundDetail：前 3 回合，dump 完整 interests + 完整第一回合 JSON 结构
  const rounds = rl?.rounds || [];
  for (const roundNum of [0, 1, 2]) {
    const rd = await post('GetRoundDetail', { apEventId, roundNum, subject });
    const hits = [], keys = new Set();
    scan(rd, '', 0, hits, keys);
    log(`\n--- GetRoundDetail round=${roundNum} interest fields ---`);
    hits.forEach((h) => log('  ' + h));
    log('  ALL_KEYS=' + [...keys].sort().join(','));
    if (roundNum === 0 && rd) {
      log('\n--- GetRoundDetail round=0 FULL JSON (first 40000 chars) ---');
      log(JSON.stringify(rd, null, 2).slice(0, 40000));
    }
  }

  finish();

  function finish() {
    const p = path.join(app.getPath('temp'), 'assist-field-probe.txt');
    fs.writeFileSync(p, out.join('\n'), 'utf8');
    console.log('probe written:', p);
    app.exit(0);
  }
});
