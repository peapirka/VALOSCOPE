const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { credentialStatus } = require('./wegame');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

// 每次写盘用唯一临时名：同步保存、设置保存、凭据续期可能并发落盘，
// 固定 `${file}.tmp` 会互相覆盖，甚至 A 把 B 写到一半的临时文件 rename 成正式存档。
function uniqueTemp(file) {
  return `${file}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
}

// 原子替换，且任何失败路径都绝不删除原文件。
// 旧实现在 rename 遇 EPERM/EEXIST 时先 unlink 目标再 rename，磁盘满或文件被占用时会直接毁掉用户存档。
function renameWithBackup(temp, file) {
  const backup = `${file}.bak`;
  try {
    fs.renameSync(temp, file);
    return;
  } catch (error) {
    if (error.code !== 'EPERM' && error.code !== 'EEXIST' && error.code !== 'EACCES') {
      try { fs.unlinkSync(temp); } catch { /* 临时文件可能不存在 */ }
      throw error;
    }
    // Windows 目标被占用时先挪走旧文件；新文件落不回去就把旧文件原样还原。
    try { fs.renameSync(file, backup); } catch (error2) {
      try { fs.unlinkSync(temp); } catch { /* 临时文件可能不存在 */ }
      throw error2;
    }
    try {
      fs.renameSync(temp, file);
    } catch (error2) {
      try { fs.renameSync(backup, file); } catch { /* 尽力还原 */ }
      try { fs.unlinkSync(temp); } catch { /* 临时文件可能不存在 */ }
      throw error2;
    }
    try { fs.unlinkSync(backup); } catch { /* 备份清理失败不影响数据 */ }
  }
}

function writeFileAtomic(file, content) {
  ensureDir(path.dirname(file));
  const temp = uniqueTemp(file);
  fs.writeFileSync(temp, content);
  renameWithBackup(temp, file);
}

function writeJsonAtomic(file, value) {
  // 落盘用紧凑 JSON：120 场对局带逐回合与击杀事件时，缩进 2 会让文件胖 42%
  // （6.2MB → 3.6MB），每次保存多花约 8ms 在主进程上。读取路径不变，文件仍是标准 JSON。
  writeFileAtomic(file, JSON.stringify(value));
}

// 清理本应用上次异常退出遗留的 .tmp 临时文件（只限该账号目录，不碰其它文件）。
function cleanTempFiles(dir) {
  try {
    for (const name of fs.readdirSync(dir)) {
      if (name.endsWith('.tmp')) {
        try { fs.unlinkSync(path.join(dir, name)); } catch { /* 文件可能正被写入 */ }
      }
    }
  } catch { /* 目录可能不存在 */ }
}

function copyIfExists(source, target) {
  try {
    if (!fs.existsSync(source)) return;
    ensureDir(path.dirname(target));
    fs.copyFileSync(source, target);
  } catch {
    // 迁移失败不阻塞启动；原文件仍在，不会丢数据。
  }
}

const DEFAULT_DATA = {
  version: 1, profile: null, matches: [], lastSyncedAt: null, source: null, isDemo: false,
};
const DEFAULT_SETTINGS = {
  theme: 'dark', defaultRange: 180, compactRows: false, reduceMotion: false,
  pageSize: 10, syncDays: 180, syncPages: 12, defaultMode: 'all', fontScale: 'normal',
};

class AppStore {
  constructor(userDataPath, safeStorage) {
    this.rootDir = userDataPath;
    this.safeStorage = safeStorage;
    this.accountsDir = path.join(userDataPath, 'accounts');
    this.metaFile = path.join(userDataPath, 'valoscope-accounts.json');
    this.legacyDataFile = path.join(userDataPath, 'valoscope-data.json');
    this.legacySettingsFile = path.join(userDataPath, 'valoscope-settings.json');
    this.legacyCredentialsFile = path.join(userDataPath, 'valoscope-session.bin');
    ensureDir(this.accountsDir);

    this.meta = readJson(this.metaFile, null);
    if (!this.meta || !this.meta.accounts) this.migrateLegacy();
    if (!this.meta.accounts[this.meta.activeId]) {
      this.meta.activeId = 'local';
      this.meta.accounts.local = { id: 'local', label: '本地档案', updatedAt: Date.now() };
      this.saveMeta();
    }
    this.accountId = this.meta.activeId;
    this.loadAccount(this.accountId);
  }

  migrateLegacy() {
    let id = 'local';
    try {
      if (fs.existsSync(this.legacyCredentialsFile) && this.safeStorage?.isEncryptionAvailable()) {
        const credential = JSON.parse(this.safeStorage.decryptString(fs.readFileSync(this.legacyCredentialsFile)).toString('utf8'));
        const rawId = `${credential.acctype || 'wx'}:${credential.userId || credential.openid || credential.uin || ''}`;
        id = `legacy-${require('node:crypto').createHash('sha1').update(rawId).digest('hex').slice(0, 12)}`;
      }
    } catch { id = 'local'; }
    const dir = this.accountDir(id);
    ensureDir(dir);
    // 复制而不是移动：旧文件留在原处作为备份，升级过程绝不清空用户数据。
    copyIfExists(this.legacyDataFile, path.join(dir, 'valoscope-data.json'));
    copyIfExists(this.legacySettingsFile, path.join(dir, 'valoscope-settings.json'));
    copyIfExists(this.legacyCredentialsFile, path.join(dir, 'valoscope-session.bin'));
    this.meta = {
      activeId: id,
      accounts: { [id]: { id, label: '原账号', updatedAt: Date.now() } },
    };
    this.saveMeta();
  }

  saveMeta() {
    writeJsonAtomic(this.metaFile, this.meta);
  }

  accountDir(id = this.accountId) {
    return path.join(this.accountsDir, String(id || 'local').replace(/[^a-zA-Z0-9_-]/g, '_'));
  }

  dataFile(id) { return path.join(this.accountDir(id), 'valoscope-data.json'); }
  settingsFile(id) { return path.join(this.accountDir(id), 'valoscope-settings.json'); }
  credentialsFile(id) { return path.join(this.accountDir(id), 'valoscope-session.bin'); }
  // WeGame 票据与掌瓦登录态分开存放：二者是独立授权，退出一个不影响另一个。
  wegameCredentialsFile(id) { return path.join(this.accountDir(id), 'valoscope-wegame-session.bin'); }

  loadAccount(id) {
    ensureDir(this.accountDir(id));
    cleanTempFiles(this.accountDir(id));
    this.data = { ...DEFAULT_DATA, ...readJson(this.dataFile(id), {}) };
    this.settings = { ...DEFAULT_SETTINGS, ...readJson(this.settingsFile(id), {}) };
  }

  getState() {
    return {
      ...this.data,
      settings: this.settings,
      accountId: this.accountId,
      credential: this.getCredentialStatus(),
      wegameCredential: this.getWegameCredentialStatus(),
    };
  }

  getWegameCredentialStatus() {
    // 与后台续期共用同一套判定，避免 store 与 main 进程两处口径漂移
    // （旧版 store 缺 authRefreshedAt 兜底，且无 savedAt 时会算出 1970 年假过期）。
    return credentialStatus(this.getWegameCredential());
  }

  saveState(patch) {
    this.data = { ...this.data, ...patch, version: 1 };
    writeJsonAtomic(this.dataFile(), this.data);
    const meta = this.meta.accounts[this.accountId] || { id: this.accountId };
    meta.updatedAt = Date.now();
    meta.records = this.data.matches?.length || 0;
    if (this.data.profile?.gameName) meta.label = this.data.profile.gameName;
    if (this.data.profile?.rank) meta.rank = this.data.profile.rank;
    if (this.data.profile?.avatar) meta.avatar = this.data.profile.avatar;
    this.meta.accounts[this.accountId] = meta;
    this.saveMeta();
    return this.getState();
  }

  saveSettings(patch) {
    this.settings = { ...this.settings, ...(patch || {}) };
    writeJsonAtomic(this.settingsFile(), this.settings);
    return this.settings;
  }

  setCredential(credential) {
    if (!this.safeStorage?.isEncryptionAvailable()) throw new Error('当前系统无法加密保存登录态。');
    writeFileAtomic(this.credentialsFile(), this.safeStorage.encryptString(JSON.stringify(credential)));
    return credential;
  }

  getCredential() {
    try {
      if (!fs.existsSync(this.credentialsFile())) return null;
      if (!this.safeStorage?.isEncryptionAvailable()) return null;
      return JSON.parse(this.safeStorage.decryptString(fs.readFileSync(this.credentialsFile())).toString('utf8'));
    } catch {
      return null;
    }
  }

  clearCredential() {
    try { fs.unlinkSync(this.credentialsFile()); } catch { /* 没有登录态 */ }
  }

  setWegameCredential(credential) {
    if (!this.safeStorage?.isEncryptionAvailable()) throw new Error('当前系统无法加密保存登录态。');
    // 自动续期频繁改写此文件，非原子写被中断会留下半截密文，下次启动被迫重扫码。
    writeFileAtomic(this.wegameCredentialsFile(), this.safeStorage.encryptString(JSON.stringify(credential)));
    return credential;
  }

  getWegameCredential() {
    try {
      const file = this.wegameCredentialsFile();
      if (!fs.existsSync(file)) return null;
      if (!this.safeStorage?.isEncryptionAvailable()) return null;
      return JSON.parse(this.safeStorage.decryptString(fs.readFileSync(file)).toString('utf8'));
    } catch {
      return null;
    }
  }

  clearWegameCredential() {
    try { fs.unlinkSync(this.wegameCredentialsFile()); } catch { /* 没有 WeGame 登录态 */ }
  }

  getCredentialStatus() {
    const credential = this.getCredential();
    if (!credential?.savedAt) return { linked: false, expired: false, expiresAt: null };
    const expiresAt = credential.savedAt + 3 * 86400000;
    return { linked: true, expired: Date.now() >= expiresAt, expiresAt };
  }

  // 切换账号只改变当前上下文，不覆盖任何账号的数据或登录态。
  switchAccount(id, meta = {}) {
    const key = String(id || 'local').replace(/[^a-zA-Z0-9_-]/g, '_') || 'local';
    if (key !== this.accountId) {
      this.accountId = key;
      this.loadAccount(key);
    }
    this.meta.accounts[key] = { ...(this.meta.accounts[key] || { id: key }), ...meta, id: key, updatedAt: Date.now() };
    this.meta.activeId = key;
    this.saveMeta();
    return this.getState();
  }

  listAccounts() {
    return Object.values(this.meta.accounts).map((account) => {
      const id = String(account.id || 'local');
      const data = { ...DEFAULT_DATA, ...readJson(this.dataFile(id), {}) };
      let linked = false;
      try {
        if (fs.existsSync(this.credentialsFile(id)) && this.safeStorage?.isEncryptionAvailable()) {
          linked = Boolean(JSON.parse(this.safeStorage.decryptString(fs.readFileSync(this.credentialsFile(id))).toString('utf8'))?.savedAt);
        }
      } catch { linked = false; }
      let wegameLinked = false;
      try {
        const file = this.wegameCredentialsFile(id);
        if (fs.existsSync(file) && this.safeStorage?.isEncryptionAvailable()) {
          wegameLinked = Boolean(JSON.parse(this.safeStorage.decryptString(fs.readFileSync(file)).toString('utf8'))?.tgp_ticket);
        }
      } catch { wegameLinked = false; }
      return {
        id, label: account.label || data.profile?.gameName || id,
        rank: account.rank || data.profile?.rank || null,
        avatar: account.avatar || data.profile?.avatar || null,
        records: data.matches?.length || 0,
        linked, wegameLinked, active: id === this.accountId,
      };
    }).sort((a, b) => Number(b.active) - Number(a.active) || (b.records || 0) - (a.records || 0));
  }

  // 删除账号。deleteData=false 只从列表移除，磁盘文件保留；true 连目录一起删除。
  deleteAccount(id, deleteData = false) {
    const key = String(id || 'local').replace(/[^a-zA-Z0-9_-]/g, '_') || 'local';
    if (!this.meta.accounts[key]) throw new Error('账号不存在，可能已被移除。');
    const wasActive = key === this.accountId;
    delete this.meta.accounts[key];

    if (deleteData) {
      // accountDir 已对 id 做过白名单过滤，这里不会再拼出用户数据目录之外的路径。
      try { fs.rmSync(this.accountDir(key), { recursive: true, force: true }); } catch { /* 目录可能已不存在 */ }
    }

    if (wasActive) {
      // 删掉当前账号后必须落到仍存在的账号；一个都不剩时补一个空白本地档案。
      const remaining = Object.keys(this.meta.accounts);
      const next = remaining[0] || 'local';
      if (!this.meta.accounts[next]) {
        this.meta.accounts[next] = { id: next, label: '本地档案', updatedAt: Date.now() };
      }
      this.meta.activeId = next;
      this.accountId = next;
      this.loadAccount(next);
    }
    this.saveMeta();
    return { state: this.getState(), dataDeleted: Boolean(deleteData) };
  }

  resetData() {
    this.clearCredential();
    this.clearWegameCredential();
    this.data = { ...DEFAULT_DATA };
    writeJsonAtomic(this.dataFile(), this.data);
    return this.getState();
  }
}

module.exports = { AppStore, readJson, writeJsonAtomic, writeFileAtomic, DEFAULT_DATA, DEFAULT_SETTINGS };
