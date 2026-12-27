const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { AppStore } = require('./store');

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'valoscope-store-'));
}

const fakeSafeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (text) => Buffer.from(`enc:${text}`),
  decryptString: (buf) => Buffer.from(String(buf).replace(/^enc:/, '')),
};

test('legacy single-account files are copied into an isolated account directory', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'valoscope-data.json'), JSON.stringify({ matches: [{ id: 'old' }], profile: { gameName: '旧档案' } }));
  fs.writeFileSync(path.join(dir, 'valoscope-settings.json'), JSON.stringify({ theme: 'light' }));
  const store = new AppStore(dir, fakeSafeStorage);
  assert.equal(store.data.matches.length, 1);
  assert.equal(store.settings.theme, 'light');
  assert.ok(fs.existsSync(path.join(dir, 'valoscope-data.json')), 'original file kept as backup');
  assert.equal(store.listAccounts().length, 1);
});

test('switching accounts keeps records and credentials isolated', () => {
  const dir = tempDir();
  const store = new AppStore(dir, fakeSafeStorage);
  store.saveState({ matches: [{ id: 'a1' }], profile: { gameName: '账号A' } });
  store.setCredential({ userId: 'A', acctype: 'qc', savedAt: Date.now() });

  store.switchAccount('account-b', { label: '账号B' });
  assert.equal(store.data.matches.length, 0, 'new account starts empty');
  assert.equal(store.getCredentialStatus().linked, false, 'new account has no credential');
  store.saveState({ matches: [{ id: 'b1' }], profile: { gameName: '账号B' } });
  store.setCredential({ userId: 'B', acctype: 'wx', savedAt: Date.now() });

  store.switchAccount(store.meta.accounts && Object.keys(store.meta.accounts).find((id) => id !== 'account-b'));
  assert.equal(store.data.matches[0].id, 'a1', 'switching back restores account A records');
  assert.equal(store.getCredentialStatus().linked, true, 'account A credential untouched');
  assert.equal(store.listAccounts().length, 2);
});

test('font scale preference persists per account and defaults to normal', () => {
  const dir = tempDir();
  const store = new AppStore(dir, fakeSafeStorage);
  assert.equal(store.settings.fontScale, 'normal');
  store.saveSettings({ fontScale: 'xlarge' });
  assert.equal(store.settings.fontScale, 'xlarge');
  assert.equal(JSON.parse(fs.readFileSync(store.settingsFile(), 'utf8')).fontScale, 'xlarge');
  store.switchAccount('another-account');
  assert.equal(store.settings.fontScale, 'normal', 'other account keeps its own preference');
});

test('logout clears only the active credential and keeps match data', () => {
  const dir = tempDir();
  const store = new AppStore(dir, fakeSafeStorage);
  store.saveState({ matches: [{ id: 'keep-me' }] });
  store.setCredential({ userId: 'A', acctype: 'qc', savedAt: Date.now() });
  store.clearCredential();
  assert.equal(store.getCredentialStatus().linked, false);
  assert.equal(store.data.matches[0].id, 'keep-me');
});

test('deleting an account can keep its data files on disk', () => {
  const dir = tempDir();
  const store = new AppStore(dir, fakeSafeStorage);
  store.saveState({ matches: [{ id: 'a1' }] });
  store.switchAccount('account-b', { label: '账号B' });
  store.saveState({ matches: [{ id: 'b1' }] });
  const bDir = store.accountDir('account-b');
  const result = store.deleteAccount('account-b', false);
  assert.equal(result.dataDeleted, false);
  assert.equal(store.listAccounts().some((a) => a.id === 'account-b'), false);
  assert.ok(fs.existsSync(path.join(bDir, 'valoscope-data.json')), 'data file retained');
  assert.equal(store.accountId, 'local', 'deleted active account falls back to remaining account');
  assert.equal(store.data.matches[0].id, 'a1', 'fallback loads the other account');
});

