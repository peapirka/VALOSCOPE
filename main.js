const { app, BrowserWindow, ipcMain, dialog, safeStorage, shell, nativeTheme, powerMonitor } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { AppStore } = require('./core/store');
const { normalizeMatch, normalizeMatches, mergeMatches, mergeSyncedMatches, normalizePlayer, weaponsFromEvents, migrateStoredMatches: migrateMatchesCore, repairWegameScoreboards } = require('./core/analytics');
const { createDemoData } = require('./core/demo');
const mval = require('./core/mval');
const wegame = require('./core/wegame');
const ACS = require('./core/acs');
const { ensureCardImage } = require('./core/playercard');
const { checkForUpdate, isOfficialAssetUrl, RELEASES_URL } = require('./core/updater');
const APP_VERSION = require('./package.json').version;

// 软件内更新：只下载官方 GitHub Release 里的 exe 资产，完成后打开安装程序并退出本软件。
// 不做静默安装、不执行安装包以外的脚本；安装步骤仍由用户确认。
async function downloadReleaseAsset(url, fileName, onProgress) {
  const rawUrl = String(url || '');
  if (!isOfficialAssetUrl(rawUrl)) throw new Error('下载地址不是 VALOSCOPE 官方发布资产，已取消。');
  const parsed = new URL(rawUrl);
  const targetDir = app.getPath('downloads');
  fs.mkdirSync(targetDir, { recursive: true });
  const safeName = String(fileName || `VALOSCOPE-Setup-${APP_VERSION}.exe`)
    .replace(/[^a-zA-Z0-9._-]/g, '_');
  const target = path.join(targetDir, safeName.endsWith('.exe') ? safeName : `${safeName}.exe`);
  const response = await fetch(parsed.toString(), {
    headers: { Accept: 'application/octet-stream', 'User-Agent': 'VALOSCOPE-Updater' },
  });
  if (!response?.ok) throw new Error(`下载失败：HTTP ${response?.status || '未知状态'}`);
  const total = Number(response.headers?.get?.('content-length')) || 0;
  const reader = response.body?.getReader?.();
  if (!reader) throw new Error('当前环境不支持流式下载，请前往 Releases 手动下载。');
  let received = 0;
  await new Promise((resolve, reject) => {
    const stream = fs.createWriteStream(target);
    let settled = false;
    // 写盘失败（磁盘满/权限/被占用）必须走正常错误路径并删掉半成品，
    // 否则 WriteStream 的 error 事件无人监听会直接把主进程带崩、更新界面卡死。
    const fail = (error) => {
      if (settled) return;
      settled = true;
      stream.destroy();
      reader.cancel?.().catch(() => {});
      try { fs.unlinkSync(target); } catch { /* 文件可能还没创建 */ }
      reject(error);
    };
    stream.on('error', fail);
    const pump = async () => {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!stream.write(Buffer.from(value))) await new Promise((r) => stream.once('drain', r));
          received += value.length;
          onProgress?.({ received, total, percent: total ? Math.round(received * 100 / total) : null });
        }
        stream.end(() => {
          if (settled) return;
          settled = true;
          resolve();
        });
      } catch (error) {
        fail(error);
      }
    };
    pump();
  });
  return target;
}

// 武器 uuid→中文名：从逐回合击杀事件（weaponId）聚合武器击杀，作为 GetWeapon 失败时的兜底。
let WEAPON_NAMES = {};
try {
  const weaponsFile = path.join(__dirname, 'assets', 'weapons.json');
  const weaponsJson = JSON.parse(fs.readFileSync(weaponsFile, 'utf8'));
  for (const w of (Array.isArray(weaponsJson) ? weaponsJson : weaponsJson.data) || []) {
    if (w && w.uuid && w.name) WEAPON_NAMES[String(w.uuid).toLowerCase()] = String(w.name);
  }
} catch { /* 武器表缺失时不做兜底，武器区留空不估算 */ }

