const { app, BrowserWindow, ipcMain, dialog, safeStorage, shell, nativeTheme } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { AppStore } = require('./core/store');
const { normalizeMatch, normalizeMatches, mergeMatches, seasonForStartedAt, SCORED_MODES } = require('./core/analytics');
const { createDemoData } = require('./core/demo');
const mval = require('./core/mval');
const { QrSession } = require('./core/qq-auth');

let mainWindow;
let store;
let activeQr = null;
let memoryCredential = null;
const smokeErrors = [];
const smokeMode = process.argv.includes('--smoke') || process.env.VALOSCOPE_SMOKE === '1';
if (smokeMode) {
  app.setPath('userData', path.join(app.getPath('temp'), 'valoscope-smoke-user-data'));
  app.disableHardwareAcceleration();
}

// 诊断日志脱敏：接口响应只用于核对字段结构，绝不落盘任何登录态或个人标识。
function scrubCredentials(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 8) return value;
  if (Array.isArray(value)) return value.map((item) => scrubCredentials(item, depth + 1));
  const sensitive = /(token|cookie|openid|access_token|ticket|sig|uin|password|secret|authorization)/i;
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (sensitive.test(key)) continue;
    out[key] = scrubCredentials(item, depth + 1);
  }
  return out;
}

// 1.4.2 数据迁移：旧版本把 ADR/KAST/评分/死斗总分当 ACS 估算并写进了本地文件。
// 用保留的 raw 重新归一化，只保留已经由记分板确认的真值，避免升级后仍显示错数。
function migrateStoredMatches() {
  if (!Array.isArray(store?.data?.matches) || store.data.isDemo) return 0;
  let migrated = 0;
  const matches = store.data.matches.map((match) => {
    if (!match?.raw) return match;
    const fresh = normalizeMatch(match.raw);
    const keepTrue = (key, flag) => (match[flag] === false && match[key] !== null && match[key] !== undefined)
      ? match[key] : fresh[key];
    const next = {
      ...match,
      ...fresh,
      id: match.id,
      acs: keepTrue('acs', 'acsEstimated'),
      adr: keepTrue('adr', 'adrEstimated'),
      kast: keepTrue('kast', 'kastEstimated'),
      hs: keepTrue('hs', 'hsEstimated'),
      rating: keepTrue('rating', 'ratingEstimated'),
      acsEstimated: false, adrEstimated: false, kastEstimated: false, hsEstimated: false, ratingEstimated: false,
      weapons: match.weapons || null,
    };
    const changed = ['acs', 'adr', 'kast', 'hs', 'rating'].some((key) => match[key] !== next[key]);
    if (changed) migrated += 1;
    return next;
  });
  if (migrated) store.saveState({ matches });
  return migrated;
}

// 记分板是掌瓦唯一提供爆头率/ADR/表现评分的接口；把本局真值写回对局，
// 总览和生涯统计才会跟着变成接口原值，而不是估算值。
function mergeScoreboardIntoMatch(match, board) {
  const self = (board?.players || []).find((player) => player.isSelf);
  if (!self || (self.hs === null && self.adr === null && self.rating === null && self.acs === null)) return match;
  return {
    ...match,
    hs: self.hs ?? match.hs,
    hsEstimated: false,
    adr: self.adr ?? match.adr,
    adrEstimated: false,
    acs: self.acs ?? match.acs,
    acsEstimated: false,
    kast: self.kast ?? match.kast,
    kastEstimated: false,
    rating: self.rating ?? match.rating,
    ratingEstimated: false,
    grade: self.grade || match.grade || null,
    firstKills: self.firstKills ?? match.firstKills ?? null,
    plants: self.plants ?? match.plants ?? null,
    defuses: self.defuses ?? match.defuses ?? null,
    // 记分板真值：残局胜场与段位。残局没有机会数，不能算胜率；段位用于本人同段位历史参考线。
    clutch: self.clutch ?? match.clutch ?? null,
    tier: self.tier ?? match.tier ?? null,
    tierName: self.tierName || match.tierName || null,
    weapons: self.weapons?.length ? self.weapons : match.weapons || null,
  };
}

// 把「选手」tab 的攻防/KAST/武器真值写回对局。roundLog 用于按回合算攻守胜率，
// sideStats 保留接口原始的攻防击杀死亡汇总，weapons 用于生涯武器分析。
function mergeRoundDetailsIntoMatch(match, detail) {
  if (!detail?.ok) return match;
  return {
    ...match,
    kast: detail.kast ?? match.kast,
    kastEstimated: false,
    sideStats: detail.attack || detail.defense
      ? { attack: detail.attack || null, defense: detail.defense || null }
      : match.sideStats || null,
    roundLog: Array.isArray(detail.rounds) && detail.rounds.length ? detail.rounds : match.roundLog || null,
    weapons: Array.isArray(detail.weapons) && detail.weapons.length ? detail.weapons : match.weapons || null,
  };
}