test('deleting an account with data removes its directory permanently', () => {
  const dir = tempDir();
  const store = new AppStore(dir, fakeSafeStorage);
  store.switchAccount('account-b', { label: '账号B' });
  store.saveState({ matches: [{ id: 'b1' }] });
  store.setCredential({ userId: 'B', acctype: 'qc', savedAt: Date.now() });
  const bDir = store.accountDir('account-b');
  assert.ok(fs.existsSync(path.join(bDir, 'valoscope-data.json')));
  const result = store.deleteAccount('account-b', true);
  assert.equal(result.dataDeleted, true);
  assert.equal(fs.existsSync(bDir), false, 'account directory removed');
  assert.equal(store.listAccounts().some((a) => a.id === 'account-b'), false);
});

test('deleting the last account recreates an empty local profile', () => {
  const dir = tempDir();
  const store = new AppStore(dir, fakeSafeStorage);
  store.saveState({ matches: [{ id: 'only' }] });
  const result = store.deleteAccount(store.accountId, true);
  assert.equal(store.accountId, 'local');
  assert.equal(store.meta.activeId, 'local');
  assert.equal(store.data.matches.length, 0);
  assert.equal(store.listAccounts().length, 1);
  assert.equal(result.state.accountId, 'local');
});

test('deleting a non-existent account is rejected', () => {
  const dir = tempDir();
  const store = new AppStore(dir, fakeSafeStorage);
  assert.throws(() => store.deleteAccount('missing-id', false), /账号不存在/);
  assert.equal(store.listAccounts().length, 1);
});

test('WeGame credential status matches the shared wegame.credentialStatus rule', () => {
  const { credentialStatus } = require('./wegame');
  const dir = tempDir();
  const store = new AppStore(dir, fakeSafeStorage);
  assert.deepEqual(store.getWegameCredentialStatus(), credentialStatus(null));

  const now = Math.floor(Date.now() / 1000);
  store.setWegameCredential({
    tgp_ticket: 't', ct: 'c', expires: 604800,
    savedAt: 1, authRefreshedAt: now, needsRelogin: false,
  });
  assert.deepEqual(store.getWegameCredentialStatus(), credentialStatus(store.getWegameCredential()));
  assert.equal(store.getWegameCredentialStatus().expired, false);
  assert.equal(store.getWegameCredentialStatus().expiresAt, now * 1000 + 604800 * 1000);

  store.setWegameCredential({ tgp_ticket: 't', needsRelogin: true });
  assert.equal(store.getWegameCredentialStatus().expired, true);
  assert.equal(fs.readdirSync(store.accountDir()).filter((n) => n.endsWith('.tmp')).length, 0);
});

test('atomic writes use unique temp names and never delete the original file on failure', () => {
  const { writeJsonAtomic } = require('./store');
  const dir = tempDir();
  const file = path.join(dir, 'data.json');
  writeJsonAtomic(file, { v: 1 });

  const origRename = fs.renameSync;
  const temps = [];
  fs.renameSync = (src, dest) => {
    if (dest === file) temps.push(path.basename(src));
    return origRename(src, dest);
  };
  try {
    writeJsonAtomic(file, { v: 2 });
    writeJsonAtomic(file, { v: 3 });
  } finally {
    fs.renameSync = origRename;
  }
  assert.equal(new Set(temps).size, 2, '连续写入不得复用同一个临时文件名');
  assert.ok(temps.every((name) => name.endsWith('.tmp')));
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { v: 3 });

  // 目标被占用、连备份也无法挪走时，必须抛错而原存档完好无损。
  fs.renameSync = (src, dest) => {
    if (dest === file || dest === `${file}.bak`) {
      const error = new Error('file locked');
      error.code = 'EPERM';
      throw error;
    }
    return origRename(src, dest);
  };
  try {
    assert.throws(() => writeJsonAtomic(file, { v: 4 }), /file locked/);
  } finally {
    fs.renameSync = origRename;
  }
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { v: 3 }, '失败路径绝不能删除原存档');
  assert.equal(fs.readdirSync(dir).filter((n) => n.endsWith('.tmp')).length, 0, '失败后应清理临时文件');
});