let mainWindow;
let store;
let activeWegameQr = null;
let memoryCredential = null;
const smokeErrors = [];
const smokeMode = process.argv.includes('--smoke') || process.env.VALOSCOPE_SMOKE === '1';
if (smokeMode) {
  const smokeUserData = path.join(app.getPath('temp'), 'valoscope-smoke-user-data');
  // 冒烟必须用全新档案，否则上一次残留的「降低动效」等偏好会让断言偶发失败。
  try { fs.rmSync(smokeUserData, { recursive: true, force: true }); } catch { /* 首次运行没有目录 */ }
  app.setPath('userData', smokeUserData);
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

// 启动迁移逻辑在 core/analytics.js 的 migrateStoredMatches 纯函数里，
// 单测可直接覆盖；这里只负责取 store 数据、落盘与返回迁移数量。
function migrateStoredMatches() {
  if (!Array.isArray(store?.data?.matches) || store.data.isDemo) return 0;
  const { matches, migrated } = migrateMatchesCore(store.data.matches);
  if (migrated) store.saveState({ matches });
  return migrated;
}

// 历史记分板补数据：旧版同步只落了 characterId，英雄列全成「未知英雄」，
// 队伍列还把 Blue 硬编码成「我方」（本人在红队时整表反了）。
// 这里用随包英雄表把 uuid 翻回中文名、按本人队伍重标阵营，只改这两列，幂等。
function repairScoreboards() {
  if (!Array.isArray(store?.data?.matches) || store.data.isDemo) return 0;
  const agentNames = new Map();
  try {
    const rows = JSON.parse(fs.readFileSync(path.join(__dirname, 'assets', 'agents.json'), 'utf8')).data || [];
    for (const row of rows) {
      if (row?.uuid && row.displayName) agentNames.set(String(row.uuid), String(row.displayName));
    }
  } catch { /* 素材缺失时只修队伍，名字保持原样 */ }
  const { matches, repaired } = repairWegameScoreboards(store.data.matches, agentNames);
  if (repaired) store.saveState({ matches });
  return repaired;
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
      // 浅色生涯页：确认 WeGame 赛幕卡片在浅色主题下同样清晰。
      await mainWindow.webContents.executeJavaScript(`(async () => {
        await window.valoscope.saveSettings({ theme: 'light' });
        document.querySelector('[data-page="career"]')?.click();
        await new Promise(r => setTimeout(r, 700));
      })()`);
      fs.writeFileSync(path.join(shotDir, 'readme-career-light.png'), (await mainWindow.webContents.capturePage()).toPNG());
      await mainWindow.webContents.executeJavaScript(`(async () => { await window.valoscope.saveSettings({ theme: 'dark' }); document.querySelector('[data-page="overview"]')?.click(); })()`);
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
    // 八项照搬总览：前两张必须是 表现评分+ACS、KDA+KD 双值卡；表现评分是 WeGame 真值、ACS 是派生，均几百量级。
    checks.combatDualCards = await mainWindow.webContents.executeJavaScript(`(() => {
      const grid = document.querySelector('#metricGrid');
      const text = grid?.textContent || '';
      const cards = [...grid.querySelectorAll('.metric-card')];
      const first = cards[0] || null;
      const second = cards[1] || null;
      const ratingText = first?.querySelector('.metric-value b')?.textContent || '';
      const acsText = first?.querySelector('.metric-value .metric-secondary')?.textContent || '';
      const ratingNum = Number((ratingText.match(/[0-9]+/) || [])[0]);
      const acsNum = Number((acsText.match(/[0-9]+/) || [])[0]);
      return {
        dual: grid && grid.querySelectorAll('.metric-value.dual').length >= 3,
        firstDual: Boolean(first && first.querySelectorAll('.metric-value.dual').length === 1 && first.textContent.includes('ACS') && first.textContent.includes('表现评分')),
        secondDual: Boolean(second && second.querySelectorAll('.metric-value.dual').length === 1 && second.textContent.includes('KDA') && second.textContent.includes('KD')),
        noCombatScore: !text.includes('战斗评分'),
        hasAcs: text.includes('ACS'), hasRating: text.includes('表现评分'),
        hasKda: text.includes('KDA'), hasKpr: text.includes('KPR'), hasDpr: text.includes('DPR'),
        hasWin: text.includes('WIN RATE') || text.includes('胜率'), hasHs: text.includes('爆头率'),
        ratingNum, acsNum,
        ratingOk: Number.isFinite(ratingNum) && ratingNum > 100 && ratingNum < 600,
        acsOk: Number.isFinite(acsNum) && acsNum > 100 && acsNum < 600,
      };
    })()`);
    // 「全部模式」分析口径：竞技 + 普通 + 极速，不能再等于竞技自己。
    checks.allModeScope = await mainWindow.webContents.executeJavaScript(`(async () => {
      const stateData = await window.valoscope.getState();
      const competitive = window.ValoAnalytics.competitiveOnly(stateData.matches).length;
      const text = document.querySelector('#metricGrid')?.textContent || '';
      const match = text.match(/([0-9]+) 场有效统计/);
      const shown = match ? Number(match[1]) : 0;
      return { competitive, shown, ok: shown > competitive };
    })()`);
    // 旧的独立赛幕下拉已删；顶部与生涯页各一个 select，但共用同一 state（非重复功能）。
    checks.uiConsolidation = await mainWindow.webContents.executeJavaScript(`(() => {
      const grid = document.querySelector('.data-grid');
      const rawColumns = grid ? getComputedStyle(grid).gridTemplateColumns : '';
      const repeat = rawColumns.match(/repeat\\((\\d+)/);
      const columns = repeat ? Number(repeat[1]) : rawColumns.split(' ').filter(Boolean).length;
      return {
        oneSeasonFilter: !document.querySelector('#wegameSeasonSelect') && Boolean(document.querySelector('#seasonFilter')) && Boolean(document.querySelector('#careerSeasonSelect')),
        dataGridColumns: columns,
        noDuplicateSettings: !document.querySelector('#settingRange') && !document.querySelector('#settingFontScale') && !document.querySelector('#settingCompact') && !document.querySelector('#settingSyncDays'),
        reportLabel: document.querySelector('#page-data')?.textContent.includes('分析报告') === true,
      };
    })()`);
    checks.mapCards = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('.map-preview').length`);
    checks.mapPreviewImages = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('#mapPreview img').length`);
    checks.recentRows = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('#recentMatchesTable tbody tr').length`);
    checks.seasonOptions = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('#seasonFilter option').length`);
    checks.seasonFilterShortLabels = await mainWindow.webContents.executeJavaScript(`[...document.querySelectorAll('#seasonFilter option')].filter(o => o.value !== 'all').every(o => o.textContent.startsWith('V'))`);
    checks.trendSwitch = await mainWindow.webContents.executeJavaScript(`(async () => { document.querySelector('[data-metric="rating"]').click(); await new Promise(r => setTimeout(r, 120)); const title = document.querySelector('#chartTitle').textContent; document.querySelector('[data-metric="acs"]').click(); await new Promise(r => setTimeout(r, 120)); return title.includes('表现评分') && document.querySelector('#chartTitle').textContent.includes('ACS'); })()`);
    await mainWindow.webContents.executeJavaScript(`document.querySelector('[data-page="maps"]').click()`);
    checks.mapAnalysisCards = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('.map-analysis-card').length`);
    checks.mapAnalysisImages = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('#mapAnalysis .map-analysis-cover img').length`);
    checks.mapSideBars = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('#mapAnalysis .map-side-bar').length`);
    // 地图卡片「首杀胜率」必须是本人首杀回合的胜率（逐回合口径），不是"有首杀的场次胜率"。
    checks.mapFirstKillWinBasis = await mainWindow.webContents.executeJavaScript(`(() => {
      const cells = [...document.querySelectorAll('#mapAnalysis .map-analysis-stats > div')];
      const cell = cells.find((c) => { const t = c.querySelector('span')?.textContent || ''; return t.includes('首杀') && t.includes('胜率'); });
      if (!cell) return { found: false };
      const label = cell.querySelector('span')?.textContent || '';
      const title = cell.getAttribute('title') || '';
      // 标签必须是「首杀回合胜率」/「首杀场次胜率」，不能再写成倒装的「首杀胜率回合」。
      return { found: true, roundBasis: label.includes('回合') && title.includes('首杀回合'), correctLabel: label === '首杀回合胜率' || label === '首杀场次胜率', value: cell.querySelector('strong')?.textContent || '' };
    })()`);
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
    // wegame:syncBattles 在主进程里要做归一化；漏删导出会让扫码后同步整条链路失败。
    checks.syncHelpersAvailable = [normalizeMatch, normalizeMatches, normalizePlayer, mergeMatches, mergeSyncedMatches, migrateMatchesCore, repairWegameScoreboards, wegame.scoreboardFromDetail].every((fn) => typeof fn === 'function');
    // 回归：换票响应里 ct 藏在 ct_info 时也必须落盘。漏掉会让自动续期永远空转、重启就过期。
    checks.wegameCtAbsorbed = (() => {
      const c = {};
      wegame.absorbTiming(c, { expires: 604800, ct_info: { ct: 'smoke-ct', wt: 't' } }, null);
      const fromInfo = c.ct === 'smoke-ct' && c.expires === 604800;
      const c2 = {};
      wegame.absorbTiming(c2, {}, new (require('./core/wegame').CookieJar)({ ct: 'smoke-cookie-ct' }));
      return fromInfo && c2.ct === 'smoke-cookie-ct';
    })();
    // 回归：QQ 网页扫码没有 ct 时，长效会话 qqSession 必须被认作可续期凭据，
    // 否则短票 30 分钟过期后又要每天重扫。这是重启后过期的真正解药。
    checks.wegameQqSessionRenewable = (() => {
      const sess = { uin: '12345', sig: 'pskey' };
      const due = wegame.isRefreshDue({ tgp_ticket: 't', qqSession: sess, authRefreshedAt: 1, refresh_wt_span: 1800 });
      const delay = wegame.refreshDelayMs({ tgp_ticket: 't', qqSession: sess });
      const noCtOk = delay !== null;
      const info = wegame.qqLoginInfo('12345', 'pskey', 'skey');
      return due === true && noCtOk && info.sig === 'pskey' && info.qqinfo_ext?.[0]?.sig === 'skey';
    })();
    // 回归：同步超出 roundDetailLimit 的竞技场次 incoming 事件为空，不得洗掉历史热力图坐标。
    checks.mergeKeepsHeatEvents = (() => {
      const old = { id: 'smoke-heat', startedAt: '2026-11-01T12:00:00Z', subject: 's', killEvents: [{ roundNum: 1, x: 0.4 }], roundLog: [{ round_num: 1 }] };
      const fresh = { ...old, kills: 22, killEvents: [], roundLog: [] };
      const merged = mergeMatches([old], [fresh]);
      return merged[0].kills === 22 && merged[0].killEvents.length === 1 && merged[0].roundLog.length === 1;
    })();
    // 回归：ACS 新口径——官方原值优先、逐回合 legacy 复现（击杀分档/多杀/助攻）、
    // 多场算术平均、数据不可靠留空。任一环回退都会让 ACS 数字错误。
    checks.acsNewPolicy = (() => {
      const me = 'SMOKE-ME';
      const base = { subject: me, roundsWon: 10, roundsLost: 8, kills: 3, deaths: 2, assists: 2 };
      const official = ACS.resolveAcs({ ...base, raw: { raw: { acs: 321 }, detail: { players: [] } } });
      const officialOk = official.source === 'official' && official.acs === 321 && official.official === true;
      const replay = ACS.resolveAcs({
        ...base, roundsWon: 2, roundsLost: 0,
        roundLog: [
          { round_num: 0, damage: 500, kills: 2, assists: 1 },
          { round_num: 1, damage: 300, kills: 0, assists: 0 },
        ],
        killEvents: [
          { roundNum: 0, killer: me, victim: 'a', team: 'Red', gametime: 100 },
          { roundNum: 0, killer: me, victim: 'b', team: 'Red', gametime: 200 },
        ],
        scoreboard: [{ subject: me, isSelf: 1, team: 'Blue' }],
        raw: { raw: {}, detail: { players: [] } },
      });
      const replayOk = replay.source === 'legacy-rounds' && replay.acs === 578 && replay.official === false;
      const avgOk = ACS.averageAcs([{ acs: 300 }, { acs: 150 }]) === 225;
      const emptyOk = ACS.legacyAcsFromTotals({ ...base, raw: { raw: {}, detail: { players: [] } } }) === null;
      return officialOk && replayOk && avgOk && emptyOk;
    })();
    // ACS 来源角标必须在总览渲染：官方原值 / 估算复现，且标题写明"不保证和官方完全一致"。
    checks.acsSourceTagInUi = await mainWindow.webContents.executeJavaScript(`(() => {
      const tag = document.querySelector('#metricGrid .acs-source-tag');
      if (!tag) return false;
      const text = tag.textContent.trim();
      const title = tag.getAttribute('title') || '';
      return (text === '官方原值' || text === '估算复现')
        && (text === '官方原值' || title.includes('不保证和官方完全一致'));
    })()`);
    // 回归：总览 dual 卡片主值字号必须大于副值，否则「304 评分 | 292 ACS」主次颠倒。
    checks.metricFontHierarchy = await mainWindow.webContents.executeJavaScript(`(() => {
      const dual = document.querySelector('#metricGrid .metric-value.dual');
      if (!dual) return false;
      const main = dual.querySelector('b:not(.metric-secondary)');
      const sec = dual.querySelector('.metric-secondary');
      if (!main || !sec) return false;
      return parseFloat(getComputedStyle(main).fontSize) > parseFloat(getComputedStyle(sec).fontSize);
    })()`);
    // 回归：同步落盘的真值字段必须能扛住启动迁移，否则重启后详情/攻守胜率/热力图全空。
    checks.migrationKeepsLocalTruth = (() => {
      const baseRaw = {
        id: 'smoke-migrate', startedAt: '2026-11-07 15:11:03', map: '亚海悬城', agent: '捷风', outcome: 'win',
        kills: 20, deaths: 10, assists: 5, acs: 250, acsEstimated: true, rating: 480,
        kast: null, adr: 160, hs: 30, roundsWon: 13, roundsLost: 7, source: 'WeGame', mode: 'competitive',
        raw: { apEventId: 'smoke-migrate', dtEventTime: '2026-11-07 15:11:03' }, detail: { players: [] },
      };
      const synced = {
        ...normalizeMatch(baseRaw), source: 'WeGame',
        roundLog: [{ round_num: 1, is_attack: 1, is_win: 1 }],
        scoreboard: [{ name: '我' }], killEvents: [{ roundNum: 1 }],
        weapons: [{ name: '狂徒' }], subject: 'SMOKE-SUBJECT',
      };
      const out = migrateMatchesCore([synced]).matches[0];
      return out.roundLog?.length === 1 && out.scoreboard?.length === 1
        && out.killEvents?.length === 1 && out.weapons?.length === 1
        && out.subject === 'SMOKE-SUBJECT' && out.rating === 480 && out.acs === 250;
    })();
    checks.noMvalLogin = await mainWindow.webContents.executeJavaScript(`!document.querySelector('#loginModal') && !document.body.textContent.includes('掌上无畏契约') && !document.body.textContent.includes('扫码连接掌瓦')`);
    // 地图分析是二级页：先点开一张地图，热力图只存在于二级页。
    checks.mapDetail = await mainWindow.webContents.executeJavaScript(`(async () => {
      // 优先打开「亚海悬城」：它有完整的攻守双出生点，便于冒烟核对攻守标注不弄混。
      const card = document.querySelector('.map-analysis-card[data-map="亚海悬城"]')
        || document.querySelector('.map-analysis-card[data-map]');
      if (!card) return { opened: false, rows: 0, blocks: 0, animated: false, closed: false };
      card.click();
      await new Promise(r => setTimeout(r, 360));
      const view = document.querySelector('#mapDetailView');
      const animated = getComputedStyle(view).animationName;
      const rows = document.querySelectorAll('#mapDetailView .map-agent-table tbody tr').length;
      const blocks = document.querySelectorAll('#mapDetailView .heatmap-block').length;
      const title = document.querySelector('#mapDetailTitle')?.textContent || '';
      return { opened: !view.hidden, name: title, rows, blocks, animated };
    })()`);
    checks.heatmapBlocks = checks.mapDetail.blocks;
    checks.heatmapPainted = await mainWindow.webContents.executeJavaScript(`(() => {
      const blocks = [...document.querySelectorAll('#mapDetailView .heatmap-block')];
      if (!blocks.length) return false;
      return blocks.some((block) => {
        const canvas = block.querySelector('canvas');
        if (!canvas) return false;
        const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        for (let i = 3; i < data.length; i += 4) if (data[i] > 0) return true;
        return false;
      });
    })()`);
    checks.heatmapHasMinimap = await mainWindow.webContents.executeJavaScript(`(async () => {
      await new Promise(r => setTimeout(r, 200));
      const images = [...document.querySelectorAll('#mapDetailView .heatmap-stage img')];
      return images.length > 0 && images.every(i => i.complete && i.naturalWidth > 0);
    })()`);
    checks.heatmapOrientation = await mainWindow.webContents.executeJavaScript(`(() => {
      const img = document.querySelector('#mapDetailView .heatmap-stage img');
      if (!img) return { orient: null, transform: null };
      return { orient: img.dataset.orient, transform: getComputedStyle(img).transform };
    })()`);
    checks.heatmapToggle = await mainWindow.webContents.executeJavaScript(`(async () => {
      const first = document.querySelector('#mapDetailView .heatmap-block');
      if (!first) return false;
      const name = first.dataset.map;
      const sig = () => {
        const c = document.querySelector('#mapDetailView .heatmap-canvas');
        if (!c) return '';
        const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
        let s = 0;
        for (let i = 3; i < data.length; i += 4) s = (s + data[i] * (i % 251)) >>> 0;
        return String(s);
      };
      const killSig = sig();
      first.querySelector('[data-heat="death"]').click();
      await new Promise(r => setTimeout(r, 150));
      const block = [...document.querySelectorAll('#mapDetailView .heatmap-block')].find(b => b.dataset.map === name);
      const active = block?.querySelector('[data-heat="death"]')?.classList.contains('active');
      const deathSig = sig();
      block?.querySelector('[data-heat="kill"]')?.click();
      await new Promise(r => setTimeout(r, 150));
      const backSig = sig();
      // 缓存点位只省重复扫描，不能让画布停在旧模式：kill/death 像素签名必须不同，切回 kill 必须复原。
      return { ok: Boolean(active) && killSig !== deathSig && killSig === backSig, active, killSig, deathSig, backSig };
    })()`);
    // 官方点位标注 + 攻守出生真值 + 反转同步：点位必须和热力点用同一坐标系，
    // 攻守出生必须来自「重生点」且默认攻上守下，反转后整体 180° 且文字反向旋转保持正立。
    checks.heatmapCallouts = await mainWindow.webContents.executeJavaScript(`(() => {
      const block = document.querySelector('#mapDetailView .heatmap-block');
      if (!block) return { labels: 0, spawns: [], zones: [] };
      const labels = [...block.querySelectorAll('.heatmap-callout')];
      const spawns = [...block.querySelectorAll('.heatmap-spawn')].map((el) => ({
        side: el.classList.contains('atk') ? 'attack' : 'defense',
        text: el.textContent.trim(),
        top: parseFloat(el.style.top),
      }));
      const firstLabel = labels[0];
      const fontFamily = firstLabel ? getComputedStyle(firstLabel).fontFamily : '';
      const fontSize = firstLabel ? parseFloat(getComputedStyle(firstLabel.querySelector('b') || firstLabel).fontSize) : 0;
      // 所有点位（含出生）坐标都必须在 0..100%，否则就是标到地图外。
      const all = [...labels, ...block.querySelectorAll('.heatmap-spawn')];
      const allInBounds = all.length > 0 && all.every((el) => {
        const x = parseFloat(el.style.left), y = parseFloat(el.style.top);
        return Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= 100 && y >= 0 && y <= 100;
      });
      return {
        labels: labels.length,
        zones: [...new Set(labels.map((el) => [...el.classList].find((c) => c.startsWith('zone-'))).filter(Boolean))],
        spawns,
        rotor: Boolean(block.querySelector('.heatmap-rotor')),
        fontFamily, fontSize, allInBounds,
        clearFont: /Microsoft YaHei|PingFang|Segoe UI/.test(fontFamily) && fontSize >= 10,
      };
    })()`);
    checks.heatmapFlip = await mainWindow.webContents.executeJavaScript(`(async () => {
      // 二级页 mapPageIn 入场动画 .3s 未结束时读 transform 会拿到中间帧，先等它落定。
      await new Promise((r) => setTimeout(r, 380));
      const block = document.querySelector('#mapDetailView .heatmap-block');
      const button = block?.querySelector('[data-heat-flip]');
      if (!button) return { ok: false };
      const stage = block.querySelector('.heatmap-stage');
      const rotor = block.querySelector('.heatmap-rotor');
      const spawnBefore = [...block.querySelectorAll('.heatmap-spawn')].map((el) => ({ side: el.classList.contains('atk') ? 'attack' : 'defense', top: parseFloat(el.style.top) }));
      // 翻转是否生效一律看 class（确定性）；computed transform 在禁用 GPU 的冒烟环境里
      // 首帧可能还没合成，读到单位矩阵会造成「before===after」假阴性。
      const beforeFlipped = stage.classList.contains('flipped');
      const before = getComputedStyle(rotor).transform;
      const transition = getComputedStyle(rotor).transitionDuration;
      button.click();
      await new Promise((r) => setTimeout(r, 800));
      const after = getComputedStyle(rotor).transform;
      const flipped = stage.classList.contains('flipped');
      const spawnAfter = [...block.querySelectorAll('.heatmap-spawn')].map((el) => ({ side: el.classList.contains('atk') ? 'attack' : 'defense', top: parseFloat(el.style.top) }));
      const callout = block.querySelector('.heatmap-callout');
      const textTransform = callout ? getComputedStyle(callout).transform : '';
      // 文字层不得旋转：matrix 的 a/d 必须为 +1（正立），不能是 -1（倒转）。
      const matrixNums = (textTransform.match(/matrix\\(([^)]+)\\)/) || [])[1]?.split(',').map(Number) || [];
      const textUpright = matrixNums.length >= 4 ? (matrixNums[0] > 0 && matrixNums[3] > 0) : textTransform === 'none';
      const calloutsOutsideRotor = !rotor.querySelector('.heatmap-callouts') && Boolean(stage.querySelector('.heatmap-callouts'));
      // 翻转后出生点 top 必须镜像（1-x）。
      const spawnsMirrored = spawnBefore.length === spawnAfter.length && spawnBefore.every((s, i) => {
        const expected = 100 - s.top;
        return spawnAfter[i].side === s.side && Math.abs(spawnAfter[i].top - expected) < 0.1;
      });
      const buttonActive = button.classList.contains('active');
      // 再翻回来，确认可逆且不残留（文字坐标也回到基准）。
      button.click();
      await new Promise((r) => setTimeout(r, 800));
      // 恢复判定看状态而非合成后的 computed transform（后者在动画末帧会浮点抖动）。
      // rotor 的最终旋转由 .flipped class 唯一决定，class 去掉就是 0deg。
      const restored = !stage.classList.contains('flipped') && !button.classList.contains('active');
      const spawnRestored = [...block.querySelectorAll('.heatmap-spawn')].every((el, i) => Math.abs(parseFloat(el.style.top) - spawnBefore[i].top) < 0.1);
      return { ok: flipped && !beforeFlipped && buttonActive && restored && textUpright && calloutsOutsideRotor && spawnsMirrored && spawnRestored && parseFloat(transition) > 0,
        beforeFlipped, before, after, flipped, restored, transition, textTransform, textUpright, calloutsOutsideRotor,
        spawnsMirrored, spawnRestored, spawnBefore, spawnAfter };
    })()`);
    // 界面缩放不得挪动点位锚点：切换 font-scale 后，圆点 <i> 的屏幕中心必须原地不动。
    // 旧版 label 是 flex 整体 translate(-50%,-50%)，字号一变整块变宽、圆点跟着漂。
    checks.heatmapScaleStable = await mainWindow.webContents.executeJavaScript(`(async () => {
      const stage = document.querySelector('#mapDetailView .heatmap-stage');
      const callout = stage?.querySelector('.heatmap-callout i');
      if (!callout) return { ok: false, reason: 'no callout dot' };
      // 用相对 stage 的坐标：整页字号变化会让详情区垂直位移，但点位相对底图不能动。
      const rel = () => {
        const r = callout.getBoundingClientRect();
        const s = stage.getBoundingClientRect();
        return { x: +(r.x + r.width / 2 - s.x).toFixed(2), y: +(r.y + r.height / 2 - s.y).toFixed(2) };
      };
      // 上游翻转检查刚把点位翻回，镜像动画（.55s）未落定时位置还在过渡。
      // 轮询到连续两帧坐标一致再取基准，固定等待在慢帧下仍会读到中间值。
      const settle = async () => {
        let prev = rel();
        for (let i = 0; i < 40; i += 1) {
          await new Promise(r => setTimeout(r, 50));
          const cur = rel();
          if (Math.hypot(cur.x - prev.x, cur.y - prev.y) < 0.2) return cur;
          prev = cur;
        }
        return prev;
      };
      const base = await settle();
      const saved = document.body.style.getPropertyValue('--font-scale');
      const hadInline = document.body.style.hasPropertyValue ? document.body.style.hasPropertyValue('--font-scale') : Boolean(saved);
      document.body.style.setProperty('--font-scale', '0.9');
      const small = rel();
      document.body.style.setProperty('--font-scale', '1.25');
      const large = rel();
      // 恢复：内联的删掉（交回 body class 控制），本来没有内联就别留。
      if (hadInline) document.body.style.setProperty('--font-scale', saved);
      else document.body.style.removeProperty('--font-scale');
      const drift = Math.hypot(large.x - small.x, large.y - small.y);
      return { ok: drift < 0.5 && Boolean(base), drift: +drift.toFixed(2), small, large, base };
    })()`);
    // 热力强度按场次归一化：无论样本多少，高亮像素都不能铺满整张图。
    checks.heatmapIntensity = await mainWindow.webContents.executeJavaScript(`(() => {
      const canvas = document.querySelector('#mapDetailView .heatmap-canvas');
      if (!canvas) return { ok: false, reason: 'no canvas' };
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      let painted = 0, hot = 0;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] > 10) painted += 1;
        if (data[i] > 200) hot += 1;
      }
      const total = data.length / 4;
      const paintedRatio = +(painted / total).toFixed(4);
      const hotRatio = +(hot / total).toFixed(4);
      return { ok: paintedRatio > 0.01 && hotRatio < 0.3, paintedRatio, hotRatio };
    })()`);
    // 浅色主题只换暗底与混合方式，热力色表本身必须与深色逐像素一致。
    checks.heatmapThemeLook = await mainWindow.webContents.executeJavaScript(`(() => {
      const stage = document.querySelector('#mapDetailView .heatmap-stage');
      const canvas = stage?.querySelector('.heatmap-canvas');
      if (!stage || !canvas) return { ok: false, reason: 'no stage' };
      const colors = () => {
        const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
        let best = -1, rgb = [0, 0, 0];
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] > best) { best = data[i + 3]; rgb = [data[i], data[i + 1], data[i + 2]]; }
        }
        return rgb;
      };
      const saved = document.body.classList.contains('theme-light') ? 'theme-light' : 'theme-dark';
      const apply = (cls) => { document.body.classList.remove('theme-light', 'theme-dark'); document.body.classList.add(cls); };
      apply('theme-dark');
      const dark = { bg: getComputedStyle(stage).backgroundColor, blend: getComputedStyle(canvas).mixBlendMode, rgb: colors() };
      apply('theme-light');
      const light = { bg: getComputedStyle(stage).backgroundColor, blend: getComputedStyle(canvas).mixBlendMode, rgb: colors() };
      apply(saved);
      const darkBg = dark.bg === 'rgb(12, 18, 28)';
      // 浅色主题必须保留浅底，不能为了热力效果把地图刷成深色；色表仍与深色一致。
      const lightBg = light.bg === 'rgb(230, 234, 240)';
      const sameColors = dark.rgb.every((v, i) => v === light.rgb[i]);
      return { ok: darkBg && lightBg && light.blend === 'normal' && sameColors, dark, light, darkBg, lightBg, sameColors };
    })()`);
    // 二级页截图：交付前目视核对底图方向与热力点是否贴合（包点横向、守方在下）。
    fs.mkdirSync(path.join(app.getPath('temp'), 'valoscope-smoke-output'), { recursive: true });
    await mainWindow.webContents.capturePage();
    await new Promise((resolve) => setTimeout(resolve, 400));
    fs.writeFileSync(path.join(app.getPath('temp'), 'valoscope-smoke-output', 'smoke-map-detail.png'), (await mainWindow.webContents.capturePage()).toPNG());
    // 浅色主题单独留一张图，目视核对浅底下热力与标注仍然清楚。
    const themeBeforeLightShot = await mainWindow.webContents.executeJavaScript(`(() => {
      const b = document.body;
      const cur = b.classList.contains('theme-light') ? 'theme-light' : 'theme-dark';
      b.classList.remove('theme-light', 'theme-dark'); b.classList.add('theme-light'); return cur;
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 320));
    fs.writeFileSync(path.join(app.getPath('temp'), 'valoscope-smoke-output', 'smoke-map-detail-light.png'), (await mainWindow.webContents.capturePage()).toPNG());
    await mainWindow.webContents.executeJavaScript(`(() => { const b=document.body; b.classList.remove('theme-light','theme-dark'); b.classList.add('${themeBeforeLightShot}'); return true; })()`);
    // 在热力图二级页里切主题：主题要变，但二级页不能被 renderAll → renderMaps 关掉。
    checks.themeSwitchKeepsDetail = await mainWindow.webContents.executeJavaScript(`(async () => {
      const view = document.querySelector('#mapDetailView');
      if (!view || view.hidden) return { ok: false, reason: 'detail closed before switch' };
      // 先固定深色：这条 saveSettings 本身是纯外观变化，也不该关掉二级页。
      await window.valoscope.saveSettings({ theme: 'dark' });
      await new Promise(r => setTimeout(r, 220));
      const darkOk = document.body.classList.contains('theme-dark') && !view.hidden && Boolean(view.querySelector('.heatmap-block'));
      // 点标题栏主题按钮切到浅色，二级页与热力图必须保持打开。
      document.querySelector('#themeQuickButton').click();
      await new Promise(r => setTimeout(r, 260));
      const lightOk = document.body.classList.contains('theme-light') && !view.hidden && Boolean(view.querySelector('.heatmap-block'));
      const calloutsStillThere = view.querySelectorAll('.heatmap-callout').length > 0;
      // 恢复深色，避免污染后续 themeQuick 检查。
      await window.valoscope.saveSettings({ theme: 'dark' });
      await new Promise(r => setTimeout(r, 220));
      return { ok: darkOk && lightOk && calloutsStillThere, darkOk, lightOk, calloutsStillThere };
    })()`);
    checks.mapDetailBack = await mainWindow.webContents.executeJavaScript(`(async () => {
      document.querySelector('#mapDetailView [data-map-back]')?.click();
      await new Promise(r => setTimeout(r, 320));
      const view = document.querySelector('#mapDetailView');
      return { hidden: view.hidden, gridVisible: !document.querySelector('#mapAnalysis').hidden };
    })()`);
    checks.rankIcon = await mainWindow.webContents.executeJavaScript(`Boolean(document.querySelector('#rankEmblem img'))`);
    checks.themeQuick = await mainWindow.webContents.executeJavaScript(`(async () => { await window.valoscope.saveSettings({ theme: 'dark' }); await new Promise(r => setTimeout(r, 180)); const dark = document.body.classList.contains('theme-dark'); document.querySelector('#themeQuickButton').click(); await new Promise(r => setTimeout(r, 220)); const light = document.body.classList.contains('theme-light'); document.querySelector('#themeQuickButton').click(); await new Promise(r => setTimeout(r, 220)); return dark && light && document.querySelector('#themeQuickLabel').textContent.includes('跟随系统'); })()`);
    // 主题按钮只管颜色：切主题时字号必须原样不动（曾经点一下就把「大」打回「标准」）。
    checks.themeKeepsFontScale = await mainWindow.webContents.executeJavaScript(`(async () => {
      await window.valoscope.saveSettings({ theme: 'dark', fontScale: 'large' });
      await new Promise(r => setTimeout(r, 240));
      const read = () => ({
        scale: getComputedStyle(document.body).getPropertyValue('--font-scale').trim(),
        hasLarge: document.body.classList.contains('font-large'),
        fs: parseFloat(getComputedStyle(document.body).fontSize),
      });
      const before = read();
      document.querySelector('#themeQuickButton').click();
      await new Promise(r => setTimeout(r, 320));
      const afterLight = read();
      document.querySelector('#themeQuickButton').click();
      await new Promise(r => setTimeout(r, 320));
      const afterSystem = read();
      await window.valoscope.saveSettings({ theme: 'dark', fontScale: 'normal' });
      await new Promise(r => setTimeout(r, 200));
      return {
        before, afterLight, afterSystem,
        ok: before.scale === afterLight.scale && before.scale === afterSystem.scale
          && before.hasLarge && afterLight.hasLarge && afterSystem.hasLarge
          && before.fs === afterLight.fs && before.fs === afterSystem.fs,
      };
    })()`);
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
      const mapCard = document.querySelector('.map-analysis-card[data-map]');
      if (mapCard) { mapCard.click(); await new Promise(r => setTimeout(r, 380)); }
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
      document.querySelector('#mapDetailView [data-map-back]')?.click();
      await new Promise(r => setTimeout(r, 320));
      return {
        rankLight: rankBg.includes('255, 255, 255'),
        donutHole, drawerColor, mapColor, toastBg, toastColor,
        previewAfter, previewNameColor,
        ok: rankBg.includes('255, 255, 255') && donutHole === 'rgb(255, 255, 255)'
          && drawerColor === 'rgb(255, 255, 255)' && mapColor === 'rgb(17, 24, 39)'
          && (!toast || (toastBg === 'rgb(255, 255, 255)' && toastColor === 'rgb(31, 41, 55)'))
          && (!preview || (previewAfter.includes('255, 255, 255') && previewNameColor === 'rgb(17, 24, 39)'))
      };
    })()`);
    checks.lightControls = await mainWindow.webContents.executeJavaScript(`(() => {
      const option = document.querySelector('#modeFilter option');
      const toggle = document.querySelector('#modalSettingCompact')?.nextElementSibling;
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
    // 长 ID 必须完整展示；抽屉默认就是宽屏（十人记分板一次显示完），点一下收起、再点恢复。
    checks.drawerLongId = await mainWindow.webContents.executeJavaScript(`(async () => {
      const row = [...document.querySelectorAll('#recentMatchesTable tbody tr')].find((r) => (r.dataset.match || '').includes('smoke-long-id'));
      if (!row) return { found: false };
      row.click();
      // 等 .22s 宽度过渡真正走完并连续两次稳定，避免读到动画中间态导致假阴性。
      const waitStable = async (getW, minMs = 260) => {
        await new Promise((r) => setTimeout(r, minMs));
        let prev = getW(), stable = 0;
        for (let i = 0; i < 25; i++) {
          await new Promise((r) => setTimeout(r, 60));
          const w = getW();
          if (Math.abs(w - prev) < 2) { stable += 1; if (stable >= 2) return w; }
          else stable = 0;
          prev = w;
        }
        return getW();
      };
      const drawer = document.querySelector('.match-drawer');
      const getW = () => drawer.getBoundingClientRect().width;
      const before = await waitStable(getW);
      const shown = document.querySelector('#drawerContent .match-id')?.textContent || '';
      const targetWide = Math.min(1040, window.innerWidth * 0.92);
      const wide = drawer.classList.contains('wide') && Math.abs(before - targetWide) < 8;
      document.querySelector('#drawerExpandButton').click();
      const after = await waitStable(getW);
      const narrowed = !drawer.classList.contains('wide') && after < before - 100;
      document.querySelector('#drawerExpandButton').click();
      const finalW = await waitStable(getW);
      const restored = drawer.classList.contains('wide') && Math.abs(finalW - targetWide) < 8 && finalW > after + 100;
      return { found: true, full: shown.includes('smoke-long-id') && shown.length > 24, wide, narrowed, restored, diag: { before, after, final: finalW, targetWide, btn: document.querySelector('#drawerExpandButton')?.textContent } };
    })()`);
    // 单场详情改版：COMBAT BREAKDOWN 换成紧凑数据总览；KAST 栏位删除；时间线一行六回合。
    checks.matchDetailRevamp = await mainWindow.webContents.executeJavaScript(`(() => {
      const content = document.querySelector('#drawerContent');
      const text = content?.textContent || '';
      const ov = document.querySelector('#overviewBody .data-overview');
      const sides = document.querySelectorAll('#overviewBody .ov-side');
      const oppHead = document.querySelector('#overviewBody .ov-opp-head');
      const sideCells = sides[0] ? sides[0].querySelectorAll('.ov-cell').length : 0;
      const oppHeadText = oppHead?.textContent || '';
      const duelSortable = oppHead ? oppHead.querySelectorAll('span[data-duel-sort]').length : 0;
      const sbHead = document.querySelector('#scoreboardBody .scoreboard-table th[data-sort]');
      const sbHeads = [...document.querySelectorAll('#scoreboardBody .scoreboard-table th')].map((th) => th.textContent.trim());
      const timeline = document.querySelector('#drawerContent .round-timeline');
      const cols = timeline ? getComputedStyle(timeline).gridTemplateColumns.split(' ').length : 0;
      return {
        overview: !!ov, sides: sides.length,
        oppCols: oppHead ? oppHead.querySelectorAll('span').length : 0,
        sideCells,
        noEconomy: sideCells === 4,
        duelHead: oppHeadText.includes('对手') && oppHeadText.includes('段位') && oppHeadText.includes('击杀') && oppHeadText.includes('死亡')
          && !oppHeadText.includes('助攻') && !oppHeadText.includes('伤害'),
        duelSortable,
        sbHasTier: sbHeads.some((h) => h.includes('段位')),
        noCombatBreakdown: !text.includes('COMBAT BREAKDOWN'),
        noKast: !text.includes('KAST'),
        timelineSix: cols === 6,
        diag: { cols, sides: sides.length, oppCols: oppHead ? oppHead.querySelectorAll('span').length : 0, sideCells, oppHeadText, sbHeads },
      };
    })()`);
    // 单场详情不再重复显示武器表：WeGame 不提供每武器爆头率真值，两个武器区块已一起移除。
    checks.drawerNoWeaponTable = await mainWindow.webContents.executeJavaScript(`(() => {
      const content = document.querySelector('#drawerContent');
      return !!content && !(content.textContent || '').includes('每种武器爆头率')
        && !content.querySelector('#weaponBody');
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
    // 浅色模式下折线图圆点描边必须随主题变浅：用一个临时圆点读取 CSS 变量解析后的实际颜色。
    checks.lightDotRing = await mainWindow.webContents.executeJavaScript(`(() => {
      const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('style', 'stroke:var(--chart-dot-ring)');
      document.body.appendChild(c);
      const stroke = getComputedStyle(c).stroke;
      c.remove();
      return String(stroke).replaceAll(' ', '') === 'rgb(255,255,255)';
    })()`);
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
    checks.careerAxisShortLabels = await mainWindow.webContents.executeJavaScript(`[...document.querySelectorAll('#careerTrends .season-trend-chart svg text')].some(t => t.textContent.trim().startsWith('V'))`);
    checks.careerTrendSwitch = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('#careerTrendSwitch button').length`);
    checks.careerTrendToggle = await mainWindow.webContents.executeJavaScript(`(async () => { const b = document.querySelector('#careerTrendSwitch button[data-metric="winRate"]'); if (!b) return false; b.click(); await new Promise(r => setTimeout(r, 100)); const on = b.classList.contains('active') && document.querySelectorAll('#careerTrends .season-trend-chart svg circle').length > 0; document.querySelector('#careerTrendSwitch button[data-metric="acs"]').click(); return on; })()`);
    checks.careerRankHistory = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('#careerRankHistory .rank-year-cell').length`);
    // KD 栏已按用户要求删除：赛幕汇总只回 KDA，缺击杀/死亡总数，逐幕 KD 无法给出真值。
    // 这里反向守着——KD 按钮必须不存在，KDA 曲线必须还有数（防止以后又把 KDA 挂回 KD 标签）。
    checks.careerKdVsKda = await mainWindow.webContents.executeJavaScript(`(async () => {
      const kdBtn = document.querySelector('#careerTrendSwitch button[data-metric="kd"]');
      document.querySelector('#careerTrendSwitch button[data-metric="kda"]').click();
      await new Promise(r => setTimeout(r, 140));
      const kda = [...document.querySelectorAll('#careerTrends .season-trend-foot > div strong')].map(el => el.textContent.trim());
      document.querySelector('#careerTrendSwitch button[data-metric="acs"]').click();
      await new Promise(r => setTimeout(r, 80));
      return { kdRemoved: !kdBtn, kdaHasValue: kda.some(v => v !== '—') };
    })()`);
    await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('[data-close]').forEach(b => { const el = document.getElementById(b.dataset.close); if (el && !el.hidden) b.click(); })`);
    await mainWindow.webContents.executeJavaScript(`document.querySelector('#careerTrends')?.scrollIntoView({ block: 'start' })`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const smokeShotDir = path.join(app.getPath('temp'), 'valoscope-smoke-output');
    fs.mkdirSync(smokeShotDir, { recursive: true });
    fs.writeFileSync(path.join(smokeShotDir, 'smoke-career-trends.png'), (await mainWindow.webContents.capturePage()).toPNG());
    // 生涯页：赛幕筛选已移入「全赛幕生涯」卡片，顶部筛选栏隐藏；顶部 CAREER PROFILE 卡已删除。
    checks.wegameLinkage = await mainWindow.webContents.executeJavaScript(`(() => {
      const select = document.querySelector('#careerSeasonSelect');
      const topBarHidden = document.querySelector('#filterBar')?.hidden === true;
      const heroRemoved = !document.querySelector('.career-hero') && !document.querySelector('#careerRank');
      const cards = document.querySelectorAll('#wegameSeasons .wegame-season').length;
      const rankText = Array.from(document.querySelectorAll('#careerRankHistory .rank-year-row')).map((el) => el.textContent || '').join('|');
      const years = document.querySelectorAll('#careerRankHistory .rank-year-row').length;
      const note = document.querySelector('#careerTotalNote')?.textContent || '';
      return {
        hasFilter: Boolean(select) && select.options.length >= 4,
        topBarHidden, heroRemoved,
        cards,
        rankNamed: rankText.includes('神话') || rankText.includes('超凡') || rankText.includes('黑铁') || rankText.includes('黄金') || rankText.includes('铂金'),
        rankText,
        years,
        totalNote: note,
      };
    })()`);
    // WeGame 区块：逐幕卡片已按用户要求移除，保留连接按钮与一句同步状态；未授权显示未连接。
    checks.wegameSection = await mainWindow.webContents.executeJavaScript(`(() => {
      const panel = document.querySelector('#wegamePanel');
      const cards = document.querySelectorAll('#wegameSeasons .wegame-season');
      const note = document.querySelector('#wegameSeasons')?.textContent || '';
      const badge = document.querySelector('#wegameBadge')?.textContent || '';
      const connectVisible = !document.querySelector('#wegameConnectBtn')?.hidden;
      return { ok: Boolean(panel) && cards.length === 0 && note.length > 0 && connectVisible && badge.includes('未连接'), cards: cards.length };
    })()`);
    checks.wegameModal = await mainWindow.webContents.executeJavaScript(`(async () => {
      document.querySelector('#wegameConnectBtn').click();
      await new Promise(r => setTimeout(r, 200));
      const opened = !document.querySelector('#wegameLoginModal').hidden;
      const tabs = document.querySelectorAll('[data-wegame-provider]');
      const hasWechat = !!document.querySelector('[data-wegame-provider="wechat"]');
      const hasQq = !!document.querySelector('[data-wegame-provider="qq"]');
      const qqTab = document.querySelector('[data-wegame-provider="qq"]');
      // 默认必须是 QQ：打开弹窗的第一帧就应停在 QQ 上，不用先点一下才切过去。
      const defaultQq = qqTab?.getAttribute('aria-selected') === 'true'
        && document.querySelector('[data-wegame-provider="wechat"]')?.getAttribute('aria-selected') === 'false';
      qqTab?.click();
      await new Promise(r => setTimeout(r, 120));
      const qqActive = qqTab?.getAttribute('aria-selected') === 'true'
        && document.querySelector('[data-wegame-provider="wechat"]')?.getAttribute('aria-selected') === 'false';
      document.querySelector('#wegameCancelQrButton').click();
      await new Promise(r => setTimeout(r, 150));
      return { opened, closed: document.querySelector('#wegameLoginModal').hidden, tabs: tabs.length, hasWechat, hasQq, defaultQq, qqActive };
    })()`);
    if (process.argv.includes('--readme-shots')) {
      await mainWindow.webContents.executeJavaScript(`(async () => {
        document.querySelectorAll('.modal-backdrop:not([hidden]),.confirm-backdrop:not([hidden]),.drawer-backdrop:not([hidden])').forEach(el => el.hidden = true);
        document.querySelector('[data-page="career"]')?.click();
        await new Promise(r => setTimeout(r, 400));
        document.querySelector('#wegameConnectBtn').click();
        await new Promise(r => setTimeout(r, 120));
        document.querySelector('[data-wegame-provider="qq"]')?.click();
        await new Promise(r => setTimeout(r, 250));
      })()`);
      const dir = path.join(app.getPath('temp'), 'valoscope-smoke-output');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'login-wegame-qq.png'), (await mainWindow.webContents.capturePage()).toPNG());
      await mainWindow.webContents.executeJavaScript(`document.querySelector('#wegameCancelQrButton')?.click()`);
    }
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
      const html = window.ValoReport.buildReport(reportState, reportAssets, { days: 180 });
      const insights = (html.match(/insight-card/g) || []).length;
      // 八项核心数据照搬总览：表现评分+ACS / KDA+KD / KPR·DPR / 首杀率 / 胜率 / ADR / KAST / 爆头率。
      // 前两项必须都是双值卡；表现评分是 WeGame 真值、ACS 是派生，均几百量级；statsScore 不得冒充。
      const acsTag = 'metric-label">表现评分 / ACS</div><div class="metric-value dual">';
      const acsIdx = html.indexOf(acsTag);
      const acsTail = acsIdx >= 0 ? html.slice(acsIdx + acsTag.length) : '';
      const acsCard = acsTail.match(/^([0-9]+)/);
      const ratingValue = acsCard ? Number(acsCard[1]) : null;
      const ratingSane = Number.isFinite(ratingValue) && ratingValue > 100 && ratingValue < 600;
      const kdaTag = 'metric-label">KDA / KD</div><div class="metric-value dual">';
      const frontDual = acsIdx >= 0 && html.indexOf(kdaTag) >= 0;
      const core8 = ['表现评分 / ACS', 'KDA / KD', 'KPR / DPR', '首杀率', 'WIN RATE', 'ADR', 'KAST', '爆头率']
        .every((label) => html.indexOf('metric-label">' + label + '</div>') >= 0);
      // 武器区按击杀数从高到低排，条长=击杀真值，标签带 KPR；不能把 GetWeapon 的 uuid 甩给用户；
      // 报告只统计筛选时间范围内的竞技对局；RPI 已移除胜率权重。
      const weaponStart = html.indexOf('武器击杀数（从高到低）');
      const weaponEnd = html.indexOf('<div class="kicker">常用英雄胜率</div>');
      const weaponSection = weaponStart >= 0 && weaponEnd > weaponStart ? html.slice(weaponStart, weaponEnd) : '';
      const weaponValues = [...weaponSection.matchAll(/class="bar-value">([0-9]+)/g)].map((m) => Number(m[1]));
      const weaponDesc = weaponValues.length >= 2 && weaponValues.every((v, i) => i === 0 || weaponValues[i - 1] >= v);
      const weaponKills = weaponDesc && /KPR/.test(weaponSection) && !/[0-9A-F]{8}-[0-9A-F-]{20,}/i.test(weaponSection)
        && weaponSection.includes('筛选时间范围内的竞技');
      const rpiNoWin = !html.includes('胜率 12%') && html.includes('胜率是这些表现的结果');
      // 评级模型口径统一收在报告末尾的灰色口径区，RPI 卡片里只留结语，不再重复贴一遍长段说明。
      const rpiCardStart = html.indexOf('THE TAKEAWAY');
      const footStart = html.indexOf('<div class="foot">');
      const rpiCard = rpiCardStart >= 0 && footStart > rpiCardStart ? html.slice(rpiCardStart, footStart) : '';
      const modelNoteAtFoot = footStart > 0 && html.indexOf('评级模型口径（RPI）') > footStart
        && !rpiCard.includes('模型口径');
      // 结语是一段话：四段建议（英雄 / 地图 / 攻守 / 经济）拼成单个段落，不再切成四块卡片。
      // 经济一栏必须来自 WeGame 官方 economyScore。
      const adviceBlocks = (html.match(/class="advice-text"/g) || []).length === 1
        && !html.includes('advice-item') && !html.includes('advice-item h4')
        && html.includes('英雄方面，') && html.includes('地图方面，') && html.includes('攻守方面，') && html.includes('经济方面，')
        && html.includes('官方经济评分') && !/。。/.test(html);
      // 视觉回归：八项核心指标都要有含义小字；同级格子（核心/结论/攻守/首杀）用统一最小高度，
      // 且禁止横向滚动条——图片导出不再叠加 CSS zoom，布局必须与 PDF 一致。
      const metricDefs = (html.match(/class="metric-def"/g) || []).length;
      // 三项释义必须是用户确认过的白话口径，防止后续重构又改回术语堆砌。
      const metricWording = ['表现分为综合评价，ACS 更能代表对于击杀的贡献值',
        '拿到首杀更容易赢下该回合，该数据对于一突尤为重要',
        '在回合内的参与率，局内白给次数多会导致该数据降低'].every((t) => html.includes(t));
      const layoutConsistent = html.includes('html,body{overflow-x:hidden;}')
        && ['min-height:98px', 'min-height:150px', 'min-height:176px', 'min-height:104px']
          .every((rule) => html.includes(rule));
      const structure = html.includes('一句话速览') && html.includes('攻守与首杀') && html.includes('跨赛幕成长曲线')
        && html.includes('需提升地图') && html.includes('低效常选') && html.includes('首杀率')
        && html.includes('VALOSCOPE RPI') && html.includes('--font-display') && html.includes('Noto Sans SC')
        && html.includes('<th>DPR</th>') && core8 && frontDual && ratingSane && weaponKills && rpiNoWin && modelNoteAtFoot && adviceBlocks && !html.includes('战斗评分 / 场')
        && html.includes('地图胜率与攻守') && html.includes('武器击杀数（从高到低）') && html.includes('强项')
        && !html.includes('还没有武器真值')
        && html.includes('ASSET://brand/avatar.png')
        && html.includes('class="cover-art" src="ASSET://agents/') && !html.includes('class="cover-art" src="ASSET://brand/')
        && (html.match(/[0-9]{1,2} 日/g) || []).length >= 2
        && insights >= 6 && html.includes('ASSET://') && html.includes('<svg') && !html.includes('最近对局')
        && metricDefs === 8 && metricWording && layoutConsistent;
      const pdf = await window.valoscope.exportReport({ html, format: 'pdf', defaultName: 'smoke' });
      const png = await window.valoscope.exportReport({ html, format: 'image', defaultName: 'smoke' });
      return { pdf: !pdf.canceled, png: !png.canceled, insights, structure, core8, frontDual, ratingValue, ratingSane, weaponKills, rpiNoWin, modelNoteAtFoot, adviceBlocks, metricDefs, metricWording, layoutConsistent, pdfPath: pdf.filePath, pngPath: png.filePath };
    })()`);
    // 报告 PNG 应是高清长图：deviceScaleFactor=2 让宽度随 DPI 提升（实测 >= 1400），不再叠加 CSS zoom。
    try {
      const pngBuf = fs.readFileSync(checks.reportExport.pngPath);
      checks.reportPngWidth = pngBuf.readUInt32BE(16);
      checks.reportPngHeight = pngBuf.readUInt32BE(20);
    } catch { checks.reportPngWidth = 0; checks.reportPngHeight = 0; }
    const outputDir = smokeMode ? path.join(app.getPath('temp'), 'valoscope-smoke-output') : path.join(__dirname, 'dist');
    fs.mkdirSync(outputDir, { recursive: true });
    await mainWindow.webContents.executeJavaScript(`(() => {
      document.querySelectorAll('.modal-backdrop:not([hidden]),.confirm-backdrop:not([hidden]),.drawer-backdrop:not([hidden])').forEach(el => { el.hidden = true; });
      document.querySelector('[data-page="maps"]').click();
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 600));
    fs.writeFileSync(path.join(outputDir, 'smoke-final-maps.png'), (await mainWindow.webContents.capturePage()).toPNG());
    await mainWindow.webContents.executeJavaScript(`document.querySelector('[data-page="overview"]').click()`);
    // 等卡片入场动画结束再截图，避免预览里出现「空栏位」的假象。
    await new Promise((resolve) => setTimeout(resolve, 700));
    const image = await mainWindow.webContents.capturePage();
    fs.writeFileSync(path.join(outputDir, 'smoke-overview.png'), image.toPNG());
    // 左下角头像：WeGame 玩家卡面是随包 file:// 图片，必须真的解码出来，不能只留首字母。
    checks.sidebarAvatar = await mainWindow.webContents.executeJavaScript(`(() => {
      const img = document.querySelector('#sidebarAvatar img');
      return Boolean(img && img.complete && img.naturalWidth > 0 && img.src.includes('playercards'));
    })()`);
    // 点左侧「英雄分析」必须丢掉顶部单英雄筛选，回到完整英雄榜。
    checks.agentNavReset = await mainWindow.webContents.executeJavaScript(`(async () => {
      const select = document.querySelector('#agentFilter');
      const option = [...select.options].find((o) => o.value !== 'all');
      if (!option) return { skipped: true, ok: true };
      select.value = option.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 120));
      const before = select.value;
      document.querySelector('.nav-item[data-page="agents"]').click();
      await new Promise((r) => setTimeout(r, 120));
      const after = select.value;
      document.querySelector('.nav-item[data-page="overview"]').click();
      await new Promise((r) => setTimeout(r, 120));
      return { before, after, ok: before !== 'all' && after === 'all' };
    })()`);
    // 票据过期：右下角 toast 直接带「重新扫码」按钮，点开就是 WeGame 授权弹窗；
    // 设置页的「重新扫码授权」也必须露出，不需要先断开账号。
    const normalState = store.getState();
    send('app:dataChanged', {
      ...normalState,
      wegameCredential: { linked: true, expired: true, expiresAt: Date.now() - 1000 },
    });
    await new Promise((resolve) => setTimeout(resolve, 300));
    await mainWindow.webContents.executeJavaScript(`document.querySelector('#wegameSyncBtn')?.click()`);
    await new Promise((resolve) => setTimeout(resolve, 180));
    fs.writeFileSync(path.join(outputDir, 'smoke-expired-toast.png'), (await mainWindow.webContents.capturePage()).toPNG());
    checks.expiredRelogin = await mainWindow.webContents.executeJavaScript(`(async () => {
      const btn = document.querySelector('#wegameConnectBtn');
      const reconnectVisible = Boolean(btn && !btn.hidden && btn.textContent.includes('重新扫码'));
      const action = [...document.querySelectorAll('.toast-action')].reverse().find(b => b.textContent.includes('重新扫码'));
      const toastHasAction = Boolean(action);
      action?.click();
      await new Promise(r => setTimeout(r, 250));
      const modal = document.querySelector('#wegameLoginModal');
      const opened = Boolean(modal && !modal.hidden);
      const title = document.querySelector('#wegameLoginTitle')?.textContent || '';
      modal?.querySelector('[data-close]')?.click();
      return { reconnectVisible, toastHasAction, opened, title };
    })()`);
    // 同步失败时 IPC 抛的是票据过期原文，提示必须自动补「重新扫码」按钮。
    send('app:notice', { message: 'WeGame 登录已过期，请重新扫码授权后再同步。', type: 'warning' });
    await new Promise((resolve) => setTimeout(resolve, 150));
    fs.writeFileSync(path.join(outputDir, 'smoke-sync-expired.png'), (await mainWindow.webContents.capturePage()).toPNG());
    checks.syncExpiredToast = await mainWindow.webContents.executeJavaScript(`(async () => {
      const action = [...document.querySelectorAll('.toast-action')].reverse().find(b => b.textContent.includes('重新扫码'));
      const hasAction = Boolean(action);
      action?.click();
      await new Promise(r => setTimeout(r, 250));
      const modal = document.querySelector('#wegameLoginModal');
      const opened = Boolean(modal && !modal.hidden);
      const title = document.querySelector('#wegameLoginTitle')?.textContent || '';
      modal?.querySelector('[data-close]')?.click();
      return { hasAction, opened, title };
    })()`);
    // 真实 IPC 错误路径：主进程在冒烟模式下抛「登录信息过期」，
    // 渲染层必须清洗 Electron 的调用前缀、切换本地状态，并在进度条与右下角同时给出入口。
    send('app:dataChanged', {
      ...normalState,
      wegameCredential: { linked: true, expired: false, expiresAt: Date.now() + 3600 * 1000 },
    });
    await mainWindow.webContents.executeJavaScript(`document.querySelector('.nav-item[data-page="data"]')?.click()`);
    await new Promise((resolve) => setTimeout(resolve, 150));
    await mainWindow.webContents.executeJavaScript(`document.querySelector('#dataWegameSync')?.click()`);
    await new Promise((resolve) => setTimeout(resolve, 500));
    fs.writeFileSync(path.join(outputDir, 'smoke-sync-ipc-error.png'), (await mainWindow.webContents.capturePage()).toPNG());
    checks.syncIpcError = await mainWindow.webContents.executeJavaScript(`(async () => {
      const progress = document.querySelector('#wegameProgress');
      const inline = progress?.querySelector('[data-progress-relogin]');
      const toastAction = [...document.querySelectorAll('.toast-action')].reverse().find(b => b.textContent.includes('重新扫码'));
      const dataConnect = document.querySelector('#dataWegameConnect');
      const dataStatus = document.querySelector('#dataWegameStatus');
      const reconnectVisible = Boolean(dataConnect && dataConnect.textContent.includes('重新扫码'));
      const statusWarn = Boolean(dataStatus && dataStatus.classList.contains('warn'));
      const message = dataStatus?.textContent || '';
      // 用户在数据页实际会点这张卡片的主按钮，而不是生涯页的进度条按钮。
      dataConnect?.click();
      await new Promise(r => setTimeout(r, 250));
      const modal = document.querySelector('#wegameLoginModal');
      const opened = Boolean(modal && !modal.hidden);
      const title = document.querySelector('#wegameLoginTitle')?.textContent || '';
      modal?.querySelector('[data-close]')?.click();
      return {
        inlineButton: Boolean(inline),
        toastAction: Boolean(toastAction),
        reconnectVisible,
        statusWarn,
        cleanMessage: message.includes('登录信息过期') && !message.includes('Error invoking remote method'),
        opened,
        title,
      };
    })()`);
    // 自动续期：冒烟里不能真的发请求，只验证通道存在且处于惰性状态；
    // 再模拟一次「后台续期失败」推送，界面必须自己切成过期并给出重新扫码入口。
    checks.autoRefresh = await mainWindow.webContents.executeJavaScript(`(async () => {
      const hasApi = typeof window.valoscope?.wegameRefreshNow === 'function';
      const inert = hasApi ? await window.valoscope.wegameRefreshNow() : null;
      return { hasApi, inert: Boolean(inert && inert.ok === false && inert.reason === 'smoke') };
    })()`);
    send('app:dataChanged', {
      ...normalState,
      wegameCredential: { linked: true, expired: false, expiresAt: Date.now() + 3600 * 1000 },
    });
    await new Promise((resolve) => setTimeout(resolve, 150));
    send('wegame:authExpired', { message: 'WeGame 登录态已过期，请重新扫码授权。' });
    await new Promise((resolve) => setTimeout(resolve, 250));
    fs.writeFileSync(path.join(outputDir, 'smoke-auth-expired.png'), (await mainWindow.webContents.capturePage()).toPNG());
    checks.autoRefreshExpired = await mainWindow.webContents.executeJavaScript(`(() => {
      const status = document.querySelector('#dataWegameStatus');
      const connect = document.querySelector('#dataWegameConnect');
      const action = [...document.querySelectorAll('.toast-action')].reverse().find(b => b.textContent.includes('重新扫码'));
      return {
        statusWarn: Boolean(status?.classList.contains('warn')),
        reconnectVisible: Boolean(connect && connect.textContent.includes('重新扫码')),
        toastAction: Boolean(action),
      };
    })()`);
    // 关于页：导航项、检查更新 / 免责声明 / 联系作者三栏、版本来自主进程、邮箱与 B 站链接。
    checks.aboutPage = await mainWindow.webContents.executeJavaScript(`(async () => {
      document.querySelector('.nav-item[data-page="about"]')?.click();
      await new Promise(r => setTimeout(r, 120));
      const page = document.querySelector('#page-about');
      const text = page?.textContent || '';
      const nav = Boolean(document.querySelector('.nav-item[data-page="about"]'));
      const cards = page?.querySelectorAll('.about-card').length || 0;
      const version = document.querySelector('#aboutVersion')?.textContent || '';
      const sidebar = document.querySelector('.version')?.textContent || '';
      const email = document.querySelector('#authorEmail')?.getAttribute('href') || '';
      const bili = document.querySelector('#authorBilibili')?.getAttribute('href') || '';
      // 检查更新卡的第二入口（夸克网盘）：链接必须是固定分享地址，且两张卡两列时要等高齐底。
      const quark = document.querySelector('#quarkDownloadLink');
      const quarkAboveBtn = quark && page?.querySelector('#checkUpdateButton')
        ? quark.getBoundingClientRect().bottom <= page.querySelector('#checkUpdateButton').getBoundingClientRect().top
        : true;
      const cardEls = page?.querySelectorAll('.about-card') || [];
      const r0 = cardEls[0]?.getBoundingClientRect();
      const r1 = cardEls[1]?.getBoundingClientRect();
      const grid = page?.querySelector('.about-grid');
      const cols = grid ? (getComputedStyle(grid).gridTemplateColumns || '').split(' ').filter(Boolean).length : 1;
      return {
        nav, cards,
        hasUpdate: text.includes('检查更新'), hasDisclaimer: text.includes('免责声明'), hasContact: text.includes('联系作者'),
        versionOk: /^v[0-9]/.test(version) && sidebar.includes(version),
        emailOk: email === 'mailto:peaprika@gmail.com', biliOk: bili.includes('space.bilibili.com/3546611561007917'),
        quarkOk: Boolean(quark) && quark.getAttribute('href') === 'https://pan.quark.cn/s/8c65e1162960' && quark.textContent.includes('夸克'),
        quarkAboveBtn: quarkAboveBtn === true,
        cardEqualHeight: cols >= 2 && r0 && r1
          ? Math.abs(r0.height - r1.height) <= 1 && Math.abs(r0.bottom - r1.bottom) <= 1
          : true,
        cardCols: cols,
      };
    })()`);
    // 检查更新 IPC：真实调用一次，离线也只返回结构化结果，不抛错、不崩界面。
    checks.updateFlow = await mainWindow.webContents.executeJavaScript(`(async () => {
      document.querySelector('.nav-item[data-page="about"]')?.click();
      const info = await window.valoscope.getInfo().catch(() => null);
      const result = await window.valoscope.checkUpdate().catch((e) => ({ error: e.message }));
      const button = document.querySelector('#checkUpdateButton');
      button?.click();
      // 轮询等按钮复位（网络请求耗时不定），最多 3 秒，避免固定 sleep 偶发误判。
      let reset = false;
      for (let i = 0; i < 30; i += 1) {
        if (button?.disabled === false && button?.textContent === '检查更新') { reset = true; break; }
        await new Promise(r => setTimeout(r, 100));
      }
      const afterClick = document.querySelector('#updateResult')?.textContent || '';
      return {
        hasInfo: Boolean(info && /^[0-9]/.test(info.version) && info.releasesUrl.includes('github.com')),
        structured: Boolean(result && typeof result.hasUpdate === 'boolean' && ('error' in result || 'latest' in result)),
        buttonReset: reset,
        uiResponded: afterClick.length > 0,
      };
    })()`);
    // 软件内更新：桥接存在，且冒烟模式返回结构化 simulated，不会真的下载/安装。
    checks.inAppUpdater = await mainWindow.webContents.executeJavaScript(`(async () => {
      const api = window.valoscope;
      const hasApi = typeof api?.downloadUpdate === 'function' && typeof api?.onUpdateProgress === 'function';
      const result = hasApi
        ? await api.downloadUpdate({ downloadUrl: 'https://github.com/peapirka/VALOSCOPE/releases/download/v1.0.0/VALOSCOPE-Setup-1.0.0.exe', downloadName: 'VALOSCOPE-Setup-1.0.0.exe' }).catch((e) => ({ error: e.message }))
        : null;
      return { hasApi, simulated: result?.simulated === true };
    })()`);
    send('app:dataChanged', normalState);
    // 深度复盘（BETA）：示例数据没有 gametime/队伍/武器字段，正好验证「缺数据要降级而不是崩」。
    checks.deepReview = await mainWindow.webContents.executeJavaScript(`(async () => {
      switchPage('deep');
      await new Promise((r) => setTimeout(r, 500));
      const page = document.querySelector('#page-deep');
      const text = page ? page.textContent : '';
      const shot = {
        hidden: page?.hidden,
        failed: /渲染失败|undefined|null/.test(text),
        samples: document.querySelector('#deepSamples')?.textContent?.trim(),
        filterBarHidden: document.querySelector('#filterBar')?.hidden,
        kpis: document.querySelectorAll('#deepContactBody .deep-kpi').length,
        peerRows: document.querySelectorAll('#deepPeerBody .deep-peer-row').length,
        rounds: document.querySelectorAll('#deepTimeline .deep-round').length,
        findings: document.querySelectorAll('#deepDiagnosis .deep-finding').length,
        // 顶部筛选条必须是一整排控件（约 38px 高）。曾经进度条也叫 .deep-bar 把它覆盖成
        // 6px 高的空条，控件被 overflow:hidden 裁掉，只剩一条白色带子。
        filterRowH: document.querySelector('#page-deep .deep-bar')?.offsetHeight || 0,
        // 同一个区块里所有进度条必须左端对齐：区块是统一网格、行只做 display:contents。
        // 曾经每行各自算 max-content，标签一长条就被推右（四类死亡四行 838→928）。
        barMisalignedBlocks: (() => {
          let bad = 0;
          for (const block of document.querySelectorAll('#page-deep .deep-block')) {
            const xs = new Set(Array.from(block.querySelectorAll('.deep-meter')).map((m) => Math.round(m.getBoundingClientRect().left)));
            if (xs.size > 1) bad += 1;
          }
          return bad;
        })(),
        // 实条高度必须是 6px：行距若加到进度条上，border-box 会把高度吃成 0，条就看不见了。
        meterInnerH: (() => {
          const i = document.querySelector('#page-deep .deep-block .deep-meter i');
          return i ? Math.round(i.getBoundingClientRect().height) : 0;
        })(),
        meterRule: Array.from(document.styleSheets).some((sheet) => {
          try {
            return Array.from(sheet.cssRules).some((rule) => rule.selectorText === '.deep-meter');
          } catch (err) {
            return false;
          }
        }),
      };
      switchPage('overview');
      await new Promise((r) => setTimeout(r, 200));
      return shot;
    })()`);
    // 偏好持久化：写入 → reload 页面模拟退出重进 → 断言外观 class 与设置控件都从磁盘恢复。
    // 这个 bug 的根因是启动只在数据页回填偏好，默认停在总览页时等于没恢复，必须整页重载才能守护。
    await mainWindow.webContents.executeJavaScript(`(async () => {
      await window.valoscope.saveSettings({ theme: 'dark', fontScale: 'large', compactRows: true, reduceMotion: true });
      return true;
    })()`);
    await mainWindow.webContents.reload();
    // init() 是异步的，等首屏指标卡渲染出来再读，避免读到空 DOM。
    for (let i = 0; i < 60; i += 1) {
      const ready = await mainWindow.webContents.executeJavaScript(`document.querySelectorAll('#metricGrid .metric-card').length > 0`).catch(() => false);
      if (ready) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    checks.settingsPersistAfterReload = await mainWindow.webContents.executeJavaScript(`(() => {
      const body = document.body;
      return {
        fontLarge: body.classList.contains('font-large'),
        compact: body.classList.contains('compact'),
        reduceMotion: body.classList.contains('reduce-motion'),
        scaleVar: getComputedStyle(body).getPropertyValue('--font-scale').trim(),
        fontSelect: document.querySelector('#modalSettingFontScale')?.value,
        compactCheck: document.querySelector('#modalSettingCompact')?.checked,
        motionCheck: document.querySelector('#modalSettingMotion')?.checked,
      };
    })()`);
    {
      const sp = checks.settingsPersistAfterReload;
      sp.ok = sp.fontLarge === true && sp.compact === true && sp.reduceMotion === true
        && Number(sp.scaleVar) === 1.12 && sp.fontSelect === 'large'
        && sp.compactCheck === true && sp.motionCheck === true;
    }
    await mainWindow.webContents.executeJavaScript(`(async () => {
      await window.valoscope.saveSettings({ theme: 'dark', fontScale: 'normal', compactRows: false, reduceMotion: false });
      return true;
    })()`);
      checks.passed = checks.metricCards === 8 && checks.tempoCards === true && checks.combatDualCards?.dual === true && checks.combatDualCards?.firstDual === true && checks.combatDualCards?.secondDual === true && checks.combatDualCards?.noCombatScore === true && checks.combatDualCards?.hasAcs === true && checks.combatDualCards?.hasRating === true && checks.combatDualCards?.hasKda === true && checks.combatDualCards?.hasKpr === true && checks.combatDualCards?.hasDpr === true && checks.combatDualCards?.hasWin === true && checks.combatDualCards?.hasHs === true && checks.combatDualCards?.acsOk === true && checks.combatDualCards?.ratingOk === true && checks.allModeScope?.ok === true && checks.uiConsolidation?.oneSeasonFilter === true && checks.uiConsolidation?.dataGridColumns === 4 && checks.uiConsolidation?.noDuplicateSettings === true && checks.uiConsolidation?.reportLabel === true && checks.agentNavReset?.ok === true && checks.titlebarBrandRemoved === true && checks.titlebarLayout === true && checks.drawerLongId?.found === true && checks.drawerLongId?.full === true && checks.drawerLongId?.wide === true && checks.drawerLongId?.restored === true && checks.drawerLongId?.narrowed === true && checks.matchDetailRevamp?.overview === true && checks.matchDetailRevamp?.sides === 2 && checks.matchDetailRevamp?.oppCols === 4 && checks.matchDetailRevamp?.noEconomy === true && checks.matchDetailRevamp?.duelHead === true && checks.matchDetailRevamp?.duelSortable === 4 && checks.matchDetailRevamp?.noCombatBreakdown === true && checks.matchDetailRevamp?.noKast === true && checks.matchDetailRevamp?.timelineSix === true && checks.mapCards === 3 && checks.mapPreviewImages === 3 && checks.recentRows === 5 && checks.brandAvatars >= 2
      && checks.seasonOptions >= 2 && checks.seasonFilterShortLabels === true && checks.trendSwitch === true
      && checks.lightControls?.ok === true && checks.fontScalesOk === true && checks.fontSettingsClipped === 0 && checks.settingsLivePreview?.ok === true && checks.accountModal?.open === true && checks.accountModal?.rows > 0 && checks.accountModal?.closed === true && checks.accountModal?.deleteButtons > 0 && checks.accountModal?.deleteModal === true && checks.accountModal?.deleteAnimated === 'backdropIn' && checks.accountModal?.hasCheckbox === true
      && checks.accountDeleteFlow?.found === true && checks.accountDeleteFlow?.idLiteralBug === false && checks.accountDeleteFlow?.goneFromDom === true && checks.accountDeleteFlow?.goneFromApi === true && checks.accountDeleteFlow?.errToast === false
      && checks.mapAnalysisCards > 0 && checks.mapAnalysisImages > 0 && checks.mapSideBars > 0 && checks.mapSideRateBars === true && checks.mapFirstKillWinBasis?.found === true && checks.mapFirstKillWinBasis?.roundBasis === true && checks.mapFirstKillWinBasis?.correctLabel === true && checks.agentRows > 0
      && checks.syncHelpersAvailable === true && checks.wegameCtAbsorbed === true && checks.wegameQqSessionRenewable === true && checks.mergeKeepsHeatEvents === true && checks.acsNewPolicy === true && checks.acsSourceTagInUi === true && checks.metricFontHierarchy === true && checks.migrationKeepsLocalTruth === true && checks.noMvalLogin === true && checks.heatmapBlocks > 0 && checks.heatmapPainted === true && checks.heatmapHasMinimap === true && checks.heatmapToggle?.ok === true
      && checks.lightThemeFix?.ok === true
      && checks.roundTimeline > 0 && checks.careerSeasons > 0 && checks.careerTrendCards >= 3 && checks.dualTrendCards === true && checks.careerTrendSvg > 0 && checks.careerTrendPoints >= 3
      && checks.careerTrendSwitch === 6 && checks.careerTrendToggle === true && checks.careerAxisShortLabels === true && checks.careerRankHistory > 0
      && checks.careerKdVsKda?.kdRemoved === true && checks.careerKdVsKda?.kdaHasValue === true
      && checks.wegameSection?.ok === true && checks.wegameLinkage?.hasFilter === true && checks.wegameLinkage?.topBarHidden === true && checks.wegameLinkage?.heroRemoved === true && checks.wegameLinkage?.rankNamed === true && checks.wegameLinkage?.years >= 1 && checks.wegameLinkage?.totalNote?.includes('全赛幕')
      && checks.aboutPage?.nav === true && checks.aboutPage?.cards === 3 && checks.aboutPage?.hasUpdate === true && checks.aboutPage?.hasDisclaimer === true && checks.aboutPage?.hasContact === true && checks.aboutPage?.versionOk === true && checks.aboutPage?.emailOk === true && checks.aboutPage?.biliOk === true && checks.aboutPage?.quarkOk === true && checks.aboutPage?.quarkAboveBtn === true && checks.aboutPage?.cardEqualHeight === true
      && checks.updateFlow?.hasInfo === true && checks.updateFlow?.structured === true && checks.updateFlow?.buttonReset === true && checks.updateFlow?.uiResponded === true
      && checks.inAppUpdater?.hasApi === true && checks.inAppUpdater?.simulated === true
      && checks.deepReview?.hidden === false && checks.deepReview?.failed === false
      && checks.deepReview?.filterBarHidden === true && checks.deepReview?.kpis === 4
      && checks.deepReview?.peerRows > 0 && checks.deepReview?.rounds > 0 && checks.deepReview?.findings > 0
      && String(checks.deepReview?.samples || '').length > 0
      && checks.deepReview?.filterRowH > 20 && checks.deepReview?.meterRule === true
      && checks.deepReview?.barMisalignedBlocks === 0 && checks.deepReview?.meterInnerH >= 5
      && checks.wegameModal?.opened === true && checks.wegameModal?.closed === true
      && checks.wegameModal?.hasWechat === true && checks.wegameModal?.hasQq === true && checks.wegameModal?.qqActive === true
      && checks.wegameModal?.defaultQq === true
      && checks.reportExport?.pdf === true && checks.reportExport?.png === true
      && checks.reportExport?.structure === true && checks.reportExport?.weaponKills === true && checks.reportExport?.rpiNoWin === true && checks.reportExport?.insights >= 4
      && checks.reportPngWidth >= 1400 && checks.reportPngHeight >= 3000 && checks.careerKast !== null
      && checks.rankIcon === true && checks.mapDetail?.opened === true && checks.mapDetail?.rows > 0 && checks.mapDetail?.animated === 'mapPageIn'
      && checks.heatmapOrientation?.orient && checks.mapDetailBack?.hidden === true && checks.mapDetailBack?.gridVisible === true
      && checks.heatmapCallouts?.rotor === true && checks.heatmapCallouts?.labels > 0
      && checks.heatmapCallouts?.zones?.some((z) => z === 'zone-a') === true
      && checks.heatmapCallouts?.spawns?.length === 2
      && checks.heatmapCallouts?.spawns?.some((s) => s.side === 'attack' && s.text.includes('攻方')) === true
      && checks.heatmapCallouts?.spawns?.some((s) => s.side === 'defense' && s.text.includes('守方')) === true
      && checks.heatmapCallouts?.allInBounds === true && checks.heatmapCallouts?.clearFont === true
      && checks.heatmapFlip?.ok === true && checks.heatmapScaleStable?.ok === true
      && checks.heatmapIntensity?.ok === true && checks.heatmapThemeLook?.ok === true
      && checks.themeSwitchKeepsDetail?.ok === true
      && checks.themeQuick === true && checks.themeKeepsFontScale?.ok === true && checks.sidebarAvatar === true
      && checks.drawerNoWeaponTable === true && checks.lightDotRing === true
      && checks.expiredRelogin?.reconnectVisible === true && checks.expiredRelogin?.toastHasAction === true
      && checks.expiredRelogin?.opened === true && checks.expiredRelogin?.title === '重新授权 WeGame'
      && checks.syncExpiredToast?.hasAction === true && checks.syncExpiredToast?.opened === true
      && checks.syncExpiredToast?.title === '重新授权 WeGame'
      && checks.syncIpcError?.inlineButton === true && checks.syncIpcError?.toastAction === true
      && checks.syncIpcError?.reconnectVisible === true && checks.syncIpcError?.statusWarn === true
      && checks.syncIpcError?.cleanMessage === true
      && checks.autoRefresh?.hasApi === true && checks.autoRefresh?.inert === true
      && checks.autoRefreshExpired?.statusWarn === true && checks.autoRefreshExpired?.reconnectVisible === true
      && checks.autoRefreshExpired?.toastAction === true
      && checks.syncIpcError?.opened === true && checks.syncIpcError?.title === '重新授权 WeGame'
      && checks.settingsPersistAfterReload?.ok === true
      && smokeErrors.length === 0;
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
    if (activeWegameQr?.controller) activeWegameQr.controller.abort();
    activeWegameQr = null;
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

function getWegameCredential() {
  return store.getWegameCredential();
}

// ===== WeGame 票据自动续期 =====
// 短票据 tgp_ticket 只有 30 分钟寿命，软件开着的时候按排期用 ct 无感换新票，
// 用户不用反复扫码。ct 本身失效（别处登录把它踢了、闲置太久）时只能重新扫码，这一点改不了。
let wegameRefreshTimer = null;
let wegameRefreshBusy = false;
// 同步进行中不动票据：同步自己会续期，两路同时拿同一个 ct 换票会互相把对方挤掉。
let wegameSyncBusy = 0;

function writeAuthLog(line) {
  try {
    const file = path.join(app.getPath('userData'), 'valoscope-auth.log');
    const stamp = new Date().toISOString();
    fs.appendFileSync(file, `${stamp} ${line}\n`, 'utf8');
    if (fs.statSync(file).size > 256 * 1024) fs.writeFileSync(file, `${stamp} 日志超过 256KB，已重置。\n`, 'utf8');
  } catch { /* 写日志失败不影响续期本身 */ }
}

function stopWegameRefresh() {
  if (wegameRefreshTimer) clearTimeout(wegameRefreshTimer);
  wegameRefreshTimer = null;
}

function scheduleWegameRefresh() {
  stopWegameRefresh();
  if (smokeMode) return;
  if (wegameSyncBusy > 0) {
    wegameRefreshTimer = setTimeout(scheduleWegameRefresh, 60 * 1000);
    return;
  }
  const delay = wegame.refreshDelayMs(getWegameCredential());
  if (delay === null) return;
  wegameRefreshTimer = setTimeout(() => {
    refreshWegameCredential('timer').finally(scheduleWegameRefresh);
  }, delay);
}

// reason 只用于日志：timer / startup / resume / manual。
async function refreshWegameCredential(reason = 'manual') {
  if (smokeMode || wegameRefreshBusy || wegameSyncBusy > 0) return null;
  const credential = getWegameCredential();
  // 没有 ct 也没有 QQ 长效会话就无从续期；把原因写进 auth 日志，避免又变成"为什么老过期"的悬案。
  // 注意：这里只写布尔标志和时效字段，绝不写票据内容。
  const renewable = Boolean(credential?.ct || credential?.qqSession);
  if (!renewable || credential.needsRelogin) {
    writeAuthLog(`skip refresh (${reason}) noCt=${!credential?.ct} hasQqSession=${Boolean(credential?.qqSession)} needsRelogin=${Boolean(credential?.needsRelogin)} hasTicket=${Boolean(credential?.tgp_ticket)} daysLeft=${credential?.expires ? Math.round((Number(credential.expires) || 0) / 86400) : '?'}`);
    return null;
  }
  wegameRefreshBusy = true;
  try {
    const next = await wegame.refreshTicketOnce(credential, store.accountId);
    store.setWegameCredential(next);
    writeAuthLog(`refresh ok (${reason}) wt_span=${next.refresh_wt_span || '?'} next=${next.nextRefreshAt || '?'}`);
    // 只更新连接态，不推 app:dataChanged，免得打断用户正在填的表单。
    send('wegame:authRefreshed', { status: wegame.credentialStatus(next), refreshedAt: Date.now() });
    return next;
  } catch (error) {
    const detail = error?.detail || {};
    writeAuthLog(`refresh fail (${reason}) ${error?.message || error} status=${detail.status ?? ''} code=${detail.code ?? ''} result=${detail.result ?? ''} state=${detail.state ?? ''} timeout=${detail.isTimeout ?? ''}`);
    if (error?.authInvalid) {
      try { store.setWegameCredential({ ...credential, needsRelogin: true }); } catch { /* 存不下也要让界面知道 */ }
      send('wegame:authExpired', { message: error.message || 'WeGame 登录已过期，请重新扫码授权。' });
      send('app:dataChanged', publicState());
      stopWegameRefresh();
    }
    return null;
  } finally {
    wegameRefreshBusy = false;
  }
}

function publicState() {
  return { ...store.getState(), credential: getCredentialStatus(), wegameCredential: wegame.credentialStatus(getWegameCredential()), themeDark: nativeTheme.shouldUseDarkColors };
}

function applyThemeSource(theme) {
  nativeTheme.themeSource = ['light', 'dark', 'system'].includes(theme) ? theme : 'system';
  send('app:themeChanged', { theme: nativeTheme.themeSource, dark: nativeTheme.shouldUseDarkColors });
}

function registerIpc() {
  ipcMain.handle('app:getState', () => publicState());
  ipcMain.handle('app:getAssets', () => {
    const assetDir = path.join(__dirname, 'assets');
    let masks = {};
    try { masks = JSON.parse(fs.readFileSync(path.join(assetDir, 'minimap-masks.json'), 'utf8')); } catch { /* 无遮罩时仍可绘制 */ }
    let calibs = {};
    try { calibs = JSON.parse(fs.readFileSync(path.join(assetDir, 'world-calib.json'), 'utf8')).maps || {}; } catch { /* 无标定则点位退回保守策略 */ }
    let sites = {};
    try { sites = JSON.parse(fs.readFileSync(path.join(assetDir, 'site-markers.json'), 'utf8')).maps || {}; } catch { /* 无黄点则部署区退回投影 */ }
    const maps = JSON.parse(fs.readFileSync(path.join(assetDir, 'maps.json'), 'utf8')).data.map((map) => ({
      ...map,
      minimapMask: masks[map.uuid] || null,
      worldCalib: calibs[map.uuid] || null,
      siteMarkers: sites[map.uuid] || null,
    }));
    return {
      maps,
      agents: JSON.parse(fs.readFileSync(path.join(assetDir, 'agents.json'), 'utf8')).data,
      ranks: JSON.parse(fs.readFileSync(path.join(assetDir, 'ranks.json'), 'utf8')).data,
      // uuid -> 中文武器名：报告要把 GetWeapon 返回的 uuid 翻成人话。
      weapons: WEAPON_NAMES,
    };
  });
  ipcMain.handle('app:loadDemo', () => {
    memoryCredential = null;
    const demo = createDemoData();
    // 冒烟数据刻意造一条超长对局编号，验证详情不会被截断。
    // 必须挂在竞技场次上：总览默认只列竞技，挂在乱斗场次会找不到这一行。
    if (smokeMode && demo.matches.length) {
      const target = demo.matches.find((m) => m.mode === 'competitive') || demo.matches[0];
      target.id = `${target.id}-smoke-long-id-0123456789abcdef`;
    }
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
  ipcMain.handle('app:checkUpdate', async () => checkForUpdate(APP_VERSION));
  ipcMain.handle('app:downloadUpdate', async (_event, options = {}) => {
    if (smokeMode) return { simulated: true };
    const filePath = await downloadReleaseAsset(
      options?.downloadUrl, options?.downloadName, (progress) => send('app:updateProgress', progress),
    );
    const failed = await shell.openPath(filePath);
    if (failed) throw new Error(`安装包已下载，但无法打开：${failed}`);
    setTimeout(() => app.quit(), 1500);
    return { filePath, opened: true };
  });
  ipcMain.handle('app:openExternal', (_event, url) => {
    if (typeof url === 'string' && /^https:\/\//i.test(url)) {
      shell.openExternal(url);
      return true;
    }
    return false;
  });
  ipcMain.handle('app:getInfo', () => ({ version: APP_VERSION, releasesUrl: RELEASES_URL }));

  ipcMain.handle('account:list', () => store.listAccounts());
  ipcMain.handle('account:switch', (_event, id) => {
    if (activeWegameQr?.controller) activeWegameQr.controller.abort();
    activeWegameQr = null;
    memoryCredential = null;
    const state = store.switchAccount(id);
    applyThemeSource(store.settings?.theme);
    send('app:dataChanged', state);
    send('app:settingsChanged', { ...store.settings, themeDark: nativeTheme.shouldUseDarkColors });
    send('app:themeChanged', { theme: nativeTheme.themeSource, dark: nativeTheme.shouldUseDarkColors });
    // 续期定时器按旧账号的排期跑，切换后必须重排，否则新账号的短票可能等到旧排期才换。
    scheduleWegameRefresh();
    return state;
  });
  ipcMain.handle('account:delete', (_event, id, deleteData) => {
    if (activeWegameQr?.controller) activeWegameQr.controller.abort();
    activeWegameQr = null;
    memoryCredential = null;
    const result = store.deleteAccount(id, Boolean(deleteData));
    applyThemeSource(store.settings?.theme);
    send('app:dataChanged', result.state);
    send('app:settingsChanged', { ...store.settings, themeDark: nativeTheme.shouldUseDarkColors });
    send('app:themeChanged', { theme: nativeTheme.themeSource, dark: nativeTheme.shouldUseDarkColors });
    scheduleWegameRefresh();
    return result;
  });

  // ---- WeGame 授权：唯一登录方式，二维码与会话独立管理 ----
  ipcMain.handle('wegame:startQr', async (_event, options = {}) => {
    // 冒烟只验证弹窗与交互，不触发真实出码网络请求。
    if (smokeMode) throw new Error('冒烟测试模式：不发起真实 WeGame 扫码。');
    const provider = options?.provider === 'wechat' ? 'wechat' : 'qq';
    if (activeWegameQr?.controller) activeWegameQr.controller.abort();
    const controller = new AbortController();
    const entry = { controller };
    activeWegameQr = entry;
    const isCurrent = () => activeWegameQr === entry && !controller.signal.aborted;
    try {
      const created = provider === 'qq' ? await wegame.createQrQq() : await wegame.createQr();
      const { image, session } = created;
      if (!isCurrent()) return { cancelled: true };
      send('wegame:qrCreated', { image, expiresIn: 180, provider });
      let last = null;
      const deadline = Date.now() + 175000;
      while (Date.now() < deadline) {
        if (!isCurrent()) return { cancelled: true };
        const result = provider === 'qq'
          ? await wegame.pollQrQq(session, { signal: controller.signal })
          : await wegame.pollQr(session, { last, signal: controller.signal });
        if (!isCurrent()) return { cancelled: true };
        last = result.last;
        if (result.status === 'scanned') {
          send('wegame:qrStatus', { status: 'scanned', message: '已扫码，请在手机上确认' });
        } else if (result.status === 'confirmed') {
          send('wegame:qrStatus', { status: 'confirming', message: '正在读取 WeGame 登录票据…' });
          const credential = provider === 'qq'
            ? await wegame.exchangeTicketQq(session, result.redirect)
            : await wegame.exchangeTicket(session, result.code);
          if (!isCurrent()) return { cancelled: true };
          try {
            // 先认角色唯一标识 subject：换号时切到独立账号槽，旧账号数据原样留在旧槽，
            // 免得新票据配上旧 subject 把两个人的战绩混在一起。昵称/头像变化不影响 subject。
            let role = null;
            try { role = await wegame.getRoleInfo(credential); } catch { /* 角色信息失败不阻塞登录 */ }
            const nextSubject = String(role?.subject || '');
            const previousSubject = String(store.data?.wegameSubject || '');
            if (nextSubject && previousSubject && nextSubject !== previousSubject) {
              send('app:dataChanged', store.switchAccount(nextSubject, { label: role?.name || 'WeGame 账号' }));
            }
            store.setWegameCredential(credential);
            const hasQqSession = Boolean(credential.qqSession?.uin && credential.qqSession?.sig);
            writeAuthLog(`login ok (${provider}) hasCt=${Boolean(credential.ct)} hasQqSession=${hasQqSession} wt_span=${credential.refresh_wt_span || '?'} ct_span=${credential.refresh_ct_span || '?'}`);
            if (!credential.ct && !hasQqSession) {
              // 既没有 ct 也没有 QQ 长效会话 = 本次授权只能撑到短票到期，重启后会再次要求扫码。
              // 微信扫码目前没有可复用的长效凭据，记下来便于诊断；不阻塞登录，短票当下仍可用。
              writeAuthLog('login WITHOUT renewable credential: auto-refresh will NOT work; user will need to re-scan after short ticket expires');
            }
            if (nextSubject) store.saveState({ wegameSubject: nextSubject });
          } catch {
            throw new Error('系统加密存储不可用，无法保存 WeGame 登录态。');
          }
          send('wegame:qrStatus', { status: 'success', message: 'WeGame 账号已连接' });
          activeWegameQr = null;
          // 刚换来的票据也有寿命，立刻排进自动续期队列。
          scheduleWegameRefresh();
          const state = publicState();
          send('app:dataChanged', state);
          return state;
        }
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
      throw new Error('二维码已过期，请刷新后重新扫码。');
    } catch (error) {
      // 主动取消或切换扫码方式属于正常流程，不应弹成红色报错。
      if (error?.name === 'WegameError' && error.message === '本次扫码已取消。') return { cancelled: true };
      throw error;
    } finally {
      if (activeWegameQr === entry) activeWegameQr = null;
    }
  });

  ipcMain.handle('wegame:cancelQr', () => {
    if (activeWegameQr?.controller) activeWegameQr.controller.abort();
    activeWegameQr = null;
    return true;
  });

  ipcMain.handle('wegame:logout', () => {
    // 只清 WeGame 票据；掌瓦登录态与本机战绩、赛幕汇总全部保留。
    store.clearWegameCredential();
    stopWegameRefresh();
    const state = publicState();
    send('app:dataChanged', state);
    return state;
  });

  // 手动触发一次续期：界面在票据快到期时可以主动调用，失败按过期处理。
  ipcMain.handle('wegame:refreshNow', async () => {
    if (smokeMode) return { ok: false, reason: 'smoke' };
    const next = await refreshWegameCredential('manual');
    scheduleWegameRefresh();
    return next
      ? { ok: true, status: wegame.credentialStatus(next) }
      : { ok: false, reason: 'unavailable' };
  });

  // 拉取全部赛幕汇总真值；票据过期时明确提示重新扫码，不静默降级。
  ipcMain.handle('wegame:syncCareer', async (_event, options = {}) => {
    // 冒烟专用：模拟服务端拒绝票据，走真实 IPC 错误路径，不触网、不写票据。
    if (smokeMode) throw new wegame.WegameError('登录信息过期', true);
    const credential = getWegameCredential();
    if (!credential) throw new Error('请先扫码连接 WeGame 账号，才能读取全生涯赛幕数据。');
    const accountKey = store.accountId;
    const onCredentialUpdate = (next) => {
      try { store.setWegameCredential(next); } catch { /* 续期票据保留在内存即可 */ }
      // 服务端判失效时立刻把界面状态切成过期，数据页才会露出「重新扫码授权」。
      if (next?.needsRelogin) { send('app:dataChanged', publicState()); stopWegameRefresh(); }
      else scheduleWegameRefresh();
    };
    wegameSyncBusy += 1;
    let result;
    try {
      result = await wegame.syncCareer(credential, {
        subject: options.subject || store.data?.wegameSubject || undefined,
        onCredentialUpdate,
        accountKey,
        onProgress: (progress) => send('wegame:syncProgress', progress),
      });
    } finally {
      wegameSyncBusy -= 1;
      scheduleWegameRefresh();
    }
    // 段位历史：按赛幕取每幕最高段位，与掌瓦同步留下的当前段位合并，同赛幕同段位不重复。
    const history = Array.isArray(store.data.rankHistory) ? store.data.rankHistory.slice() : [];
    const known = new Set(history.map((item) => `${item.season || ''}:${item.rankTier ?? (item.rank || '')}`));
    for (const season of result.seasons) {
      if (!season.rankTierMax && !season.rankTier) continue;
      const tier = season.rankTierMax ?? season.rankTier;
      const key = `${season.sid}:${tier}`;
      if (known.has(key)) continue;
      known.add(key);
      history.push({
        rankTier: tier,
        season: season.sid,
        seasonName: season.name,
        at: result.fetchedAt,
        source: 'WeGame',
      });
    }
    // WeGame 不返回段位文本，只给数字 tier；用 A.rankLabel 映射中文段位名。
    const A = require('./core/analytics');
    const profile = { ...(store.data.profile || {}) };
    if (result.roleName) profile.gameName = result.roleName;
    if (result.roleName?.includes('#')) {
      const at = result.roleName.lastIndexOf('#');
      profile.gameName = result.roleName.slice(0, at);
      profile.tagLine = result.roleName.slice(at + 1);
    }
    if (result.roleLevel) profile.level = result.roleLevel;
    // 游戏内头像 = 官方玩家卡面（role_info.card）；随包 / 本机缓存优先，离线也能显示。
    if (result.roleCard) {
      profile.card = result.roleCard;
      try {
        const avatar = await ensureCardImage(result.roleCard,
          path.join(app.getPath('userData'), 'playercards'),
          { bundledDir: path.join(__dirname, 'assets', 'playercards') });
        if (avatar) profile.avatar = avatar;
      } catch { /* 头像不是核心数据，下载失败保留旧头像 */ }
    }
    const latestTier = result.total?.rankTierMax || result.seasons?.[0]?.rankTierMax || result.seasons?.[0]?.rankTier;
    if (latestTier) {
      profile.rankTier = latestTier;
      profile.rank = A.rankLabel ? A.rankLabel(latestTier) : `段位 ${latestTier}`;
    }
    const state = store.saveState({
      profile,
      careerSeasons: result.seasons,
      careerTotal: result.total || null,
      careerWeapons: result.weapons || [],
      careerQueue: result.queueID || 'competitive',
      careerFailures: result.failures,
      careerSyncedAt: result.fetchedAt,
      wegameSubject: result.subject,
      rankHistory: history.slice(-80),
    });
    send('app:dataChanged', state);
    return state;
  });

  // 只用 WeGame 一个码同步对局明细：拉竞技列表 + 逐回合 + 十人记分板，
  // 归一化成与掌瓦一致的 match 结构后与本地历史合并，让全部页面无需掌瓦登录态即可使用。
  ipcMain.handle('wegame:syncBattles', async (_event, options = {}) => {
    const credential = getWegameCredential();
    if (!credential) throw new Error('请先扫码连接 WeGame 账号，才能读取对局明细。');
    if (wegame.credentialStatus(credential).expired) throw new Error('WeGame 登录已过期，请重新扫码授权后再同步。');
    const accountKey = store.accountId;
    const onCredentialUpdate = (next) => {
      try { store.setWegameCredential(next); } catch { /* 续期票据保留在内存即可 */ }
      // 服务端判失效时立刻把界面状态切成过期，数据页才会露出「重新扫码授权」。
      if (next?.needsRelogin) { send('app:dataChanged', publicState()); stopWegameRefresh(); }
      else scheduleWegameRefresh();
    };
    const assetDir = path.join(__dirname, 'assets');
    let localAssets = {};
    try {
      localAssets = {
        agents: JSON.parse(fs.readFileSync(path.join(assetDir, 'agents.json'), 'utf8')).data || [],
        maps: JSON.parse(fs.readFileSync(path.join(assetDir, 'maps.json'), 'utf8')).data || [],
      };
    } catch { /* 素材缺失时仅用 WeGame 资料，中文名可能退化为未知 */ }
    wegameSyncBusy += 1;
    let result;
    try {
      result = await wegame.syncBattles(credential, {
        subject: options.subject || store.data?.wegameSubject || undefined,
        // 逐回合击杀坐标来自 GetRoundDetail，只竞技模式有。旧值 10 只给最近 10 场竞技
        // 拉坐标，更早的竞技场次（如源工重镇/天枢云阙的老对局）热力图必然空白。
        // 提到 60 覆盖 syncDays 窗口内全部竞技场次；空事件不会覆盖已有坐标（见 mergeMatches）。
        roundDetailLimit: 60,
        localAssets,
        onCredentialUpdate,
        accountKey,
        onProgress: (progress) => send('wegame:syncProgress', progress),
      });
    } finally {
      wegameSyncBusy -= 1;
      scheduleWegameRefresh();
    }
    const agentNames = new Map((result.assets?.agents || [])
      .map(([id, info]) => [String(id || ''), String(info?.name || '')])
      .filter(([id, name]) => id && name));
    const matches = result.matches.map((raw) => {
      const match = normalizeMatch(raw);
      const detail = result.details.find((item) => item.id === match.id && item.ok);
      const battleDetail = result.battleDetails?.find((item) => item.id === match.id)?.detail;
      const scoreboard = battleDetail?.players?.length
        ? wegame.scoreboardFromDetail(battleDetail.players, match, result.subject, agentNames) : [];
      const killEvents = Array.isArray(detail?.events) ? detail.events : [];
      // 武器兜底：GetWeapon 的生涯武器另存在 careerWeapons；这里从逐回合击杀事件
      // 按本人 weaponId 聚合每场武器击杀，报告与记分板的武器区才不会空。
      const eventRounds = new Set(killEvents.map((event) => event.roundNum).filter((n) => Number.isFinite(Number(n)))).size;
      const eventWeapons = weaponsFromEvents(killEvents, result.subject, WEAPON_NAMES, eventRounds || null);
      const enriched = {
        ...match,
        source: 'WeGame',
        // 逐回合攻守真值：roundLog 用 WeGame 的 roundNum/isAttack/isRoundWon。
        roundLog: Array.isArray(detail?.roundLog) && detail.roundLog.length ? detail.roundLog : null,
        // 十人记分板来自 GetBattleDetail 真值；击杀坐标来自逐回合事件。
        scoreboard,
        killEvents,
        weapons: Array.isArray(match.weapons) && match.weapons.length ? match.weapons : eventWeapons,
        // 热力图按 subject 区分「我击杀 / 我被击杀」，不靠昵称猜测。
        subject: result.subject || null,
      };
      // ACS：官方原值优先；否则逐回合 legacy 复现（击杀分档+多杀+助攻）；再退化为 totals 近似。
      // 逐回合数据与 scoreboard 就位后再算，才能拿到存活敌人数与逐回合助攻。
      const resolvedAcs = ACS.resolveAcs(enriched);
      enriched.acs = resolvedAcs.acs !== null ? resolvedAcs.acs : match.acs;
      enriched.acsSource = resolvedAcs.source;
      enriched.acsOfficial = resolvedAcs.official;
      enriched.acsEstimated = !resolvedAcs.official;
      return enriched;
    }).sort((a, b) => (Date.parse(b.startedAt) || 0) - (Date.parse(a.startedAt) || 0));
    // 重复同步是「增量补齐」而不是「近 60 天覆盖全部」：
    // 同一个 subject 的老对局保留，命中同 id 的用本次真值覆盖；换号时旧 subject 不并入。
    const existing = store.data.isDemo ? [] : (store.data.matches || []);
    const merged = mergeSyncedMatches(existing, matches, result.subject, store.data?.wegameSubject || '');
    const state = store.saveState({
      matches: merged,
      source: 'WeGame',
      isDemo: false,
      lastSyncedAt: result.fetchedAt,
      wegameSubject: result.subject,
      matchSource: 'WeGame',
    });
    send('app:dataChanged', state);
    return {
      ...state,
      synced: matches.length,
      enriched: matches.filter((m) => m.roundLog).length,
      preserved: merged.length - matches.length,
    };
  });

  ipcMain.handle('match:rounds', async (_event, matchId) => {
    const match = store.data.matches.find((item) => item.id === matchId);
    if (!match) throw new Error('找不到这场对局的记录。');
    // WeGame 单码：逐回合与十人记分板已在同步时本地留存，无需掌瓦登录态。
    if (match.source === 'WeGame' && Array.isArray(match.roundLog)) {
      return {
        matchId, rounds: match.roundLog,
        attack: null, defense: null,
        kast: match.kast ?? null,
        weapons: match.weapons || [],
        killEvents: match.killEvents || [],
        players: match.scoreboard || [],
        fetchedAt: Date.now(), local: true,
      };
    }
    const credential = getCredential();
    if (!credential) throw new Error('请先扫码连接账号，才能读取单局攻守回合数据。');
    if (getCredentialStatus().expired) throw new Error('登录态已过期，请重新扫码连接。');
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
    const match = store.data.matches.find((item) => item.id === matchId);
    if (!match) throw new Error('找不到这场对局的记录。');
    // WeGame 单码：十人记分板已在同步时本地留存；单场 KAST/爆头率 WeGame 没有真值，明确提示。
    if (match.source === 'WeGame' && Array.isArray(match.scoreboard)) {
      return {
        matchId, players: match.scoreboard, match, weapons: match.weapons || [],
        killEvents: match.killEvents || [], local: true, fetchedAt: Date.now(),
        message: 'WeGame 提供十人击杀/助攻/经济与击杀坐标；单场 KAST、每武器爆头率 WeGame 不提供，显示「—」不估算。',
      };
    }
    const credential = getCredential();
    if (!credential) throw new Error('请先扫码连接账号，才能读取单局完整记分板。');
    if (getCredentialStatus().expired) throw new Error('登录态已过期，请重新扫码连接。');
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

  // 深度复盘数据导出：渲染层算好分析结果，这里只负责落盘，不做二次加工。
  ipcMain.handle('deep:export', async (_event, payload = {}) => {
    if (!payload || typeof payload !== 'object') throw new Error('复盘数据为空。');
    if (smokeMode) {
      const outDir = path.join(app.getPath('temp'), 'valoscope-smoke-output');
      fs.mkdirSync(outDir, { recursive: true });
      const file = path.join(outDir, 'smoke-deep.json');
      fs.writeFileSync(file, JSON.stringify(payload, null, 2), 'utf8');
      return { filePath: file, exported: (payload.matches || []).length };
    }
    const selected = await dialog.showSaveDialog(mainWindow, {
      title: '导出深度复盘数据',
      defaultPath: `VALOSCOPE-复盘数据-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON 数据', extensions: ['json'] }],
    });
    if (selected.canceled || !selected.filePath) return { canceled: true };
    fs.writeFileSync(selected.filePath, JSON.stringify(payload, null, 2), 'utf8');
    return { filePath: selected.filePath, exported: (payload.matches || []).length };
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
      // deviceScaleFactor=2 已让 Chromium 以 2 倍物理像素真实重绘，文字锐利，无需 CSS zoom。
      // 旧代码额外做 documentElement.style.zoom=2，把布局宽度翻倍，导致长图出现横向滚动条、
      // 同级格子宽度不一致；PDF 路径没有这一步，所以只有图片格式异常。移除后两条路径布局一致。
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
  repairScoreboards();
  applyThemeSource(store.settings?.theme);
  nativeTheme.on('updated', () => send('app:themeChanged', {
    theme: nativeTheme.themeSource,
    dark: nativeTheme.shouldUseDarkColors,
  }));
  registerIpc();
  createWindow();
  // 启动即续期一次（票据可能是在关机期间过期的），并排好后续自动续期。
  // 失败不阻塞界面：refreshWegameCredential 内部会把过期状态推给渲染层。
  refreshWegameCredential('startup').finally(scheduleWegameRefresh);
  // 睡眠/休眠醒来后票据大概率已经过期，先续再排期。
  const refreshAfterSleep = () => { refreshWegameCredential('resume').finally(scheduleWegameRefresh); };
  powerMonitor.on('resume', refreshAfterSleep);
  powerMonitor.on('unlock-screen', refreshAfterSleep);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}).catch((error) => {
  console.error('VALOSCOPE 启动失败：', error);
  app.exit(1);
});

app.on('window-all-closed', () => {
  stopWegameRefresh();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', stopWegameRefresh);
