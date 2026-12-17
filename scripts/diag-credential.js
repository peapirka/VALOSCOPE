// 本地诊断：解密 WeGame 凭据，只输出时效字段与字段存在性，绝不打印票据/ct 明文。
const fs = require('node:fs');
const path = require('node:path');
const { app, safeStorage } = require('electron');

const USER_DATA = 'C:/Users/Administrator/AppData/Roaming/VALOSCOPE 无畏档案';
// safeStorage 的密钥绑定 userData，必须切到应用真实目录才能解密它的凭据。
app.setPath('userData', USER_DATA);

const FILE = path.join(
  USER_DATA,
  'accounts', 'local', 'valoscope-wegame-session.bin'
);

const SENSITIVE = new Set(['tgp_ticket', 'ct', 'tgp_id', 'tgp_third_openid', '_qimei_uuid42', '_qimei_fingerprint', '_qimei_q36', '_qimei_h38']);
const TIMING = ['savedAt', 'expires', 'authRefreshedAt', 'nextRefreshAt', 'refresh_wt_span', 'refresh_ct_span', 'server_time', 'needsRelogin'];

function run() {
  if (!fs.existsSync(FILE)) { console.log('NO CREDENTIAL FILE'); app.exit(0); return; }
  let cred;
  try {
    const buf = fs.readFileSync(FILE);
    cred = JSON.parse(safeStorage.decryptString(buf).toString('utf8'));
  } catch (e) { console.log('DECRYPT FAILED', e.message); app.exit(0); return; }

  console.log('fields =', Object.keys(cred).join(', '));
  console.log('has ct =', Boolean(cred.ct), '| ct length =', String(cred.ct || '').length);
  console.log('has tgp_ticket =', Boolean(cred.tgp_ticket));
  for (const k of TIMING) {
    const v = cred[k];
    if (v === undefined) { console.log(`  ${k} = <absent>`); continue; }
    let shown = v;
    if (typeof v === 'number' && v > 1e12) {
      // 毫秒时间戳额外给出可读日期；秒时间戳也能看出量级
      try { shown = `${v} (${new Date(v).toISOString()})`; } catch {}
    }
    console.log(`  ${k} = ${shown}`);
  }

  // 复刻 core/wegame.js 的 expiresAtOf 判定
  function expiresAtOf(c) {
    const raw = c.expires;
    if (raw === undefined || raw === null || raw === '') return null;
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) return null;
    if (value >= 1e12) return value;
    if (value >= 1e9) return value * 1000;
    const base = Number(c.savedAt)
      || (Number(c.authRefreshedAt) ? Number(c.authRefreshedAt) * 1000 : 0)
      || (Number(c.server_time) ? Number(c.server_time) * 1000 : 0);
    if (!base) return null;
    return base + value * 1000;
  }
  const exp = expiresAtOf(cred);
  console.log('expiresAtOf =', exp, exp ? `(${new Date(exp).toISOString()})` : '');
  console.log('now =', new Date().toISOString());
  console.log('local expired (by time) =', exp ? (Date.now() >= exp) : 'n/a');
  console.log('needsRelogin =', Boolean(cred.needsRelogin));
  app.exit(0);
}

app.whenReady().then(run);