async function runSmokeTest() {
  await new Promise((resolve) => setTimeout(resolve, 1400));
  const checks = {};
  try {
    checks.demoLoaded = await mainWindow.webContents.executeJavaScript(`(async () => { await window.valoscope.loadDemo(); await new Promise(r => setTimeout(r, 350)); return true; })()`);
    // README 配图：在 demo 刚载入、界面状态干净时抓取总览/地图/生涯三页。
    if (process.argv.includes('--readme-shots')) {
      const shotDir = path.join(app.getPath('temp'), 'valoscope-smoke-output');
      fs.mkdirSync(shotDir, { recursive: true });
      for (const [page, filename] of [['overview', 'readme-overview.png'], ['maps', 'readme-maps.png'], ['career', 'readme-career.png']]) {
        await mainWindow.webContents.executeJavaScript(`(async () => {
          document.querySelector('[data-page="${page}"]')?.click();
          await new Promise(r => setTimeout(r, 900));
        })()`);
        fs.writeFileSync(path.join(shotDir, filename), (await mainWindow.webContents.capturePage()).toPNG());
      }
      await mainWindow.webContents.executeJavaScript(`document.querySelector('[data-page="overview"]')?.click()`);
    }
    checks.brandAvatars = await mainWindow.webContents.executeJavaScript(`[...document.querySelectorAll('.mini-mark img,.brand-mark img,.login-orb img')].filter(i => i.complete && i.naturalWidth > 0).length`);
    // 标题栏不再重复放品牌小标和字样，侧边栏大标保留。
    checks.titlebarBrandRemoved = await mainWindow.webContents.executeJavaScript(`(() => {
      const bar = document.querySelector('.titlebar');
      return Boolean(bar) && !bar.querySelector('.titlebar-brand,.mini-mark') && !bar.textContent.includes('VALOSCOPE');
    })()`);
    // 主题切换在左，最小化/最大化/关闭三个按钮固定在右上角。
    checks.titlebarLayout = await mainWindow.webContents.executeJavaScript(`(() => {
      const bar = document.querySelector('.titlebar');
      const theme = document.querySelector('#themeQuickButton');
      const controls = document.querySelector('.window-controls');
      const buttons = controls ? [...controls.querySelectorAll('[data-window]')].map((b) => b.dataset.window).join(',') : '';
      return Boolean(bar && theme && controls && bar.querySelector('.titlebar-left')?.contains(theme)
        && !controls.contains(theme) && buttons === 'minimize,maximize,close'
        && bar.getBoundingClientRect().right - controls.getBoundingClientRect().right < 2);
    })()`);
    checks.metricCards = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('#metricGrid .metric-card').length`);
    checks.tempoCards = await mainWindow.webContents.executeJavaScript(`(() => {
      const text = document.querySelector('#metricGrid')?.textContent || '';
      return text.includes('KPR') && text.includes('DPR');
    })()`);
    // 战斗评分与表现评分同格、KPR/DPR 同格，爆头率（精准击败）回归。
    checks.combatDualCards = await mainWindow.webContents.executeJavaScript(`(() => {
      const grid = document.querySelector('#metricGrid');
      const text = grid?.textContent || '';
      return grid && grid.querySelectorAll('.metric-value.dual').length >= 2
        && text.includes('表现评分') && text.includes('KPR') && text.includes('DPR') && text.includes('爆头率');
    })()`);
    checks.mapCards = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('.map-preview').length`);
    checks.mapPreviewImages = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('#mapPreview img').length`);
    checks.recentRows = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('#recentMatchesTable tbody tr').length`);
    checks.seasonOptions = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('#seasonFilter option').length`);
    checks.trendSwitch = await mainWindow.webContents.executeJavaScript(`(async () => { document.querySelector('[data-metric="rating"]').click(); await new Promise(r => setTimeout(r, 120)); const title = document.querySelector('#chartTitle').textContent; document.querySelector('[data-metric="acs"]').click(); await new Promise(r => setTimeout(r, 120)); return title.includes('表现评分') && document.querySelector('#chartTitle').textContent.includes('ACS'); })()`);
    await mainWindow.webContents.executeJavaScript(`document.querySelector('[data-page="maps"]').click()`);
    checks.mapAnalysisCards = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('.map-analysis-card').length`);
    checks.mapAnalysisImages = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('#mapAnalysis .map-analysis-cover img').length`);
    checks.mapSideBars = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('#mapAnalysis .map-side-bar').length`);
    // 攻守条长度必须表示胜率本身，回合数只作为样本说明；旧的 flex 按回合数分配长度会误读。
    checks.mapSideRateBars = await mainWindow.webContents.executeJavaScript(`(() => {
      const bars = [...document.querySelectorAll('#mapAnalysis .map-side-bar')];
      if (!bars.length) return false;
      return bars.every((bar) => {
        const rows = [...bar.querySelectorAll('.map-side-row')];
        if (rows.length !== 2) return false;
        return rows.every((row) => {
          const width = parseFloat(row.querySelector('.map-side-fill')?.style.width || '');
          const value = row.querySelector('.map-side-value')?.textContent || '';
          return Number.isFinite(width) && width >= 0 && width <= 100 && (value === '—' || /^[0-9]+%$/.test(value));
        });
      });
    })()`);
    checks.rankIcon = await mainWindow.webContents.executeJavaScript(`Boolean(document.querySelector('#rankEmblem img'))`);
    checks.mapDetail = await mainWindow.webContents.executeJavaScript(`(async () => { document.querySelector('.map-analysis-card').click(); await new Promise(r => setTimeout(r, 120)); const rows = document.querySelectorAll('#mapDetailContent .map-agent-table tbody tr').length; const modal = !document.querySelector('#mapDetailModal').hidden; document.querySelector('#mapDetailModal').click(); return { rows, modal, closed: document.querySelector('#mapDetailModal').hidden }; })()`);
    checks.themeQuick = await mainWindow.webContents.executeJavaScript(`(async () => { await window.valoscope.saveSettings({ theme: 'dark' }); await new Promise(r => setTimeout(r, 180)); const dark = document.body.classList.contains('theme-dark'); document.querySelector('#themeQuickButton').click(); await new Promise(r => setTimeout(r, 220)); const light = document.body.classList.contains('theme-light'); document.querySelector('#themeQuickButton').click(); await new Promise(r => setTimeout(r, 220)); return dark && light && document.querySelector('#themeQuickLabel').textContent.includes('跟随系统'); })()`);
    // 浅色模式回归：CURRENT ACT 卡片、圆环中心、地图标题都不能再是深色底上的深色文字/深色块。
    checks.lightThemeFix = await mainWindow.webContents.executeJavaScript(`(async () => {
      const before = await window.valoscope.getState();
      await window.valoscope.saveSettings({ theme: 'light' });
      await new Promise(r => setTimeout(r, 220));
      const row = document.querySelector('#recentMatchesTable tbody tr');
      if (row) { row.click(); await new Promise(r => setTimeout(r, 140)); }
      const rankBg = getComputedStyle(document.querySelector('.rank-card')).backgroundImage;
      const donutHole = getComputedStyle(document.querySelector('#winDonut'), '::after').backgroundColor;
      const drawerTitle = document.querySelector('#drawerContent .drawer-hero-copy h2');
      const mapTitle = document.querySelector('#mapDetailTitle');
      const drawerColor = drawerTitle ? getComputedStyle(drawerTitle).color : null;
      const mapColor = mapTitle ? getComputedStyle(mapTitle).color : null;
      const toast = document.querySelector('.toast');
      const toastBg = toast ? getComputedStyle(toast).backgroundColor : null;
      const toastColor = toast ? getComputedStyle(toast).color : null;
      const preview = document.querySelector('.map-preview');
      const previewAfter = preview ? getComputedStyle(preview, '::after').backgroundImage : '';
      const previewName = preview?.querySelector('.map-preview-name');
      const previewNameColor = previewName ? getComputedStyle(previewName).color : null;
      window.__smokePrevTheme = before.settings?.theme || 'dark';
      return {
        rankLight: rankBg.includes('255, 255, 255'),
        donutHole, drawerColor, mapColor, toastBg, toastColor,
        previewAfter, previewNameColor,
        ok: rankBg.includes('255, 255, 255') && donutHole === 'rgb(255, 255, 255)'
          && drawerColor === 'rgb(255, 255, 255)' && mapColor === 'rgb(255, 255, 255)'
          && (!toast || (toastBg === 'rgb(255, 255, 255)' && toastColor === 'rgb(31, 41, 55)'))
          && (!preview || (previewAfter.includes('255, 255, 255') && previewNameColor === 'rgb(17, 24, 39)'))
      };
    })()`);
    checks.lightControls = await mainWindow.webContents.executeJavaScript(`(() => {
      const option = document.querySelector('#modeFilter option');
      const toggle = document.querySelector('#settingCompact')?.nextElementSibling;
      const optionBg = option ? getComputedStyle(option).backgroundColor : null;
      const toggleBg = toggle ? getComputedStyle(toggle).backgroundColor : null;
      return {
        optionBg, toggleBg,
        ok: optionBg === 'rgb(255, 255, 255)' && toggleBg === 'rgb(203, 213, 225)'
      };
    })()`);
    checks.accountModal = await mainWindow.webContents.executeJavaScript(`(async () => {
      document.querySelector('#accountCard').click();
      await new Promise(r => setTimeout(r, 180));
      const open = !document.querySelector('#accountModal').hidden;
      const rows = document.querySelectorAll('#accountList .account-row').length;
      const deleteButtons = document.querySelectorAll('#accountList [data-delete-account]').length;
      const firstDelete = document.querySelector('#accountList [data-delete-account]');
      if (firstDelete) firstDelete.click();
      await new Promise(r => setTimeout(r, 100));
      const deleteModal = !document.querySelector('#deleteAccountModal').hidden;
      // 入场动画 .2s，读取时机敏感：轮询等待 animationName，避免偶发 none 抖动。
      let deleteAnimated = getComputedStyle(document.querySelector('#deleteAccountModal')).animationName;
      for (let t = 0; t < 12 && deleteAnimated !== 'backdropIn'; t++) {
        await new Promise(r => setTimeout(r, 60));
        deleteAnimated = getComputedStyle(document.querySelector('#deleteAccountModal')).animationName;
      }
      const hasCheckbox = Boolean(document.querySelector('#deleteAccountData'));
      document.querySelector('#deleteAccountModal').click();
      document.querySelector('#accountModal').click();
      await new Promise(r => setTimeout(r, 80));
      return { open, rows, deleteButtons, deleteModal, deleteAnimated, hasCheckbox, closed: document.querySelector('#accountModal').hidden };
    })()`);
    // 回归：删除按钮必须带真实账号 id（不是字面量拼接串）；走完整 UI 点击后该账号从列表消失。
    checks.accountDeleteFlow = await mainWindow.webContents.executeJavaScript(`(async () => {
      await window.valoscope.switchAccount('diag-ui-other');
      await window.valoscope.switchAccount('diag-ui-active');
      document.querySelector('#accountCard').click();
      await new Promise(r => setTimeout(r, 200));
      const delBtns = [...document.querySelectorAll('#accountList [data-delete-account]')];
      // 所有删除按钮的 id 必须是真实账号 id，绝不能是 "' + esc(account.id) + '" 这类字面量。
      const idLiteralBug = delBtns.some(b => /esc\\(account/.test(b.dataset.deleteAccount || ''));
      const targetBtn = delBtns.find(b => b.dataset.deleteAccount === 'diag-ui-other');
      targetBtn?.click();
      await new Promise(r => setTimeout(r, 200));
      document.querySelector('#deleteAccountOk')?.click();
      await new Promise(r => setTimeout(r, 400));
      const domIds = [...document.querySelectorAll('#accountList .account-row')].map(r => r.dataset.account);
      const apiIds = (await window.valoscope.listAccounts()).map(a => a.id);
      const errToast = [...document.querySelectorAll('.toast')].some(t => /账号不存在/.test(t.textContent));
      await window.valoscope.switchAccount('local');
      return { found: Boolean(targetBtn), idLiteralBug, goneFromDom: !domIds.includes('diag-ui-other'), goneFromApi: !apiIds.includes('diag-ui-other'), errToast };
    })()`);
    const lightOutputDir = path.join(app.getPath('temp'), 'valoscope-smoke-output');
    fs.mkdirSync(lightOutputDir, { recursive: true });
    // 四档字号：逐档验证缩放变量、计算字号、无横向裁切，并各留一张总览页截图。
    await mainWindow.webContents.executeJavaScript(`document.querySelector('#matchDrawer')?.click()`);
    await new Promise((resolve) => setTimeout(resolve, 160));
    checks.fontScales = [];
    for (const scale of ['small', 'normal', 'large', 'xlarge']) {
      await mainWindow.webContents.executeJavaScript(`(async () => { await window.valoscope.saveSettings({ fontScale: '${scale}' }); await new Promise(r => setTimeout(r, 180)); return true; })()`);
      const row = await mainWindow.webContents.executeJavaScript(`(() => {
        const bodyFs = parseFloat(getComputedStyle(document.body).fontSize);
        const metric = document.querySelector('#metricGrid .metric-value');
        const metricFs = metric ? parseFloat(getComputedStyle(metric).fontSize) : 0;
        const varScale = getComputedStyle(document.body).getPropertyValue('--font-scale').trim();
        const clipped = [...document.querySelectorAll('#metricGrid .metric-card, .nav-item, .page-head')]
          .filter(el => el.scrollWidth > el.clientWidth + 2).length;
        return { scale: '${scale}', bodyFs, metricFs, varScale, clipped };
      })()`);
      checks.fontScales.push(row);
      fs.writeFileSync(path.join(lightOutputDir, `smoke-font-${scale}.png`), (await mainWindow.webContents.capturePage()).toPNG());
      if (scale === 'xlarge') {
        await mainWindow.webContents.executeJavaScript(`document.querySelector('#settingsButton').click()`);
        await new Promise((resolve) => setTimeout(resolve, 220));
        checks.fontSettingsClipped = await mainWindow.webContents.executeJavaScript(`[...document.querySelectorAll('#settingsModal .setting-row')].filter(el => el.scrollWidth > el.clientWidth + 2).length`);
        fs.writeFileSync(path.join(lightOutputDir, 'smoke-font-settings.png'), (await mainWindow.webContents.capturePage()).toPNG());
        await mainWindow.webContents.executeJavaScript(`document.querySelector('#settingsModal')?.click()`);
        await new Promise((resolve) => setTimeout(resolve, 120));
      }
    }
    await mainWindow.webContents.executeJavaScript(`(async () => { await window.valoscope.saveSettings({ fontScale: 'normal' }); await new Promise(r => setTimeout(r, 160)); })()`);
    checks.fontScalesOk = checks.fontScales.length === 4
      && checks.fontScales.every((row, i) => Number(row.varScale) === [0.9, 1, 1.12, 1.25][i]
        && Number.isFinite(row.bodyFs) && row.bodyFs > 0 && Number.isFinite(row.metricFs) && row.metricFs > 0 && row.clipped === 0)
      && checks.fontScales[3].bodyFs > checks.fontScales[0].bodyFs;
    // 设置弹窗实时预览截图：先在深色标准档打开，改浅色+特大档但先不保存。
    checks.previewDiag = await mainWindow.webContents.executeJavaScript(`(async () => {
      await window.valoscope.saveSettings({ theme: 'dark', fontScale: 'normal' });
      await new Promise(r => setTimeout(r, 180));
      document.querySelector('#settingsButton').click();
      await new Promise(r => setTimeout(r, 200));
      const themeSel = document.querySelector('#modalSettingTheme');
      const scaleSel = document.querySelector('#modalSettingFontScale');
      themeSel.value = 'light';
      themeSel.dispatchEvent(new Event('change', { bubbles: true }));
      scaleSel.value = 'xlarge';
      scaleSel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 600));
      return {
        bodyClass: document.body.className,
        bodyBg: getComputedStyle(document.body).backgroundColor,
        shellBg: getComputedStyle(document.querySelector('.app-shell') || document.body).backgroundColor,
        modalBg: getComputedStyle(document.querySelector('#settingsModal .modal')).backgroundColor,
      };
    })()`);
    fs.writeFileSync(path.join(lightOutputDir, 'smoke-settings-live-preview.png'), (await mainWindow.webContents.capturePage()).toPNG());
    await mainWindow.webContents.executeJavaScript(`(async () => {
      document.querySelector('#settingsModal .modal-close').click();
      await new Promise(r => setTimeout(r, 160));
      return true;
    })()`);
    // 设置弹窗实时预览：改动即生效但不写盘；关闭不保存要还原；点保存才持久化。
    checks.settingsLivePreview = await mainWindow.webContents.executeJavaScript(`(async () => {
      const state = await window.valoscope.getState();
      const originalTheme = state.settings?.theme || 'dark';
      const originalScale = state.settings?.fontScale || 'normal';
      document.querySelector('#settingsButton').click();
      await new Promise(r => setTimeout(r, 200));
      const themeSel = document.querySelector('#modalSettingTheme');
      const scaleSel = document.querySelector('#modalSettingFontScale');
      const startFs = parseFloat(getComputedStyle(document.body).fontSize);
      const previewTheme = originalTheme === 'light' ? 'dark' : 'light';
      themeSel.value = previewTheme;
      themeSel.dispatchEvent(new Event('change', { bubbles: true }));
      scaleSel.value = 'xlarge';
      scaleSel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 140));
      const preview = {
        themeApplied: document.body.classList.contains(previewTheme === 'light' ? 'theme-light' : 'theme-dark'),
        scaleApplied: document.body.classList.contains('font-xlarge'),
        fsGrew: parseFloat(getComputedStyle(document.body).fontSize) > startFs,
        persisted: (await window.valoscope.getState()).settings?.theme === previewTheme,
      };
      document.querySelector('#settingsModal .modal-close').click();
      await new Promise(r => setTimeout(r, 160));
      const restored = {
        theme: document.body.classList.contains(originalTheme === 'light' ? 'theme-light' : 'theme-dark'),
        fs: Math.abs(parseFloat(getComputedStyle(document.body).fontSize) - startFs) < 0.6,
        closed: document.querySelector('#settingsModal').hidden,
      };
      document.querySelector('#settingsButton').click();
      await new Promise(r => setTimeout(r, 200));
      document.querySelector('#modalSettingFontScale').value = 'large';
      document.querySelector('#modalSettingFontScale').dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('#saveSettingsButton').click();
      await new Promise(r => setTimeout(r, 280));
      const saved = await window.valoscope.getState();
      const result = {
        ...preview, ...restored,
        savedScale: saved.settings?.fontScale,
        savedApplied: document.body.classList.contains('font-large'),
        modalClosed: document.querySelector('#settingsModal').hidden,
      };
      result.ok = preview.themeApplied && preview.scaleApplied && preview.fsGrew && !preview.persisted
        && restored.theme && restored.fs && restored.closed
        && result.savedScale === 'large' && result.savedApplied && result.modalClosed;
      await window.valoscope.saveSettings({ theme: originalTheme, fontScale: originalScale });
      await new Promise(r => setTimeout(r, 180));
      return result;
    })()`);
    // 恢复抽屉，后续逐回合与长 ID 断言仍按原流程继续。
    await mainWindow.webContents.executeJavaScript(`(async () => {
      const row = document.querySelector('#recentMatchesTable tbody tr');
      row?.click();
      await new Promise(r => setTimeout(r, 220));
    })()`);
    const drawerImage = await mainWindow.webContents.capturePage();
    fs.writeFileSync(path.join(lightOutputDir, 'smoke-light-drawer.png'), drawerImage.toPNG());
    checks.roundTimeline = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('#drawerContent .round-timeline .round-cell').length`);
    await mainWindow.webContents.executeJavaScript(`document.querySelector('#matchDrawer')?.click()`);
    // 长 ID 必须完整展示，且宽屏按钮能按内容长度放宽抽屉、再收起。
    checks.drawerLongId = await mainWindow.webContents.executeJavaScript(`(async () => {
      const row = [...document.querySelectorAll('#recentMatchesTable tbody tr')].find((r) => (r.dataset.match || '').includes('smoke-long-id'));
      if (!row) return { found: false };
      row.click();
      await new Promise((r) => setTimeout(r, 180));
      const shown = document.querySelector('#drawerContent .match-id')?.textContent || '';
      const drawer = document.querySelector('.match-drawer');
      const before = drawer.getBoundingClientRect().width;
      document.querySelector('#drawerExpandButton').click();
      let after = before;
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 60));
        after = drawer.getBoundingClientRect().width;
        if (after > before + 100) break;
      }
      const wideClass = drawer.classList.contains('wide');
      const wide = wideClass && after > before + 100;
      document.querySelector('#drawerExpandButton').click();
      await new Promise((r) => setTimeout(r, 460));
      return { found: true, full: shown.includes('smoke-long-id') && shown.length > 24, wide, restored: !drawer.classList.contains('wide'), diag: { before, after, wideClass, btn: document.querySelector('#drawerExpandButton')?.textContent } };
    })()`);
    // 留一张宽屏长 ID 的实际截图，便于目视确认记分板不再被裁切。
    await mainWindow.webContents.executeJavaScript(`(async () => {
      const row = [...document.querySelectorAll('#recentMatchesTable tbody tr')].find((r) => (r.dataset.match || '').includes('smoke-long-id'));
      if (!row) return;
      row.click();
      await new Promise((r) => setTimeout(r, 180));
      document.querySelector('#drawerExpandButton')?.click();
      await new Promise((r) => setTimeout(r, 460));
    })()`);
    fs.writeFileSync(path.join(lightOutputDir, 'smoke-drawer-wide.png'), (await mainWindow.webContents.capturePage()).toPNG());
    await mainWindow.webContents.executeJavaScript(`(() => { const d = document.querySelector('.match-drawer'); if (d) d.scrollTop = d.scrollHeight; })()`);
    fs.writeFileSync(path.join(lightOutputDir, 'smoke-drawer-wide-bottom.png'), (await mainWindow.webContents.capturePage()).toPNG());
    await mainWindow.webContents.executeJavaScript(`(async () => {
      await window.valoscope.saveSettings({ theme: 'light' });
      document.querySelector('#matchDrawer')?.click();
      document.querySelector('[data-page="overview"]')?.click();
      await new Promise(r => setTimeout(r, 300));
    })()`);
    fs.writeFileSync(path.join(lightOutputDir, 'smoke-light-overview.png'), (await mainWindow.webContents.capturePage()).toPNG());
    // 浅色地图表现卡片：滚动到地图区，直观确认遮罩与名称可读性。
    await mainWindow.webContents.executeJavaScript(`(async () => {
      document.querySelector('#mapPreview')?.scrollIntoView({ block: 'center' });
      await new Promise(r => setTimeout(r, 200));
    })()`);
    fs.writeFileSync(path.join(lightOutputDir, 'smoke-light-map-preview.png'), (await mainWindow.webContents.capturePage()).toPNG());
    await mainWindow.webContents.executeJavaScript(`(async () => {
      document.querySelector('[data-page="maps"]').click();
      await new Promise(r => setTimeout(r, 260));
    })()`);
    const mapsImage = await mainWindow.webContents.capturePage();
    fs.writeFileSync(path.join(lightOutputDir, 'smoke-light-maps.png'), mapsImage.toPNG());
    await mainWindow.webContents.executeJavaScript(`(async () => {
      await window.valoscope.saveSettings({ theme: window.__smokePrevTheme || 'dark' });
      await new Promise(r => setTimeout(r, 120));
    })()`);
    await mainWindow.webContents.executeJavaScript(`document.querySelector('[data-page="agents"]').click()`);
    checks.agentRows = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('#agentAnalysis tbody tr').length`);
    await mainWindow.webContents.executeJavaScript(`document.querySelector('[data-page="career"]').click()`);
    checks.careerSeasons = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('#careerSeasons .season-card').length`);
    checks.careerTrendCards = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('#careerTrends .season-trend-card').length`);
    checks.dualTrendCards = await mainWindow.webContents.executeJavaScript(`(() => {
      const text = document.querySelector('#careerTrends')?.textContent || '';
      return text.includes('输出曲线') && text.includes('枪法曲线') && text.includes('滚动均值');
    })()`);
    checks.careerTrendSvg = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('#careerTrends .season-trend-chart svg path').length`);
    checks.careerTrendPoints = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('#careerTrends .season-trend-chart svg circle').length`);
    checks.careerTrendSwitch = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('#careerTrendSwitch button').length`);
    checks.careerTrendToggle = await mainWindow.webContents.executeJavaScript(`(async () => { const b = document.querySelector('#careerTrendSwitch button[data-metric="winRate"]'); if (!b) return false; b.click(); await new Promise(r => setTimeout(r, 100)); const on = b.classList.contains('active') && document.querySelectorAll('#careerTrends .season-trend-chart svg circle').length > 0; document.querySelector('#careerTrendSwitch button[data-metric="acs"]').click(); return on; })()`);
    checks.careerRankHistory = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('#careerRankHistory tbody tr').length`);
    // 生涯档案 KAST 应显示真值（不再是写死的「—」）：读 KAST 指标卡的数值文本。
    checks.careerKast = await mainWindow.webContents.executeJavaScript(`(() => {
      const cards = [...document.querySelectorAll('#careerMetricGrid .metric-card')];
      const card = cards.find(c => c.textContent.includes('KAST'));
      if (!card) return null;
      const v = card.querySelector('.metric-value')?.textContent || '';
      return /[0-9]/.test(v) ? v.trim() : null; // 含数字即视为真值，纯「—」返回 null
    })()`);
    // 报告导出：用真实渲染层的报告 HTML 走完整 PDF / PNG 生成链路。
    checks.reportExport = await mainWindow.webContents.executeJavaScript(`(async () => {
      const reportState = await window.valoscope.getState();
      const reportAssets = await window.valoscope.getAssets();
      const html = window.ValoReport.buildReport(reportState, reportAssets);
      const insights = (html.match(/insight-card/g) || []).length;
      const structure = html.includes('一句话速览') && html.includes('攻守与首杀') && html.includes('跨赛幕成长曲线')
        && html.includes('需提升地图') && html.includes('低效常用英雄') && html.includes('首杀率')
        && html.includes('分析结语') && html.includes('--font-display') && html.includes('Noto Sans SC')
        && html.includes('KPR / DPR') && html.includes('战斗评分 / 表现评分') && html.includes('同段位参考线') && html.includes('强项')
        && html.includes('ASSET://brand/avatar.png')
        && html.includes('class="cover-art" src="ASSET://agents/') && !html.includes('class="cover-art" src="ASSET://brand/')
        && (html.match(/[0-9]{1,2} 日/g) || []).length >= 2
        && insights >= 6 && html.includes('ASSET://') && html.includes('<svg') && !html.includes('最近对局');
      const pdf = await window.valoscope.exportReport({ html, format: 'pdf', defaultName: 'smoke' });
      const png = await window.valoscope.exportReport({ html, format: 'image', defaultName: 'smoke' });
      return { pdf: !pdf.canceled, png: !png.canceled, insights, structure, pdfPath: pdf.filePath, pngPath: png.filePath };
    })()`);
    // 报告 PNG 应是高清长图：zoom=2 让高度翻倍、deviceScaleFactor 让宽度随 DPI 提升（实测 >= 1400）。
    try {
      const pngBuf = fs.readFileSync(checks.reportExport.pngPath);
      checks.reportPngWidth = pngBuf.readUInt32BE(16);
      checks.reportPngHeight = pngBuf.readUInt32BE(20);
    } catch { checks.reportPngWidth = 0; checks.reportPngHeight = 0; }
    await mainWindow.webContents.executeJavaScript(`document.querySelector('[data-page="overview"]').click()`);
    // 等卡片入场动画结束再截图，避免预览里出现「空栏位」的假象。
    await new Promise((resolve) => setTimeout(resolve, 700));
    const outputDir = smokeMode ? path.join(app.getPath('temp'), 'valoscope-smoke-output') : path.join(__dirname, 'dist');
    fs.mkdirSync(outputDir, { recursive: true });
    const image = await mainWindow.webContents.capturePage();
    fs.writeFileSync(path.join(outputDir, 'smoke-overview.png'), image.toPNG());
      checks.passed = checks.metricCards === 8 && checks.tempoCards === true && checks.combatDualCards === true && checks.titlebarBrandRemoved === true && checks.titlebarLayout === true && checks.drawerLongId?.found === true && checks.drawerLongId?.full === true && checks.drawerLongId?.wide === true && checks.drawerLongId?.restored === true && checks.mapCards === 3 && checks.mapPreviewImages === 3 && checks.recentRows === 5 && checks.brandAvatars >= 2
      && checks.seasonOptions >= 2 && checks.trendSwitch === true
      && checks.lightControls?.ok === true && checks.fontScalesOk === true && checks.fontSettingsClipped === 0 && checks.settingsLivePreview?.ok === true && checks.accountModal?.open === true && checks.accountModal?.rows > 0 && checks.accountModal?.closed === true && checks.accountModal?.deleteButtons > 0 && checks.accountModal?.deleteModal === true && checks.accountModal?.deleteAnimated === 'backdropIn' && checks.accountModal?.hasCheckbox === true
      && checks.accountDeleteFlow?.found === true && checks.accountDeleteFlow?.idLiteralBug === false && checks.accountDeleteFlow?.goneFromDom === true && checks.accountDeleteFlow?.goneFromApi === true && checks.accountDeleteFlow?.errToast === false
      && checks.mapAnalysisCards > 0 && checks.mapAnalysisImages > 0 && checks.mapSideBars > 0 && checks.mapSideRateBars === true && checks.agentRows > 0
      && checks.lightThemeFix?.ok === true
      && checks.roundTimeline > 0 && checks.careerSeasons > 0 && checks.careerTrendCards >= 3 && checks.dualTrendCards === true && checks.careerTrendSvg > 0 && checks.careerTrendPoints >= 3
      && checks.careerTrendSwitch === 6 && checks.careerTrendToggle === true && checks.careerRankHistory > 0
      && checks.reportExport?.pdf === true && checks.reportExport?.png === true
      && checks.reportExport?.structure === true && checks.reportExport?.insights >= 4
      && checks.reportPngWidth >= 1400 && checks.reportPngHeight >= 6000 && checks.careerKast !== null
      && checks.rankIcon === true && checks.mapDetail?.modal === true && checks.mapDetail?.rows > 0 && checks.mapDetail?.closed === true
      && checks.themeQuick === true && smokeErrors.length === 0;
  } catch (error) {
    checks.passed = false;
    checks.failure = error.message;
  }
  checks.rendererErrors = smokeErrors;
  const outputDir = smokeMode ? path.join(app.getPath('temp'), 'valoscope-smoke-output') : path.join(__dirname, 'dist');
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, 'smoke-report.json'), JSON.stringify(checks, null, 2));
  app.exit(checks.passed ? 0 : 1);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    frame: false,
    backgroundColor: '#090d14',
    title: 'VALOSCOPE 无畏档案',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  mainWindow.removeMenu();
  mainWindow.webContents.on('console-message', (event) => {
    if (event.level === 'error') smokeErrors.push(event.message);
  });
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    if (smokeMode) setTimeout(runSmokeTest, 300);
  });
  mainWindow.on('closed', () => {
    if (activeQr?.controller) activeQr.controller.abort();
    activeQr = null;
    mainWindow = null;
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
}

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

function getCredential() {
  return store.getCredential() || memoryCredential;
}

function getCredentialStatus() {
  if (memoryCredential) return mval.credentialStatus(memoryCredential);
  return store.getCredentialStatus();
}

function publicState() {
  return { ...store.getState(), credential: getCredentialStatus(), themeDark: nativeTheme.shouldUseDarkColors };
}

function applyThemeSource(theme) {
  nativeTheme.themeSource = ['light', 'dark', 'system'].includes(theme) ? theme : 'system';
  send('app:themeChanged', { theme: nativeTheme.themeSource, dark: nativeTheme.shouldUseDarkColors });
}

// 列表同步只给 ACS/KDA；爆头率、ADR、评分必须逐局读记分板。
// 默认在同步后自动补最近若干场，也可以从数据管理页手动补更多。
async function enrichDetails({ limit = 20, silent = false } = {}) {
  const credential = getCredential();
  if (!credential) throw new Error('请先扫码连接掌上无畏契约账号。');
  if (getCredentialStatus().expired) throw new Error('登录态已过期，请重新扫码连接。');
  const role = await mval.getMainRole(credential);
  const incomplete = store.data.matches.filter((match) => {
    if (store.data.isDemo || !SCORED_MODES.has(match.mode)) return false;
    return match.hs === null || match.adr === null || match.rating === null || match.acs === null;
  });
  // 竞技对局优先。之前的「最近 24 场」会被乱斗/极速挤满，
  // 竞技那几场永远补不到，导致生涯 ADR 一会儿 179、一会儿 186。
  const priority = { competitive: 0, unrated: 1, premier: 2, swiftplay: 3 };
  const candidates = incomplete
    .sort((a, b) => (priority[a.mode] ?? 9) - (priority[b.mode] ?? 9)
      || (Date.parse(b.startedAt) || 0) - (Date.parse(a.startedAt) || 0))
    .slice(0, Math.max(1, Math.min(120, Number(limit) || 20)));
  if (!candidates.length) return { enriched: 0, checked: 0 };
  const results = await mval.enrichScoreboards(credential, store.data.profile, role, candidates, {
    limit: candidates.length,
    onProgress: (progress) => { if (!silent) send('data:enrichProgress', progress); },
  });
  const byId = new Map(results.filter((result) => !result.error).map((result) => [result.id, result]));
  let enriched = 0;
  const matches = store.data.matches.map((match) => {
    const board = byId.get(match.id);
    if (!board) return match;
    enriched += 1;
    return mergeScoreboardIntoMatch(match, board);
  });
  const state = store.saveState({ matches });
  if (!silent) send('app:dataChanged', state);
  return { enriched, checked: results.length, state };
}

// 补全「选手」tab 的攻守回合/KAST/武器真值。竞技优先，逐场两次请求。
async function enrichRoundDetails({ limit = 20, silent = false, force = false } = {}) {
  const credential = getCredential();
  if (!credential) throw new Error('请先扫码连接掌上无畏契约账号。');
  if (getCredentialStatus().expired) throw new Error('登录态已过期，请重新扫码连接。');
  const role = await mval.getMainRole(credential);
  const targets = store.data.matches.filter((match) => {
    if (store.data.isDemo || match.mode !== 'competitive') return false;
    if (force) return true;
    return !match.roundLog && !match.sideStats;
  }).sort((a, b) => (Date.parse(b.startedAt) || 0) - (Date.parse(a.startedAt) || 0))
    .slice(0, Math.max(1, Math.min(80, Number(limit) || 20)));
  if (!targets.length) return { enriched: 0, checked: 0 };
  const results = await mval.enrichRoundDetails(credential, role, targets, {
    limit: targets.length,
    onProgress: (progress) => { if (!silent) send('data:enrichProgress', progress); },
  });
  const byId = new Map(results.filter((r) => r.ok).map((r) => [r.id, r]));
  let enriched = 0;
  const matches = store.data.matches.map((match) => {
    const detail = byId.get(match.id);
    if (!detail) return match;
    enriched += 1;
    return mergeRoundDetailsIntoMatch(match, detail);
  });
  const headIcon = results.find((result) => result.ok && result.headIcon)?.headIcon || null;
  // 头像来自掌瓦「选手」tab 的 head_icon；没有就用已有档案头像，绝不退回英雄头像。
  const profile = store.data.profile ? { ...store.data.profile } : null;
  if (profile && headIcon && profile.avatar !== headIcon) profile.avatar = headIcon;
  const state = store.saveState({ matches, ...(profile ? { profile } : {}) });
  if (!silent) send('app:dataChanged', state);
  return { enriched, checked: results.length, state };
}

function registerIpc() {
  ipcMain.handle('app:getState', () => publicState());
  ipcMain.handle('app:getAssets', () => {
    const assetDir = path.join(__dirname, 'assets');
    return {
      maps: JSON.parse(fs.readFileSync(path.join(assetDir, 'maps.json'), 'utf8')).data,
      agents: JSON.parse(fs.readFileSync(path.join(assetDir, 'agents.json'), 'utf8')).data,
      ranks: JSON.parse(fs.readFileSync(path.join(assetDir, 'ranks.json'), 'utf8')).data,
    };
  });
  ipcMain.handle('app:loadDemo', () => {
    memoryCredential = null;
    const demo = createDemoData();
    // 冒烟数据刻意造一条超长对局编号，验证详情不会被截断。
    if (smokeMode && demo.matches.length) demo.matches[0].id = `${demo.matches[0].id}-smoke-long-id-0123456789abcdef`;
    // 示例数据同样经过归一化，确保赛幕、评分、估算标记等字段与真实同步一致。
    demo.matches = normalizeMatches(demo.matches);
    demo.rankHistory = [
      { rank: '铂金 III', rankTier: 17, season: '2026-a4', at: Date.now() - 40 * 86400000 },
      { rank: '钻石 II', rankTier: 21, season: '2026-a6', at: Date.now() },
    ];
    const next = store.saveState(demo);
    send('app:dataChanged', next);
    return next;
  });
  ipcMain.handle('app:resetData', () => {
    memoryCredential = null;
    store.clearCredential();
    return store.resetData();
  });
  ipcMain.handle('app:saveSettings', (_event, patch) => {
    const settings = store.saveSettings(patch || {});
    applyThemeSource(settings.theme);
    send('app:settingsChanged', { ...settings, themeDark: nativeTheme.shouldUseDarkColors });
    return { ...settings, themeDark: nativeTheme.shouldUseDarkColors };
  });

  ipcMain.handle('account:list', () => store.listAccounts());
  ipcMain.handle('account:switch', (_event, id) => {
    if (activeQr?.controller) activeQr.controller.abort();
    activeQr = null;
    memoryCredential = null;
    const state = store.switchAccount(id);
    applyThemeSource(store.settings?.theme);
    send('app:dataChanged', state);
    send('app:settingsChanged', { ...store.settings, themeDark: nativeTheme.shouldUseDarkColors });
    send('app:themeChanged', { theme: nativeTheme.themeSource, dark: nativeTheme.shouldUseDarkColors });
    return state;
  });
  ipcMain.handle('account:delete', (_event, id, deleteData) => {
    if (activeQr?.controller) activeQr.controller.abort();
    activeQr = null;
    memoryCredential = null;
    const result = store.deleteAccount(id, Boolean(deleteData));
    applyThemeSource(store.settings?.theme);
    send('app:dataChanged', result.state);
    send('app:settingsChanged', { ...store.settings, themeDark: nativeTheme.shouldUseDarkColors });
    send('app:themeChanged', { theme: nativeTheme.themeSource, dark: nativeTheme.shouldUseDarkColors });
    return result;
  });

  ipcMain.handle('auth:startQr', async (_event, requestedProvider = 'wechat') => {
    const provider = requestedProvider === 'qq' ? 'qq' : 'wechat';
    if (activeQr?.controller) activeQr.controller.abort();
    const controller = new AbortController();
    const entry = { controller, provider };
    activeQr = entry;
    const isCurrent = () => activeQr === entry && !controller.signal.aborted;
    let qr;
    let qqSession;
    if (provider === 'qq') {
      qqSession = new QrSession(controller.signal);
      qr = { image: await qqSession.create() };
    } else {
      qr = await mval.createWechatQr();
    }
    if (!isCurrent()) throw new Error('本次扫码已取消。');
    send('auth:qrCreated', { image: qr.image, expiresIn: 180, provider });
    const deadline = Date.now() + 175000;
    try {
      while (Date.now() < deadline) {
        if (!isCurrent()) throw new Error('本次扫码已取消。');
        const result = provider === 'qq'
          ? await qqSession.poll()
          : await mval.pollWechat(qr.uuid, controller.signal);
        if (!isCurrent()) throw new Error('本次扫码已取消。');
        if (result.status === 'scanned') {
          send('auth:qrStatus', { status: 'scanned', message: '已扫码，请在手机上确认', provider });
        } else if (result.status === 'confirmed') {
          send('auth:qrStatus', { status: 'confirming', message: '正在读取账号信息…', provider });
          const credential = provider === 'qq'
            ? await mval.loginByQQ(result)
            : await mval.loginByWechat(result.code);
          if (!isCurrent()) throw new Error('本次扫码已取消。');
          // 新账号切到独立档案目录；旧账号的数据和登录态原样保留。
          const accountId = mval.accountIdFromCredential(credential);
          if (store.accountId !== accountId) {
            memoryCredential = null;
            store.switchAccount(accountId, { label: `${provider === 'qq' ? 'QQ' : '微信'}账号`, provider });
            send('app:dataChanged', publicState());
            applyThemeSource(store.settings?.theme);
            send('app:settingsChanged', { ...store.settings, themeDark: nativeTheme.shouldUseDarkColors });
          }
          try {
            store.setCredential(credential);
            memoryCredential = null;
          } catch {
            memoryCredential = credential;
            send('app:notice', { type: 'warning', message: '系统加密存储不可用，登录态仅保留在本次运行中。' });
          }
          send('auth:qrStatus', { status: 'success', message: `${provider === 'qq' ? 'QQ' : '微信'}账号已连接`, provider });
          activeQr = null;
          return { credential: getCredentialStatus(), provider };
        }
        await new Promise((resolve) => setTimeout(resolve, provider === 'qq' ? 1200 : 1800));
      }
      throw new Error('二维码已过期，请刷新后重新扫码。');
    } finally {
      if (activeQr === entry) activeQr = null;
    }
  });

  ipcMain.handle('auth:cancelQr', () => {
    if (activeQr?.controller) activeQr.controller.abort();
    activeQr = null;
    return true;
  });

  ipcMain.handle('auth:logout', () => {
    // 只清当前账号的登录态；本机战绩、档案、段位历史全部保留。
    memoryCredential = null;
    store.clearCredential();
    const state = publicState();
    send('app:dataChanged', state);
    return state;
  });

  ipcMain.handle('auth:sync', async (_event, options = {}) => {
    const credential = getCredential();
    if (!credential) throw new Error('请先扫码连接掌上无畏契约账号。');
    if (getCredentialStatus().expired) throw new Error('登录态已过期，请重新扫码连接。');
    const result = await mval.syncMatches(credential, {
      // 3650 表示"全生涯"：按日期截止 + 分页上限双重约束，尽量把掌瓦可返回的历史都拉下来。
      days: Math.min(3650, Math.max(7, Number(options.days) || store.settings?.syncDays || 180)),
      pages: Math.min(60, Math.max(1, Number(options.pages) || store.settings?.syncPages || 12)),
      onProgress: (progress) => send('auth:syncProgress', progress),
    });
    const incoming = normalizeMatches(result.matches);
    const merged = mergeMatches(store.data.matches.filter((m) => !store.data.isDemo), incoming);
    // 每次同步留档当前段位，形成生涯段位历史；同一赛幕同一段位不重复记录。
    const history = Array.isArray(store.data.rankHistory) ? store.data.rankHistory.slice() : [];
    const season = seasonForStartedAt(result.fetchedAt, {});
    const last = history.at(-1);
    if (result.profile?.rank && (!last || last.rank !== result.profile.rank || last.season !== season)) {
      history.push({ rank: result.profile.rank, rankTier: result.profile.rankTier ?? null, season, at: result.fetchedAt });
    }
    const state = store.saveState({
      profile: result.profile,
      rankHistory: history.slice(-60),
      matches: merged,
      lastSyncedAt: result.fetchedAt,
      syncWindowDays: result.syncedDays,
      source: '掌上无畏契约',
      isDemo: false,
    });
    // 落盘列表接口原始样本（脱敏），与记分板诊断一起用于核对掌瓦字段结构。
    if (result.rawSample) {
      try {
        const diagDir = path.join(store.accountDir(), 'diagnostics');
        fs.mkdirSync(diagDir, { recursive: true });
        fs.writeFileSync(path.join(diagDir, 'match-list-sample.json'), JSON.stringify(scrubCredentials(result.rawSample), null, 2), 'utf8');
      } catch (diagError) {
        console.warn('列表诊断日志写入失败（不影响使用）:', diagError.message);
      }
    }
    send('app:dataChanged', state);
    // 同步后自动补最近 24 场回合制对局的真实爆头率/ADR/评分；失败的不影响已同步战绩。
    let enriched = 0;
    try {
      send('auth:syncProgress', { stage: 'details', fetched: incoming.length, done: 0, total: 24 });
      const result = await enrichDetails({ limit: 24, silent: true });
      enriched = result.enriched;
    } catch (error) {
      console.warn('自动补全记分板失败（不影响战绩列表）:', error.message);
    }
    // 再补最近竞技对局的攻守回合/KAST/武器真值（每场两次请求）。
    try {
      send('auth:syncProgress', { stage: 'rounds', fetched: incoming.length, done: 0, total: 12 });
      await enrichRoundDetails({ limit: 12, silent: true });
    } catch (error) {
      console.warn('自动补全攻守回合失败（不影响战绩列表）:', error.message);
    }
    const finalState = store.getState();
    send('app:dataChanged', finalState);
    return { ...finalState, fetched: incoming.length, enriched };
  });

  ipcMain.handle('data:enrichDetails', async (_event, options = {}) => {
    const result = await enrichDetails({ limit: options.limit || 60 });
    return { enriched: result.enriched, checked: result.checked, state: store.getState() };
  });

  ipcMain.handle('data:enrichRounds', async (_event, options = {}) => {
    const result = await enrichRoundDetails({ limit: options.limit || 40, force: !!options.force });
    return { enriched: result.enriched, checked: result.checked, state: store.getState() };
  });

  ipcMain.handle('match:rounds', async (_event, matchId) => {
    const credential = getCredential();
    if (!credential) throw new Error('请先扫码连接账号，才能读取单局攻守回合数据。');
    if (getCredentialStatus().expired) throw new Error('登录态已过期，请重新扫码连接。');
    const match = store.data.matches.find((item) => item.id === matchId);
    if (!match) throw new Error('找不到这场对局的记录。');
    const role = await mval.getMainRole(credential);
    const [rounds, overview] = await Promise.all([
      mval.fetchPlayerRounds(credential, match, role),
      mval.fetchRoundOverview(credential, match, role),
    ]);
    // 落盘脱敏诊断，便于核对攻守字段。
    try {
      const diagDir = path.join(store.dir, 'diagnostics');
      fs.mkdirSync(diagDir, { recursive: true });
      fs.writeFileSync(path.join(diagDir, `rounds-${String(match.id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40)}.json`), JSON.stringify(scrubCredentials(rounds.raw || {}), null, 2), 'utf8');
    } catch (diagError) {
      console.warn('回合诊断日志写入失败（不影响使用）:', diagError.message);
    }
    const detail = {
      ok: true, rounds: rounds.rounds, attack: rounds.attack, defense: rounds.defense,
      kast: rounds.kast, weapons: overview.weapons,
    };
    const updatedMatch = mergeRoundDetailsIntoMatch(match, detail);
    const matches = store.data.matches.map((item) => (item.id === matchId ? updatedMatch : item));
    store.saveState({ matches });
    send('app:dataChanged', store.getState());
    return { matchId, ...detail, fetchedAt: Date.now() };
  });

  ipcMain.handle('match:scoreboard', async (_event, matchId) => {
    const credential = getCredential();
    if (!credential) throw new Error('请先扫码连接账号，才能读取单局完整记分板。');
    if (getCredentialStatus().expired) throw new Error('登录态已过期，请重新扫码连接。');
    const match = store.data.matches.find((item) => item.id === matchId);
    if (!match) throw new Error('找不到这场对局的记录。');
    const board = await mval.getMatchScoreboard(credential, match, store.data.profile);
    const players = board.players || [];
    // 落盘脱敏诊断：掌瓦私有接口字段从未公开且会变，保留一份原始结构便于精确核对。
    try {
      const diagDir = path.join(store.dir, 'diagnostics');
      fs.mkdirSync(diagDir, { recursive: true });
      const safe = scrubCredentials(board.raw || {});
      fs.writeFileSync(path.join(diagDir, `scoreboard-${String(match.id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40)}.json`), JSON.stringify(safe, null, 2), 'utf8');
    } catch (diagError) {
      console.warn('诊断日志写入失败（不影响使用）:', diagError.message);
    }
    // 记分板是掌瓦唯一提供爆头率/ADR/评分的接口，回填后总览也会用真值。
    const updatedMatch = mergeScoreboardIntoMatch(match, board);
    if (updatedMatch !== match) {
      const matches = store.data.matches.map((item) => (item.id === matchId ? updatedMatch : item));
      store.saveState({ matches });
    }
    const self = players.find((player) => player.isSelf);
    return { matchId, players, match: updatedMatch, weapons: self?.weapons || [], fetchedAt: Date.now() };
  });

  ipcMain.handle('data:import', async () => {
    const selected = await dialog.showOpenDialog(mainWindow, {
      title: '导入战绩 JSON',
      filters: [{ name: 'VALOSCOPE 战绩文件', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (selected.canceled || !selected.filePaths[0]) return { canceled: true };
    const file = selected.filePaths[0];
    const stat = fs.statSync(file);
    if (stat.size > 15 * 1024 * 1024) throw new Error('文件超过 15 MB，请选择正确的战绩文件。');
    let payload;
    try {
      payload = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      throw new Error('JSON 格式无效，无法导入。');
    }
    const matches = normalizeMatches(payload);
    if (!matches.length) throw new Error('文件里没有可识别的对局记录。');
    const importedProfile = payload.profile || payload.data?.profile || null;
    const merged = mergeMatches(store.data.matches.filter((m) => !store.data.isDemo), matches);
    const state = store.saveState({
      profile: importedProfile || (store.data.isDemo ? null : store.data.profile),
      matches: merged,
      lastSyncedAt: Date.now(),
      source: '本地导入',
      isDemo: false,
    });
    send('app:dataChanged', state);
    return { ...state, imported: matches.length };
  });

  ipcMain.handle('data:export', async () => {
    if (!store.data.matches.length) throw new Error('当前没有可导出的战绩。');
    const selected = await dialog.showSaveDialog(mainWindow, {
      title: '导出战绩备份',
      defaultPath: `VALOSCOPE-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON 战绩备份', extensions: ['json'] }],
    });
    if (selected.canceled || !selected.filePath) return { canceled: true };
    const payload = {
      app: 'VALOSCOPE', version: 1, exportedAt: new Date().toISOString(),
      profile: store.data.profile,
      matches: store.data.matches.map(({ raw, ...match }) => match),
    };
    fs.writeFileSync(selected.filePath, JSON.stringify(payload, null, 2), 'utf8');
    return { exported: payload.matches.length, filePath: selected.filePath };
  });

  // 生成精美分析报告：渲染层负责产出 HTML，这里用隐藏窗口转成 PDF 或长图 PNG。
  ipcMain.handle('report:export', async (_event, options = {}) => {
    let { html } = options;
    const { format = 'pdf', defaultName = 'VALOSCOPE-分析报告' } = options;
    if (typeof html !== 'string' || html.length < 100) throw new Error('报告内容生成失败，请重试。');
    // 报告用本地临时 HTML + file:// 加载（base64 内联会让 data: URL 超过 Chromium 长度限制）。
    // 把 ASSET://<kind>/<file> 占位替换为本地图片的 file:// 绝对路径。
    const assetDir = path.join(__dirname, 'assets');
    html = html.replace(/ASSET:\/\/(maps|agents|ranks|brand)\/([A-Za-z0-9_.-]+)/g, (match, kind, file) => {
      const safe = String(file).replace(/[^A-Za-z0-9_.-]/g, '');
      const full = path.join(assetDir, kind, safe);
      if (fs.existsSync(full)) return 'file:///' + full.replace(/\\/g, '/');
      return 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs='; // 1x1 透明占位
    });
    const tmpHtml = path.join(app.getPath('temp'), `valoscope-report-${Date.now()}.html`);
    fs.writeFileSync(tmpHtml, html, 'utf8');
    let filePath;
    if (smokeMode) {
      const outDir = path.join(app.getPath('temp'), 'valoscope-smoke-output');
      fs.mkdirSync(outDir, { recursive: true });
      filePath = path.join(outDir, `smoke-report.${format === 'pdf' ? 'pdf' : 'png'}`);
    } else {
      const selected = await dialog.showSaveDialog(mainWindow, {
        title: format === 'pdf' ? '导出分析报告 (PDF)' : '导出分析报告 (图片)',
        defaultPath: `${defaultName}.${format === 'pdf' ? 'pdf' : 'png'}`,
        filters: format === 'pdf' ? [{ name: 'PDF 文档', extensions: ['pdf'] }] : [{ name: 'PNG 图片', extensions: ['png'] }],
      });
      if (selected.canceled || !selected.filePath) return { canceled: true };
      filePath = selected.filePath;
    }

    // PDF 是矢量输出，本身清晰；PNG 长图需要 2x 真实渲染才不糊。
    // deviceScaleFactor=2 让 capturePage 返回物理像素 2x 图（1200 CSS px → 2400px 宽）。
    // 不用 offscreen：离屏模式下放大窗口会触发 UnknownVizError；隐藏窗口 + 正常视口最稳。
    const hiRes = format === 'image';
    const BASE_W = 1200;
    const reportWindow = new BrowserWindow({
      width: BASE_W, height: 1700, show: false,
      icon: path.join(__dirname, 'assets', 'icon.png'),
      webPreferences: {
        nodeIntegration: false, contextIsolation: true,
        offscreen: false, ...(hiRes ? { deviceScaleFactor: 2 } : {}),
      },
    });
    try {
      await reportWindow.loadURL('file:///' + tmpHtml.replace(/\\/g, '/'), { waitUntil: 'load' });
      if (hiRes) {
        // CSS zoom=2 让浏览器以 2 倍像素真实重绘（文字锐利，非插值放大）。
        // 配合 deviceScaleFactor，capturePage 输出 2x 长图；不额外放大窗口高度，避免离屏渲染超大纹理报错。
        await reportWindow.webContents.executeJavaScript('document.documentElement.style.zoom = 2');
      }
      await new Promise((resolve) => setTimeout(resolve, 400));
      if (format === 'pdf') {
        const pdf = await reportWindow.webContents.printToPDF({
          printBackground: true, pageSize: 'A4', marginsType: 0,
          landscape: false, preferCSSPageSize: true,
        });
        fs.writeFileSync(filePath, pdf);
      } else {
        // 长图：窗口按 CSS 高度撑开，capturePage 按 deviceScaleFactor 输出 2x 像素。
        const cssHeight = await reportWindow.webContents.executeJavaScript('Math.max(document.body.scrollHeight, document.documentElement.scrollHeight)');
        await reportWindow.setContentSize(BASE_W, Math.min(Math.max(cssHeight, 800), 30000));
        await new Promise((resolve) => setTimeout(resolve, 250));
        const image = await reportWindow.webContents.capturePage();
        fs.writeFileSync(filePath, image.toPNG());
      }
      if (!smokeMode) shell.showItemInFolder(filePath);
      return { exported: true, filePath, format };
    } finally {
      reportWindow.destroy();
      try { fs.unlinkSync(tmpHtml); } catch { /* 临时文件清理失败可忽略 */ }
    }
  });

  ipcMain.handle('window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('window:maximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.handle('window:close', () => mainWindow?.close());
}

app.whenReady().then(() => {
  store = new AppStore(app.getPath('userData'), safeStorage);
  if (smokeMode) store.resetData();
  migrateStoredMatches();
  applyThemeSource(store.settings?.theme);
  nativeTheme.on('updated', () => send('app:themeChanged', {
    theme: nativeTheme.themeSource,
    dark: nativeTheme.shouldUseDarkColors,
  }));
  registerIpc();
  createWindow();
  // 后台静默补最近 24 场的真值；失败或登录态过期都不影响正常启动。
  if (!smokeMode) {
    setTimeout(async () => {
      try {
        const status = getCredentialStatus();
        if (status.linked && !status.expired && store.data.matches.length) {
          await enrichDetails({ limit: 24, silent: true });
          await enrichRoundDetails({ limit: 12, silent: true });
          send('app:dataChanged', store.getState());
        }
      } catch { /* 静默补全不该打断使用 */ }
    }, 2500);
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}).catch((error) => {
  console.error('VALOSCOPE 启动失败：', error);
  app.exit(1);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
