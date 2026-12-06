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
