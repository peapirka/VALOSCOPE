const { contextBridge, ipcRenderer } = require('electron');

// Electron 会把主进程的错误包成 "Error invoking remote method 'x': WegameError: ..."。
// 这是实现细节，用户只需要真正的原因；统一剥掉，界面才好识别与展示。
const invoke = async (channel, ...args) => {
  try {
    return await ipcRenderer.invoke(channel, ...args);
  } catch (error) {
    const raw = String(error?.message || error || '');
    const message = raw
      .replace(/^Error invoking remote method '[^']*':\s*/, '')
      .replace(/^[A-Za-z_$][\w$]*Error:\s*/, '')
      .trim() || '操作失败。';
    const next = new Error(message);
    if (/WegameError/.test(raw)) next.name = 'WegameError';
    throw next;
  }
};

contextBridge.exposeInMainWorld('valoscope', {
  getState: () => invoke('app:getState'),
  getAssets: () => invoke('app:getAssets'),
  loadDemo: () => invoke('app:loadDemo'),
  resetData: () => invoke('app:resetData'),
  saveSettings: (patch) => invoke('app:saveSettings', patch),
  checkUpdate: () => invoke('app:checkUpdate'),
  downloadUpdate: (options) => invoke('app:downloadUpdate', options),
  openExternal: (url) => invoke('app:openExternal', url),
  getInfo: () => invoke('app:getInfo'),
  listAccounts: () => invoke('account:list'),
  switchAccount: (id) => invoke('account:switch', id),
  deleteAccount: (id, deleteData) => invoke('account:delete', id, deleteData),
  wegameStartQr: (options) => invoke('wegame:startQr', options),
  wegameCancelQr: () => invoke('wegame:cancelQr'),
  wegameLogout: () => invoke('wegame:logout'),
  wegameSyncCareer: (options) => invoke('wegame:syncCareer', options),
  wegameSyncBattles: (options) => invoke('wegame:syncBattles', options),
  wegameRefreshNow: () => invoke('wegame:refreshNow'),
  getScoreboard: (matchId) => invoke('match:scoreboard', matchId),
  getRounds: (matchId) => invoke('match:rounds', matchId),
  importData: () => invoke('data:import'),
  exportData: () => invoke('data:export'),
  exportDeep: (payload) => invoke('deep:export', payload),
  replayDemo: () => invoke('replay:demo'),
  replayEnv: () => invoke('replay:env'),
  replayParse: (options) => invoke('replay:parse', options),
  replayChooseSelf: (slot) => invoke('replay:chooseSelf', slot),
  exportReport: (options) => invoke('report:export', options),
  minimize: () => invoke('window:minimize'),
  maximize: () => invoke('window:maximize'),
  close: () => invoke('window:close'),
  onWegameQrCreated: (callback) => ipcRenderer.on('wegame:qrCreated', (_event, data) => callback(data)),
  onWegameQrStatus: (callback) => ipcRenderer.on('wegame:qrStatus', (_event, data) => callback(data)),
  onWegameSyncProgress: (callback) => ipcRenderer.on('wegame:syncProgress', (_event, data) => callback(data)),
  onWegameAuthRefreshed: (callback) => ipcRenderer.on('wegame:authRefreshed', (_event, data) => callback(data)),
  onWegameAuthExpired: (callback) => ipcRenderer.on('wegame:authExpired', (_event, data) => callback(data)),
  onDataChanged: (callback) => ipcRenderer.on('app:dataChanged', (_event, data) => callback(data)),
  onSettingsChanged: (callback) => ipcRenderer.on('app:settingsChanged', (_event, data) => callback(data)),
  onThemeChanged: (callback) => ipcRenderer.on('app:themeChanged', (_event, data) => callback(data)),
  onNotice: (callback) => ipcRenderer.on('app:notice', (_event, data) => callback(data)),
  onUpdateProgress: (callback) => ipcRenderer.on('app:updateProgress', (_event, data) => callback(data)),
});
