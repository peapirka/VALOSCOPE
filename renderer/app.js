const A = window.ValoAnalytics;
const api = window.valoscope || createPreviewApi();
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const ICONS = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  crosshair: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  map: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15"/>',
  agent: '<path d="M12 3a4 4 0 0 0-4 4v3a4 4 0 0 0 8 0V7a4 4 0 0 0-4-4Z"/><path d="M5 21v-2a7 7 0 0 1 14 0v2M4 7 2 9l2 2M20 7l2 2-2 2"/>',
  database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v7c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12v7c0 1.7 3.6 3 8 3s8-1.3 8-3v-7"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1A1.7 1.7 0 0 0 9 4.6 1.7 1.7 0 0 0 10 3V2.8h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.4 8.3 8 9 4.6-.7 8-4 8-9V6z"/><path d="m8.5 12 2.3 2.3 4.7-4.7"/>',
  chevronRight: '<path d="m9 5 7 7-7 7"/>',
  arrowRight: '<path d="M4 12h15M14 6l6 6-6 6"/>',
  upload: '<path d="M12 16V3M7 8l5-5 5 5M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  download: '<path d="M12 3v13M7 11l5 5 5-5M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  refresh: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M6.1 8a7 7 0 0 1 11.6-2L20 8M4 16l2.3 2A7 7 0 0 0 18 16"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  sparkles: '<path d="m12 3 1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  wechat: '<path d="M9.5 4C5.4 4 2 6.8 2 10.2c0 2 1.1 3.8 2.9 5L4 18l2.8-1.4c.8.2 1.7.4 2.7.4h.5a5.7 5.7 0 0 1-.3-1.8c0-3.4 3.3-6.1 7.4-6.1h.6C16.8 6 13.5 4 9.5 4Z"/><path d="M22 15.2c0-2.8-2.8-5-6.2-5s-6.2 2.2-6.2 5 2.8 5 6.2 5c.8 0 1.6-.1 2.3-.4L20 21l-.6-2.4c1.6-1 2.6-2.3 2.6-3.4Z"/><circle cx="7" cy="9" r=".7" fill="currentColor"/><circle cx="12" cy="9" r=".7" fill="currentColor"/><circle cx="14" cy="14.5" r=".7" fill="currentColor"/><circle cx="18" cy="14.5" r=".7" fill="currentColor"/>',
  qq: '<path d="M12 3c-3 0-5 2.7-5 6 0 2.1-.7 3.7-1.6 5.2C4.2 16.2 5 18 7 18c.7 0 1.3-.3 1.8-.8.7 1.4 1.9 2.3 3.2 2.3s2.5-.9 3.2-2.3c.5.5 1.1.8 1.8.8 2 0 2.8-1.8 1.6-3.8C17.7 12.7 17 11.1 17 9c0-3.3-2-6-5-6Z"/><circle cx="9.5" cy="8.5" r=".8" fill="currentColor"/><circle cx="14.5" cy="8.5" r=".8" fill="currentColor"/><path d="m10.5 11 1.5 1 1.5-1M4 15l-2 1 1.5 2M20 15l2 1-1.5 2"/>',
  trend: '<path d="m3 17 6-6 4 4 8-9M15 6h6v6"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".7" fill="currentColor"/>',
  skull: '<path d="M5 15a8 8 0 1 1 14 0v3h-3v3H8v-3H5z"/><circle cx="9" cy="11" r="1.3"/><circle cx="15" cy="11" r="1.3"/><path d="M10 18v3M14 18v3"/>',
  trophy: '<path d="M8 3h8v7a4 4 0 0 1-8 0zM8 5H4v3a4 4 0 0 0 4 4M16 5h4v3a4 4 0 0 1-4 4M12 14v5M8 21h8"/>',
  bolt: '<path d="m13 2-9 12h7l-1 8 10-13h-7z"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>',
  alert: '<path d="M10.3 3.8 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.8a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
};

const PAGE_META = {
  overview: ['PERFORMANCE OVERVIEW', '战绩总览', '把每一局，变成下一步变强的线索。'],
  matches: ['MATCH HISTORY', '对战记录', '每一场的胜负、枪感与成长，都留在这里。'],
  deep: ['DEEP REVIEW', '深度复盘', '这局怎么输的、死在谁手上，逐回合给你答案。'],
  replay: ['REPLAY ANALYTICS', '录像分析', '把回放拆成位置、视角与回合：能算的给数，算不了的说清为什么。'],
  maps: ['MAP ANALYTICS', '地图分析', '找到你的主场，也找到最需要练的那张图。'],
  agents: ['AGENT ANALYTICS', '英雄分析', '用数据看清，谁才是你的本命英雄。'],
  career: ['CAREER ARCHIVE', '生涯档案', '所有赛季、所有段位，都留在这份档案里。'],
  data: ['DATA & PRIVACY', '数据管理', '连接、备份或清除数据，决定权始终在你。'],
  about: ['ABOUT', '关于', '版本、免责声明，以及怎么找到作者。'],
};

// 分析页「全部模式」= 竞技 + 普通 + 极速；乱斗/团队乱斗仍可在对战记录里查，
// 但不混进 ACS/KD/胜率等分析结论（它们的回合口径不同）。
const ANALYSIS_MODES = new Set(['competitive', 'unrated', 'swiftplay']);

const state = {
  data: { matches: [], profile: null, isDemo: false, settings: {} },
  assets: { maps: [], agents: [], ranks: [] },
  filters: { days: 180, mode: 'all', season: 'all', map: 'all', agent: 'all', outcome: 'all', query: '' },
  page: 'overview',
  // 深度复盘页的独立筛选（不复用顶部时间筛选：这里按场次，不按天数）
  deep: { scope: 20, map: 'all', agent: 'all', matchId: null },
  chartMetric: 'acs',
  careerTrendMetric: 'acs',
  matchPage: 1,
  pageSize: 10,
  syncing: false,
  wegameSyncing: false,
  heatmapMode: 'kill',
  scoreboards: new Map(),
  // 录像分析页状态：只保存最近一次载入的分析结果，不写盘（回放可能几十 MB）。
  replay: {
    view: null, raw: null, info: null, demo: false, fileName: '', loading: false,
    previous: null, focusRound: null, focusT: null, focusStartMs: null,
    shotMode: 'focus', savedScore: false, brief: null, checks: {}, scoreOpen: false,
    // 基准线与分组：group='all' 表示不分组的平铺，其余按 core/reference 的 key 过滤；
    // rank 是段位参考带的段位；refOpen 控制参考值说明是否展开。
    group: 'all', rank: 'plat', refOpen: false, archive: [], archiveId: '',
    // 回放目录环境：last 是上次解析过的文件（主进程记住路径），dirs 是自动探测到的 Demos 目录。
    env: null, envLoaded: false,
    // 认人：自动认出来时 identity 有来源说明；认不出时 needSelf=true 并把十人槽位摆出来。
    needSelf: false, slots: [], identity: null, identityNote: '',
  },
};

// 数据版本号：每次 setState（同步落盘 / 导入 / 演示数据）自增，
// 用来让「按筛选条件缓存聚合结果」的模块知道什么时候该重算。
let dataVersion = 0;

const assetIndex = { maps: new Map(), agents: new Map() };

// 本地地图/英雄中文名与官方资料基本一致，但偶有出入（K/O、大小写、空格）。
// 匹配时按 id → 原名 → 归一化名 → 别名依次尝试，任一命中即返回本地图片。
const MAP_ALIASES = {
  '源工重镇': ['绑定', 'bind'], '亚海悬城': ['亚述', 'ascent'], '霓虹町': ['分裂', 'split'],
  '裂变峡谷': ['fracture'], '微风岛屿': ['微风', 'breeze'], '盐海矿镇': ['海文', 'haven'],
  '深海明珠': ['pearl'], '森寒冬港': ['冰盒', 'icebox'], '莲华古城': ['莲华', 'lotus'],
  '日落之城': ['日落', 'sunset'], '幽邃地窟': ['深渊', 'abyss'], '天枢云阙': ['tian'],
};
const AGENT_ALIASES = {
  'K/O': ['KO', 'K O', '科沃斯'], '芮娜': ['reyna'], '捷风': ['jett'], '雷兹': ['raze'],
  '贤者': ['sage'], '猎枭': ['sova'], '蝰蛇': ['viper'], '零': ['cypher'], '奇乐': ['killjoy'],
  '铁臂': ['breach'], '霓虹': ['neon'], '夜露': ['yoru'], '尚勃勒': ['chamber'], '黑梦': ['omen'],
};

function normalizeAssetName(value) {
  return String(value || '').toLowerCase().replace(/[\s·・\-_/#]/g, '');
}

function buildAliasIndex(assets) {
  const register = (index, item, aliases) => {
    index.set(item.uuid, item);
    index.set(item.displayName, item);
    index.set(normalizeAssetName(item.displayName), item);
    for (const alias of aliases[item.displayName] || []) index.set(normalizeAssetName(alias), item);
  };
  for (const map of assets.maps || []) register(assetIndex.maps, map, MAP_ALIASES);
  for (const agent of assets.agents || []) register(assetIndex.agents, agent, AGENT_ALIASES);
}

function createPreviewApi() {
  const preview = window.VALOSCOPE_PREVIEW;
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const noopEvent = () => {};
  return {
    getState: async () => clone(preview.data),
    getAssets: async () => ({ ...clone(preview.assets), ranks: clone(preview.assets.ranks || []), weapons: clone(preview.assets.weapons || {}) }),
    loadDemo: async () => clone(preview.data),
    resetData: async () => ({ ...clone(preview.data), matches: [], profile: null, isDemo: false }),
    saveSettings: async (patch) => ({ ...(preview.data.settings || {}), ...patch, themeDark: patch.theme === 'light' ? false : true }),
    getInfo: async () => ({ version: '0.0.0', releasesUrl: 'https://github.com/peapirka/VALOSCOPE/releases/latest' }),
    checkUpdate: async () => ({ current: '0.0.0', latest: null, hasUpdate: false, error: '浏览器预览模式无法检查更新' }),
    downloadUpdate: async () => { throw new Error('浏览器预览模式无法下载安装包，请使用桌面版。'); },
    openExternal: async () => false,
    wegameStartQr: async () => { throw new Error('浏览器预览模式无法扫码，请使用桌面版。'); },
    wegameCancelQr: async () => true,
    wegameLogout: async () => ({ ...clone(preview.data), wegameCredential: { linked: false, expired: false, expiresAt: null } }),
    wegameSyncCareer: async () => { throw new Error('浏览器预览模式无法同步全赛幕，请使用桌面版。'); },
    wegameSyncBattles: async () => { throw new Error('浏览器预览模式无法同步对局明细，请使用桌面版。'); },
    getScoreboard: async (matchId) => {
      const m = (preview.data.matches || []).find((x) => x.id === matchId);
      // 同步时已落盘的十人记分板直接给预览用，浏览器预览不再是一张空表；
      // 没有落盘记录时仍然如实说明「不加载其他玩家战绩」，不编数据。
      const players = Array.isArray(m?.scoreboard) ? m.scoreboard : [];
      return {
        matchId, players, weapons: m?.weapons || [], local: players.length > 0,
        message: players.length ? '' : '浏览器预览模式不加载其他玩家战绩。',
      };
    },
    getRounds: async (matchId) => {
      const m = (preview.data.matches || []).find((x) => x.id === matchId);
      return { matchId, rounds: m?.roundLog || [], attack: m?.sideStats?.attack || null, defense: m?.sideStats?.defense || null, kast: m?.kast ?? null, weapons: m?.weapons || [] };
    },
    importData: async () => { throw new Error('浏览器预览模式无法读取文件，请使用桌面版。'); },
    exportData: async () => { throw new Error('浏览器预览模式无法导出文件，请使用桌面版。'); },
    exportDeep: async () => { throw new Error('浏览器预览模式无法导出文件，请使用桌面版。'); },
    replayDemo: async () => {
      // 预览模式没有主进程 IPC，直接在渲染层用 core 库合成并分析演示回放。
      const lib = window.ValoReplay;
      const demoLib = window.ValoReplayDemo;
      if (!lib || !demoLib) return { ok: false, error: '预览模式缺少录像分析核心库。' };
      const replay = demoLib.buildDemoReplay();
      return { ok: true, demo: true, analysis: lib.analyzeReplay(replay), raw: replay };
    },
    replayParse: async () => { throw new Error('浏览器预览模式无法读取回放文件，请使用桌面版。'); },
    // 预览模式没有主进程，扫不了盘，直接返回空结果让界面隐藏这条。
    replayEnv: async () => ({ ok: true, dirs: [], last: null }),
    exportReport: async () => { throw new Error('浏览器预览模式无法生成报告，请使用桌面版。'); },
    minimize: () => {}, maximize: () => {}, close: () => {},
    onWegameQrCreated: noopEvent, onWegameQrStatus: noopEvent, onWegameSyncProgress: noopEvent,
    onWegameAuthRefreshed: noopEvent, onWegameAuthExpired: noopEvent,
    onDataChanged: noopEvent, onSettingsChanged: noopEvent, onThemeChanged: noopEvent, onNotice: noopEvent,
    onUpdateProgress: noopEvent,
  };
}

function icon(name) {
  return `<span data-icon="${name}"><svg viewBox="0 0 24 24">${ICONS[name] || ICONS.info}</svg></span>`;
}

function hydrateIcons(root = document) {
  $$('[data-icon]', root).forEach((el) => {
    if (el.dataset.hydrated) return;
    const name = el.dataset.icon;
    el.innerHTML = `<svg viewBox="0 0 24 24">${ICONS[name] || ICONS.info}</svg>`;
    el.dataset.hydrated = 'true';
  });
}

function esc(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
}

function fmt(value, digits = 1, fallback = '—') {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : fallback;
}

function lookupAsset(index, name, id) {
  if (id && index.has(id)) return index.get(id);
  if (name && index.has(name)) return index.get(name);
  const normalized = normalizeAssetName(name);
  if (normalized && index.has(normalized)) return index.get(normalized);
  if (normalized) {
    for (const [key, item] of index) {
      if (key.length >= 2 && (key.includes(normalized) || normalized.includes(key))) return item;
    }
  }
  return null;
}

function mapAsset(name, id) {
  const item = lookupAsset(assetIndex.maps, name, id);
  return item?.splash || item?.listViewIcon || item?.displayIcon
    ? `../assets/maps/${item.uuid}.png`
    : item ? `../assets/maps/${item.uuid}.png` : null;
}

function agentAsset(name, id) {
  const item = lookupAsset(assetIndex.agents, name, id);
  return item ? `../assets/agents/${item.uuid}.png` : null;
}

function rankTierFromText(text, fallback = null) {
  const value = String(text || '').replace(/\s+/g, '').toLowerCase();
  if (!value) return Number.isFinite(Number(fallback)) ? Number(fallback) : 0;
  if (/未定级|unranked/.test(value)) return 0;
  const roman = { i: 1, ii: 2, iii: 3, '一': 1, '二': 2, '三': 3, '1': 1, '2': 2, '3': 3 };
  const baseMap = [
    [/黑铁|iron/, 3], [/青铜|bronze/, 6], [/白银|silver/, 9], [/黄金|gold/, 12],
    [/铂金|platinum|铂金/, 15], [/钻石|diamond/, 18], [/超凡|ascendant/, 21],
    [/神话|immortal/, 24], [/源能|辐能|战魂|radiant/, 27],
  ];
  for (const [pattern, base] of baseMap) {
    if (pattern.test(value)) {
      const match = value.match(/([i]{1,3}|[一二三123])$/);
      return base + (match ? (roman[match[1]] || 1) - 1 : 0);
    }
  }
  return Number.isFinite(Number(fallback)) ? Number(fallback) : 0;
}

function rankAsset(tier) {
  return tier > 0 ? `../assets/ranks/${tier}.png` : null;
}

function rankTierClass(tier) {
  if (tier >= 24) return 'tier-top';
  if (tier >= 15) return 'tier-high';
  if (tier >= 6) return 'tier-mid';
  return 'tier-low';
}

function applyTheme({ theme, dark } = {}) {
  const mode = theme || state.data.settings?.theme || 'dark';
  const useDark = mode === 'system' ? dark !== false : mode !== 'light';
  document.body.classList.toggle('theme-light', !useDark);
  document.body.classList.toggle('theme-dark', useDark);
  const label = mode === 'system' ? `跟随系统 · ${useDark ? '深色' : '浅色'}` : (mode === 'light' ? '浅色' : '深色');
  $('#themeQuickLabel').textContent = label;
}

// 同步链路上任意一层（IPC / 接口 / 本地状态）抛出票据失效，都会走到某处 toast。
// 不能只弹一句原文：必须在提示上直接给恢复入口，否则用户点完同步就卡住了。
function isWegameReloginMessage(message) {
  const text = String(message || '');
  return /WeGame|wegame|登录|票据|授权|二维码|扫码/.test(text)
    && /过期|失效|重新扫码|重新授权|续期失败|票据无效/.test(text);
}

function toast(message, type = 'success', action = null) {
  if (!action && (type === 'warning' || type === 'error') && isWegameReloginMessage(message)) {
    action = { label: '重新扫码', onAction: openWegameLogin };
  }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const actionHtml = action?.label ? `<button class="toast-action" type="button">${esc(action.label)}</button>` : '';
  el.innerHTML = `${icon(type === 'error' ? 'alert' : type === 'warning' ? 'info' : 'check')}<span class="toast-message">${esc(message)}</span>${actionHtml}`;
  $('#toastStack').appendChild(el);
  hydrateIcons(el);
  const button = el.querySelector('.toast-action');
  if (button) button.addEventListener('click', () => { el.remove(); action.onAction?.(); });
  setTimeout(() => el.remove(), action ? 9000 : 4200);
}

function notifyWegameExpired() {
  toast('WeGame 登录已过期，点「重新扫码」即可恢复同步，已存战绩不会丢失。', 'warning');
}

function setState(next) {
  state.data = next || state.data;
  A.registerSeasonLabels(state.data.careerSeasons);
  state.data.matches = Array.isArray(state.data.matches) ? state.data.matches : [];
  dataVersion += 1;
  renderAll();
}

function filteredMatches(options = {}) {
  const filters = { ...state.filters };
  if (state.page !== 'matches') filters.query = '';
  const rows = A.filterMatches(state.data.matches, filters);
  // 对战记录页展示全部模式；分析页选「全部模式」时按用户口径纳入
  // 竞技 + 普通 + 极速，乱斗/团队乱斗不混进 ACS/KD 结论。
  if (options.analysis && filters.mode === 'all') {
    return rows.filter((match) => ANALYSIS_MODES.has(match.mode));
  }
  return rows;
}

function currentSummary() {
  return A.summarize(filteredMatches({ analysis: true }));
}

function renderAll() {
  renderAccount();
  renderFilterOptions();
  // 只重绘当前页：以前一次筛选变化会把 8 个页面全部重建（含看不见的热力图与深度复盘），
  // 主线程要阻塞约 50ms。其余页面在切过去时由 switchPage 各自渲染，数据永远是新的。
  renderPage(state.page);
  // WeGame 相关节点只有几处文本：保持无条件更新，票据过期时不用等切到生涯页/数据页，
  // 侧边「重新扫码授权」入口就已经可点。
  renderWegameSection();
  renderDataWegameCard();
  updateVisibility();
  hydrateIcons();
}

// 单页渲染入口：renderAll 与 switchPage 共用，保证两条路径行为一致。
function renderPage(page) {
  if (page === 'overview') renderOverview();
  else if (page === 'matches') renderMatches();
  else if (page === 'deep') renderDeep();
  else if (page === 'replay') renderReplay();
  else if (page === 'maps') renderMaps();
  else if (page === 'agents') renderAgents();
  else if (page === 'career') { renderWegameSection(); renderCareer(); }
  else if (page === 'data') { renderDataPage(); renderDataWegameCard(); }
  else if (page === 'about') renderAbout();
}

function profileAvatar() {
  const profile = state.data.profile;
  // 只用账号头像；没有头像就显示首字母，不拿常用英雄头像冒充账号头像。
  return profile?.avatar || null;
}

function renderAccount() {
  const profile = state.data.profile;
  const wegameLinked = state.data.wegameCredential?.linked && !state.data.wegameCredential?.expired;
  $('#sidebarName').textContent = profile?.gameName || '未连接账号';
  $('#sidebarRank').textContent = wegameLinked
    ? (state.data.matchSource === 'WeGame' ? 'WeGame · 已同步' : 'WeGame · 点击同步')
    : profile ? (state.data.isDemo ? '示例账号 · 点击连接' : '本地档案 · 点击连接') : '扫码连接 WeGame';
  const avatar = profileAvatar();
  const host = $('#sidebarAvatar');
  const initial = esc((profile?.gameName || 'S').slice(0, 1).toUpperCase());
  host.textContent = '';
  if (avatar) {
    const img = document.createElement('img');
    img.src = avatar;
    img.alt = profile?.gameName || '头像';
    img.addEventListener('error', () => { host.textContent = initial; });
    host.appendChild(img);
  } else {
    host.textContent = initial;
  }
  $('#navMatchCount').textContent = state.data.matches.length;
  $('#localStatus').textContent = state.data.isDemo ? '示例模式 · 数据仅保存在本机' : '数据仅保存在本机';
}

async function openAccountModal() {
  openModal('accountModal');
  await renderAccountList();
}

async function renderAccountList() {
  const host = $('#accountList');
  if (!host) return;
  const accounts = await api.listAccounts();
  host.innerHTML = accounts.map((account) => `<div class="account-row ${account.active ? 'active' : ''}" data-account="${esc(account.id)}">
    <div class="avatar">${account.avatar ? `<img src="${esc(account.avatar)}" alt=""/>` : esc((account.label || '?').slice(0, 1).toUpperCase())}</div>
    <div class="account-row-copy"><strong>${esc(account.label)}${account.active ? ' · 当前' : ''}</strong><span>${esc(account.rank || '本地档案')} · ${account.records} 场对局 · ${account.wegameLinked ? 'WeGame 已授权' : '未连接 WeGame'}</span></div>
    <div class="account-row-actions">${account.active ? '<span class="pill">使用中</span>' : `<button class="button ghost small" data-switch-account="${esc(account.id)}">切换</button>`}<button class="button ghost small account-delete" data-delete-account="${esc(account.id)}" data-account-label="${esc(account.label)}" title="删除该账号">删除</button></div>
  </div>`).join('');
  host.querySelectorAll('.avatar img').forEach((img) => {
    img.addEventListener('error', () => {
      img.replaceWith(document.createTextNode((img.alt || '?').slice(0, 1).toUpperCase()));
    });
  });
  hydrateIcons(host);
}

function renderFilterOptions() {
  const maps = [...new Set(state.data.matches.map((m) => m.map))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  const agents = [...new Set(state.data.matches.map((m) => m.agent))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  // 顶部赛幕筛选是唯一入口：既要覆盖对局明细里的 sid，也要覆盖 WeGame 全赛幕汇总的 sid，
  // 否则生涯页会出现一个没有对局明细可选的空赛幕。
  const careerSids = (state.data.careerSeasons || []).map((row) => row.sid).filter(Boolean);
  const seasons = [...new Set([...careerSids, ...state.data.matches.map((m) => m.season).filter(Boolean)])];
  const order = new Map(careerSids.map((sid, index) => [String(sid), index]));
  seasons.sort((a, b) => {
    const ai = order.get(String(a));
    const bi = order.get(String(b));
    if (ai !== undefined || bi !== undefined) {
      if (ai === undefined) return 1;
      if (bi === undefined) return -1;
      return ai - bi;
    }
    return String(b).localeCompare(String(a));
  });
  fillSelect($('#seasonFilter'), seasons, '全部赛幕', state.filters.season, (v) => A.seasonLabel(v));
  // 生涯页的赛幕筛选放在「全赛幕生涯」卡片内，和顶部筛选栏共用同一个 state.filters.season。
  fillSelect($('#careerSeasonSelect'), seasons, '全部赛幕', state.filters.season, (v) => A.seasonLabel(v));
  fillSelect($('#mapFilter'), maps, '全部地图', state.filters.map);
  fillSelect($('#agentFilter'), agents, '全部英雄', state.filters.agent);
  // 模式选项按实际同步到的模式生成，避免出现永远没有数据的空选项。
  const modes = [...new Set(state.data.matches.map((m) => m.mode).filter(Boolean))]
    .sort((a, b) => (a === 'competitive' ? -1 : b === 'competitive' ? 1 : String(A.MODE_LABELS[a] || a).localeCompare(String(A.MODE_LABELS[b] || b), 'zh-CN')));
  $('#modeFilter').innerHTML = '<option value="all">全部模式</option>'
    + modes.map((mode) => `<option value="${esc(mode)}">${esc(A.MODE_LABELS[mode] || mode)}</option>`).join('');
  $('#rangeFilter').value = String(state.filters.days);
  $('#modeFilter').value = modes.includes(state.filters.mode) ? state.filters.mode : 'all';
  state.filters.mode = $('#modeFilter').value;
  $('#matchSearch').value = state.filters.query;
}

function fillSelect(select, values, allLabel, selected, labelFor = (v) => v) {
  select.innerHTML = `<option value="all">${allLabel}</option>` + values.map((v) => `<option value="${esc(v)}">${esc(labelFor(v))}</option>`).join('');
  select.value = values.includes(selected) ? selected : 'all';
  if (!values.includes(selected) && selected !== 'all') {
    if (select.id === 'mapFilter') state.filters.map = 'all';
    if (select.id === 'agentFilter') state.filters.agent = 'all';
    if (select.id === 'seasonFilter' || select.id === 'careerSeasonSelect') state.filters.season = 'all';
  }
}

function updateVisibility() {
  const hasData = state.data.matches.length > 0;
  $('#emptyState').hidden = hasData;
  $('#pageContent').hidden = !hasData;
  $('#filterBar').hidden = !hasData;
  $('#demoBanner').hidden = !state.data.isDemo;
}

// WeGame 单场 KAST 的 kast 字段是 0 占位，拿不到近几场真值。
// 用户许可的兜底：用当前赛幕（或全赛幕）官方汇总 KAST，并在卡片上写清口径。
function effectiveKast(summary, matches = []) {
  if (Number.isFinite(summary?.kast) && summary.kast > 0) {
    return { value: summary.kast, source: `近 ${summary.samples?.kast || summary.count} 场对局真值`, official: false };
  }
  const seasons = Array.isArray(state.data.careerSeasons) ? state.data.careerSeasons : [];
  const sid = matches.find((m) => m.season)?.season;
  const row = seasons.find((s) => s.sid === sid) || seasons.find((s) => s.current) || seasons[0];
  if (row && Number.isFinite(Number(row.kast)) && Number(row.kast) > 0) {
    return { value: Number(row.kast), source: `${A.seasonLabel(row.sid)} 官方 KAST`, official: true };
  }
  const total = state.data.careerTotal;
  if (Number.isFinite(Number(total?.kast)) && Number(total.kast) > 0) {
    return { value: Number(total.kast), source: '全赛幕官方 KAST', official: true };
  }
  return { value: null, source: 'KAST 暂无真值', official: false };
}

function renderOverview() {
  const matches = filteredMatches({ analysis: true });
  const s = A.summarize(matches);
  const profile = state.data.profile || {};
  $('#heroRank').textContent = profile.rank || '段位未同步';
  const tier = rankTierFromText(profile.rank, profile.rankTier);
  const rankSrc = rankAsset(tier);
  $('#rankEmblem').className = `rank-emblem ${rankTierClass(tier)}`;
  $('#rankEmblem').innerHTML = rankSrc
    ? `<img src="${rankSrc}" alt="${esc(profile.rank || '段位图标')}"/>`
    : '<svg viewBox="0 0 120 140"><path d="M60 5 108 29v57L60 134 12 86V29z" fill="none" stroke="currentColor" stroke-width="2"/><path d="m60 22 35 18v42L60 109 25 82V40z" fill="currentColor" opacity=".12"/><path d="m41 57 19 31 19-31M52 57l8 13 8-13" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="round"/></svg>';
  $('#heroPlayer').innerHTML = `${esc(profile.gameName || '无畏契约玩家')}${profile.tagLine ? `#${esc(profile.tagLine)}` : ''} <span>·</span> ${esc(profile.region || '国服')}`;
  $('#heroLevel').textContent = profile.level ? `等级 ${profile.level}` : '生涯数据';
  $('#heroSource').textContent = state.data.source || '本地档案';
  $('#heroUpdated').textContent = state.data.lastSyncedAt ? `${A.relativeDate(state.data.lastSyncedAt)}更新` : '尚未同步';
  const streakText = s.streak ? `${s.streak} ${s.streakType === 'win' ? '连胜' : '连败'}` : '暂无连续战绩';
  $('#heroStreak').textContent = streakText;
  $('#heroStreak').style.color = s.streakType === 'loss' ? '#ff7a86' : 'var(--cyan)';
  $('#heroStreakSub').textContent = s.streakType === 'loss' ? '下一局，稳住心态' : s.streak ? '保持这个节奏' : '从下一局开始';
  $('#heroTrendText').textContent = s.acsDelta === null ? '继续对局，建立状态趋势' : `ACS 较前 5 场${s.acsDelta >= 0 ? '提升' : '下降'} ${Math.abs(s.acsDelta).toFixed(1)}`;
  $('#winCountPill').textContent = `${s.wins} 胜 / ${s.losses} 负`;
  $('#winRateBig').textContent = `${s.winRate.toFixed(0)}%`;
  const angle = Math.max(0, Math.min(360, s.winRate * 3.6));
  $('#winDonut').style.background = `conic-gradient(var(--red) 0deg ${angle}deg, var(--donut-track) ${angle}deg 360deg)`;
  $('#winsLegend').textContent = s.wins;
  $('#lossesLegend').textContent = s.losses;
  $('#drawsLegend').textContent = s.draws;

  const overviewTier = s.tier ?? state.data.profile?.rankTier ?? null;
  const baseline = overviewTier ? s.sameTierBaseline?.[overviewTier] : null;
  const ref = (key, digits = 1, unit = '') => baseline && Number.isFinite(baseline[key])
    ? ` · 同段位均值 ${baseline[key].toFixed(digits)}${unit}（${baseline.count} 场）` : '';
  const kastInfo = effectiveKast(s, matches);
  const kast = kastInfo.value;
  // ACS = WeGame 每回合战斗分（performanceScore），几百量级。
  // 不再展示 statsScore（单场总战斗分，几千）——那不是 ACS，显示成六千多会误导。
  const kastNote = kast === null ? kastInfo.source
    : `${kast >= 75 ? '强项 · 交火参与充分' : kast >= 65 ? '交火参与稳定' : '偏低 · 注意补枪与沟通'} · ${kastInfo.source}`;
  const metrics = [
    {
      label: '表现评分 / ACS', title: '表现分为综合评价（WeGame performanceScore 真值，13.06 起取代 ACS，几百量级）；ACS 更能代表对于击杀的贡献值，按伤害/击杀/助攻真值派生',
      value: fmt(s.rating, 0), unit: '评分',
      secondary: {
        value: fmt(s.acs, 0), unit: 'ACS',
        title: 'ACS 更能代表对于击杀的贡献值：按 WeGame 真值（伤害 + 击杀 110 + 助攻 25 + 多杀 50）÷回合派生，非官方直给',
      },
      sub: `${s.samples.rating || 0} 场表现评分真值${s.samples.acs ? ` · ${s.samples.acs} 场 ACS 派生` : ''}${ref('rating', 0)}${s.acsDelta === null ? '' : ` · 较前 5 场${s.acsDelta >= 0 ? '+' : ''}${s.acsDelta.toFixed(1)}`}`,
      icon: 'bolt', accent: '#ff4655', cls: s.acsDelta >= 0 ? 'positive' : 'negative', est: false,
    },
    {
      label: 'KDA / KD', title: 'KDA =（击杀 + 助攻）÷死亡；KD = 击杀÷死亡。两项放一起看，助攻价值更清楚',
      value: fmt(s.kda, 2), unit: 'KDA',
      secondary: { value: fmt(s.kd, 2), unit: 'KD', title: 'KD = 击杀÷死亡，越高代表每次死亡换到的击杀越多' },
      sub: `${fmt(s.avgKills, 1)} 击杀 / ${fmt(s.avgDeaths, 1)} 死亡 / ${fmt(s.avgAssists, 1)} 助攻${ref('kda', 2)}`,
      icon: 'crosshair', accent: '#5eead4',
    },
    {
      label: 'KPR / DPR', title: 'KPR = 击杀÷回合数，衡量每回合稳定输出；DPR = 死亡÷回合数，越低代表每回合送掉的命越少',
      value: fmt(s.rates?.kpr, 2), unit: 'KPR', secondary: { value: fmt(s.rates?.dpr, 2), unit: 'DPR', title: 'DPR = 死亡÷回合数，越低越好' },
      sub: `${s.rates?.kills ?? 0} 杀 / ${s.rates?.deaths ?? 0} 死 / ${s.rates?.rounds ?? 0} 回合${ref('kpr', 2)}`, icon: 'crosshair', accent: '#7dd3fc',
    },
    { label: '首杀率', title: '拿到首杀更容易赢下该回合，该数据对于一突尤为重要。首杀率 = 首杀数÷回合数，首杀数来自 WeGame 单场详情真值', value: fmt(s.firstKills?.rate, 1), unit: '%', sub: s.firstKills?.samples ? `${s.firstKills.total} 次首杀 / ${s.firstKills.rounds} 回合${ref('firstKillRate', 1, '%')}` : 'WeGame 未提供首杀真值', icon: 'target', accent: '#8aa8ff' },
    { label: 'WIN RATE', title: '胜率 = 胜场÷（胜场+负场），平局不计入', value: fmt(s.winRate, 0), unit: '%', sub: `${s.count} 场有效统计`, icon: 'trophy', accent: '#e9c46a' },
    { label: '场均伤害', title: 'ADR = 回合伤害÷回合数，来自 WeGame 单场详情与逐回合真值', value: fmt(s.adr, 0), unit: 'ADR', sub: s.adr === null ? 'WeGame 未提供，需重新同步对局' : `回合加权 · ${s.samples?.adr ?? 0} 场真值${ref('adr', 0)}`, icon: 'bolt', accent: '#ff9f68' },
    { label: 'KAST', title: `在回合内的参与率，局内白给次数多会导致该数据降低。当前口径：${kastInfo.source}${kastInfo.official ? '（WeGame 官方汇总，非单场推算）' : ''}`, value: fmt(kast, 1), unit: '%', sub: kastNote, icon: 'heart', accent: '#65b7ff' },
    {
      label: '爆头率', title: '爆头率（精准击败）= 爆头击败÷总击败，只取 WeGame 单场详情真值，缺失不估算',
      value: fmt(s.hs, 1), unit: '%', sub: s.samples?.hs ? `${s.samples.hs} 场 WeGame 真值${ref('hs', 1, '%')}` : 'WeGame 未提供爆头率真值，需重新同步对局',
      icon: 'target', accent: '#e9c46a',
    },
  ];
  $('#metricGrid').innerHTML = metrics.map((m) => {
    const value = m.secondary
      ? `<div class="metric-value dual"><b>${m.value}<small>${esc(m.unit)}</small></b><span class="metric-split"></span><b class="metric-secondary" title="${esc(m.secondary.title || '')}">${m.secondary.value}<small>${esc(m.secondary.unit)}</small></b></div>`
      : `<div class="metric-value">${m.value}<small>${esc(m.unit)}</small></div>`;
    return `<article class="metric-card" style="--accent:${m.accent}"><div class="metric-top"><span title="${esc(m.title || '')}">${m.label.toUpperCase()}${m.est ? '<span class="est-tag">估算</span>' : ''}</span>${icon(m.icon)}</div>${value}<div class="metric-sub ${m.cls || ''}">${m.sub}</div></article>`;
  }).join('');

  renderTrendChart(matches, s);
  renderRadar(s, kastInfo);
  const maps = A.breakdown(matches, 'map').slice(0, 3);
  $('#mapPreview').innerHTML = maps.length ? maps.map((m) => {
    const src = mapAsset(m.name, m.latest?.mapId);
    return `<article class="map-preview" data-map="${esc(m.name)}"><img src="${src || ''}" alt="${esc(m.name)}"/><div class="map-preview-info"><div class="map-preview-name">${esc(m.name)}<span>${m.count} 场</span></div><div class="map-preview-stats"><span><strong>${m.winRate.toFixed(0)}%</strong>胜率</span><span><strong>${m.kd.toFixed(2)}</strong>KD</span><span><strong>${fmt(m.acs, 0)}</strong>ACS</span></div><div class="map-preview-bar"><span style="width:${m.winRate}%"></span></div></div></article>`;
  }).join('') : '<div class="panel" style="padding:24px;color:var(--muted)">当前筛选范围还没有地图数据。</div>';
  $('#recentMatchesTable').innerHTML = matchTable(matches.slice(0, 5), false);
}

function renderTrendChart(matches, summary) {
  const data = A.timeline(matches, 14);
  const metric = state.chartMetric;
  const isRating = metric === 'rating';
  const color = isRating ? '#c49bff' : '#ff4655';
  const key = isRating ? 'rating' : 'acs';
  const width = 620, height = 174, left = 34, right = 12, top = 12, bottom = 25;
  const values = data.filter((d) => typeof d[key] === 'number' && Number.isFinite(d[key]));
  const max = Math.max(isRating ? 60 : 300, ...values.map((d) => d[key]));
  const min = Math.min(isRating ? 0 : 100, ...values.map((d) => d[key]));
  const x = (i) => left + (data.length > 1 ? i * (width - left - right) / (data.length - 1) : (width - left - right) / 2);
  const y = (v) => top + (max - v) / (max - min || 1) * (height - top - bottom);
  const points = data.map((d, i) => (typeof d[key] === 'number' && Number.isFinite(d[key]) ? [x(i), y(d[key])] : null)).filter(Boolean);
  let line = '';
  points.forEach((p, i) => { line += `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)} `; });
  const area = points.length ? `${line}L${points.at(-1)[0]},${height - bottom} L${points[0][0]},${height - bottom} Z` : '';
  const grid = [0, .5, 1].map((r) => {
    const gy = top + r * (height - top - bottom);
    const value = max - r * (max - min);
    return `<line x1="${left}" y1="${gy}" x2="${width - right}" y2="${gy}" stroke="rgba(255,255,255,.06)" stroke-dasharray="3 5"/><text x="0" y="${gy + 3}" fill="#5f6d81" font-size="8">${Math.round(value)}</text>`;
  }).join('');
  const labels = data.map((d, i) => i % 3 === 0 || i === data.length - 1 ? `<text x="${x(i)}" y="${height - 5}" text-anchor="middle" fill="#5f6d81" font-size="8">${d.date.slice(5).replace('-', '/')}</text>` : '').join('');
  const dots = points.map((p) => `<circle cx="${p[0]}" cy="${p[1]}" r="2.3" fill="${color}" style="stroke:var(--chart-dot-ring,#151d29)" stroke-width="1.5"/>`).join('');
  const gradientId = isRating ? 'ratingFill' : 'acsFill';
  $('#acsChart').innerHTML = points.length ? `<svg viewBox="0 0 ${width} ${height}" width="100%" height="100%" preserveAspectRatio="none"><defs><linearGradient id="${gradientId}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".22"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>${grid}<path d="${area}" fill="url(#${gradientId})"/><path d="${line}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${dots}${labels}</svg>` : `<div style="height:100%;display:grid;place-items:center;color:var(--muted-2);font-size:10px">当前筛选范围没有${isRating ? '表现评分' : ' ACS '}数据</div>`;
  const avg = isRating ? summary.rating : summary.acs;
  $('#chartAverage').textContent = `均值 ${fmt(avg, isRating ? 1 : 0)}`;
  const best = values.length ? values.reduce((a, b) => a[key] > b[key] ? a : b) : null;
  $('#chartSummary').textContent = best ? `最佳 ${best[key].toFixed(isRating ? 1 : 0)} ${isRating ? '分' : 'ACS'} · ${best.date.slice(5)}` : '暂无数据';
  $('#chartTitle').textContent = isRating ? '表现评分走势' : 'ACS 状态走势';
  $('#chartLegendLabel').textContent = isRating ? '综合表现评分' : '场均 ACS';
  $('#chartLegendDot').style.background = color;
  $('#chartFooterLeft').textContent = `最近 ${data.length} 场 · 按对局顺序`;
  $('#chartRangeNote').textContent = `最近 ${data.length} 场`;
  $$('.chart-switch button').forEach((b) => b.classList.toggle('active', b.dataset.metric === metric));
}

function renderRadar(s, kastInfo = { value: null, source: 'KAST 暂无真值' }) {
  // 击杀/ACS/KD/KDA 高度相关，信息重复。改用首杀率（真值派生）与 ADR 替换击杀与 KDA，
  // 让雷达图覆盖「开局突破 / 输出 / 生存 / 伤害效率 / 团队结果 / 枪法」六个不同维度。
  const fkRate = s.firstKills?.rate;
  const axes = [
    ['首杀率', fkRate === null || fkRate === undefined ? 0 : Math.min(1, fkRate / 30)],
    ['ACS', Math.min(1, (s.acs || 0) / 320)],
    ['KD', Math.min(1, s.kd / 1.8)],
    ['ADR', Math.min(1, (s.adr || 0) / 180)],
    ['胜率', Math.min(1, s.winRate / 75)],
    ['爆头', Math.min(1, (s.hs || 0) / 32)],
  ];
  const cx = 120, cy = 90, radius = 61;
  const point = (i, r) => {
    const angle = -Math.PI / 2 + i * Math.PI * 2 / axes.length;
    return [cx + Math.cos(angle) * radius * r, cy + Math.sin(angle) * radius * r];
  };
  const ring = (r) => axes.map((_, i) => point(i, r).join(',')).join(' ');
  const poly = axes.map((axis, i) => point(i, Math.max(.06, axis[1])).join(',')).join(' ');
  const spokes = axes.map((axis, i) => `<line x1="${cx}" y1="${cy}" x2="${point(i, 1)[0]}" y2="${point(i, 1)[1]}" stroke="rgba(255,255,255,.07)"/><text x="${point(i, 1.27)[0]}" y="${point(i, 1.27)[1] + 3}" text-anchor="middle" fill="#8592a6" font-size="8">${axis[0]}</text>`).join('');
  $('#radarChart').innerHTML = `<svg viewBox="0 0 240 180" width="100%" height="100%">${[.25,.5,.75,1].map((r) => `<polygon points="${ring(r)}" fill="none" stroke="rgba(255,255,255,.07)"/>`).join('')}${spokes}<polygon points="${poly}" fill="rgba(255,70,85,.18)" stroke="#ff4655" stroke-width="1.8"/>${axes.map((axis, i) => { const p = point(i, Math.max(.06, axis[1])); return `<circle cx="${p[0]}" cy="${p[1]}" r="2.5" fill="#ff4655"/>`; }).join('')}</svg>`;
  const balanced = axes.filter((a) => a[1] >= .55).length;
  $('#combatTag').textContent = balanced >= 4 ? '均衡型' : axes[0][1] > axes[2][1] ? '突破型' : '枪感型';
  const fkSamples = s.firstKills?.samples || 0;
  const kast = kastInfo.value;
  const kastReading = kast === null ? 'KAST 暂无真值' : kast >= 75 ? 'KAST 处于强项区间（≥75%），交火参与充分' : kast >= 65 ? 'KAST 稳定，仍有提升空间' : 'KAST 偏低，优先补枪与沟通';
  $('#combatNote').textContent = `首杀率=首杀数/回合数（${fkSamples} 场真值派生）。${kastReading}；KAST 口径：${kastInfo.source}。`;
}

function resultBadge(outcome) {
  const label = outcome === 'win' ? '胜' : outcome === 'loss' ? '负' : outcome === 'draw' ? '平' : '—';
  return `<span class="match-result ${outcome}">${label}</span>`;
}

function matchTable(matches, full = true) {
  if (!matches.length) return '<div style="padding:45px;text-align:center;color:var(--muted);font-size:11px">当前筛选范围没有对局记录。</div>';
  const rows = matches.map((m) => {
    const mapSrc = mapAsset(m.map, m.mapId);
    const agentSrc = agentAsset(m.agent, m.agentId);
    const kd = m.deaths > 0 ? m.kills / m.deaths : m.kills;
    const adrCell = m.adr === null ? '<span style="color:var(--muted-2)">—</span>' : `${fmt(m.adr, 0)}${m.adrEstimated ? '<span class="est-tag">估</span>' : ''}`;
    // 表现评分 = WeGame performanceScore 真值（13.06 起取代 ACS）；
    // ACS = 经典平均战斗分，按伤害/击杀/助攻真值派生，两者各归其位。
    const ratingTitle = '表现评分 = WeGame performanceScore（13.06 起取代 ACS，几百量级真值）。';
    const acsTitle = m.acsEstimated
      ? 'ACS = 经典平均战斗分，按 WeGame 真值（伤害 + 击杀×110 + 助攻×25 + 多杀×50）÷回合计算，非官方直给。'
      : 'ACS = WeGame 每回合平均战斗分真值。';
    const ratingCell = m.rating === null || m.rating === undefined
      ? '<span style="color:var(--muted-2)">—</span>'
      : `<span class="score-badge" title="${esc(ratingTitle)}">${Number(m.rating).toFixed(0)}</span>`;
    const acsCell = m.acs === null || m.acs === undefined
      ? '<span style="color:var(--muted-2)">—</span>'
      : `<span class="score-badge" title="${esc(acsTitle)}">${Number(m.acs).toFixed(0)}</span>${m.acsEstimated ? '<span class="est-tag">算</span>' : ''}`;
    return `<tr data-match="${esc(m.id)}"><td>${resultBadge(m.outcome)}</td><td><div class="match-map">${mapSrc ? `<img class="match-map-thumb" src="${mapSrc}" alt=""/>` : '<div class="match-map-thumb"></div>'}<div><strong>${esc(m.map)}</strong><span>${esc(A.formatDate(m.startedAt))}</span></div></div></td><td><div class="agent-cell">${agentSrc ? `<img src="${agentSrc}" alt=""/>` : ''}<span>${esc(m.agent)}</span></div></td><td><span class="pill">${esc(m.modeLabel)}</span></td><td class="kda-cell"><strong>${m.kills}</strong><span> / ${m.deaths} / ${m.assists}</span></td><td class="stat-num">${fmt(kd, 2)}</td><td class="stat-num">${fmt(m.kda || ((m.kills + m.assists) / Math.max(1, m.deaths)), 2)}</td><td>${ratingCell}</td><td>${acsCell}</td>${full ? `<td class="stat-num">${adrCell}</td>` : ''}</tr>`;
  }).join('');
  return `<div class="table-wrap"><table><thead><tr><th>结果</th><th>地图 / 时间</th><th>英雄</th><th>模式</th><th>K / D / A</th><th>KD</th><th>KDA</th><th>表现评分</th><th>ACS</th>${full ? '<th>ADR</th>' : ''}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function renderMatches() {
  const matches = filteredMatches();
  state.pageSize = Math.max(1, Number(state.data.settings?.pageSize) || 10);
  const pages = Math.max(1, Math.ceil(matches.length / state.pageSize));
  state.matchPage = Math.min(state.matchPage, pages);
  const start = (state.matchPage - 1) * state.pageSize;
  const pageRows = matches.slice(start, start + state.pageSize);
  const buttons = [];
  for (let i = 1; i <= pages; i += 1) {
    if (pages > 7 && Math.abs(i - state.matchPage) > 2 && i !== 1 && i !== pages) continue;
    buttons.push(`<button data-page-number="${i}" class="${i === state.matchPage ? 'active' : ''}">${i}</button>`);
  }
  $('#allMatchesTable').innerHTML = matchTable(pageRows, true) + `<div class="pagination"><span>共 ${matches.length} 场 · 显示 ${matches.length ? start + 1 : 0}–${Math.min(start + state.pageSize, matches.length)}</span><div class="pagination-buttons"><button data-page-number="${Math.max(1, state.matchPage - 1)}" aria-label="上一页">‹</button>${buttons.join('')}<button data-page-number="${Math.min(pages, state.matchPage + 1)}" aria-label="下一页">›</button></div></div>`;
}

// ---- 地图击杀 / 死亡热力图 ----
// 坐标来自 WeGame 逐回合事件，映射参数来自本地 valorant-api 地图素材。
// 只有真实坐标才画点；没有坐标或没有换算参数时明确留空，不猜位置。
function mapMetaFor(name, id) {
  const item = lookupAsset(assetIndex.maps, name, id);
  return item && Number(item.xMultiplier) !== 0 ? item : null;
}

function minimapAsset(name, id) {
  const item = mapMetaFor(name, id);
  return item ? `../assets/minimaps/${item.uuid}.png` : null;
}

function heatmapSubjectFor(matches, name) {
  const match = matches.find((m) => m.map === name) || matches[0];
  if (!match) return null;
  if (match.subject || state.data.wegameSubject) return match.subject || state.data.wegameSubject;
  return match.scoreboard?.find((p) => p.isSelf)?.subject || null;
}

function heatmapPointsFor(name, id, type) {
  const meta = mapMetaFor(name, id);
  if (!meta) return [];
  const matches = filteredMatches({ analysis: true });
  return A.heatmapPoints(matches, {
    map: name, mapId: id || null, subject: heatmapSubjectFor(matches, name), type, mapMeta: meta,
    mask: meta.minimapMask || null,
  });
}

function heatmapBlockHtml(name, id, large = false) {
  const meta = mapMetaFor(name, id);
  const src = minimapAsset(name, id);
  const orient = meta?.orientation && meta.orientation !== 'none' ? meta.orientation : 'none';
  const points = heatmapPointsFor(name, id, state.heatmapMode);
  const hasApprox = points.some((p) => p.approximate);
  const mode = state.heatmapMode;
  const count = points.length;
  const note = count
    ? `${count} 个真实事件坐标${hasApprox ? ' · 死亡点为击杀者记录的近似位置' : ''}`
    : '当前筛选范围没有坐标数据，同步 WeGame 竞技对局后生成。';
  return `<div class="heatmap-block${large ? ' large' : ''}" data-map="${esc(name)}" data-map-id="${esc(id || '')}">
    <div class="heatmap-head"><span>击杀 / 死亡热力图</span><div class="heatmap-switch"><button data-heat="kill" class="${mode === 'kill' ? 'active' : ''}">击杀位置</button><button data-heat="death" class="${mode === 'death' ? 'active' : ''}">死亡位置</button></div></div>
    <div class="heatmap-stage">${src ? `<img src="${src}" alt="${esc(name)} 小地图" data-orient="${orient}"/>` : ''}<canvas class="heatmap-canvas" width="${large ? 480 : 320}" height="${large ? 480 : 320}"></canvas></div>
    <div class="heatmap-foot">${esc(note)}</div>
  </div>`;
}

const HEAT_STOPS = {
  kill: [[0, 255, 255, 255], [0.18, 56, 189, 248], [0.42, 74, 222, 128], [0.68, 250, 204, 21], [1, 244, 63, 94]],
  death: [[0, 255, 255, 255], [0.18, 129, 140, 248], [0.42, 167, 139, 250], [0.68, 56, 189, 248], [1, 244, 114, 182]],
};

function drawHeatmap(canvas, points, type) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const size = canvas.width;
  ctx.clearRect(0, 0, size, size);
  if (!points.length) return;
  const layer = document.createElement('canvas');
  layer.width = size;
  layer.height = size;
  const lctx = layer.getContext('2d');
  const radius = size * 0.055;
  for (const point of points) {
    const x = point.x * size;
    const y = point.y * size;
    const gradient = lctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, 'rgba(255,255,255,0.72)');
    gradient.addColorStop(0.45, 'rgba(255,255,255,0.28)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    lctx.globalCompositeOperation = 'lighter';
    lctx.fillStyle = gradient;
    lctx.beginPath();
    lctx.arc(x, y, radius, 0, Math.PI * 2);
    lctx.fill();
  }
  const image = lctx.getImageData(0, 0, size, size);
  const stops = HEAT_STOPS[type] || HEAT_STOPS.kill;
  for (let i = 0; i < image.data.length; i += 4) {
    const alpha = image.data[i + 3];
    if (!alpha) continue;
    const t = Math.min(1, alpha / 210);
    let lo = stops[0];
    let hi = stops[stops.length - 1];
    for (let s = 1; s < stops.length; s += 1) {
      if (t <= stops[s][0]) { lo = stops[s - 1]; hi = stops[s]; break; }
    }
    const span = hi[0] - lo[0] || 1;
    const ratio = (t - lo[0]) / span;
    image.data[i] = Math.round(lo[1] + (hi[1] - lo[1]) * ratio);
    image.data[i + 1] = Math.round(lo[2] + (hi[2] - lo[2]) * ratio);
    image.data[i + 2] = Math.round(lo[3] + (hi[3] - lo[3]) * ratio);
    image.data[i + 3] = Math.min(225, Math.round(alpha * 0.94));
  }
  ctx.putImageData(image, 0, 0);
}

function paintHeatmaps(root = document) {
  $$('.heatmap-block', root).forEach((block) => {
    const canvas = block.querySelector('canvas');
    const points = heatmapPointsFor(block.dataset.map, block.dataset.mapId || null, state.heatmapMode);
    drawHeatmap(canvas, points, state.heatmapMode);
  });
}

function renderMaps() {
  const detailView = $('#mapDetailView');
  if (detailView && !detailView.hidden) closeMapDetail();
  let maps = A.breakdown(filteredMatches({ analysis: true }), 'map');
  const sort = $('#mapSort').value;
  maps.sort((a, b) => sort === 'winRate' ? b.winRate - a.winRate : sort === 'kd' ? b.kd - a.kd : sort === 'acs' ? (b.acs || 0) - (a.acs || 0) : b.count - a.count);
  $('#mapAnalysis').innerHTML = maps.length ? maps.map((m) => {
    const src = mapAsset(m.name, m.latest?.mapId);
    const fkWin = m.firstKillWinRate === null ? '—' : `${m.firstKillWinRate.toFixed(0)}%`;
    const sides = m.sides || {};
    // 进度条长度只表示胜率本身；回合数作为样本说明写在右侧，避免「回合多=条更长」的误读。
    const sideRow = (label, kind, rate, rounds) => {
      const width = Number.isFinite(rate) ? Math.max(0, Math.min(100, rate)) : 0;
      const value = Number.isFinite(rate) ? `${rate.toFixed(0)}%` : '—';
      return `<div class="map-side-row ${kind}"><span class="map-side-label">${label}</span><div class="map-side-track"><div class="map-side-fill" style="width:${width.toFixed(1)}%"></div></div><strong class="map-side-value">${value}</strong><span class="map-side-rounds">${rounds} 回合</span></div>`;
    };
    const sideHtml = sides.samples
      ? `<div class="map-side-bar">${sideRow('进攻', 'atk', sides.attackWinRate, sides.attackRounds || 0)}${sideRow('防守', 'def', sides.defenseWinRate, sides.defenseRounds || 0)}</div>`
      : '<div class="map-analysis-note">攻守胜率：连接账号补全「选手」回合数据后显示。</div>';
    const heatCount = heatmapPointsFor(m.name, m.latest?.mapId, 'kill').length;
    return `<article class="map-analysis-card" data-map="${esc(m.name)}"><div class="map-analysis-cover">${src ? `<img src="${src}" alt="${esc(m.name)}"/>` : ''}<div class="map-analysis-title"><h3>${esc(m.name)}</h3><span>${m.count} 场 · ${m.wins} 胜 ${m.losses} 负</span></div></div><div class="map-analysis-body"><div class="map-analysis-main"><div><strong>${m.winRate.toFixed(0)}<small style="font-size:12px;color:var(--muted)">%</small></strong><span> 胜率</span></div><span>ACS ${fmt(m.acs, 0)}</span></div>${sideHtml}<div class="map-analysis-stats"><div><span>KD</span><strong>${m.kd.toFixed(2)}</strong></div><div><span>KDA</span><strong>${m.kda.toFixed(2)}</strong></div><div><span>ADR</span><strong>${fmt(m.adr, 0)}</strong></div><div><span>爆头率</span><strong>${fmt(m.hs, 1)}${m.hs === null ? '' : '%'}</strong></div><div><span>首杀/场</span><strong>${m.avgFirstKills === null ? '—' : m.avgFirstKills.toFixed(1)}</strong></div><div><span>首杀胜率</span><strong>${fkWin}</strong></div><div><span>下包/场</span><strong>${m.avgPlants === null ? '—' : m.avgPlants.toFixed(1)}</strong></div><div><span>拆包/场</span><strong>${m.avgDefuses === null ? '—' : m.avgDefuses.toFixed(1)}</strong></div><div><span>总回合</span><strong>${m.totalRounds === null ? '—' : m.totalRounds}</strong></div></div><div class="map-card-cta"><span>${heatCount ? `${heatCount} 个击杀热点` : '暂无热力点'}</span><b>查看热力图与详细数据 →</b></div></div></article>`;
  }).join('') : '<div class="panel" style="padding:40px;color:var(--muted);grid-column:1/-1;text-align:center">当前筛选范围还没有地图数据。</div>';
}

function renderAgents() {
  let agents = A.breakdown(filteredMatches({ analysis: true }), 'agent');
  const sort = $('#agentSort').value;
  agents.sort((a, b) => sort === 'winRate' ? b.winRate - a.winRate : sort === 'kd' ? b.kd - a.kd : sort === 'acs' ? (b.acs || 0) - (a.acs || 0) : b.count - a.count);
  $('#agentAnalysis').innerHTML = agents.length ? `<div class="table-wrap"><table class="agent-performance"><thead><tr><th>英雄</th><th>场次</th><th>胜率</th><th>胜 / 负</th><th>KD</th><th>KDA</th><th>ACS</th><th>爆头率</th></tr></thead><tbody>${agents.map((a) => {
    const src = agentAsset(a.name, a.latest?.agentId);
    return `<tr data-agent="${esc(a.name)}"><td><div class="agent-main">${src ? `<img class="agent-portrait" src="${src}" alt=""/>` : '<div class="agent-portrait"></div>'}<div><strong>${esc(a.name)}</strong><span>最近 ${A.relativeDate(a.latest?.startedAt)}</span></div></div></td><td><strong>${a.count}</strong> 场</td><td><div style="display:flex;align-items:center;gap:9px"><strong>${a.winRate.toFixed(0)}%</strong><div class="agent-bar"><span style="width:${a.winRate}%"></span></div></div></td><td>${a.wins} / ${a.losses}</td><td class="stat-num">${a.kd.toFixed(2)}</td><td class="stat-num">${a.kda.toFixed(2)}</td><td class="stat-num">${fmt(a.acs, 0)}</td><td class="stat-num">${fmt(a.hs, 1)}${a.hs === null ? '' : '%'}</td></tr>`;
  }).join('')}</tbody></table></div>` : '<div style="padding:40px;text-align:center;color:var(--muted)">当前筛选范围还没有英雄数据。</div>';
}

// 跨赛幕成长曲线：x 轴 = 各赛幕（按时间从旧到新），y 轴 = 该赛幕的汇总指标。
// 每个赛幕一个点；只有该赛幕有真值的场次才计入对应指标的均值，没有就留空不补。
const CAREER_TREND_METRICS = {
  acs: { label: 'ACS', color: '#ff4655', digits: 0, suffix: '', fromSummary: (s) => s.acs },
  adr: { label: 'ADR', color: '#ff9f68', digits: 0, suffix: '', fromSummary: (s) => s.adr },
  rating: { label: '表现评分', color: '#c49bff', digits: 0, suffix: '', fromSummary: (s) => s.rating },
  hs: { label: '爆头率', color: '#e9c46a', digits: 1, suffix: '%', fromSummary: (s) => s.hs },
  kd: { label: 'KD', color: '#5eead4', digits: 2, suffix: '', fromSummary: (s) => s.kd },
  winRate: { label: '胜率', color: '#e9c46a', digits: 0, suffix: '%', fromSummary: (s) => s.winRate },
  fkr: { label: '首杀率', color: '#8aa8ff', digits: 1, suffix: '%', fromSummary: (s) => s.firstKills?.rate },
  kast: { label: 'KAST', color: '#8aa8ff', digits: 1, suffix: '%', fromSummary: (s) => s.kast },
};

// 返回每个赛幕的汇总数据点（只对有真值的赛幕给值），供曲线和报告共用。
function careerSeasonPoints(matches, metric) {
  const conf = CAREER_TREND_METRICS[metric] || CAREER_TREND_METRICS.acs;
  const bySeason = new Map();
  for (const m of matches) {
    const key = m.season || 'unknown';
    if (!bySeason.has(key)) bySeason.set(key, []);
    bySeason.get(key).push(m);
  }
  return [...bySeason.entries()]
    .map(([id, rows]) => {
      const summary = A.summarize(rows);
      const label = A.seasonLabel(id);
      const start = rows.reduce((a, m) => (m.startedAt && (!a || m.startedAt < a) ? m.startedAt : a), null);
      return {
        id, label, start, count: rows.length, wins: summary.wins, losses: summary.losses,
        value: conf.fromSummary(summary), samples: summary.samples || {},
      };
    })
    .sort((a, b) => String(a.start || '').localeCompare(String(b.start || '')));
}

// WeGame 赛幕真值 -> 走势图数据点，直接反映全赛幕汇总。
function wegameTrendPoints(metric) {
  let seasons = Array.isArray(state.data.careerSeasons) ? state.data.careerSeasons : [];
  // 赛幕筛选统一作用于全赛幕卡片、走势和分赛幕数据，保持三处口径一致。
  const selected = state.filters.season;
  if (selected && selected !== 'all' && seasons.some((row) => row.sid === selected)) {
    seasons = seasons.filter((row) => row.sid === selected);
  }
  const conf = CAREER_TREND_METRICS[metric] || CAREER_TREND_METRICS.acs;
  const map = {
    acs: (r) => r.acs,
    adr: (r) => r.damageAvg,
    rating: (r) => null, // WeGame 不提供表现评分，留空不估算
    hs: (r) => r.headshotRate,
    kast: (r) => r.kast,
    kd: (r) => r.kda,
    winRate: (r) => r.winrate,
    fkr: (r) => r.firstKills, // WeGame 只给首杀数，非首杀率，留空
  };
  const read = map[metric] || (() => null);
  return seasons.slice().reverse().map((row) => {
    const value = read(row);
    return {
      id: row.sid, label: A.seasonLabel(row.sid), count: row.games || 0,
      wins: row.wins || 0, losses: row.games ? row.games - (row.wins || 0) : 0,
      value: Number.isFinite(Number(value)) && value !== null ? Number(value) : null,
      samples: {},
    };
  });
}

// x 轴赛幕名统一用短标签（V26第六幕），水平排列、字号收到 8px；
// 赛幕太多时按间距自动隔点显示，保证不倾斜、不截断、不叠字。
function seasonAxisLabels(points, xAt, bottom) {
  if (!points.length) return '';
  const spacing = points.length > 1 ? xAt(1) - xAt(0) : 0;
  const step = spacing < 46 ? Math.ceil(46 / Math.max(1, spacing)) : 1;
  return points.map((point, index) => {
    if (index % step !== 0 && index !== points.length - 1) return '';
    const x = xAt(index).toFixed(1);
    const label = String(point.label || A.seasonLabel(point.id) || '').replace(/\s+/g, '');
    return `<text x="${x}" y="${bottom}" text-anchor="middle" fill="#7c8798" font-size="8">${esc(label)}</text>`;
  }).join('');
}

// 一条折线贯穿各赛幕。缺失真值的赛幕跳过该点、不连线、不补值。
function careerTrendSvg(points, metric) {
  const conf = CAREER_TREND_METRICS[metric] || CAREER_TREND_METRICS.acs;
  const valid = points.map((p, i) => ({ ...p, i })).filter((p) => typeof p.value === 'number' && Number.isFinite(p.value));
  if (!valid.length) return '<div class="trend-empty">当前没有可绘制的赛幕真值数据</div>';
  const W = 680, H = 180, L = 42, R = 55, T = 16, B = 30;
  const vals = valid.map((p) => p.value);
  let min = Math.min(...vals), max = Math.max(...vals);
  if (max === min) { min -= Math.max(1, Math.abs(max) * 0.1); max += Math.max(1, Math.abs(max) * 0.1); }
  const pad = (max - min) * 0.2;
  min = Math.max(0, min - pad); max += pad;
  const xAt = (idx) => points.length > 1 ? L + idx * (W - L - R) / (points.length - 1) : (W - L - R) / 2 + L;
  const yAt = (v) => T + (max - v) / (max - min) * (H - T - B);
  const coords = valid.map((p) => [xAt(p.i), yAt(p.value)]);
  const line = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c[0].toFixed(1)},${c[1].toFixed(1)}`).join(' ');
  const area = valid.length > 1 ? `${line} L${coords.at(-1)[0].toFixed(1)},${H - B} L${coords[0][0].toFixed(1)},${H - B} Z` : '';
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  const avgY = yAt(avg);
  const gid = `ct-${metric}-${points.length}-${Math.round(avg * 10)}`;
  const grid = [0, 0.5, 1].map((r) => {
    const gy = T + r * (H - T - B);
    const v = max - r * (max - min);
    return `<line x1="${L}" y1="${gy}" x2="${W - R}" y2="${gy}" stroke="rgba(255,255,255,.06)" stroke-dasharray="3 5"/><text x="4" y="${gy + 3}" fill="#5f6d81" font-size="9">${v.toFixed(conf.digits)}</text>`;
  }).join('');
  const avgLine = `<line x1="${L}" y1="${avgY.toFixed(1)}" x2="${W - R}" y2="${avgY.toFixed(1)}" stroke="${conf.color}" stroke-opacity=".3" stroke-dasharray="4 4"/><text x="${W - R}" y="${(avgY - 4).toFixed(1)}" text-anchor="end" fill="${conf.color}" font-size="9">均值 ${avg.toFixed(conf.digits)}${conf.suffix}</text>`;
  const dots = coords.map((c, i) => `<circle cx="${c[0].toFixed(1)}" cy="${c[1].toFixed(1)}" r="3.4" fill="${conf.color}" style="stroke:var(--chart-dot-ring,#151d29)" stroke-width="1.6"><title>${esc(valid[i].label)} · ${valid[i].value.toFixed(conf.digits)}${conf.suffix} · ${valid[i].wins}胜${valid[i].losses}负 · ${valid[i].count}场</title></circle>`).join('');
  const valueLabels = coords.map((c, i) => `<text x="${c[0].toFixed(1)}" y="${(c[1] - 9).toFixed(1)}" text-anchor="middle" fill="#c7d0dc" font-size="9">${valid[i].value.toFixed(conf.digits)}${conf.suffix}</text>`).join('');
  const xLabels = seasonAxisLabels(points, xAt, H - 6);
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet"><defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${conf.color}" stop-opacity=".22"/><stop offset="1" stop-color="${conf.color}" stop-opacity="0"/></linearGradient></defs>${grid}${area ? `<path d="${area}" fill="url(#${gid})"/>` : ''}${avgLine}<path d="${line}" fill="none" stroke="${conf.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${dots}${valueLabels}${xLabels}</svg>`;
}

// 双曲线：两条线各自按自身量纲归一化，只看方向；滚动均值窗口=3 个赛幕，平滑但不补缺失真值。
function careerDualTrendSvg(seriesA, seriesB) {
  const W = 680, H = 180, L = 42, R = 55, T = 16, B = 30;
  const labels = seriesA.points.map((p) => p.label);
  const drawSeries = (series) => {
    const valid = series.points.map((p, i) => ({ i, v: p.value })).filter((p) => Number.isFinite(p.v));
    if (!valid.length) return { lines: '', dots: '' };
    const vals = valid.map((p) => p.v);
    let min = Math.min(...vals), max = Math.max(...vals);
    if (max === min) { min -= Math.max(1, Math.abs(max) * .1); max += Math.max(1, Math.abs(max) * .1); }
    const pad = (max - min) * .2; min -= pad; max += pad;
    const xAt = (i) => labels.length > 1 ? L + i * (W - L - R) / (labels.length - 1) : (W - L - R) / 2 + L;
    const yAt = (v) => T + (max - v) / (max - min) * (H - T - B);
    const path = (pairs) => pairs.map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(p.i).toFixed(1)},${yAt(p.v).toFixed(1)}`).join(' ');
    const rolling = valid.map((p, i) => {
      const slice = valid.slice(Math.max(0, i - 2), i + 1).map((x) => x.v);
      return { i: p.i, v: slice.reduce((a, b) => a + b, 0) / slice.length };
    });
    const dots = valid.map((p) => `<circle cx="${xAt(p.i).toFixed(1)}" cy="${yAt(p.v).toFixed(1)}" r="3" fill="${series.conf.color}" style="stroke:var(--chart-dot-ring,#151d29)" stroke-width="1.4"><title>${esc(labels[p.i])} · ${series.conf.label} ${p.v.toFixed(series.conf.digits)}${series.conf.suffix}</title></circle>`).join('');
    return {
      lines: `<path d="${path(valid)}" fill="none" stroke="${series.conf.color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/><path d="${path(rolling)}" fill="none" stroke="${series.conf.color}" stroke-width="1.4" stroke-dasharray="4 4" opacity=".55"/>`,
      dots,
    };
  };
  const a = drawSeries(seriesA), b = drawSeries(seriesB);
  if (!a.lines && !b.lines) return '<div class="trend-empty">当前没有可绘制的赛幕真值数据</div>';
  const grid = [0, .5, 1].map((r) => `<line x1="${L}" y1="${T + r * (H - T - B)}" x2="${W - R}" y2="${T + r * (H - T - B)}" stroke="rgba(255,255,255,.06)" stroke-dasharray="3 5"/>`).join('');
  const xLabels = seasonAxisLabels(seriesA.points, (i) => labels.length > 1 ? L + i * (W - L - R) / (labels.length - 1) : (W - L - R) / 2 + L, H - 6);
  const legend = [seriesA, seriesB].map((s) => `<span style="display:inline-flex;align-items:center;gap:5px"><i style="width:12px;height:2px;background:${s.conf.color};display:inline-block"></i>${s.conf.label}</span>`).join('');
  return `<div class="chart-legend" style="margin-bottom:4px">${legend}<span style="margin-left:auto">虚线=3 赛幕滚动均值</span></div><svg viewBox="0 0 ${W} ${H}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet">${grid}${a.lines}${b.lines}${a.dots}${b.dots}${xLabels}</svg>`;
}

function renderCareerTrends(matches, seasons) {
  const host = $('#careerTrends');
  if (!host) return;
  const metric = state.careerTrendMetric;
  const conf = CAREER_TREND_METRICS[metric] || CAREER_TREND_METRICS.acs;
  // 优先用 WeGame 全赛幕竞技真值；没同步全赛幕时回退已同步的竞技对局明细。
  const wegameSeasons = Array.isArray(state.data.careerSeasons) ? state.data.careerSeasons : [];
  const useWegame = wegameSeasons.length > 0;
  if (!useWegame && !matches.length) {
    host.innerHTML = '<div class="panel" style="padding:28px;text-align:center;color:var(--muted)">暂无赛幕数据。同步 WeGame 全赛幕与对局后显示走势。</div>';
    return;
  }
  const points = useWegame ? wegameTrendPoints(metric) : careerSeasonPoints(matches, metric);
  const dualPoints = (key) => (useWegame ? wegameTrendPoints(key) : careerSeasonPoints(matches, key));
  const covered = points.filter((p) => typeof p.value === 'number' && Number.isFinite(p.value)).length;
  const first = points.find((p) => typeof p.value === 'number' && Number.isFinite(p.value));
  const last = [...points].reverse().find((p) => typeof p.value === 'number' && Number.isFinite(p.value));
  const delta = first && last && first !== last && first.value ? ((last.value - first.value) / Math.abs(first.value) * 100) : null;
  const deltaText = delta === null ? '' : `<span class="pill" style="color:${delta >= 0 ? 'var(--cyan)' : '#ff7a86'}">${delta >= 0 ? '↑' : '↓'} ${Math.abs(delta).toFixed(0)}% 跨赛幕</span>`;
  const sourceNote = useWegame ? 'WeGame 全赛幕竞技真值' : 'WeGame 已同步竞技对局';
  const secondMetric = useWegame ? 'kast' : 'fkr';
  host.innerHTML = `<article class="panel season-trend-card">
    <div class="season-trend-head"><div><h3>跨赛幕 ${conf.label} 成长曲线</h3><span>来源：${sourceNote} · 每个点代表一个赛幕${covered < points.length ? ` · ${points.length - covered} 幕缺真值，留空不补` : ''}</span></div>${deltaText}</div>
    <div class="season-trend-chart career-cross-chart">${careerTrendSvg(points, metric)}</div>
    <div class="season-trend-foot">${points.map((p) => `<div><span>${esc(p.label)}</span><strong>${typeof p.value === 'number' && Number.isFinite(p.value) ? p.value.toFixed(conf.digits) + conf.suffix : '—'}</strong><small>${p.count} 场</small></div>`).join('')}</div>
  </article>
  <article class="panel season-trend-card">
    <div class="season-trend-head"><div><h3>输出曲线 · ACS + ADR</h3><span>两条线按各自量纲归一化，只看方向；虚线为 3 赛幕滚动均值</span></div></div>
    <div class="season-trend-chart career-cross-chart">${careerDualTrendSvg(
      { points: dualPoints('acs'), conf: CAREER_TREND_METRICS.acs },
      { points: dualPoints('adr'), conf: CAREER_TREND_METRICS.adr })}</div>
  </article>
  <article class="panel season-trend-card">
    <div class="season-trend-head"><div><h3>枪法曲线 · 爆头率 + ${useWegame ? 'KAST' : '首杀率'}</h3><span>${useWegame ? 'WeGame 全赛幕真值；无真值的赛幕留空不补' : '首杀率=首杀数÷回合数，只用 WeGame 真值；无真值的赛幕留空不补'}</span></div></div>
    <div class="season-trend-chart career-cross-chart">${careerDualTrendSvg(
      { points: dualPoints('hs'), conf: CAREER_TREND_METRICS.hs },
      { points: dualPoints(secondMetric), conf: CAREER_TREND_METRICS[secondMetric] })}</div>
  </article>`;
  $$('#careerTrendSwitch button').forEach((b) => b.classList.toggle('active', b.dataset.metric === metric));
}

function renderWegameSection() {
  const badge = $('#wegameBadge');
  const panel = $('#wegamePanel');
  const connectBtn = $('#wegameConnectBtn');
  const syncBtn = $('#wegameSyncBtn');
  const disconnectBtn = $('#wegameDisconnectBtn');
  const hint = $('#wegameHint');
  const seasonsBox = $('#wegameSeasons');
  if (!badge || !panel) return;
  const linked = Boolean(state.data.wegameCredential?.linked);
  const expired = Boolean(state.data.wegameCredential?.expired);
  badge.textContent = linked ? (expired ? '票据已过期' : '已连接 · WeGame') : '未连接';
  badge.classList.toggle('live', linked && !expired);
  // 过期时直接给出重新扫码入口，不必先断开；新码授权会覆盖旧票据，本机数据保留。
  connectBtn.hidden = linked && !expired;
  connectBtn.textContent = expired ? '重新扫码授权' : '扫码连接 WeGame';
  syncBtn.hidden = !linked;
  disconnectBtn.hidden = !linked;
  hint.textContent = linked
    ? `已授权 WeGame 账号，可逐赛幕读取官方汇总真值，覆盖全部历史赛季。${expired ? '票据已过期，点「重新扫码授权」覆盖旧票据即可，已同步数据不会丢失。' : ''}`
    : '扫码连接 WeGame 后，可逐赛幕读取场次、胜率、KDA、ACS、KAST、爆头率、首杀与当前/最高段位，并同步全部模式的对局明细。';
  const seasons = Array.isArray(state.data.careerSeasons) ? state.data.careerSeasons : [];
  // 全赛幕逐幕段位/场次卡片已按用户要求移除：生涯总量看下方「生涯总数据」，
  // 逐幕走势与分幕数据看更下方的两张板块，避免筛选栏下方重复堆一大摞卡片。
  // 这里只保留一句同步状态提示，连接/同步入口仍在上方 wegame-intro。
  if (!seasonsBox) return;
  const stamp = state.data.careerSyncedAt ? A.formatDate(state.data.careerSyncedAt) : '';
  const failures = Array.isArray(state.data.careerFailures) ? state.data.careerFailures : [];
  const legacyNote = state.data.careerQueue && state.data.careerQueue !== 'competitive'
    ? ' · 当前为旧版全模式数据，请重新同步竞技。' : '';
  seasonsBox.innerHTML = seasons.length
    ? `<div class="wegame-season-note">已同步 ${seasons.length} 个赛幕 · 仅竞技模式${stamp ? ` · 更新于 ${esc(stamp)}` : ''}${failures.length ? ` · ${failures.length} 幕无竞技场次` : ''}${legacyNote}。逐幕数据见下方走势与分赛幕数据。</div>`
    : '';
}

function renderCareer() {
  // renderWegameSection() 由 renderAll / renderPage 统一调用，这里不再重复。
  // 生涯档案只按竞技模式统计：乱斗/极速/斗牛的 score_avg 不是 ACS，
  // 混进来会把 ADR、ACS、评分全部带偏。
  const allMatches = state.data.matches;
  const matches = A.competitiveOnly(allMatches);
  const s = A.summarize(matches);
  const samples = s.samples || {};
  const pctText = (value, digits = 1) => (value === null || value === undefined ? '—' : `${Number(value).toFixed(digits)}%`);
  // 顶部 CAREER PROFILE 段位卡已移除；段位仍用于同段位均值基线，故保留 tier 派生。
  const profile = state.data.profile || {};
  const tier = rankTierFromText(profile.rank, profile.rankTier);

  const sampleText = (key) => (samples[key] !== undefined
    ? `${samples[key]} 场有真值 / ${matches.length} 场竞技`
    : `${matches.length} 场竞技样本`);
  const baselineTier = s.tier ?? tier ?? null;
  const baseline = baselineTier ? s.sameTierBaseline?.[baselineTier] : null;
  const baseNote = (key, digits = 1, unit = '') => baseline && Number.isFinite(baseline[key])
    ? ` · 同段位均值 ${baseline[key].toFixed(digits)}${unit}` : '';
  const kastRead = s.kast === null ? '' : s.kast >= 75 ? ' · 强项' : s.kast < 65 ? ' · 需提升' : '';
  // 生涯总数据优先用 WeGame 全赛幕竞技汇总（与上方各赛幕数据同源），
  // 让「分赛幕 -> 生涯总量」联动；WeGame 没给的指标回退已同步的竞技对局明细。
  const careerTotal = state.data.careerTotal;
  const useTotal = careerTotal && Number(careerTotal.games) > 0;
  const totalText = (key, digits, suffix = '') => (useTotal && Number.isFinite(Number(careerTotal[key]))
    ? `${Number(careerTotal[key]).toFixed(digits)}${suffix}` : null);
  const fromTotal = (label, key, digits, unit, fallback, icon, accent, extra = '') => {
    const text = totalText(key, digits);
    if (text !== null) return { label, value: text, unit, icon, accent, note: `全赛幕竞技 ${careerTotal.games} 场（WeGame）`, extra: '' };
    return { label, value: fallback.value, unit, icon, accent, sample: fallback.sample, extra };
  };
  const metrics = [
    fromTotal('战斗评分 ACS', 'acs', 0, 'ACS', { value: fmt(s.acs, 0), sample: 'acs' }, 'bolt', '#ff4655', baseNote('acs', 0)),
    fromTotal('K/D', 'kda', 2, '', { value: fmt(s.kd, 2) }, 'crosshair', '#5eead4', baseNote('kdr', 2)),
    { label: 'KPR', value: fmt(s.rates?.kpr, 2), unit: '杀/回合', icon: 'crosshair', accent: '#7dd3fc', note: `${matches.length} 场竞技样本`, extra: baseNote('kpr', 2) },
    { label: 'DPR', value: fmt(s.rates?.dpr, 2), unit: '死/回合', icon: 'heart', accent: '#fb7185', note: `${matches.length} 场竞技样本`, extra: baseNote('dpr', 2) },
    fromTotal('胜率', 'winRate', 0, '%', { value: matches.length ? fmt(s.winRate, 0) : '—' }, 'trophy', '#e9c46a', baseNote('winRate', 0, '%')),
    fromTotal('ADR', 'damageAvg', 0, '', { value: fmt(s.adr, 0), sample: 'adr' }, 'bolt', '#ff9f68', baseNote('adr', 0)),
    fromTotal('KAST', 'kast', 1, careerTotal && Number.isFinite(Number(careerTotal.kast)) ? '%' : '', { value: fmt(s.kast, 1), sample: 'kast' }, 'heart', '#65b7ff', kastRead + baseNote('kast', 1, '%')),
    fromTotal('爆头率', 'headshotRate', 1, '%', { value: fmt(s.hs, 1), sample: 'hs' }, 'skull', '#e9c46a', baseNote('hs', 1, '%')),
  ];
  const careerNote = useTotal
    ? `全赛幕竞技 ${careerTotal.games} 场 · ${careerTotal.seasons || 0} 幕（WeGame）`
    : '仅竞技模式 · WeGame 已同步对局';
  const totalNoteEl = $('#careerTotalNote');
  if (totalNoteEl) totalNoteEl.textContent = careerNote;
  $('#careerMetricGrid').innerHTML = metrics.map((m) => `<article class="metric-card" style="--accent:${m.accent}"><div class="metric-top"><span title="${esc(m.title || '')}">${m.label}${m.est ? '<span class="est-tag">估算</span>' : ''}</span>${icon(m.icon)}</div><div class="metric-value">${m.value}<small>${m.unit}</small></div><div class="metric-sub">${m.note || (m.sample ? sampleText(m.sample) : sampleText('count'))}${m.extra || ''}</div></article>`).join('');

  const seasons = s.seasons || [];
  renderCareerTrends(matches, seasons);
  const notice = '<div class="panel" style="padding:12px 16px;margin-bottom:14px;color:var(--muted);font-size:12px;line-height:1.7">'
    + '口径：<strong style="color:var(--text)">仅竞技模式</strong>，全部来自 WeGame。全赛幕汇总覆盖全部历史赛季；对局明细按游标翻页抓取近 60 天的全部模式，分析页只取竞技。KAST 单场不提供，按当前赛幕官方值兜底并标注；缺失项留「—」不估算。同段位均值只取本人历史中真实段位分组（≥3 场），不是全服平均。KDR=击杀÷死亡，KPR=击杀÷回合，DPR=死亡÷回合，均由真值直接派生。'
    + '</div>';
  $('#careerSeasons').innerHTML = notice + (seasons.length ? seasons.map((row) => {
    const st = row.summary;
    const rowSamples = row.samples || {};
    return `<article class="panel season-card"><div class="season-card-head"><div><h3>${esc(row.label)}<span class="pill">竞技 ${row.count} 场</span></h3></div><span class="pill">${st.wins} 胜 / ${st.losses} 负</span></div><div class="season-stats">${[
      ['胜率', row.count ? `${st.winRate.toFixed(0)}%` : '—'], ['KD', fmt(st.kd, 2)], ['KDA', fmt(st.kda, 2)],
      ['ACS', fmt(st.acs, 0)], ['ADR', fmt(st.adr, 0)], ['KAST', fmt(st.kast, 1) === '—' ? '—' : `${fmt(st.kast, 1)}%`],
      ['表现评分', fmt(st.rating, 1)], ['爆头率', fmt(st.hs, 1) === '—' ? '—' : `${fmt(st.hs, 1)}%`],
    ].map(([label, value]) => `<div><span>${label}</span><strong>${value}</strong></div>`).join('')}</div><div class="season-card-foot" style="margin-top:10px;color:var(--muted);font-size:11px">ADR 有 ${rowSamples.adr || 0} 场真值 · ACS 有 ${rowSamples.acs || 0} 场真值 · KAST 有 ${rowSamples.kast || 0} 场真值</div></article>`;
  }).join('') : '<div class="panel" style="padding:34px;text-align:center;color:var(--muted)">当前同步范围内还没有竞技对局。可在「数据管理」点击「立即同步」拉取近 2 个月战绩。</div>');

  // 段位记录按年份横排：一行 = 一年，格子 = 该年各赛幕段位，避免竖着罗列浪费空间。
  const history = state.data.rankHistory || [];
  if (history.length) {
    const byYear = new Map();
    for (const h of history.slice().reverse()) {
      // WeGame 段位记录的 at 是同步时间，不是赛幕年份；
      // 优先从 seasonName（如「2025赛季 第六幕」）取年份，避免 2025 段位被归到 2026。
      const matched = String(h.seasonName || '').match(/(20\d{2})/);
      const year = matched ? matched[1] : String(new Date(h.at || Date.now()).getFullYear());
      if (!byYear.has(year)) byYear.set(year, []);
      byYear.get(year).push(h);
    }
    const cell = (h) => {
      const hTier = rankTierFromText(h.rank, h.rankTier);
      const src = rankAsset(hTier);
      const name = hTier > 0 ? A.rankLabel(hTier) : (h.rank || '未定级');
      const seasonText = h.seasonName || A.seasonLabel(h.season) || A.formatDate(h.at);
      return `<div class="rank-year-cell"><span>${esc(seasonText)}</span><div class="rank-year-badge">${src ? `<img src="${src}" alt=""/>` : ''}<strong>${esc(name)}</strong></div>${h.source === 'WeGame' ? '<span class="est-tag">WeGame</span>' : ''}</div>`;
    };
    $('#careerRankHistory').innerHTML = [...byYear.entries()].map(([year, rows]) => `<div class="rank-year-row"><div class="rank-year-label"><strong>${esc(year)}</strong><span>${rows.length} 条记录</span></div><div class="rank-year-track">${rows.map(cell).join('')}</div></div>`).join('');
  } else {
    $('#careerRankHistory').innerHTML = `<div style="padding:28px;text-align:center;color:var(--muted);font-size:11px">当前段位：<strong style="color:var(--text)">${esc(profile.rank || '未同步')}</strong>。每次同步战绩时会自动记录当前段位，形成历史档案。</div>`;
  }
}

const FONT_SCALES = ['small', 'normal', 'large', 'xlarge'];
// 设置弹窗未保存时的预览快照：关闭弹窗后据此还原主题与字号。
let settingsPreview = null;
function applyFontScale(scale) {
  const key = FONT_SCALES.includes(scale) ? scale : 'normal';
  document.body.classList.remove('font-small', 'font-large', 'font-xlarge');
  if (key !== 'normal') document.body.classList.add(`font-${key}`);
}

// 设置弹窗内改动主题/字号时立即生效，但不写盘；点保存才持久化。
function previewSettings() {
  if ($('#settingsModal').hidden) return;
  applyTheme({ theme: $('#modalSettingTheme').value, dark: state.data.themeDark });
  applyFontScale($('#modalSettingFontScale').value);
}

function updateReportStat() {
  const el = $('#reportStat');
  if (!el) return;
  const days = Number($('#reportRange')?.value ?? 180);
  const cutoff = days > 0 ? Date.now() - days * 86400000 : null;
  const matches = A.competitiveOnly(state.data.matches).filter((m) => {
    if (cutoff === null) return true;
    const t = Date.parse(m.startedAt);
    return Number.isFinite(t) && t >= cutoff;
  });
  const label = days === 0 ? '全部时间' : `近 ${days} 天`;
  el.textContent = `基于${label}的 ${matches.length} 场竞技对局`;
}

// 数据体积文案：以前每次渲染数据页都把 120 场全量序列化一遍只为算个 KB 数（约 28ms）。
// 对局数组的引用没换就不重算。
let matchesSizeCache = { ref: null, label: '' };
function matchesSizeLabel(matches) {
  if (matchesSizeCache.ref !== matches) {
    const size = new Blob([JSON.stringify(matches)]).size;
    matchesSizeCache = { ref: matches, label: `${(size / 1024).toFixed(1)} KB` };
  }
  return matchesSizeCache.label;
}

function renderDataPage() {
  $('#dataStat').textContent = `${state.data.matches.length} 场对局 · ${matchesSizeLabel(state.data.matches)}`;
  // 报告只统计时间范围内的竞技对局，统计文案跟着报告模块自己的筛选走。
  updateReportStat();
  const settings = state.data.settings || {};
  const compact = Boolean(settings.compactRows);
  $('#modalSettingCompact').checked = compact;
  $('#modalSettingMotion').checked = Boolean(settings.reduceMotion);
  $('#modalSettingRange').value = String(settings.defaultRange ?? 180);
  $('#modalSettingSyncDays').value = String(settings.syncDays ?? 180);
  $('#modalSettingSyncPages').value = String(settings.syncPages ?? 12);
  $('#modalSettingPageSize').value = String(settings.pageSize ?? 10);
  $('#modalSettingMode').value = settings.defaultMode || 'all';
  $('#modalSettingTheme').value = settings.theme || 'dark';
  const fontScale = FONT_SCALES.includes(settings.fontScale) ? settings.fontScale : 'normal';
  $('#modalSettingFontScale').value = fontScale;
  applyFontScale(fontScale);
  document.body.classList.toggle('compact', compact);
  document.body.classList.toggle('reduce-motion', Boolean(settings.reduceMotion));
}

// 「关于」页：版本号来自主进程 package.json，检查更新走 GitHub Releases。
let aboutInfo = { version: '', releasesUrl: 'https://github.com/peapirka/VALOSCOPE/releases/latest' };
let updateState = null;
let updateProgressBound = false;

async function loadAboutInfo() {
  try {
    if (api.getInfo) aboutInfo = await api.getInfo();
  } catch { /* 主进程未就绪时保留默认仓库地址 */ }
  const version = aboutInfo.version || '';
  $('#aboutVersion').textContent = version ? `v${version}` : '版本未知';
  $('#aboutCurrentVersion').textContent = version || '未知';
  const versionEl = $('.version');
  if (versionEl) versionEl.innerHTML = `v${version || '—'} <span>·</span> 非官方个人工具`;
}

function renderAbout() {
  const result = $('#updateResult');
  if (!result) return;
  const downloadButton = $('#downloadUpdateButton');
  if (downloadButton) downloadButton.disabled = false;
  if (!updateState) {
    result.textContent = '点击「检查更新」获取当前版本信息。';
    result.className = 'update-result';
    if (downloadButton) downloadButton.hidden = true;
    return;
  }
  if (updateState.error) {
    result.innerHTML = `检查失败：${esc(updateState.error)}。可前往 <a href="https://github.com/peapirka/VALOSCOPE/releases/latest" target="_blank" rel="noopener noreferrer">GitHub Releases</a> 手动查看。`;
    result.className = 'update-result warn';
    if (downloadButton) { downloadButton.hidden = false; downloadButton.textContent = '前往 Releases'; }
  } else if (updateState.hasUpdate) {
    result.innerHTML = `发现新版本 <strong>v${esc(updateState.latest)}</strong>${updateState.publishedAt ? ` · ${esc(A.formatDate(updateState.publishedAt))}` : ''}。点「下载并安装」在软件内获取官方安装包，下载完成后会打开安装程序并退出本软件。`;
    result.className = 'update-result has-update';
    if (downloadButton) { downloadButton.hidden = false; downloadButton.textContent = '下载并安装'; }
  } else if (updateState.latest && updateState.latest !== updateState.current) {
    // 本地是未发布的构建版本（高于 GitHub 发布）时，不能谎称 GitHub 的旧版是「最新版」。
    result.innerHTML = `当前安装版本 <strong>v${esc(updateState.current)}</strong> 高于 GitHub 发布版 <strong>v${esc(updateState.latest)}</strong>（本地构建领先发布）。可前往 Releases 查看已发布版本。`;
    result.className = 'update-result ok';
    if (downloadButton) { downloadButton.hidden = false; downloadButton.textContent = '前往 Releases'; }
  } else {
    result.innerHTML = `当前已是最新版本 <strong>v${esc(updateState.latest || updateState.current)}</strong>。`;
    result.className = 'update-result ok';
    if (downloadButton) downloadButton.hidden = true;
  }
}

async function checkUpdate() {
  const button = $('#checkUpdateButton');
  const result = $('#updateResult');
  if (!button || !result) return;
  button.disabled = true;
  button.textContent = '检查中…';
  result.textContent = '正在连接 GitHub…';
  result.className = 'update-result';
  try {
    updateState = await api.checkUpdate();
  } catch (error) {
    updateState = { error: error.message || '检查失败', hasUpdate: false, url: aboutInfo.releasesUrl };
  }
  button.disabled = false;
  button.textContent = '检查更新';
  renderAbout();
}

async function downloadUpdate() {
  const button = $('#downloadUpdateButton');
  const result = $('#updateResult');
  if (!button || !result || !updateState?.downloadUrl) return;
  if (!updateProgressBound && typeof api.onUpdateProgress === 'function') {
    api.onUpdateProgress((progress) => {
      const label = progress?.percent !== null && progress?.percent !== undefined
        ? `${progress.percent}%`
        : `${Math.round((Number(progress?.received) || 0) / 1024)} KB`;
      if (button && !button.hidden) button.textContent = `下载中 ${label}`;
      if (result) result.textContent = `正在下载官方安装包… ${label}`;
    });
    updateProgressBound = true;
  }
  button.disabled = true;
  button.textContent = '准备下载…';
  result.textContent = '正在连接 GitHub 下载安装包…';
  result.className = 'update-result';
  try {
    const outcome = await api.downloadUpdate({
      downloadUrl: updateState.downloadUrl,
      downloadName: updateState.downloadName || '',
    });
    if (outcome?.simulated) {
      result.textContent = '软件内更新入口已就绪（冒烟模式未真正下载）。';
      button.textContent = '下载并安装';
      button.disabled = false;
      return;
    }
    result.textContent = '安装包已下载，正在打开安装程序，本软件即将退出…';
    button.textContent = '正在安装…';
  } catch (error) {
    result.textContent = `下载失败：${error.message || error}。可前往 GitHub Releases 手动下载。`;
    result.className = 'update-result warn';
    button.textContent = '下载并安装';
    button.disabled = false;
  }
}

// ===== 深度复盘（BETA）=====
// 页面只做取数与渲染，所有判定在 core/deep.js 里（纯函数、有单测）。
// 明确不渲染的区块：买枪/经济装备拆分、包点与出生点归属、逐场 KAST 真值——
// 接口没有这些字段，宁可空着也不编。

function deepState() {
  if (!state.deep) state.deep = { scope: 20, map: 'all', agent: 'all', matchId: null };
  return state.deep;
}

function deepLib() {
  const lib = window.ValoDeep;
  if (!lib) throw new Error('深度复盘模块未加载，请重启应用。');
  return lib;
}

function deepLookups() {
  const agents = state.assets.agents || [];
  const byUuid = new Map();
  for (const a of agents) byUuid.set(String(a.uuid || '').toLowerCase(), a);
  const weapons = state.assets.weapons || {};
  const weaponMap = new Map();
  Object.keys(weapons).forEach((key) => weaponMap.set(String(key).toLowerCase(), weapons[key]));
  return {
    agentOf: (id) => {
      const hit = byUuid.get(String(id || '').toLowerCase());
      return hit ? hit.displayName : null;
    },
    roleOf: (name) => {
      const hit = agents.find((a) => a.displayName === name);
      return hit && hit.role ? hit.role.displayName : null;
    },
    weaponOf: (id) => {
      const key = String(id || '').toLowerCase();
      if (weaponMap.has(key)) return weaponMap.get(key);
      return key === 'ultimate' ? '终极技能' : null;
    },
  };
}

function deepCompetitive() {
  return (state.data.matches || []).filter((m) => m.mode === 'competitive');
}

function deepMatches() {
  const f = deepState();
  let rows = deepCompetitive();
  if (f.map !== 'all') rows = rows.filter((m) => m.map === f.map);
  if (f.agent !== 'all') rows = rows.filter((m) => m.agent === f.agent);
  if (f.scope > 0) rows = rows.slice(0, f.scope);
  return rows;
}

function deepOptions(rows) {
  const scoped = rows || deepMatches();
  return {
    ...deepLookups(),
    subject: state.data.profile?.subject || scoped[0]?.subject || '',
    tier: state.data.profile?.rankTier ?? scoped[0]?.tier ?? null,
  };
}

// 深度复盘取数与聚合缓存：同一份数据 + 同一组筛选条件下，一次重绘里
// analyze() 会被 renderDeep 与 renderDeepReview 各算一遍（约 18ms ×2），
// 点击目标、导出时还会再算。这里按「数据版本 + 筛选条件」缓存，筛选一变自然失效。
let deepCache = { key: '', rows: [], opts: null, view: null };
function deepCacheKey() {
  const f = deepState();
  const profile = state.data.profile || {};
  return [dataVersion, f.map, f.agent, f.scope, profile.subject || '', profile.rankTier ?? ''].join('|');
}
function deepRowsCached() {
  const key = deepCacheKey();
  if (deepCache.key !== key) {
    const rows = deepMatches();
    deepCache = { key, rows, opts: deepOptions(rows), view: null };
  }
  return deepCache.rows;
}
function deepViewCached() {
  deepRowsCached();
  if (!deepCache.view) deepCache.view = deepLib().analyze(deepCache.rows, deepCache.opts);
  return deepCache.view;
}

const DEEP_RESULT_LABELS = {
  Eliminated: '团灭',
  'Bomb defused': '拆包',
  'Bomb detonated': '下包',
  'Round timer expired': '时间到',
};

const DEEP_TAG_LABELS = {
  pistol: '手枪局',
  teamFirstKill: '首杀（队）',
  firstKillSelf: '本人首杀',
  firstDeathSelf: '本人首死',
  advantageLost: '人数领先被翻',
  comeback: '落后翻盘',
  clutch: '残局拿下',
  thrown: '被残局翻',
};

function renderDeepFilters() {
  const f = deepState();
  const rows = deepCompetitive();
  const maps = [...new Set(rows.map((m) => m.map).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh'));
  const agents = [...new Set(rows.map((m) => m.agent).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh'));
  const mapSelect = $('#deepMapFilter');
  const agentSelect = $('#deepAgentFilter');
  if (mapSelect) {
    mapSelect.innerHTML = `<option value="all">全部地图</option>${maps.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join('')}`;
    mapSelect.value = maps.includes(f.map) ? f.map : 'all';
    f.map = mapSelect.value;
  }
  if (agentSelect) {
    agentSelect.innerHTML = `<option value="all">全部英雄</option>${agents.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join('')}`;
    agentSelect.value = agents.includes(f.agent) ? f.agent : 'all';
    f.agent = agentSelect.value;
  }
  const scope = $('#deepScope');
  if (scope) scope.value = String(f.scope);
}

function deepBar(value, max, tone = 'cyan') {
  const span = Number(max) > 0 ? Math.max(0, Math.min(100, (Number(value) / Number(max)) * 100)) : 0;
  return `<span class="deep-meter"><i class="deep-meter-${tone}" style="width:${span.toFixed(1)}%"></i></span>`;
}

function deepRow(label, value, max, note = '', tone = 'cyan') {
  return `<div class="deep-row"><span class="deep-row-label">${esc(label)}</span>${deepBar(value, max, tone)}<b>${esc(value)}</b><span class="deep-row-note">${esc(note)}</span></div>`;
}

function renderDeepContact(view) {
  const body = $('#deepContactBody');
  if (!body) return;
  const fc = view.firstContact;
  const sides = view.sides;
  if (!view.samples.rounds) {
    body.innerHTML = `<p class="deep-empty">还没有逐回合数据。竞技对局同步成功后会带上逐回合攻守与击杀事件。</p>`;
    return;
  }
  const pct = (v) => (typeof v === 'number' && Number.isFinite(v) ? `${v.toFixed(1)}%` : '—');
  const num1 = (v) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(2) : '—');
  body.innerHTML = `
    <div class="deep-kpis">
      <div class="deep-kpi"><span>首杀率</span><b>${pct(fc.fkRate)}</b><i>${fc.fk} 次 / ${fc.rounds} 回合</i></div>
      <div class="deep-kpi"><span>首死率</span><b>${pct(fc.fdRate)}</b><i>${fc.fd} 次首死</i></div>
      <div class="deep-kpi"><span>首杀差</span><b class="${fc.diff >= 0 ? 'up' : 'down'}">${fc.diff >= 0 ? '+' : ''}${fc.diff}</b><i>首杀 − 首死</i></div>
      <div class="deep-kpi"><span>首杀后胜率</span><b>${pct(fc.winAfterFk)}</b><i>${fc.fkSamples} 个首杀回合</i></div>
    </div>
    <div class="deep-sides">
      <div class="deep-side-col">
        <h4>进攻 <span>${sides.attack.rounds} 回合</span></h4>
        <div class="deep-side-line"><b>${pct(sides.attack.winRate)}</b><span>胜率</span></div>
        <div class="deep-side-line"><b>${num1(sides.attack.kpr)}</b><span>每回合击杀</span></div>
        <div class="deep-side-line"><b>${num1(sides.attack.adr)}</b><span>ADR</span></div>
        <div class="deep-side-line"><b>${pct(sides.attack.fdRate)}</b><span>首死率</span></div>
      </div>
      <div class="deep-side-col">
        <h4>防守 <span>${sides.defense.rounds} 回合</span></h4>
        <div class="deep-side-line"><b>${pct(sides.defense.winRate)}</b><span>胜率</span></div>
        <div class="deep-side-line"><b>${num1(sides.defense.kpr)}</b><span>每回合击杀</span></div>
        <div class="deep-side-line"><b>${num1(sides.defense.adr)}</b><span>ADR</span></div>
        <div class="deep-side-line"><b>${pct(sides.defense.fdRate)}</b><span>首死率</span></div>
      </div>
    </div>`;
  const flag = $('#deepContactFlag');
  if (flag) flag.textContent = `${view.samples.matches} 场 / ${view.samples.rounds} 回合`;
}

function renderDeepDeaths(view) {
  const body = $('#deepDeathBody');
  if (!body) return;
  const deaths = view.deaths;
  if (!deaths.total) {
    body.innerHTML = `<p class="deep-empty">还没有击杀事件，无法做死因分析。</p>`;
    return;
  }
  const types = deaths.byType.filter((t) => t.count > 0);
  const typeTones = { traded: 'good', duel: 'red', refrag: 'warn', wasted: 'red', unknown: 'muted' };
  const typeRows = types.map((t) => `<div class="deep-row">
      <span class="deep-row-label tone-${typeTones[t.key] || 'muted'}" title="${esc(t.hint || t.label)}">${esc(t.label)}</span>
      ${deepBar(t.share || 0, 100, typeTones[t.key] === 'good' ? 'green' : t.key === 'refrag' ? 'gold' : 'red')}
      <b>${t.count}</b><span class="deep-row-note">${t.share === null ? '—' : `${t.share.toFixed(1)}%`}</span>
    </div>`).join('');
  const weaponRows = deaths.byWeapon.slice(0, 5).map((w) => deepRow(w.name, w.count, deaths.byWeapon[0].count, `${(w.share || 0).toFixed(1)}%`, 'red')).join('');
  const oppRows = deaths.byOpponent.slice(0, 5).map((o) => deepRow(o.agent, o.count, deaths.byOpponent[0].count, `${(o.share || 0).toFixed(1)}%`, 'gold')).join('');
  const phaseRows = deaths.byPhase.map((p) => deepRow(p.label, p.count, deaths.total, `${(p.share || 0).toFixed(1)}%`, 'cyan')).join('');
  body.innerHTML = `
    <div class="deep-block">
      <h4>四类死亡 <span>${deaths.total} 次阵亡 · Trade ${deaths.tradeRate === null ? '—' : `${deaths.tradeRate.toFixed(1)}%`}</span></h4>
      ${typeRows || '<p class="deep-empty">缺少队伍信息，无法分类。</p>'}
      <p class="deep-hint">分类是启发式规则：先看是否被队友换掉，再看是否已是最后一人，最后才按首死距离判定。</p>
    </div>
    <div class="deep-block-pair">
      <div class="deep-block"><h4>被什么打死</h4>${weaponRows}</div>
      <div class="deep-block"><h4>死在谁手上</h4>${oppRows}</div>
    </div>
    <div class="deep-block"><h4>死亡阶段</h4>${phaseRows}</div>`;
}

function renderDeepLineup(view) {
  const body = $('#deepLineupBody');
  if (!body) return;
  const lineup = view.lineup;
  if (!lineup.roles.length) {
    body.innerHTML = `<p class="deep-empty">还没有阵容数据。</p>`;
    return;
  }
  const roleRows = lineup.roles.map((r) => deepRow(r.role, r.count, Math.max(1, lineup.roles[0].count), `${Math.round(r.winRate)}% 胜率`, 'cyan')).join('');
  const compRows = lineup.comps.length
    ? lineup.comps.map((c) => `<div class="deep-comp"><span>${esc(c.key)}</span><b>${c.count} 场</b><i>${Math.round(c.winRate)}%</i></div>`).join('')
    : '<p class="deep-hint">没有重复出现过的阵容组合（每场阵容都不同），组合胜率暂无可比样本。</p>';
  const enemyRows = lineup.enemies.slice(0, 6).map((e) => deepRow(e.agent, e.count, lineup.enemies[0].count, `${Math.round(e.winRate)}% 胜率`, 'gold')).join('');
  body.innerHTML = `
    <div class="deep-block"><h4>我打的位置 <span>每个位置几场、赢几场</span></h4>${roleRows}</div>
    <div class="deep-block"><h4>固定阵容 <span>至少 2 场</span></h4>${compRows}</div>
    <div class="deep-block"><h4>对面选什么英雄</h4>${enemyRows}</div>`;
  const flag = $('#deepLineupFlag');
  if (flag) flag.textContent = view.tierLabel || '';
}

function renderDeepPeer(view) {
  const body = $('#deepPeerBody');
  if (!body) return;
  const peer = view.peer;
  const rows = peer.items.map((item) => {
    const value = item.value === null ? '—' : item.unit === '%' ? `${item.value.toFixed(1)}%` : item.value.toFixed(2);
    const pctText = item.percentile === null ? '样本不足' : `超过 ${Math.round(item.percentile)}%`;
    return `<div class="deep-peer-row">
        <span class="deep-peer-label">${esc(item.label)}</span>
        <b>${value}</b>
        ${deepBar(item.percentile || 0, 100, 'cyan')}
        <span class="deep-peer-rank">${pctText}</span>
      </div>`;
  }).join('');
  body.innerHTML = `
    <div class="deep-peer-head"><b>${esc(peer.tierLabel)}</b><span>样本池 ${peer.poolRows} 行 · 你自己 ${peer.ownRows} 行</span></div>
    ${rows}
    <p class="deep-hint">样本来自你实际匹配到的十人数据，按段位分组，不是官方全服百分位；样本少于 5 行不给百分位。</p>`;
  const flag = $('#deepPeerFlag');
  if (flag) flag.textContent = `${peer.tierLabel}`;
}

function renderDeepReview() {
  const lib = deepLib();
  const rows = deepRowsCached();
  const opts = deepCache.opts || deepOptions(rows);
  const select = $('#deepMatchSelect');
  const meta = $('#deepReviewMeta');
  const diagnosis = $('#deepDiagnosis');
  const timeline = $('#deepTimeline');
  const deathTable = $('#deepDeathTable');
  if (!select || !meta || !diagnosis || !timeline || !deathTable) return;

  if (!rows.length) {
    select.innerHTML = '<option>暂无竞技对局</option>';
    meta.textContent = '—';
    diagnosis.innerHTML = '';
    timeline.innerHTML = '<p class="deep-empty">没有可复盘的竞技对局。</p>';
    deathTable.innerHTML = '';
    return;
  }

  const f = deepState();
  if (!rows.some((m) => m.id === f.matchId)) f.matchId = rows[0].id;
  const current = rows.find((m) => m.id === f.matchId) || rows[0];
  select.innerHTML = rows.map((m) => {
    const score = `${m.roundsWon ?? '-'}:${m.roundsLost ?? '-'}`;
    const label = `${m.map || '未知地图'} · ${m.agent || '英雄未知'} · ${score} · ${(m.startedAt || '').slice(5, 10)}`;
    return `<option value="${esc(m.id)}"${m.id === current.id ? ' selected' : ''}>${esc(label)}</option>`;
  }).join('');

  const won = String(current.outcome || '').toLowerCase() === 'win';
  meta.textContent = `${current.map || '未知地图'} · ${current.agent || '英雄未知'} · ${current.roundsWon ?? '-'}:${current.roundsLost ?? '-'} ${won ? '胜利' : '失利'} · ${current.duration ? `${Math.round(Number(current.duration) / 60)} 分钟` : '时长未知'}`;

  const tl = lib.buildTimeline(current, opts);
  const diag = lib.diagnose(current, tl);
  diagnosis.innerHTML = `<h4>${esc(diag.headline)}</h4>${diag.findings.map((item) => `
      <div class="deep-finding tone-${item.tone}">
        <div class="deep-finding-head"><strong>${esc(item.title)}</strong>${item.rounds.length ? `<span class="deep-finding-rounds">${item.rounds.map((r) => `<button class="deep-round-chip" data-jump-round="${r}">R${r}</button>`).join('')}</span>` : ''}</div>
        <p>${esc(item.text)}</p>
      </div>`).join('')}`;

  timeline.innerHTML = tl.rounds.map((round) => {
    const tags = round.tags.filter((t) => t !== 'pistol' || round.tags.includes('pistol'))
      .map((t) => `<span class="deep-tag tag-${t}">${DEEP_TAG_LABELS[t] || t}</span>`).join('');
    const alive = round.endedOurs === null ? '' : `<span class="deep-alive">${round.endedOurs} : ${round.endedTheirs}</span>`;
    return `<div class="deep-round ${round.win ? 'win' : 'loss'}" data-round="${round.round}">
        <div class="deep-round-top"><b>R${round.round}</b><span class="deep-round-side">${round.side === 'attack' ? '进攻' : '防守'}</span><span class="deep-round-result">${esc(DEEP_RESULT_LABELS[round.result] || round.result || '—')}</span>${alive}</div>
        <div class="deep-round-tags">${tags}</div>
      </div>`;
  }).join('');

  const deaths = lib.deathProfile(current, opts);
  deathTable.innerHTML = deaths.deaths.length ? `<h4>本场阵亡明细 <span>${deaths.total} 次</span></h4>
      <div class="deep-death-table">
        <div class="deep-death-row head"><span>回合</span><span>武器</span><span>距离</span><span>凶手</span><span>分类</span></div>
        ${deaths.deaths.map((d) => `<div class="deep-death-row">
          <span>R${d.round}</span><span>${esc(d.weapon || '未知')}</span><span>${esc(d.range)}</span>
          <span>${esc(d.killerAgent || d.killer || '—')}</span>
          <span class="tone-${d.type === 'traded' ? 'good' : d.type === 'refrag' ? 'warn' : d.type === 'unknown' ? 'muted' : 'bad'}">${esc(lib.deathTypeLabel(d.type))}${d.tradeDelay !== null && d.traded ? ` · ${d.tradeDelay}s` : ''}</span>
        </div>`).join('')}
      </div>` : '<p class="deep-empty">这场没有击杀事件明细。</p>';
}

function deepSavedTargets() {
  const list = state.data.settings?.deepTargets;
  return Array.isArray(list) ? list.filter((t) => t && t.key) : [];
}

async function saveDeepTargets(next) {
  try {
    const settings = await api.saveSettings({ deepTargets: next });
    state.data.settings = { ...(state.data.settings || {}), ...settings };
    renderDeep();
    toast('目标已保存。');
  } catch (error) {
    toast(error.message || '目标保存失败。', 'error');
  }
}

function renderDeepTargets(view) {
  const body = $('#deepTargetBody');
  if (!body) return;
  const lib = deepLib();
  const rows = deepRowsCached();
  const opts = deepCache.opts || deepOptions(rows);
  const saved = deepSavedTargets();
  const evaluated = lib.evaluateTargets(saved, rows, opts);
  const suggestions = view.targets || [];
  const savedKeys = new Set(saved.map((t) => t.key));

  const statusText = { reached: '已达标', improving: '在改善', behind: '未见改善', pending: '样本不足' };
  const tracked = evaluated.length ? evaluated.map((t) => `
      <div class="deep-target-row status-${t.status}">
        <div class="deep-target-main"><strong>${esc(t.label)}</strong><span>${t.base === null ? '—' : t.base} → 目标 ${t.goal}${esc(t.unit || '')}</span></div>
        <div class="deep-target-now">当前 <b>${t.current === null ? '—' : t.current}${esc(t.unit || '')}</b></div>
        <div class="deep-target-status">${statusText[t.status] || t.status}</div>
        <button class="text-button" data-remove-target="${esc(t.key)}">移除</button>
      </div>`).join('') : '<p class="deep-hint">还没有设定目标。点下面的建议右侧「设为目标」，下一场打完就能看到是否改善。</p>';

  const suggestionRows = suggestions.map((t) => `
      <div class="deep-suggest-row">
        <div><strong>${esc(t.label)}</strong><span>${t.current}${esc(t.unit || '')} → ${t.goal}${esc(t.unit || '')}</span></div>
        <p>${esc(t.why)}</p>
        <button class="button ghost" data-add-target="${esc(t.key)}"${savedKeys.has(t.key) ? ' disabled' : ''}>${savedKeys.has(t.key) ? '已设定' : '设为目标'}</button>
      </div>`).join('');

  body.innerHTML = `
    <div class="deep-target-tracked">${tracked}</div>
    <h4 class="deep-target-sub">系统建议 <span>依据当前 ${view.samples.matches} 场竞技</span></h4>
    ${suggestionRows || '<p class="deep-hint">当前数据没有触发任何建议阈值，说明各项指标都在合理区间。</p>'}`;

  const flag = $('#deepTargetFlag');
  if (flag) flag.textContent = saved.length ? `已跟踪 ${saved.length} 个` : '未设定';
}

function renderDeepNote(view) {
  const note = $('#deepNote');
  if (!note) return;
  note.innerHTML = `口径说明：<b>回合与击杀</b>来自 WeGame 逐回合接口，<code>gametime</code> 是整场累计毫秒，所以「死亡阶段」写成「首杀后 X 秒」而不是回合第几秒；`
    + `<b>首杀/首死/Trade</b> 全部从击杀事件派生，与报告里的 RPI 同一口径；`
    + `<b>四类死亡</b>与<b>翻盘判定</b>是启发式规则（可点回具体回合核对），不是官方标注；`
    + `<b>同段位分位</b>用的是你打过的对局里的十人样本（当前池 ${view.peer.poolRows} 行），不是官方全服百分位；`
    + `接口没有<b>买枪与经济状态</b>、<b>包点与出生点归属</b>、<b>单场 KAST 真值</b>，所以这三项不做，也不估算。`;
}

function renderDeep() {
  if (state.page !== 'deep' && !$('#page-deep')) return;
  try {
    renderDeepFilters();
    const rows = deepRowsCached();
    const view = deepViewCached();
    const samples = $('#deepSamples');
    if (samples) {
      samples.textContent = rows.length
        ? `${rows.length} 场 · ${view.samples.rounds} 回合 · ${view.tierLabel}`
        : '暂无竞技对局';
    }
    renderDeepContact(view);
    renderDeepDeaths(view);
    renderDeepLineup(view);
    renderDeepPeer(view);
    renderDeepReview();
    renderDeepTargets(view);
    renderDeepNote(view);
    hydrateIcons($('#page-deep') || document);
  } catch (error) {
    const body = $('#deepDiagnosis');
    if (body) body.innerHTML = `<p class="deep-empty">深度复盘渲染失败：${esc(error.message || error)}</p>`;
  }
}

async function exportDeepData() {
  try {
    const lib = deepLib();
    const rows = deepRowsCached();
    if (!rows.length) { toast('还没有竞技对局可导出。', 'error'); return; }
    const opts = deepCache.opts || deepOptions(rows);
    const view = deepViewCached();
    const payload = {
      app: 'VALOSCOPE',
      kind: 'deep-analysis',
      version: 1,
      exportedAt: new Date().toISOString(),
      scope: { ...deepState() },
      analysis: view,
      targets: lib.evaluateTargets(deepSavedTargets(), rows, opts),
      matches: rows.map((m) => ({
        id: m.id,
        map: m.map,
        agent: m.agent,
        outcome: m.outcome,
        roundsWon: m.roundsWon,
        roundsLost: m.roundsLost,
        roundLog: m.roundLog || [],
        killEvents: m.killEvents || [],
        scoreboard: m.scoreboard || [],
      })),
      limitations: [
        '接口未提供买枪与经济状态，因此没有 ECO / 半起 / 长枪局的拆分',
        '接口未提供包点与出生点归属，战术统计按地图区域与坐标做',
        '单场 KAST 字段恒为 0，属占位值，不用于逐场分析',
        '四类死亡与翻盘判定为启发式规则，可由 roundLog 复核',
      ],
    };
    const result = await api.exportDeep(payload);
    if (!result.canceled) toast(`已导出 ${rows.length} 场复盘数据。`);
  } catch (error) {
    toast(error.message || '导出失败。', 'error');
  }
}

function bindDeepEvents() {
  const scope = $('#deepScope');
  if (scope) {
    scope.addEventListener('change', () => {
      deepState().scope = Number(scope.value) || 0;
      deepState().matchId = null;
      renderDeep();
    });
  }
  const mapSelect = $('#deepMapFilter');
  if (mapSelect) {
    mapSelect.addEventListener('change', () => {
      deepState().map = mapSelect.value;
      deepState().matchId = null;
      renderDeep();
    });
  }
  const agentSelect = $('#deepAgentFilter');
  if (agentSelect) {
    agentSelect.addEventListener('change', () => {
      deepState().agent = agentSelect.value;
      deepState().matchId = null;
      renderDeep();
    });
  }
  const matchSelect = $('#deepMatchSelect');
  if (matchSelect) {
    matchSelect.addEventListener('change', () => {
      deepState().matchId = matchSelect.value;
      renderDeepReview();
    });
  }
  const exportButton = $('#deepExportButton');
  if (exportButton) exportButton.addEventListener('click', exportDeepData);

  const page = $('#page-deep');
  if (!page) return;
  page.addEventListener('click', async (event) => {
    const jump = event.target.closest('[data-jump-round]');
    if (jump) {
      const round = jump.getAttribute('data-jump-round');
      $$('.deep-round', page).forEach((el) => el.classList.toggle('active', el.getAttribute('data-round') === round));
      const target = $(`.deep-round[data-round="${round}"]`, page);
      if (target) target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }
    const add = event.target.closest('[data-add-target]');
    if (add) {
      const key = add.getAttribute('data-add-target');
      const view = deepViewCached();
      const suggestion = (view.targets || []).find((t) => t.key === key);
      if (!suggestion) return;
      const next = deepSavedTargets().filter((t) => t.key !== key);
      next.push({
        key: suggestion.key,
        label: suggestion.label,
        unit: suggestion.unit,
        base: suggestion.current,
        goal: suggestion.goal,
        direction: suggestion.direction,
        createdAt: Date.now(),
      });
      await saveDeepTargets(next);
      return;
    }
    const remove = event.target.closest('[data-remove-target]');
    if (remove) {
      const key = remove.getAttribute('data-remove-target');
      await saveDeepTargets(deepSavedTargets().filter((t) => t.key !== key));
    }
  });
}

function switchPage(page) {
  if (!PAGE_META[page]) return;
  state.page = page;
  const [eyebrow, title, description] = PAGE_META[page];
  $('#pageEyebrow').textContent = eyebrow;
  $('#pageTitle').textContent = title;
  $('#pageDescription').textContent = description;
  $$('.nav-item[data-page]').forEach((el) => el.classList.toggle('active', el.dataset.page === page));
  $$('.page').forEach((el) => {
    el.hidden = el.id !== `page-${page}`;
    el.classList.remove('page-enter');
  });
  const activePage = $(`#page-${page}`);
  if (activePage && !state.data.settings?.reduceMotion) requestAnimationFrame(() => activePage.classList.add('page-enter'));
  renderPage(page);
  // 数据管理页、生涯档案页不需要顶部战绩筛选栏；其余页面按是否有数据决定显隐。
  // 生涯页的赛幕筛选已移进「全赛幕生涯」卡片，顶部筛选栏整条隐藏。
  // 生涯页已有专属的「同步全赛幕与对局」按钮，隐藏顶栏重复的「同步战绩」。
  const topSync = $('#syncButton');
  if (topSync) topSync.hidden = page === 'career';
  const bar = $('#filterBar');
  if (bar) bar.hidden = page === 'data' || page === 'career' || page === 'about' || page === 'deep' || page === 'replay' || !state.data.matches.length;
  $('.main').scrollTo({ top: 0, behavior: 'smooth' });
}

function openModal(id) {
  const modal = document.getElementById(id);
  modal.hidden = false;
  if (id === 'settingsModal') {
    const settings = state.data.settings || {};
    settingsPreview = {
      theme: settings.theme || 'dark',
      themeDark: state.data.themeDark,
      fontScale: FONT_SCALES.includes(settings.fontScale) ? settings.fontScale : 'normal',
    };
  }
  // 强制一次重排后再加 .open，避免后台窗口的 rAF 被节流导致弹窗无入场动画。
  void modal.offsetWidth;
  modal.classList.add('open');
}

function closeModal(id) {
  const modal = document.getElementById(id);
  modal.classList.remove('open');
  modal.hidden = true;
  if (id === 'settingsModal' && settingsPreview) {
    // 未点保存就关闭：把主题和字号还原到打开弹窗前的状态。
    const { theme, themeDark, fontScale } = settingsPreview;
    settingsPreview = null;
    applyTheme({ theme, dark: themeDark });
    applyFontScale(fontScale);
  }
  if (id === 'matchDrawer') {
    // 关闭后复位宽屏，下次打开从默认宽度开始。
    const drawer = modal.querySelector('.match-drawer');
    drawer?.classList.remove('wide');
    const expand = document.getElementById('drawerExpandButton');
    if (expand) expand.textContent = '宽屏';
  }
}

// ---- WeGame 全赛幕授权与同步（唯一登录方式）----
let wegameProvider = 'wechat';
let wegameQrGeneration = 0;

function setWegameProvider(provider) {
  const next = provider === 'qq' ? 'qq' : 'wechat';
  // 重复点击同一个 tab 不应重启二维码，否则会把正在扫的会话取消掉。
  if (next === wegameProvider && !$('#wegameLoginModal').hidden) return;
  wegameProvider = next;
  const name = wegameProvider === 'qq' ? 'QQ' : '微信';
  $$('[data-wegame-provider]').forEach((button) => {
    const active = button.dataset.wegameProvider === wegameProvider;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
  });
  const iconName = wegameProvider === 'qq' ? 'qq' : 'wechat';
  $('#wegameQrPlaceholder').innerHTML = `${icon(iconName)}<span>正在获取${name}二维码…</span>`;
  $('#wegameLoginSubtitle').textContent = `已选${name}扫码，在手机上确认 WeGame 网页登录。`;
  if (!$('#wegameLoginModal').hidden) startWegameQr();
}

function openWegameLogin() {
  // 弹窗已打开时不要再起一路扫码，避免两路会话互相 abort。
  if (!$('#wegameLoginModal').hidden) return;
  const expired = Boolean(state.data.wegameCredential?.expired);
  $('#wegameLoginTitle').textContent = expired ? '重新授权 WeGame' : '扫码连接 WeGame';
  $('#wegameLoginWarning').hidden = true;
  $('#wegameQrImage').hidden = true;
  $('#wegameQrPlaceholder').hidden = false;
  const iconName = wegameProvider === 'qq' ? 'qq' : 'wechat';
  $('#wegameQrPlaceholder').innerHTML = `${icon(iconName)}<span>正在获取二维码…</span>`;
  $('#wegameQrStatus').innerHTML = '<span class="spinner"></span><span>正在连接 WeGame</span>';
  openModal('wegameLoginModal');
  startWegameQr();
}

async function startWegameQr() {
  const generation = ++wegameQrGeneration;
  const connectBtn = $('#wegameConnectBtn');
  connectBtn.disabled = true;
  // 切换 provider 时中止上一次轮询；旧会话的回调一律忽略，不能覆盖新二维码。
  try { await api.wegameCancelQr(); } catch {}
  if (generation !== wegameQrGeneration) return;
  try {
    const stateResult = await api.wegameStartQr({ provider: wegameProvider });
    if (generation !== wegameQrGeneration || stateResult?.cancelled) return;
    if (stateResult?.wegameCredential?.linked) {
      setState(stateResult);
      $('#wegameLoginTitle').textContent = '扫码连接 WeGame';
      closeModal('wegameLoginModal');
      toast('WeGame 已连接，正在同步全赛幕…');
      await syncWegameCareer();
    }
  } catch (error) {
    if (generation !== wegameQrGeneration) return;
    $('#wegameQrPlaceholder').innerHTML = `${icon('alert')}<span>二维码获取失败</span>`;
    $('#wegameQrStatus').innerHTML = `<span style="color:#ff7a86">${esc(error.message || '请稍后重试')}</span>`;
    $('#wegameLoginWarning').textContent = error.message || '连接失败，请稍后重试。';
    $('#wegameLoginWarning').hidden = false;
  } finally {
    if (generation === wegameQrGeneration) connectBtn.disabled = false;
  }
}

async function cancelWegameQr() {
  wegameQrGeneration += 1;
  try { await api.wegameCancelQr(); } catch {}
  closeModal('wegameLoginModal');
}

// 数据管理页的 WeGame 卡片：它和生涯页是两套 DOM，必须各自维护状态。
// 之前这张卡片的按钮永远写死「扫码连接 WeGame」，过期后用户根本看不出该点哪里。
function renderDataWegameCard(errorMessage = '') {
  const connect = $('#dataWegameConnect');
  if (!connect) return;
  const sync = $('#dataWegameSync');
  const disconnect = $('#dataWegameDisconnect');
  const status = $('#dataWegameStatus');
  const linked = Boolean(state.data.wegameCredential?.linked);
  const expired = Boolean(state.data.wegameCredential?.expired);
  connect.textContent = linked ? '重新扫码授权' : '扫码连接 WeGame';
  if (sync) sync.hidden = !linked;
  if (disconnect) disconnect.hidden = !linked;
  if (status) {
    const text = errorMessage
      ? `${errorMessage} · 点「重新扫码授权」恢复同步，已存战绩不会丢失。`
      : !linked ? '尚未连接 WeGame。'
        : expired ? '票据已过期，点「重新扫码授权」覆盖旧票据即可，已同步数据保留。'
          : '已连接 · 票据有效，也可随时重新扫码换号。';
    status.textContent = text;
    status.classList.toggle('warn', Boolean(errorMessage) || (linked && expired));
  }
}

// 服务端判票据失效时，把本地状态也切成过期。
// 只靠主进程推送不够：用户点的可能就是这次同步，本地必须先自洽地露出入口。
function markWegameExpiredLocally(errorMessage) {
  const current = state.data.wegameCredential || {};
  state.data = {
    ...state.data,
    wegameCredential: { ...current, linked: true, expired: true },
  };
  renderWegameSection();
  renderDataWegameCard(errorMessage);
}

async function syncWegameCareer() {
  if (state.wegameSyncing) return;
  if (!state.data.wegameCredential?.linked) {
    openWegameLogin();
    return;
  }
  if (state.data.wegameCredential.expired) {
    notifyWegameExpired();
    return;
  }
  state.wegameSyncing = true;
  const progress = $('#wegameProgress');
  progress.hidden = false;
  progress.textContent = '正在读取赛幕列表…';
  $('#wegameSyncBtn').disabled = true;
  try {
    const next = await api.wegameSyncCareer();
    if (next) setState(next);
    // WeGame 一个码同时拉对局明细：竞技列表 + 逐回合攻守 + 十人记分板。
    // 单场 KAST / 每武器爆头率 WeGame 不给真值，界面显示「—」，不估算。
    progress.textContent = '正在读取竞技对局与逐回合明细…';
    const battles = await api.wegameSyncBattles();
    if (battles) setState(battles);
    toast(`全赛幕生涯已同步 · 本次 ${battles?.synced ?? 0} 场，本地累计 ${battles?.matches?.length ?? 0} 场`);
  } catch (error) {
    const message = error.message || '同步失败';
    if (isWegameReloginMessage(message)) {
      markWegameExpiredLocally(message);
      // 生涯页的进度条就在同步按钮下方；数据页则由卡片状态行 + 按钮承担入口。
      // 右下角 toast 再给一次，用户在任意页面点同步都能立刻恢复。
      progress.hidden = false;
      progress.innerHTML = `<span class="sync-error">${esc(message)}</span><button class="button primary small" type="button" data-progress-relogin>重新扫码</button>`;
      progress.querySelector('[data-progress-relogin]')
        ?.addEventListener('click', () => openWegameLogin());
      notifyWegameExpired();
    } else {
      progress.innerHTML = `<span class="sync-error">${esc(message)}</span>`;
      toast(message, 'warning');
    }
  } finally {
    state.wegameSyncing = false;
    $('#wegameSyncBtn').disabled = false;
    // 带重新扫码按钮的错误要留住，直到用户处理，不能 3.5 秒后自行消失。
    setTimeout(() => {
      if (!progress.querySelector('[data-progress-relogin]')) progress.hidden = true;
    }, 3500);
  }
}

function disconnectWegame() {
  confirmAction({
    title: '断开 WeGame 授权',
    text: '只清除本机的 WeGame 登录票据，已同步的全赛幕数据会保留。',
    okText: '断开',
    onOk: async () => {
      try {
        setState(await api.wegameLogout());
        toast('WeGame 已断开');
      } catch (error) {
        toast(error.message || '断开失败', 'warning');
      }
    },
  });
}

async function syncData() {
  if (state.wegameSyncing) return;
  if (!state.data.wegameCredential?.linked) {
    openWegameLogin();
    return;
  }
  if (state.data.wegameCredential.expired) {
    notifyWegameExpired();
    return;
  }
  await syncWegameCareer();
}

async function loadDemo() {
  try {
    setState(await api.loadDemo());
    toast('已载入示例数据，所有分析都可以直接体验。');
  } catch (error) { toast(error.message, 'error'); }
}

async function importData() {
  try {
    const result = await api.importData();
    if (result.canceled) return;
    setState(result);
    toast(`成功导入 ${result.imported} 场战绩。`);
  } catch (error) { toast(error.message || '导入失败。', 'error'); }
}

async function exportData() {
  try {
    const result = await api.exportData();
    if (!result.canceled) toast(`已导出 ${result.exported} 场战绩备份。`);
  } catch (error) { toast(error.message || '导出失败。', 'error'); }
}

async function exportReport(format) {
  if (!state.data.matches.length) { toast('还没有战绩，先同步或导入数据。', 'error'); return; }
  const button = format === 'pdf' ? $('#reportPdfButton') : $('#reportImageButton');
  const original = button?.textContent;
  if (button) { button.disabled = true; button.textContent = '正在生成报告…'; }
  try {
    if (!window.ValoReport) throw new Error('报告模块未加载，请重启应用。');
    const days = Number($('#reportRange')?.value ?? 180);
    const html = window.ValoReport.buildReport(state.data, state.assets, { days });
    const result = await api.exportReport({ html, format, defaultName: `VALOSCOPE-分析报告-${new Date().toISOString().slice(0, 10)}` });
    if (!result.canceled) toast(`${format === 'pdf' ? 'PDF' : '图片'}报告已导出。`);
  } catch (error) {
    toast(error.message || '报告生成失败。', 'error');
  } finally {
    if (button) { button.disabled = false; button.textContent = original; }
  }
}

function confirmAction({ title, text, okText = '确认', onOk }) {
  $('#confirmTitle').textContent = title;
  $('#confirmText').textContent = text;
  $('#confirmOk').textContent = okText;
  $('#confirmOk').onclick = async () => {
    closeModal('confirmModal');
    try { await onOk(); } catch (error) { toast(error.message || '操作失败。', 'error'); }
  };
  openModal('confirmModal');
}

function confirmDeleteAccount(id, label) {
  $('#deleteAccountTitle').textContent = '删除账号';
  $('#deleteAccountText').textContent = `将移除账号「${label}」。删除后会自动切换到其他账号。`;
  $('#deleteAccountData').checked = false;
  $('#deleteAccountOk').onclick = async () => {
    const deleteData = $('#deleteAccountData').checked;
    closeModal('deleteAccountModal');
    try {
      const result = await api.deleteAccount(id, deleteData);
      setState(result.state);
      await renderAccountList();
      toast(deleteData ? '账号及本机数据已删除。' : '账号已移除，数据文件仍保留在本机。');
    } catch (error) { toast(error.message || '删除失败。', 'error'); }
  };
  openModal('deleteAccountModal');
}

function openMapDetail(name) {
  const rows = A.mapAgentBreakdown(filteredMatches({ analysis: true })).filter((row) => row.name === name);
  const detail = rows[0];
  if (!detail) return;
  const src = mapAsset(detail.name, detail.latest?.mapId);
  const agents = detail.children || [];
  const sides = detail.sides || {};
  const view = $('#mapDetailView');
  view.innerHTML = `
    <div class="map-detail-page">
      <div class="map-detail-bar"><button class="button ghost small" data-map-back>← 返回地图分析</button><span class="map-detail-crumb">地图分析 / ${esc(detail.name)}</span></div>
      <div class="map-detail-hero">${src ? `<img src="${src}" alt="${esc(detail.name)}"/>` : ''}<div class="map-detail-hero-copy"><span class="section-kicker">MAP DETAIL</span><h2 id="mapDetailTitle">${esc(detail.name)}</h2><span>${detail.count} 场 · ${detail.wins} 胜 ${detail.losses} 负 · 当前筛选范围</span></div></div>
      <div class="map-detail-kpis">
        <div class="map-kpi main"><span>胜率</span><strong>${detail.winRate.toFixed(0)}%</strong></div>
        <div class="map-kpi"><span>ACS</span><strong>${fmt(detail.acs, 0)}</strong></div>
        <div class="map-kpi"><span>ADR</span><strong>${fmt(detail.adr, 0)}</strong></div>
        <div class="map-kpi"><span>KD</span><strong>${detail.kd.toFixed(2)}</strong></div>
        <div class="map-kpi"><span>KDA</span><strong>${detail.kda.toFixed(2)}</strong></div>
        <div class="map-kpi"><span>爆头率</span><strong>${fmt(detail.hs, 1)}${detail.hs === null ? '' : '%'}</strong></div>
        <div class="map-kpi"><span>首杀/场</span><strong>${detail.avgFirstKills === null ? '—' : detail.avgFirstKills.toFixed(1)}</strong></div>
        <div class="map-kpi"><span>下包 / 拆包</span><strong>${detail.avgPlants === null ? '—' : detail.avgPlants.toFixed(1)} / ${detail.avgDefuses === null ? '—' : detail.avgDefuses.toFixed(1)}</strong></div>
      </div>
      <div class="map-detail-columns">
        <div class="map-detail-main">${heatmapBlockHtml(detail.name, detail.latest?.mapId, true)}</div>
        <div class="map-detail-aside">
          ${sides.samples ? `<div class="map-side-detail"><div class="msd-item atk"><span>进攻方胜率</span><strong>${sides.attackWinRate === null ? '—' : sides.attackWinRate.toFixed(0) + '%'}</strong><small>${sides.attackWins} / ${sides.attackRounds} 回合</small></div><div class="msd-item def"><span>防守方胜率</span><strong>${sides.defenseWinRate === null ? '—' : sides.defenseWinRate.toFixed(0) + '%'}</strong><small>${sides.defenseWins} / ${sides.defenseRounds} 回合</small></div></div>` : '<div class="scoreboard-note">攻守胜率：同步 WeGame 逐回合数据后显示。</div>'}
          <div class="map-detail-note">热力图来自 WeGame 逐回合击杀坐标；地图按战术板习惯旋转为「包点横向、守方在下、攻方在上」，热力点随底图同步旋转。</div>
        </div>
      </div>
      <div class="section-heading"><div><span class="section-kicker">AGENT BREAKDOWN</span><h2>这张图上的英雄表现</h2></div></div>
      ${agents.length ? `<div class="table-wrap"><table class="map-agent-table"><thead><tr><th>英雄</th><th>场次</th><th>胜率</th><th>KD</th><th>KDA</th><th>ACS</th></tr></thead><tbody>${agents.map((agent) => {
        const agentSrc = agentAsset(agent.name, agent.latest?.agentId);
        return `<tr><td><div class="agent-cell">${agentSrc ? `<img src="${agentSrc}" alt=""/>` : ''}<span>${esc(agent.name)}</span></div></td><td>${agent.count}</td><td><strong>${agent.winRate.toFixed(1)}%</strong></td><td>${agent.kd.toFixed(2)}</td><td>${agent.kda.toFixed(2)}</td><td>${fmt(agent.acs, 0)}</td></tr>`;
      }).join('')}</tbody></table></div>` : '<div class="scoreboard-note">当前筛选范围内，这张地图还没有英雄明细。</div>'}
      <button class="button ghost full-width" data-map-back style="margin-top:18px">返回地图分析</button>
    </div>`;
  $('#mapAnalysis').hidden = true;
  $('#mapIntro').hidden = true;
  view.hidden = false;
  view.classList.remove('leave');
  void view.offsetWidth;
  view.classList.add('enter');
  paintHeatmaps(view);
  view.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

function closeMapDetail() {
  const view = $('#mapDetailView');
  if (!view || view.hidden) return;
  view.classList.remove('enter');
  view.classList.add('leave');
  setTimeout(() => {
    view.hidden = true;
    view.innerHTML = '';
    view.classList.remove('leave');
    $('#mapAnalysis').hidden = false;
    $('#mapIntro').hidden = false;
  }, 220);
}

function scoreboardHtml(result, match) {
  if (!result?.players?.length) {
    return `<div class="scoreboard-note">${esc(result?.message || '当前记录没有完整记分板。重新同步 WeGame 竞技对局后再试。')}</div>`;
  }
  const players = result.players;
  const isWegame = match?.source === 'WeGame' || result?.local === true;
  return `<div class="table-wrap"><table class="scoreboard-table"><thead><tr><th>玩家</th><th>英雄</th><th>队伍</th><th>K / D / A</th><th>KD</th><th>ACS</th><th>ADR</th><th>KAST</th><th>爆头率</th><th>表现评分</th></tr></thead><tbody>${players.map((p) => {
    const agentSrc = agentAsset(p.agent, p.agentId) || p.avatar;
    const agentName = p.agent === '未知英雄' && p.isSelf && match.agent ? match.agent : p.agent;
    const kd = p.deaths > 0 ? (p.kills / p.deaths).toFixed(2) : fmt(p.kills, 2);
    return `<tr class="${p.isSelf ? 'is-self' : ''}"><td><strong>${esc(p.name)}</strong>${p.isSelf ? ' · 你' : ''}</td><td><div class="agent-cell">${agentSrc ? `<img src="${esc(agentSrc)}" alt=""/>` : ''}<span>${esc(agentName)}</span></div></td><td>${esc(p.team || '—')}</td><td>${p.kills} / ${p.deaths} / ${p.assists}</td><td>${kd}</td><td>${fmt(p.acs, 0)}</td><td>${fmt(p.adr, 0)}</td><td>${fmt(p.kast, 1)}${p.kast === null ? '' : '%'}</td><td>${fmt(p.hs, 1)}${p.hs === null ? '' : '%'}</td><td>${fmt(p.rating, 0)}${p.grade ? `<small> ${esc(p.grade)}</small>` : ''}</td></tr>`;
  }).join('')}</tbody></table></div><div class="scoreboard-note" style="margin-top:12px">${isWegame
    ? '记分板来自 WeGame 逐回合数据：击杀 / 死亡 / 助攻 / 队伍 / 英雄为真值；单场 KAST WeGame 不提供，显示「—」不估算。'
    : `记分板来自 ${esc(match.source || '战绩数据')}。缺失项显示「—」，不估算。`}</div>`;
}

function roundTimelineHtml(match) {
  const log = (match?.roundLog || []).filter((r) => Number(r?.round_num) >= 0);
  if (!log.length) return '';
  const rows = log.map((r) => {
    const side = Number(r.is_attack) === 1 ? '攻' : '守';
    const win = Number(r.is_win) === 1;
    const clean = (value) => value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);
    const kills = clean(r.kills);
    const deaths = clean(r.deaths);
    const assists = clean(r.assists);
    const damage = clean(r.damage);
    const statParts = [`K ${kills ?? '—'}`, `D ${deaths ?? '—'}`];
    if (assists !== null) statParts.push(`A ${assists}`);
    const firstKill = Number(r.firstKill) === 1 ? '<em class="fk-badge">首杀</em>' : '';
    return `<div class="round-cell ${win ? 'win' : 'loss'}"><span>R${Number(r.round_num) + 1} · ${side} · ${win ? '胜' : '负'}${firstKill}</span><strong>${statParts.join(' / ')}</strong><small>${damage === null ? '伤害 —' : `${damage} 伤害`}</small></div>`;
  }).join('');
  return `<div class="drawer-section-title">ROUND TIMELINE · 逐回合复盘</div><div class="round-timeline">${rows}</div><div class="scoreboard-note" style="margin-top:10px">${match?.source === 'WeGame' ? '逐回合数据来自 WeGame 逐回合接口，覆盖整场每一回合。' : '逐回合数据来自本机已保存的战绩记录。'}首杀标记来自逐回合击杀事件；伤害为该回合对敌方造成的伤害真值。</div>`;
}

async function openMatch(id) {

  const match = state.data.matches.find((m) => m.id === id);
  if (!match) return;
  const src = mapAsset(match.map, match.mapId);
  const agentSrc = agentAsset(match.agent, match.agentId);
  const kd = match.deaths > 0 ? match.kills / match.deaths : match.kills;
  const kda = (match.kills + match.assists) / Math.max(1, match.deaths);
  const stats = [
    ['KD', kd.toFixed(2)], ['KDA', kda.toFixed(2)], ['ACS', fmt(match.acs, 0)],
    ['ADR', fmt(match.adr, 0)],
    ['爆头率', fmt(match.hs, 1, '—') + (match.hs === null ? '' : '%')],
    ['KAST', fmt(match.kast, 1, '—') + (match.kast === null ? '' : '%')],
    ['表现评分', fmt(match.rating, 0)],
    ['首杀', match.firstKills], ['下包', match.plants], ['拆包', match.defuses], ['回合差', `${match.roundsWon} : ${match.roundsLost}`],
  ];
  $('#drawerContent').innerHTML = `<div class="drawer-hero">${src ? `<img src="${src}" alt=""/>` : ''}<div class="drawer-hero-copy"><h2>${esc(match.map)}</h2><span>${esc(A.formatDate(match.startedAt))} · ${esc(match.modeLabel)}</span></div></div><div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:20px"><div class="agent-main">${agentSrc ? `<img class="agent-portrait" src="${agentSrc}" alt=""/>` : ''}<div><strong>${esc(match.agent)}</strong><span>本局使用英雄</span></div></div>${resultBadge(match.outcome)}</div><div class="drawer-score"><div><span>击杀</span><strong>${match.kills}</strong></div><div><span>死亡</span><strong>${match.deaths}</strong></div><div><span>助攻</span><strong>${match.assists}</strong></div></div><div class="drawer-section-title">COMBAT BREAKDOWN</div><div class="drawer-grid">${stats.map(([label, value]) => `<div><span>${label}</span><strong>${value}</strong></div>`).join('')}</div>${roundTimelineHtml(match)}<div class="drawer-section-title">FULL SCOREBOARD</div><div id="scoreboardBody"><div class="scoreboard-note">${match.source === 'WeGame' ? '正在读取本机保存的十人记分板…' : '同步 WeGame 竞技对局后可读取十人记分板。'}</div></div><div class="drawer-section-title">MATCH INFO</div><div class="drawer-grid"><div><span>数据来源</span><strong>${esc(match.source || '本地导入')}</strong></div><div><span>对局编号</span><strong class="match-id">${esc(match.id || '—')}</strong></div></div>`;
  openModal('matchDrawer');
  hydrateIcons($('#drawerContent'));
  // WeGame 单码的记分板已随同步存到本地，不需要任何第二个登录态。
  try {
    let result = state.scoreboards.get(match.id);
    if (!result) {
      result = await api.getScoreboard(match.id);
      state.scoreboards.set(match.id, result);
    }
    // 记分板回填的真实爆头率/ADR 同步进本机 state，关闭抽屉后分析页也会用真实值。
    if (result?.match && state.data.matches) {
      const idx = state.data.matches.findIndex((item) => item.id === match.id);
      if (idx >= 0) state.data.matches[idx] = result.match;
    }
    const freshMatch = result?.match || match;
    if (!$('#matchDrawer').hidden && $('#scoreboardBody')) $('#scoreboardBody').innerHTML = scoreboardHtml(result, freshMatch);
  } catch (error) {
    if ($('#scoreboardBody')) $('#scoreboardBody').innerHTML = `<div class="scoreboard-note">无法读取完整记分板：${esc(error.message || '请稍后重试')}</div>`;
  }
}

function downloadTemplate() {
  const template = {
    profile: { gameName: '你的昵称', rank: '钻石 II' },
    matches: [{ id: 'match-001', mode: 'competitive', map: '亚海悬城', agent: '捷风', outcome: 'win', kills: 21, deaths: 12, assists: 7, acs: 268, adr: 158, kast: 74.5, hs: 26.4, roundsWon: 13, roundsLost: 8, startedAt: '2026-12-06T10:30:00+08:00' }],
  };
  const blob = new Blob([JSON.stringify(template, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'VALOSCOPE-导入模板.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  toast('导入模板已下载。');
}

// ============ 录像分析（BETA）============

function replayLib() {
  return window.ValoReplay || null;
}

function fmtNum(value, digits = 1, suffix = '') {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return `${n.toFixed(digits)}${suffix}`;
}

function fmtMs(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n)) return '—';
  return `${Math.round(n)} ms`;
}

function replayBlock(label, value, note = '') {
  return `<div class="replay-block"><span class="replay-block-label">${esc(label)}</span><b>${value}</b><span class="replay-meter"></span><span class="replay-note">${esc(note)}</span></div>`;
}

function renderReplayNotice() {
  const el = $('#replayNotice');
  if (!el) return;
  const r = state.replay;
  if (!r.view) { el.hidden = true; return; }
  el.hidden = false;
  if (r.demo) {
    el.className = 'replay-notice demo';
    el.innerHTML = `<b>演示数据</b> · 这是一份<b>合成</b>的示例回放（10 个虚构玩家、每回合写死的剧本），不是真实对局。里面的命中、爆头、伤害、补枪、残局、经济全是编的——真实国服回放读不出这几项，只会留空。要分析自己的回放，点「选择 .vrf 回放」。`;
  } else {
    el.className = 'replay-notice';
    let html = `<b>真实回放</b> · ${esc(r.fileName || '本地 .vrf')}。`;
    if (r.info && r.info.branch) html += ` 游戏分支 ${esc(r.info.branch)}。`;
    if (r.info && Array.isArray(r.info.warnings) && r.info.warnings.length) {
      html += `<br>解析提示：${r.info.warnings.map((w) => esc(w)).join('；')}`;
    }
    el.innerHTML = html;
  }
}

// ---------- 教练简报：首屏 5 项 + 指标表 + 残局卡 ----------

function mmss(sec) {
  const n = Number(sec);
  if (!Number.isFinite(n) || n < 0) return '';
  const m = Math.floor(n / 60);
  const s2 = Math.round(n % 60);
  return `${m}:${String(s2).padStart(2, '0')}`;
}

function anchorChips(anchors, limit = 3) {
  const seen = new Set();
  const uniq = (anchors || []).filter((a) => {
    const key = `${a.round}:${a.t}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return uniq.slice(0, limit).map((a) => {
    const label = `R${a.round}${a.atSec === null || a.atSec === undefined ? '' : ` · ${mmss(a.atSec)}`}`;
    return `<button type="button" class="anchor-chip" data-jump-round="${a.round}" data-jump-t="${a.t === null || a.t === undefined ? '' : a.t}">${esc(label)}</button>`;
  }).join('');
}

function dataChip(id) {
  if (!id) return '';
  const ids = String(id).split('/').map((x) => x.trim()).filter(Boolean);
  return ids.map((one) => `<button type="button" class="data-chip" data-data-id="${esc(one)}">数据 ${esc(one)}</button>`).join('');
}

// 事实 / 推断 / 建议：三型分开写，不许糊成一段。
// provisional 标记来自「待核对」：未核验的内容只能标着走，不能当定论。
function tripleBlock(fact, inferred, advice, opts) {
  const o = opts || {};
  const rows = [];
  const flags = (badge, prov) => `<span class="triple-flags"><span class="triple-badge">${badge}</span>${prov ? '<span class="prov-badge">待核对</span>' : ''}</span>`;
  if (fact) {
    rows.push(`<div class="triple-row fact">${flags('事实', o.factProvisional)}<p>${esc(fact.text)}</p><span class="triple-side">${anchorChips(fact.anchors)}${dataChip(fact.dataId)}</span></div>`);
  }
  if (inferred) {
    rows.push(`<div class="triple-row inferred">${flags('推断', o.inferredProvisional)}<p>${esc(inferred.text)}</p><span class="triple-side">${dataChip(inferred.dataId)}</span></div>`);
  }
  if (advice) {
    rows.push(`<div class="triple-row advice">${flags('建议', false)}<p>${esc(advice.text)}</p></div>`);
  }
  return `<div class="triple">${rows.join('')}</div>`;
}

function replayBaselineInfo() {
  const lib = window.ValoBaseline;
  if (!lib || typeof lib.baselineFrom !== 'function') return null;
  const matches = (state.data && state.data.matches) || [];
  try { return lib.baselineFrom(matches, 10); } catch (_) { return null; }
}

// ---------------------------------------------------------------------------
// 回放档案：每分析完一份回放，把 22 项指标的数值存本地。
// 累积到 ≥3 份，逐枪类指标（预瞄/头线/补枪/急停）就有了真基线——
// WeGame 永远不给这些数，只能靠自己的历史回放攒。
// ---------------------------------------------------------------------------
const REPLAY_ARCHIVE_KEY = 'valoscope.replay.archive';
const REPLAY_ARCHIVE_MAX = 60;

function readReplayArchive() {
  try {
    const raw = localStorage.getItem(REPLAY_ARCHIVE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (_) { return []; }
}

function writeReplayArchive(entry) {
  if (!entry || !entry.id || !entry.metrics) return;
  try {
    const list = readReplayArchive().filter((e) => e.id !== entry.id);
    list.push(entry);
    // 只留最近的，localStorage 不是数据库。
    const trimmed = list.sort((a, b) => String(a.at || '').localeCompare(String(b.at || ''))).slice(-REPLAY_ARCHIVE_MAX);
    localStorage.setItem(REPLAY_ARCHIVE_KEY, JSON.stringify(trimmed));
  } catch (_) {}
}

/** 当前回放的身份：文件名 + 时长，用来避免同一份回放重复入档。 */
function replayArchiveId(v) {
  const meta = v.meta || {};
  return [state.replay.fileName || 'demo', meta.lengthMs || 0, (v.rounds || []).length].join('@');
}

/** 组装档案 → 自我基线。地图/英雄能对上就收窄，对不上退回全量。 */
function replayArchiveBaseline() {
  const lib = window.ValoReference;
  if (!lib || typeof lib.archiveBaseline !== 'function') return null;
  const v = state.replay.view || {};
  const meta = v.meta || {};
  return lib.archiveBaseline(readReplayArchive(), {
    limit: 10,
    map: meta.map || '',
    agent: meta.agent || '',
    currentId: replayArchiveId(v),
  });
}

function replayRankKey() {
  return state.replay.rank || 'plat';
}

function readPrevReplayScore() {
  try {
    const raw = localStorage.getItem('valoscope.replay.lastRun');
    if (!raw) return null;
    const obj = JSON.parse(raw);
    // 兼容旧格式（只存了 score）与新格式（value + parts）。
    const n = Number(obj && (obj.value !== undefined ? obj.value : obj.score));
    if (!Number.isFinite(n)) return null;
    return { value: n, parts: Array.isArray(obj.parts) ? obj.parts : null, at: obj.at || '' };
  } catch (_) { return null; }
}

function writePrevReplayScore(score, parts) {
  try {
    localStorage.setItem('valoscope.replay.lastRun', JSON.stringify({
      value: score,
      // 存维度贡献，下一局才能算出「涨在哪一项」。
      parts: (parts || []).map((p) => ({ key: p.key, label: p.label, points: p.points, note: p.note })),
      at: new Date().toISOString(),
    }));
  } catch (_) {}
}

function provBadge(on, text = '待核对') {
  return on ? `<span class="prov-badge" title="依赖未核对的数据，核对前不作定论">${esc(text)}</span>` : '';
}

function renderReplayBrief(b) {
  const head = $('#briefHeadline');
  if (head) head.textContent = b.headline.text;
  const anchors = $('#briefAnchors');
  if (anchors) anchors.innerHTML = `${provBadge(b.headline.provisional)}${anchorChips(b.headline.anchors)}${dataChip(b.headline.dataId)}`;

  const score = $('#briefScore');
  if (score) {
    const s = b.score;
    let delta = `<span class="brief-delta flat">${esc(s.deltaNote)}</span>`;
    if (s.delta !== null && s.delta !== undefined) {
      const cls = s.delta > 0 ? 'up' : (s.delta < 0 ? 'down' : 'flat');
      delta = `<span class="brief-delta ${cls}">${s.delta > 0 ? '+' : ''}${s.delta}</span><span class="brief-delta-note">较上一局</span>`;
    }
    const parts = (s.parts || []).map((p) => `
      <div class="score-part"><span>${esc(p.label)}</span><span class="score-part-bar"><i style="width:${Math.max(2, Math.min(100, p.score))}%"></i></span><b>${p.score}</b></div>`).join('');
    score.innerHTML = `
      <div class="brief-score-num"><b>${s.value === null ? '—' : s.value}</b><span>/100</span>${provBadge(s.provisional)}</div>
      <div class="brief-score-band">${esc(s.band || '样本不足')}</div>
      <div class="brief-score-delta">${delta}</div>
      <div class="brief-score-parts">${parts}</div>
      <div class="brief-score-cov">数据覆盖 ${s.coverage}%${s.coverage < 100 ? '（缺项已剔除）' : ''}</div>
      <button type="button" class="score-toggle" data-score-toggle="1" aria-expanded="false">看构成</button>`;
  }
  renderScoreBreakdown(b);

  const issue = $('#briefIssue');
  if (issue) {
    issue.innerHTML = b.topIssue
      ? `<div class="brief-block-head"><span class="brief-block-label">最严重的问题</span><h4>${esc(b.topIssue.title)}</h4></div>${tripleBlock(b.topIssue.fact, b.topIssue.inferred, b.topIssue.advice, { factProvisional: b.topIssue.provisional, inferredProvisional: b.topIssue.inferredProvisional })}`
      : `<div class="brief-block-head"><span class="brief-block-label">最严重的问题</span><h4>${(b.suppressed || []).length ? '已被你的核对结果排除' : '没有可判定的问题'}</h4></div><p class="brief-empty">${(b.suppressed || []).length ? esc(b.suppressed[0]) : '这份回放缺关键数据，宁可不给结论。'}</p>`;
  }

  const ev = $('#briefEvidence');
  if (ev) {
    ev.innerHTML = b.evidence.length
      ? `<span class="brief-block-label">证据</span><div class="evidence-row">${b.evidence.map((e, i) => `
        <div class="evidence-card">
          <span class="evidence-index">证据 ${i + 1} ${provBadge(e.provisional)}</span>
          <div class="evidence-main"><b>${esc(e.label)}</b><span class="evidence-value">${esc(e.value)}</span></div>
          ${e.note ? `<span class="evidence-note">${esc(e.note)}</span>` : ''}
          <div class="evidence-foot">${anchorChips(e.anchors, 2)}${dataChip(e.dataId)}</div>
        </div>`).join('')}</div>`
      : '';
  }

  const goal = $('#briefGoal');
  if (goal) {
    const g = b.goal;
    goal.innerHTML = g
      ? `<div class="brief-block-head"><span class="brief-block-label">下一场唯一目标</span>${dataChip(g.dataId)}</div>
        <div class="goal-main"><b>${esc(g.label)}</b><span class="goal-num">${g.current}${esc(g.unit)} <i>→</i> ${g.goal}${esc(g.unit)}</span></div>
        <p class="goal-arithmetic">${esc(g.arithmetic)}</p>
        <p class="goal-how">${esc(g.how)}</p>
        <p class="goal-base">${g.baseline === null || g.baseline === undefined ? '本项没有近 10 场对照，只按本场定目标。' : `历史参照：${esc(g.baselineNote)}`}</p>
        <div class="goal-anchors">${anchorChips(g.anchors, 2)}</div>`
      : '';
    goal.hidden = !g;
  }

}

// 总分构成：点开看每一维的分、权重、贡献，以及与上一局相比的涨跌来源。
function renderScoreBreakdown(b) {
  const el = $('#scoreBreakdown');
  if (!el) return;
  const bd = (b.score && b.score.breakdown) || null;
  if (!bd || !(bd.parts || []).length) { el.innerHTML = ''; el.hidden = true; return; }
  const rows = bd.parts.map((p) => `
    <div class="bd-row">
      <span class="bd-name">${esc(p.label)}${provBadge(p.provisional)}</span>
      <span class="bd-score">${p.score}</span>
      <span class="bd-weight">×${p.weight}%</span>
      <span class="bd-points">${p.points}</span>
      <span class="bd-note">${esc(p.note || '')}</span>
      <span class="bd-anchors">${anchorChips(p.anchors, 2)}${dataChip(p.dataId)}</span>
    </div>`).join('');
  const dropped = (bd.dropped || []).length
    ? `<p class="bd-drop">缺项（权重已剔除）：${bd.dropped.map((d) => `${esc(d.label)} — ${esc(d.why)}`).join('；')}</p>`
    : '';
  const delta = bd.deltaParts && bd.deltaParts.length
    ? `<div class="bd-delta"><b>较上一局涨跌来源</b>${bd.deltaParts.map((d) => `
        <span class="bd-delta-row ${d.points > 0 ? 'up' : (d.points < 0 ? 'down' : 'flat')}"><i>${esc(d.label)}</i><b>${d.points > 0 ? '+' : ''}${d.points}</b><em>${esc(d.note)}</em></span>`).join('')}
        <p class="bd-delta-sum">${esc(bd.deltaSource)}</p></div>`
    : `<p class="bd-delta-none">${b.score.delta === null || b.score.delta === undefined ? '没有上一局可对比，涨跌来源留空。' : '上一局没有存下维度贡献，只能给总分差。'}</p>`;
  el.innerHTML = `
    <div class="bd-head"><b>总分构成</b><span>${b.score.value === null ? '—' : b.score.value} / 100 · 覆盖 ${bd.coverage}%</span></div>
    <div class="bd-table">
      <div class="bd-row head"><span>维度</span><span>维度分</span><span>权重</span><span>贡献</span><span>依据</span><span>定位</span></div>
      ${rows}
    </div>
    ${dropped}${delta}`;
  // 默认收起：首屏只留分数，构成由用户点开。
  const open = Boolean(state.replay && state.replay.scoreOpen);
  el.hidden = !open;
  const btn = $('#briefScore [data-score-toggle]');
  if (btn) {
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.textContent = open ? '收起构成' : '看构成';
  }
}

function renderReplaySides(b) {
  const el = $('#replaySides');
  if (!el) return;
  const evidenceBlock = (list) => (!list || !list.length ? '' : `
    <div class="side-evidence">
      <span class="side-label">证据</span>
      ${list.map((e, i) => `<div class="side-ev-card">
        <span class="side-ev-idx">${i + 1}</span>
        <b>${esc(e.label)}</b>
        <span class="side-ev-val">${esc(e.value)}</span>
        <span class="side-ev-note">${esc(e.note || '')}</span>
        <span class="side-ev-foot">${anchorChips(e.anchors, 1)}${dataChip(e.dataId)}</span>
      </div>`).join('')}
    </div>`);
  const goalBlock = (g) => (!g ? '' : `
    <div class="side-goal">
      <span class="side-label">可量化目标</span>
      <div class="side-goal-main"><b>${esc(g.label)}</b><span class="goal-num">${g.current}${esc(g.unit)} <i>→</i> ${g.goal}${esc(g.unit)}</span></div>
      <p class="goal-arithmetic">${esc(g.arithmetic)}</p>
      <p class="goal-how">${esc(g.how)}</p>
      <div class="goal-anchors">${anchorChips(g.anchors, 2)}${dataChip(g.dataId)}</div>
    </div>`);
  const block = (s, label, kicker) => {
    if (!s) return '';
    const stats = `<div class="side-stats">
      <span>胜率 <b>${s.stats.winRate === null ? '—' : `${s.stats.winRate}%`}</b></span>
      <span>首死回合 <b>${s.stats.firstDeaths}</b></span>
      <span>补枪 <b>${s.stats.tradeRate === null ? '—' : `${s.stats.tradeRate}%`}</b></span>
      <span>首接触 <b>${s.stats.openWin === null ? '—' : `${s.stats.openWin}%`}</b></span>
      <span>头线 <b>${s.stats.headRate === null ? '—' : `${s.stats.headRate}%`}</b></span>
    </div>`;
    const head = `<div class="side-head"><div><span class="section-kicker">${esc(kicker)}</span><h3>${esc(label)}</h3></div><b>${s.rounds} 回合 · ${s.wins} 胜</b></div>`;
    if (s.status === 'thin') {
      return `<article class="panel side-block">${head}${stats}<p class="side-note">样本只有 ${s.rounds} 回合，不下结论、也不设目标。</p></article>`;
    }
    if (!s.issue) {
      // 没有突出问题时也要说清「哪些指标这一局根本没有数据」，否则「没掉队」会被读成「都不错」。
      const gaps = [s.stats.tradeRate === null ? '补枪' : null, s.stats.headRate === null ? '开火头线' : null,
        s.stats.openWin === null ? '首接触' : null].filter(Boolean);
      const gapNote = gaps.length ? `补枪、开火这类需要逐发事件的指标这一局没有数据（${gaps.join('、')}），不参与判断。` : '';
      return `<article class="panel side-block">${head}${stats}<p class="side-note">这条边没有单项指标明显掉队，不硬找问题。${esc(gapNote)}</p>${evidenceBlock(s.evidence)}</article>`;
    }
    return `<article class="panel side-block">
      ${head}${stats}
      <div class="side-issue-head"><span class="side-label">核心问题</span><h4>${esc(s.issue.title)}</h4></div>
      ${tripleBlock(s.issue.fact, s.issue.inferred, s.issue.advice, { factProvisional: s.issue.provisional, inferredProvisional: s.issue.inferredProvisional })}
      ${evidenceBlock(s.evidence)}
      ${goalBlock(s.goal)}
    </article>`;
  };
  // 攻防分不了边就别摆两个「0 回合 · 0 胜」的卡片：回放里没有攻防标记，
  // 也没有包/结算事件，硬分只会给出错的结论。
  const noSide = Boolean(b.sides)
    && Number((b.sides.attack || {}).rounds || 0) === 0
    && Number((b.sides.defense || {}).rounds || 0) === 0
    && (b.rounds || []).length > 0;
  if (noSide) {
    el.innerHTML = '<article class="panel side-block"><p class="side-note">这份回放解不出攻防归属（没有攻防标记，也没有包与结算事件），所以不做进攻/防守分边复盘；整局结论在上面的简报和下面的指标表里。</p></article>';
    return;
  }
  el.innerHTML = `<div class="side-grid">${block(b.sides.attack, '进攻复盘', 'ATTACK REVIEW')}${block(b.sides.defense, '防守复盘', 'DEFENSE REVIEW')}</div>`;
}

// 基准线条：说清这一屏的对照到底凭什么给，并让用户换段位。
function renderReplayRefBar(b) {
  const el = $('#replayRefBar');
  if (!el) return;
  const refs = b.refs || {};
  const lib = window.ValoReference;
  const hasSelf = Boolean(refs.hasSelf);
  const selfLabel = hasSelf ? refs.self.label : '';
  const rankLabel = refs.rankLabel || '铂金';
  const open = state.replay.refOpen;

  const selfCount = hasSelf ? refs.self.n : 0;
  const ranks = (lib && lib.RANKS) || [];
  const rankBtns = ranks.map((rk) => `<button class="ref-pill${rk.key === refs.rank ? ' active' : ''}" data-ref-rank="${rk.key}">${esc(rk.label)}</button>`).join('');

  el.innerHTML = `
    <div class="ref-bar-row">
      <span class="ref-kicker">对照</span>
      <span class="ref-source ${hasSelf ? 'self' : 'band'}">${hasSelf
        ? `自我历史 · ${esc(selfLabel)}（${selfCount} 局）`
        : `段位参考 · ${esc(rankLabel)}`}</span>
      ${hasSelf ? `<span class="ref-fallback">没有自我对照的指标，用 ${esc(rankLabel)} 参考带补齐</span>` : ''}
      <span class="ref-pills">${rankBtns}</span>
      <button class="ref-toggle" data-ref-toggle="1">${open ? '收起说明' : '这些参考值哪来的'}</button>
    </div>
    ${open ? `<div class="ref-explain">
      <p><b>自我历史</b>：本机分析过的回放存下来的数值，同一张图、同一个英雄时优先只比这些；不足 3 局退回全部回放。只有你自己分析过的才会进档案，换机器或清缓存就没了。</p>
      <p><b>段位参考带</b>：${esc(rankLabel)} 那一段的常见区间。K/D、爆头率、ADR 三项取自公开战绩统计；其余是按分段常见水平估的区间，<b>不是官方数，也不是统计出来的精确均值</b>，只看方向，别拿它当排名凭据。</p>
      <p><b>颜色</b>：绿＝占优，黄＝在区间里，红＝明显短板。箭头朝上表示越高越好，朝下表示越低越好——预瞄偏差、拉枪过冲、补枪延迟、补枪距离、首死、强开都是越低越好。</p>
    </div>` : ''}`;
}

function renderReplayMetricTabs(b) {
  const el = $('#replayMetricTabs');
  if (!el) return;
  const groups = (b.refs && b.refs.groups) || [];
  if (!groups.length) { el.innerHTML = ''; return; }
  const active = state.replay.group || 'all';
  const all = b.metrics || [];
  const totalPoor = all.filter((m) => m.ref && m.ref.level === 'poor').length;
  const mk = (key, label, hint, total, poor) => {
    const badge = poor > 0 ? `<em class="tab-poor">${poor}</em>` : '';
    return `<button class="metric-tab${key === active ? ' active' : ''}" data-metric-group="${key}" title="${esc(hint)}">
      ${esc(label)}<span class="tab-count">${total}</span>${badge}</button>`;
  };
  el.innerHTML = [mk('all', '全部', '不分组', all.length, totalPoor)]
    .concat(groups.map((g) => mk(g.key, g.label, g.hint, g.total, g.poor)))
    .join('');
}

function renderReplayCharts(b, v) {
  const geoBasis = v && v.basis === 'geometry';
  const scatterNote = document.getElementById('replayScatterNote');
  if (scatterNote) scatterNote.textContent = geoBasis
    ? '一点一次交火，中心十字＝准星正中，横带＝头线判定带'
    : '一点一枪，中心十字＝准星正中，横带＝头线判定带';
  const foldTitle = document.getElementById('replayShotFoldTitle');
  if (foldTitle) foldTitle.textContent = geoBasis ? '逐次交火明细' : '逐枪明细';
  const foldHint = document.getElementById('replayShotFoldHint');
  if (foldHint) foldHint.textContent = geoBasis ? '准星压到敌方头顶的每一段' : '默认只看高光与致命回合';
  const charts = window.ValoCharts;
  const radarEl = $('#replayRadar');
  const scatterEl = $('#replayScatter');
  if (radarEl) {
    if (!charts || !charts.radarSvg) radarEl.innerHTML = '<p class="chart-empty">图表模块未加载。</p>';
    else {
      const parts = ((b.score && b.score.parts) || []).map((p) => ({
        key: p.key, label: p.label, score: p.score, weight: p.weight,
      }));
      radarEl.innerHTML = parts.length
        ? charts.radarSvg(parts, { coverage: b.score.coverage })
        : '<p class="chart-empty">这一局没有任何维度算得出来，先确认回放解出了视角和事件。</p>';
    }
  }
  if (scatterEl) {
    const entries = (v && v.aim && v.aim.entries) || [];
    const usable = entries.filter((e) => Number.isFinite(Number(e.errYaw)) && Number.isFinite(Number(e.errPitch)));
    if (!charts || !charts.scatterSvg) scatterEl.innerHTML = '<p class="chart-empty">图表模块未加载。</p>';
    else {
      scatterEl.innerHTML = usable.length
        ? charts.scatterSvg(entries, { band: (window.ValoBrief && window.ValoBrief.CAL.headBandDeg) || 4 })
        : '<p class="chart-empty">没有解出「开火瞬间准星指向」，散点图画不了。位置帧在、视角缺的时候就是这个结果。</p>';
    }
  }
}

function renderReplayMetrics(b) {
  const el = $('#replayMetrics');
  if (!el) return;
  const flag = $('#replayMetricFlag');
  if (flag) flag.textContent = `${(b.metrics || []).length} 项 · 覆盖 ${b.score.coverage}%`;

  renderReplayRefBar(b);
  renderReplayMetricTabs(b);

  const groups = (b.refs && b.refs.groups) || [];
  const active = state.replay.group || 'all';
  const activeGroup = groups.find((g) => g.key === active);
  const visible = (b.metrics || []).filter((m) => !activeGroup || activeGroup.ids.includes(m.id));

  if (!visible.length) {
    el.innerHTML = '<p class="metric-empty">这一类这局没有算得出来的指标。</p>';
    return;
  }

  const dirText = { up: '越高越好', down: '越低越好', abs: '偏差越小越好', range: '落在区间即可' };
  el.innerHTML = visible.map((m) => {
    const ref = m.ref || null;
    const dir = ref ? ref.direction : 'up';
    const level = ref ? ref.level : 'none';
    const arrow = dir === 'down' ? '↓' : (dir === 'abs' ? '±' : (dir === 'range' ? '≈' : '↑'));
    const kindTag = ref && ref.kind === 'band'
      ? `<em class="ref-basis ${ref.band && ref.band.basis === 'public' ? 'pub' : 'est'}" title="${esc((window.ValoReference && window.ValoReference.basisNote(ref.band)) || '')}">${ref.band && ref.band.basis === 'public' ? '公开' : '估计'}</em>`
      : (ref && ref.kind === 'self' ? '<em class="ref-basis self">自己</em>' : '');
    const refCell = ref && ref.kind !== 'none'
      ? `<span class="metric-ref-main lvl-${level}">${esc(ref.text)}</span>${ref.note ? `<span class="metric-ref-note">${esc(ref.note)}</span>` : ''}${m.baseline !== null && m.baseline !== undefined ? `<span class="metric-ref-sub">战绩 ${m.baseline}${esc(m.unit || '')}</span>` : ''}`
      : `<span class="metric-base muted">无对照</span>${m.baseline !== null && m.baseline !== undefined ? `<span class="metric-ref-sub">战绩 ${m.baseline}${esc(m.unit || '')}</span>` : ''}`;

    const a = m.attribution;
    const attr = !a ? '' : `
      <div class="metric-attr${a.dropped ? ' dropped' : ''}">
        <div class="attr-head">归因 · ${esc(a.title)} ${provBadge(a.provisional, '待核对')}
          <span class="attr-anchors">${anchorChips(a.anchors, 2)}</span></div>
        ${a.dropped ? '<p class="attr-con">已按你的核对结果撤下这条归因。</p>' : `
          <div class="attr-rows">${(a.rows || []).map((r) => `<span class="attr-row"><i>${esc(r.label)}</i><b>${esc(r.value)}</b><em>${esc(r.note || '')}</em></span>`).join('')}</div>
          <p class="attr-con">${esc(a.conclusion)}</p>`}
      </div>`;

    return `<div class="metric-row lvl-${level}${m.provisional ? ' prov' : ''}${m.dropped ? ' dropped' : ''}" id="metric-${esc(m.id)}" data-metric="${esc(m.id)}">
      <div class="metric-id">${esc(m.id)}</div>
      <div class="metric-name"><b>${esc(m.label)} <em class="dir-arrow" title="${esc(dirText[dir] || '')}">${arrow}</em></b><span class="metric-value">${m.value}${esc(m.unit || '')}</span>${provBadge(m.provisional)}</div>
      <div class="metric-base-cell">${refCell}${kindTag}</div>
      <div class="metric-text">
        <p class="metric-plain">${esc(m.plain)}${m.note ? `<em class="metric-note">${esc(m.note)}</em>` : ''}</p>
        ${m.cause ? `<p class="metric-cause">原因：${esc(m.cause)}</p>` : ''}
        ${attr}
      </div>
      <div class="metric-anchors">${anchorChips(m.anchors, 3) || '<span class="metric-none">—</span>'}</div>
    </div>`;
  }).join('');
}

function renderReplayClutches(b) {
  const el = $('#replayClutches');
  if (!el) return;
  const list = b.clutches || [];
  if (!list.length) { el.innerHTML = ''; return; }
  el.innerHTML = list.map((c) => `
    <article class="panel clutch-card tone-${esc(c.verdict.tone)}">
      <div class="clutch-head"><span class="section-kicker">残局 · 第 ${c.round} 回合</span><span class="clutch-verdict">${esc(c.verdict.label)}</span></div>
      <div class="clutch-facts"><b>1v${c.enemies}</b><span>剩 ${c.timeLeftSec === null ? '—' : c.timeLeftSec + 's'}</span><span>${c.planted === null ? '包状态未知' : (c.planted ? '包已下' : '包未下')}</span><span>${c.win ? '拿下' : '丢掉'}</span>${c.survived ? '<span>存活</span>' : ''}</div>
      <p class="clutch-line"><i>关键决策</i>${esc(c.decision)}</p>
      <p class="clutch-line"><i>敌方位置</i>${c.enemyDropped
        ? '<span class="pending">已按核对结果撤下</span>'
        : (c.enemySeen.length
          ? `${provBadge(c.enemyProvisional)}${c.enemySeen.slice(0, 3).map((e) => `${esc(e.name)}${e.distM === null ? '' : ` · ${e.distM}m`}`).join('、')}`
          : `<span class="pending">待核对</span>`)}</p>
      ${c.geoOnly ? '' : `<div class="clutch-rows">
        <div class="clutch-col right"><b>做对</b><ul>${c.right.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>
        <div class="clutch-col wrong"><b>做错</b><ul>${c.wrong.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>
      </div>`}
      <div class="clutch-foot">${anchorChips(c.anchors, 2)}</div>
    </article>`).join('');
}

function renderReplayRounds(b) {
  const el = $('#replayRounds');
  if (!el) return;
  const flag = $('#replayRoundFlag');
  const focus = state.replay.focusRound;
  if (flag) flag.textContent = `${(b.rounds || []).length} 回合`;
  if (!b.rounds || !b.rounds.length) {
    el.innerHTML = '<p class="replay-empty-inline">这份回放没有回合数据。</p>';
    return;
  }
  el.innerHTML = b.rounds.map((r) => {
    const side = r.side === 'attack' ? '进攻' : (r.side === 'defense' ? '防守' : '—');
    const chips = (r.chips || r.tags || []).map((t) => `<span class="round-chip${/^补枪/.test(t) ? ' trade' : ''}${t === '首死' || t === '阵亡' ? ' bad' : ''}${t === '已架好' ? ' good' : ''}">${esc(t)}</span>`).join('');
    // 没有标记也要占住这一格，否则 5 列变 4 列，整行会错位。
    const badge = r.flag === 'highlight' ? '<span class="round-flag hl">高光</span>'
      : (r.flag === 'fatal' ? '<span class="round-flag ft">致命</span>' : '<span class="round-slot"></span>');
    return `<button type="button" class="replay-round-row ${r.win === true ? 'win' : (r.win === false ? 'loss' : '')}${r.flag ? ` flag-${r.flag}` : ''}${focus === r.round ? ' focused' : ''}" data-round="${r.round}">
      <b>#${r.round}</b><span>${esc(side)}</span>${badge}<div class="replay-round-main"><div class="replay-round-tags">${chips || '<span>无事件</span>'}</div><p class="round-line">${esc(r.line || '')}</p></div><b>${r.win === true ? '胜' : (r.win === false ? '负' : '—')}</b></button>`;
  }).join('');
}

function replayShotList(b) {
  const entries = (state.replay.view && state.replay.view.aim && state.replay.view.aim.entries) || [];
  const mode = state.replay.shotMode || 'focus';
  const flagged = new Set((b.rounds || []).filter((r) => r.flag).map((r) => r.round));
  if (mode === 'all') return { list: entries, label: '全部' };
  if (String(mode).indexOf('round:') === 0) {
    const rn = Number(String(mode).split(':')[1]);
    return { list: entries.filter((e) => e.round !== null && e.round === rn - 1), label: `第 ${rn} 回合` };
  }
  return { list: entries.filter((e) => e.round !== null && flagged.has(e.round + 1)), label: '高光 / 致命回合' };
}

function renderReplayShots(b) {
  const el = $('#replayShots');
  if (!el) return;
  const entries = (state.replay.view && state.replay.view.aim && state.replay.view.aim.entries) || [];
  const { list, label } = replayShotList(b);
  const flag = $('#replayShotCount');
  if (flag) flag.textContent = `${list.length}/${entries.length} 枪 · ${label}`;

  const tabs = $('#replayShotTabs');
  if (tabs) {
    const mode = state.replay.shotMode || 'focus';
    const focus = state.replay.focusRound;
    const items = [
      `<button type="button" class="shot-tab${mode === 'focus' ? ' active' : ''}" data-shot-mode="focus">高光/致命</button>`,
      `<button type="button" class="shot-tab${mode === 'all' ? ' active' : ''}" data-shot-mode="all">全部 ${entries.length}</button>`,
    ];
    if (focus) items.push(`<button type="button" class="shot-tab${String(mode) === `round:${focus}` ? ' active' : ''}" data-shot-mode="round:${focus}">第 ${focus} 回合</button>`);
    tabs.innerHTML = items.join('');
  }

  if (!entries.length) {
    el.innerHTML = '<p class="replay-empty-inline">没有可展示的开火记录。</p>';
    return;
  }
  if (!list.length) {
    el.innerHTML = '<p class="replay-empty-inline">这个范围没有开火记录，换「全部」看。</p>';
    return;
  }
  let html = '<div class="replay-shot-row head"><span>回合</span><span>时间</span><span>距离</span><span>水平</span><span>垂直</span><span>拉枪</span><span>结果</span></div>';
  for (const s of list) {
    const sec = Number(s.t) / 1000;
    const time = Number.isFinite(sec) ? `${sec.toFixed(1)}s` : '—';
    const res = s.headshot ? '<b class="hs">爆头</b>' : (s.hit ? '<b class="hit">命中</b>' : '<b class="miss">空枪</b>');
    const rn = s.round === null || s.round === undefined ? '—' : `#${s.round + 1}`;
    html += `<div class="replay-shot-row" data-round="${s.round === null || s.round === undefined ? '' : s.round + 1}" data-t="${s.t}"><span>${rn}</span><span>${time}</span><span>${esc(s.range || '—')}${s.distance === null || s.distance === undefined ? '' : ` (${s.distance}m)`}</span><span>${s.errYaw === null || s.errYaw === undefined ? '—' : `${s.errYaw > 0 ? '+' : ''}${s.errYaw}°`}</span><span>${s.errPitch === null || s.errPitch === undefined ? '—' : `${s.errPitch > 0 ? '+' : ''}${s.errPitch}°`}${s.headBand ? ' ◎' : ''}</span><span>${s.flickDeg === null || s.flickDeg === undefined ? '—' : `${s.flickDeg}°`}${s.overshot === true ? ' 过冲' : ''}</span><span>${res}</span></div>`;
  }
  el.innerHTML = html;
}

function renderReplayNote(view) {
  const el = $('#replayNote');
  if (!el) return;
  const src = view.meta && view.meta.source === 'demo' ? '演示数据（合成）' : '真实回放';
  const join = view.join;
  const geoLine = view.basis === 'geometry'
    ? (join && join.ok
      ? ` 这一局已对上官方战绩（<b>${esc(join.map || '')}</b>，阵亡指纹吻合 ${Math.round((join.agreement || 0) * 100)}%）：回合胜负、攻防归属、本人击杀与每回合伤害、K/D、爆头率、ADR 取战绩真值；「准星偏差 / 锁定时间 / 头线」仍取自交火窗口——国服回放里没有逐发弹道，这两层是分开算的。`
      : ' 这一局没能对上官方战绩：回合胜负、攻防归属、K/D、爆头率、ADR 都不给数。国服回放里没有逐发弹道，「准星偏差 / 锁定时间 / 头线」取自准星压到敌方头上的那些交火窗口，口径写在指标行的说明里。')
    : '';
  el.innerHTML = `<b>${esc(src)}</b> · 只在本机分析，回放文件不上传。解析不出的指标直接留空；拿不准的条目在上面的待核对里，核对前不当定论。${geoLine}`;
}

function renderReplayPending(b) {
  const el = $('#replayPending');
  if (!el) return;
  const flag = $('#replayPendingFlag');
  const list = b.pending || [];
  const open = list.filter((p) => p.status === 'pending').length;
  if (flag) flag.textContent = `${list.length} 项 · ${open} 项未核`;
  if (!list.length) { el.innerHTML = '<p class="replay-empty-inline">这份回放没有需要人工核对的部分。</p>'; return; }
  el.innerHTML = list.map((p) => {
    const statusCls = p.status === 'confirmed' ? 'ok' : (p.status === 'rejected' ? 'no' : 'wait');
    const statusText = p.status === 'confirmed' ? '已核对' : (p.status === 'rejected' ? '无法核对' : '未核对');
    const affects = (p.affects || []).length
      ? `<span class="pending-affects">影响：${p.affects.map((a) => `${esc(a.label)}（${esc(a.dataId)}）`).join('、')}</span>`
      : '<span class="pending-affects">只影响历史对照</span>';
    return `<div class="pending-item ${statusCls}" data-pending-id="${esc(p.id)}">
      <div class="pending-top"><b>${esc(p.title)}</b><span class="pending-status ${statusCls}">${statusText}</span></div>
      <p class="pending-ask">${esc(p.ask)}</p>
      <p class="pending-how"><i>怎么核</i>${esc(p.how)}</p>
      ${affects}
      <div class="pending-actions">
        <button type="button" class="pending-btn ok${p.status === 'confirmed' ? ' active' : ''}" data-check-id="${esc(p.id)}" data-check-state="confirmed">标记已核对</button>
        <button type="button" class="pending-btn no${p.status === 'rejected' ? ' active' : ''}" data-check-id="${esc(p.id)}" data-check-state="rejected">无法核对</button>
        ${p.status === 'pending' ? '' : `<button type="button" class="pending-btn reset" data-check-id="${esc(p.id)}" data-check-state="pending">撤销</button>`}
      </div>
    </div>`;
  }).join('');
}

// 跳转后的定位提示：告诉用户现在停在哪一回合、哪一秒，以及能不能一键退回。
function renderJumpNote() {
  const el = $('#replayJumpNote');
  if (!el) return;
  const r = state.replay || {};
  const round = r.focusRound;
  if (!round) { el.hidden = true; el.innerHTML = ''; return; }
  const t = r.focusT;
  const at = Number.isFinite(t) ? mmss(Math.max(0, (t - (r.focusStartMs || t)) / 1000)) : null;
  el.hidden = false;
  el.innerHTML = `<span class="jump-dot"></span>已定位 第 ${round} 回合${at ? ` · 回合内 ${at}` : ''}<span class="jump-hint">逐枪已筛到该回合${Number.isFinite(t) ? '，并对准这一枪' : ''}</span><button type="button" class="jump-clear" data-jump-clear="1">取消定位</button>`;
}

function renderReplayHero(view) {
  const box = $('#replayHeroCard');
  const lib = window.ValoCoach;
  if (!box) return;
  if (!lib || typeof lib.heroNote !== 'function') { box.innerHTML = ''; box.hidden = true; return; }
  let out = null;
  try { out = lib.heroNote(view); } catch (_) { out = null; }
  renderReplayHeroCard(out && out.hero);
}

// 本场英雄卡：头像 + 定位 + 核心打法 + 最该记住的一条 + 攻防职责。
// 技能/术语的解释只在知识库里供教练层判断使用，界面不铺开当说明书。
function renderReplayHeroCard(hero) {
  const box = $('#replayHeroCard');
  if (!box) return;
  if (!hero) { box.innerHTML = ''; box.hidden = true; return; }
  box.hidden = false;
  const duty = hero.roleDuty || {};
  const portrait = hero.uuid ? `../assets/agents/${esc(hero.uuid)}.png` : '';
  const avatar = portrait
    ? `<div class="hero-avatar"><img src="${portrait}" alt="${esc(hero.name || '英雄')}" loading="lazy"/></div>`
    : `<div class="hero-avatar placeholder">${esc((hero.name || '?').slice(0, 1))}</div>`;
  box.innerHTML = `
    <div class="hero-card">
      <div class="hero-card-top">
        ${avatar}
        <div class="hero-identity">
          <span class="section-kicker">本场英雄 · ${esc(hero.role || '')}</span>
          <h4>${esc(hero.name || '')}</h4>
          <p>${esc(hero.core || '')}</p>
        </div>
      </div>
      <div class="hero-focus"><b>最该记住的一条</b>${esc(hero.focus || '')}</div>
      <div class="hero-duty"><b>进攻</b>${esc(duty.attack || '')}</div>
      <div class="hero-duty"><b>防守</b>${esc(duty.defend || '')}</div>
    </div>`;
}

function setReplayFocus(round, t) {
  const r = state.replay;
  if (!r || !r.brief) return;
  const same = r.focusRound === round;
  r.focusRound = same ? null : round;
  r.focusT = same ? null : t;
  const rec = ((r.brief.rounds || []).find((x) => x.round === round)) || null;
  const startAnchor = rec && (rec.anchors || [])[0];
  r.focusStartMs = startAnchor && Number.isFinite(startAnchor.t) ? startAnchor.t : null;
  r.shotMode = r.focusRound ? `round:${r.focusRound}` : 'focus';
  renderReplayRounds(r.brief);
  renderReplayShots(r.brief);
  renderJumpNote();
  const fold = $('#replayShotFold');
  if (fold && r.focusRound) fold.open = true;
  if (r.focusRound) {
    const row = $(`#replayRounds .replay-round-row[data-round="${r.focusRound}"]`);
    if (row) row.scrollIntoView({ block: 'center' });
    if (t !== null && t !== undefined && Number.isFinite(t)) {
      const shot = $(`#replayShots .replay-shot-row[data-round="${r.focusRound}"][data-t="${t}"]`);
      if (shot) {
        shot.classList.add('flash');
        setTimeout(() => shot.classList.remove('flash'), 1600);
      }
    }
  }
}

function focusMetric(id) {
  const row = document.getElementById(`metric-${id}`);
  if (!row) return;
  row.classList.add('flash');
  row.scrollIntoView({ block: 'center' });
  setTimeout(() => row.classList.remove('flash'), 1500);
}

function renderReplay() {
  const r = state.replay;
  const meta = $('#replayMeta');
  if (r.loading && meta) { meta.textContent = '正在解析回放…'; return; }
  renderReplayNotice();
  if (r.env) renderReplayRecent();
  renderReplayIdentity(r);
  renderSelfPicker(r);
  renderReplayVitals(r);
  renderReplayHeat(r);
  if (!r.view) {
    // 已经解出十人、只差「哪个是我」时，别再摆「请选择 .vrf」的空态引导，
    // 那会让人以为文件没读进来。这时候该看的是选人面板和体检卡。
    const picking = Boolean(r.needSelf && (r.slots || []).length);
    if ($('#replayEmpty')) $('#replayEmpty').hidden = picking;
    if ($('#replayResult')) $('#replayResult').hidden = true;
    if (meta) meta.textContent = picking ? '已解开回放，等你确认视角' : '尚未载入回放';
    // 首次进页自动扫一次回放目录：把「上次那场」和 Demos 路径直接摆出来，省得手动翻盘符。
    if (!r.envLoaded && !r.loading) { r.envLoaded = true; refreshReplayEnv(); }
    return;
  }
  if ($('#replayEmpty')) $('#replayEmpty').hidden = true;
  if ($('#replayResult')) $('#replayResult').hidden = false;
  const v = r.view;
  const s = v.samples || {};
  if (meta) {
    // 交火口径下没有「开火」这个数，硬写 0 次会让人以为一枪没打。
    const fireBit = v.basis === 'geometry'
      ? `${s.engagements || 0} 次交火`
      : `${s.shots || 0} 次开火`;
    const bits = [`${s.rounds || 0} 回合`, fireBit, `${s.moves || 0} 帧`];
    if (v.meta && v.meta.map) bits.unshift(v.meta.map);
    // 对齐状态是这一页最该先看见的事：回合胜负与 K/D 到底有没有真值来源。
    if (v.join && v.join.ok) bits.push(`战绩已对齐 ${Math.round((v.join.agreement || 0) * 100)}%`);
    meta.textContent = bits.join(' · ');
  }

  const lib = window.ValoBrief;
  if (!lib || typeof lib.buildBrief !== 'function') {
    if ($('#briefHeadline')) $('#briefHeadline').textContent = '简报模块未加载。';
    return;
  }
  let brief = null;
  try {
    brief = lib.buildBrief(v, {
      baseline: replayBaselineInfo(),
      previous: r.previous || null,
      // 待核对的手动标记：confirmed / rejected，影响结论能不能当定论。
      checks: r.checks || {},
      // 基准线：自我历史档案优先，其次段位参考带。
      selfBase: replayArchiveBaseline(),
      rank: replayRankKey(),
    });
  } catch (err) {
    console.error('buildBrief failed', err);
    brief = null;
  }
  if (!brief) {
    if ($('#briefHeadline')) $('#briefHeadline').textContent = '简报生成失败，请看下方指标表。';
    return;
  }
  r.brief = brief;
  renderReplayBrief(brief);
  renderReplaySides(brief);
  renderReplayHero(v);
  renderReplayCharts(brief, v);
  renderReplayMetrics(brief);
  renderReplayClutches(brief);
  renderReplayRounds(brief);
  renderReplayShots(brief);
  renderReplayPending(brief);
  renderReplayNote(v);
  renderJumpNote();
  hydrateIcons($('#page-replay') || document);
  if (!r.savedScore && brief.score.value !== null) {
    writePrevReplayScore(brief.score.value, brief.score.parts);
    r.savedScore = true;
  }
  // 入档：这次的结果成为下一次的「自我对照」。只存数值，不存文案。
  const id = replayArchiveId(v);
  if (id && id !== r.archiveId) {
    const metrics = {};
    for (const m of brief.metrics || []) {
      if (m && m.id && typeof m.value === 'number' && Number.isFinite(m.value)) metrics[m.id] = m.value;
    }
    const meta = v.meta || {};
    writeReplayArchive({
      id,
      at: new Date().toISOString(),
      map: meta.map || '',
      agent: meta.agent || '',
      source: meta.source || 'replay',
      score: brief.score.value,
      metrics,
    });
    r.archiveId = id;
    r.archive = readReplayArchive();
  }
}

async function loadDemoReplay() {
  if (!api.replayDemo) { toast('当前版本不支持录像分析。', 'error'); return; }
  state.replay.loading = true;
  renderReplay();
  try {
    const res = await api.replayDemo();
    if (!res || !res.ok) throw new Error(res?.error || '演示回放载入失败');
    state.replay = {
      view: res.analysis, raw: res.raw, info: null, demo: true, fileName: '', loading: false,
      // 「较上一局」只跟真正分析过的上一份回放比，读一次就固化，重绘不会漂。
      previous: readPrevReplayScore(), focusRound: null, focusT: null, focusStartMs: null, shotMode: 'focus', savedScore: false, brief: null, checks: {}, scoreOpen: false,
    };
    toast('演示回放已载入，下面全是合成数据。');
  } catch (error) {
    state.replay.loading = false;
    toast(error.message || '演示回放载入失败', 'error');
  }
  renderReplay();
}

// 解析失败时把「能打开但解不出数据」和「文件真的坏了」分开说，别让用户反复换文件试。
function showReplayDiagnostic(error, hint) {
  const box = $('#replayDiagnostic');
  if (!box) {
    toast(String(error || '回放解析失败'), 'error');
    return;
  }
  $('#replayDiagTitle').textContent = String(error || '回放解析失败');
  $('#replayDiagHint').textContent = String(hint || '');
  $('#replayDiagHint').hidden = !hint;
  box.hidden = false;
}

// 回放体检：这份文件到底读出了什么，摆出来给人看。
// 枪法类指标依赖开火/击杀事件，那层还没解出来——页面必须先给出真实内容，
// 否则用户只会看到一个空白页面，以为程序坏了。
function renderReplayVitals(r) {
  const box = $('#replayVitals');
  if (!box) return;
  const v = r.vitals;
  if (!v) { box.hidden = true; return; }
  box.hidden = false;
  const flag = $('#replayVitalsFlag');
  if (flag) {
    const ok = v.moves > 0;
    const withRounds = Number(v.roundWindows || 0) > 0;
    flag.textContent = !ok ? '未解出位置' : (withRounds ? '位置、视角与回合已解出' : '位置与视角已解出');
    flag.dataset.mode = ok ? 'ok' : 'bad';
  }
  const meta = $('#replayVitalsMeta');
  if (meta) {
    const mm = Math.floor((Number(v.lengthMs) || 0) / 60000);
    const ss = Math.round(((Number(v.lengthMs) || 0) % 60000) / 1000);
    const bits = [];
    if (v.version) bits.push(`<span><b>版本</b> ${esc(v.version)}</span>`);
    if (v.mapId) bits.push(`<span><b>地图</b> ${esc(v.mapId)}</span>`);
    if (v.lengthMs) bits.push(`<span><b>时长</b> ${mm}:${String(ss).padStart(2, '0')}</span>`);
    if (v.timestamp) bits.push(`<span><b>录制于</b> ${esc(String(v.timestamp).replace('T', ' ').slice(0, 19))}</span>`);
    bits.push(`<span><b>位置帧</b> ${Number(v.moves || 0).toLocaleString()}</span>`);
    bits.push(`<span><b>带视角</b> ${Number(v.withView || 0).toLocaleString()}</span>`);
    // 回合边界是从相位结束事件还原的，不依赖击杀，所以这一格是真数
    if (Number(v.roundWindows || 0) > 0) {
      bits.push(`<span><b>回合</b> ${Number(v.roundWindows)}</span>`);
      if (Number(v.combatMs || 0) > 0) {
        bits.push(`<span><b>战斗时段</b> ${(Number(v.combatMs) / 60000).toFixed(1)} 分</span>`);
      }
    }
    meta.innerHTML = bits.join('');
  }
  const slotsBox = $('#replayVitalsSlots');
  if (slotsBox) {
    const me = r.identity && r.identity.ok ? Number(r.identity.slot) : (r.view?.meta ? null : null);
    slotsBox.innerHTML = (r.slots || []).map((s) => `
      <span class="replay-vitals-slot${me !== null && Number(s.slot) === me ? ' me' : ''}">
        <i>${esc(s.team || '')}</i><b>${esc(s.agent || '未知英雄')}</b>
      </span>`).join('');
  }
  const note = $('#replayVitalsNote');
  if (note) {
    const noShots = !v.shots;
    const hasWindows = Number(v.roundWindows || 0) > 0;
    if (noShots && hasWindows && v.join && v.join.ok) {
      note.textContent = `位置、视角和 ${Number(v.roundWindows)} 个回合的边界都是真的。这一局已对上官方战绩（阵亡指纹吻合 ${Math.round((v.join.agreement || 0) * 100)}%），回合胜负、攻防归属、本人击杀与每回合伤害、K/D、爆头率、ADR、残局胜负取战绩真值；逐发弹道与弹着点回放里没有，头线、准星偏差、锁定时间改用「准星压到敌方头上的交火窗口」来算。`;
    } else if (noShots && hasWindows) {
      note.textContent = `位置、视角和 ${Number(v.roundWindows)} 个回合的边界都是真的。开火与命中这一层（子弹、伤害、爆头）回放里没有，所以命中率/爆头率/伤害不给数；头线、准星偏差、锁定时间改用「准星压到敌方头上的交火窗口」来算，阵亡与存活时长由位置流中断还原。这一局没能对上官方战绩，回合胜负与 K/D 也留空。`;
    } else if (noShots) {
      note.textContent = '这份回放只解出了位置与视角：开火与命中这一层没有，枪法类指标一律不显示，也不拿估算值凑数。';
    } else {
      note.textContent = '位置与视角已解出，其余数据按实际解出的部分显示。';
    }
  }
}

// 站位热力图：只用位置采样，不依赖开火数据
function renderReplayHeat(r) {
  const box = $('#replayHeat');
  const host = $('#replayHeatCanvas');
  if (!box || !host) return;
  const allCells = (r.view && r.view.position && r.view.position.cells) || [];
  const combatCells = (r.view && r.view.position && r.view.position.combatCells) || [];
  // 有回合窗口就用「只看战斗阶段」那份：买枪阶段跑位会把图糊成一条从出生点
  // 出发的线，把架点、出枪这些真正关心的站位盖掉。没有窗口才退回整场。
  const useCombat = combatCells.length > 0;
  const cells = useCombat ? combatCells : allCells;
  const b = r.vitals && r.vitals.bounds;
  if (!cells.length || !b) { box.hidden = true; return; }
  box.hidden = false;
  const maxCount = Math.max(1, ...cells.map((c) => c.count));
  // 铺底图要三样东西齐：小地图素材、地图元数据、这张图的坐标标定。
  // 标定（朝向/缩放/平移）来自 assets/world-calib.json，是用官方 callouts 对着
  // 小地图 alpha 拟合出来的；缺标定就不铺底图，改画无底图的点阵，绝不现猜坐标。
  const meta = r.vitals.mapName || r.vitals.mapUuid ? mapMetaFor(r.vitals.mapName, r.vitals.mapUuid) : null;
  const A = window.ValoAnalytics;
  const calib = r.vitals.worldCalib || null;
  const useMap = Boolean(meta && calib && A && typeof A.worldPoint === 'function');
  const spanX = Math.max(1, b.maxX - b.minX);
  const spanY = Math.max(1, b.maxY - b.minY);
  const placed = [];
  for (const c of cells) {
    let px = null;
    let py = null;
    if (useMap) {
      // 标定已经把「世界坐标 → 小地图像素」的朝向转进去了，底图不能再转一次
      const pt = A.worldPoint(c.x, c.y, meta, calib);
      if (!pt) continue;
      px = pt.x * 100;
      py = pt.y * 100;
    } else {
      px = ((c.x - b.minX) / spanX) * 100;
      py = 100 - ((c.y - b.minY) / spanY) * 100;
    }
    const r2 = useMap ? 1.1 + 2.6 * Math.sqrt(c.count / maxCount) : 0.7 + 1.7 * Math.sqrt(c.count / maxCount);
    const op = 0.18 + 0.55 * (c.count / maxCount);
    placed.push(`<circle cx="${px.toFixed(2)}" cy="${py.toFixed(2)}" r="${r2.toFixed(2)}" fill="var(--cyan)" opacity="${op.toFixed(2)}"></circle>`);
  }
  const base = useMap ? minimapAsset(r.vitals.mapName, r.vitals.mapUuid) : null;
  const baseImg = base
    ? `<img class="replay-heat-base" src="${esc(base)}" alt="${esc(r.vitals.mapName || '')}" />`
    : '';
  const pos = (r.view && r.view.position) || {};
  const sampleCount = Number(useCombat ? pos.combatSamples || 0 : pos.samples || 0).toLocaleString();
  const scope = useCombat ? `战斗阶段 · ${Number(pos.combatRounds || 0)} 个回合` : '整场（含买枪跑位）';
  const note = useMap
    ? `${esc(r.vitals.mapName || '地图')} · ${scope} · ${sampleCount} 个位置采样 · ${placed.length} 个停留区`
    : `未找到这张图的小地图标定 · ${scope} · ${sampleCount} 个位置采样 · ${placed.length} 个停留区`;
  host.innerHTML = `${baseImg}<svg viewBox="0 0 100 100" preserveAspectRatio="none" class="replay-heat-svg${useMap ? ' on-map' : ''}">${placed.join('')}</svg>
    <span class="replay-heat-legend">${note}</span>`;
}

// 「哪个视角是我」：回放是服务器侧录像，十人一视同仁，身份得靠战绩反推；
// 反推不出来就让用户点一下。手动选完仍是同一个文件，不用再读一遍盘。
function renderReplayIdentity(r) {
  const box = $('#replayIdentity');
  if (!box) return;
  if (!r.view || !r.identity || !r.identity.ok) { box.hidden = true; return; }
  const idn = r.identity;
  const slotInfo = (r.slots || []).find((s) => Number(s.slot) === Number(idn.slot));
  const nameEl = $('#replayIdentityName');
  if (nameEl) {
    const agent = slotInfo?.agent || (r.view.meta && r.view.meta.agent) || '未知英雄';
    const team = slotInfo?.team ? ` · ${slotInfo.team}` : '';
    nameEl.textContent = `${agent}${team}`;
  }
  const manual = idn.confidence === 'manual';
  const tag = $('#replayIdentityTag');
  if (tag) {
    tag.textContent = manual ? '手动指定' : '自动识别';
    tag.dataset.mode = manual ? 'manual' : 'auto';
  }
  const why = $('#replayIdentityWhy');
  if (why) why.textContent = idn.reason || '';
  box.hidden = false;
}

function renderSelfPicker(r) {
  const box = $('#replayPickSelf');
  if (!box) return;
  const show = Boolean((r.needSelf || r.pickingSelf) && (r.slots || []).length);
  box.hidden = !show;
  if (!show) return;
  const note = $('#replayPickSelfNote');
  if (note) {
    note.textContent = r.identityNote
      ? `没能自动认出你（${r.identityNote}）。点一下你的英雄，整页分析会切到那个视角。`
      : '回放是服务器侧录像，本身不记录「谁在录制」。点一下你的英雄，整页分析就会切换到这个视角。';
  }
  const grid = $('#replayPickSelfGrid');
  if (!grid) return;
  grid.innerHTML = (r.slots || []).map((s) => `
    <button class="replay-pickself-item" data-pick-slot="${Number(s.slot)}">
      <span class="replay-pickself-team">${esc(s.team || '')}</span>
      <b>${esc(s.agent || '未知英雄')}</b>
      <span class="replay-pickself-idx">第 ${Number(s.slot) + 1} 号</span>
    </button>`).join('');
}

async function chooseReplaySelf(slot) {
  if (!api.replayChooseSelf) { toast('当前版本不支持切换视角。', 'error'); return; }
  state.replay.loading = true;
  renderReplay();
  try {
    const res = await api.replayChooseSelf(slot);
    if (!res || !res.ok) {
      state.replay.loading = false;
      toast(res?.error || '切换视角失败', 'error');
      renderReplay();
      return;
    }
    state.replay = {
      ...state.replay,
      view: res.analysis, raw: res.raw, info: res.info || state.replay.info, demo: false,
      loading: false, needSelf: false, pickingSelf: false,
      slots: res.slots || state.replay.slots, identity: res.identity || null, identityNote: '',
      vitals: res.vitals || state.replay.vitals || null,
      previous: readPrevReplayScore(), focusRound: null, focusT: null, focusStartMs: null,
      shotMode: 'focus', savedScore: false, brief: null, checks: {}, scoreOpen: false,
    };
    toast('已切换到你选的视角');
  } catch (error) {
    state.replay.loading = false;
    toast(error.message || '切换视角失败', 'error');
  }
  renderReplay();
}

async function importReplay(options = {}) {
  if (!api.replayParse) { toast('当前版本不支持录像分析。', 'error'); return; }
  // 带 filePath 时直接解析这一份（「继续分析上次那场」），不再弹文件对话框。
  const filePath = options && options.filePath ? String(options.filePath) : '';
  state.replay.loading = true;
  renderReplay();
  try {
    const res = await api.replayParse(filePath ? { filePath } : undefined);
    if (!res || res.canceled) {
      state.replay.loading = false;
      renderReplay();
      return;
    }
    if (!res.ok) {
      // 解析失败要给出真正的原因（版本没适配 / 文件损坏），不能只丢一句「可能损坏」。
      state.replay.loading = false;
      showReplayDiagnostic(res.error, res.hint);
      renderReplay();
      return;
    }
    // 认出人了就直接出分析；认不出（没同步战绩、或同组同名英雄）就把十人摆出来让用户点一下。
    if (res.needSelf) {
      state.replay = {
        ...state.replay,
        view: null, raw: null, info: res.info || null, demo: false,
        fileName: res.fileName || '', filePath: res.filePath || filePath,
        loading: false, needSelf: true, slots: res.slots || [], identityNote: res.identity?.reason || '',
        vitals: res.vitals || null,
      };
      renderReplay();
      refreshReplayEnv();
      return;
    }
    // 合并而不是整体替换：分组、段位、参考值展开这些用户选择不该因为重新导入被清掉。
    state.replay = {
      ...state.replay,
      view: res.analysis, raw: res.raw, info: res.info || null, demo: false, fileName: res.fileName || '', filePath: res.filePath || filePath,
      loading: false, needSelf: false, pickingSelf: false,
      slots: res.slots || [], identityNote: '', vitals: res.vitals || state.replay.vitals || null,
      identity: res.identity || null,
      // 「较上一局」读一次就固化，重绘不会漂。
      previous: readPrevReplayScore(), focusRound: null, focusT: null, focusStartMs: null, shotMode: 'focus', savedScore: false, brief: null, checks: {}, scoreOpen: false,
    };
    toast(`已解析 ${res.fileName || '回放'}${res.info?.withView ? ` · ${res.info.withView} 帧含视角` : ''}`);
    // 路径记忆写盘了，界面上的「上次那场」要跟着换。
    refreshReplayEnv();
  } catch (error) {
    state.replay.loading = false;
    toast(error.message || '回放解析失败', 'error');
  }
  renderReplay();
}

// 回放目录探测与「上次那场」：主进程负责扫盘，这里只渲染结果。
// 只在进页面时自动刷一次，避免每次重绘都去扫一遍所有盘符。
async function refreshReplayEnv() {
  if (!api.replayEnv) return;
  try {
    state.replay.env = await api.replayEnv();
  } catch (error) {
    state.replay.env = { ok: false, error: String(error?.message || error), dirs: [], last: null };
  }
  state.replay.envLoaded = true;
  renderReplayRecent();
}

function formatFileSize(bytes) {
  const n = Number(bytes) || 0;
  if (!n) return '';
  if (n >= 1024 * 1024 * 1024) return `${(n / 1024 / 1024 / 1024).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(n / 1024 / 1024))} MB`;
}

// 回放的修改时间就是「这局打完的时刻」，带上它用户才认得出是哪一场。
function formatReplayTime(ms) {
  const n = Number(ms) || 0;
  if (!n) return '';
  const d = new Date(n);
  const p = (x) => String(x).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function renderReplayRecent() {
  const env = state.replay.env;
  const box = $('#replayRecent');
  const btn = $('#replayLastButton');
  const last = env && env.ok ? env.last : null;
  if (btn) {
    btn.hidden = !last || !last.file;
    btn.title = last ? `直接解析 ${last.file}` : '';
  }
  if (!box) return;
  if (!last && !(env && env.ok && env.dirs && env.dirs.length)) { box.hidden = true; return; }
  const bits = [];
  if (last) {
    const size = formatFileSize(last.size);
    bits.push(`<b>上次打开</b> <code>${esc(last.name || '')}</code>${size ? ` · ${size}` : ''}`);
    const when = formatReplayTime(last.mtime);
    if (when) bits.push(`<span class="replay-recent-time">${when}</span>`);
    bits.push(`<span class="replay-recent-dir">${esc(last.dir || '')}</span>`);
  }
  const dir = env && env.ok && env.dirs && env.dirs[0];
  if (dir) {
    bits.push(`<b>已自动找到回放目录</b> <span class="replay-recent-dir">${esc(dir.dir)}</span> · ${dir.count} 个回放`);
  }
  box.innerHTML = bits.join('<span class="replay-recent-sep">|</span>');
  box.hidden = false;
  hydrateIcons(box);
}

function bindEvents() {
  // 录像页联动：结论里的回合号、数据 ID、逐枪筛选都走这一处委托，
  // 避免每次重绘都要重新挂事件。
  document.addEventListener('click', (event) => {
    // 指标分组：只重绘指标表，不重跑简报。
    const groupBtn = event.target.closest('[data-metric-group]');
    if (groupBtn) {
      state.replay.group = groupBtn.dataset.metricGroup || 'all';
      if (state.replay.brief) renderReplayMetrics(state.replay.brief);
      return;
    }
    // 段位参考带切换：ref 是在 buildBrief 里算的，必须重跑。
    const rankBtn = event.target.closest('[data-ref-rank]');
    if (rankBtn) {
      state.replay.rank = rankBtn.dataset.refRank || 'plat';
      renderReplay();
      return;
    }
    const refToggle = event.target.closest('[data-ref-toggle]');
    if (refToggle) {
      state.replay.refOpen = !state.replay.refOpen;
      if (state.replay.brief) renderReplayRefBar(state.replay.brief);
      return;
    }
    const dataEl = event.target.closest('[data-data-id]');
    if (dataEl) { focusMetric(dataEl.dataset.dataId); return; }
    // 总分构成：展开/收起
    const scoreToggle = event.target.closest('[data-score-toggle]');
    if (scoreToggle) {
      const box = $('#scoreBreakdown');
      if (box) {
        state.replay.scoreOpen = box.hidden;
        box.hidden = !state.replay.scoreOpen;
        scoreToggle.setAttribute('aria-expanded', state.replay.scoreOpen ? 'true' : 'false');
        scoreToggle.textContent = state.replay.scoreOpen ? '收起构成' : '看构成';
      }
      return;
    }
    // 待核对：标记后重跑简报，未核验的结论不许当定论
    const checkBtn = event.target.closest('[data-check-id]');
    if (checkBtn) {
      const r = state.replay || {};
      const id = checkBtn.dataset.checkId;
      const next = checkBtn.dataset.checkState || 'pending';
      r.checks = r.checks || {};
      if (next === 'pending') delete r.checks[id];
      else r.checks[id] = next;
      renderReplay();
      const label = next === 'confirmed' ? '已标记为核对通过' : (next === 'rejected' ? '已标记为无法核对，相关结论已撤下' : '已撤销标记');
      toast(label);
      return;
    }
    const jumpClear = event.target.closest('[data-jump-clear]');
    if (jumpClear) { setReplayFocus(state.replay.focusRound, null); return; }
    const shotTab = event.target.closest('[data-shot-mode]');
    if (shotTab) {
      state.replay.shotMode = shotTab.dataset.shotMode;
      if (state.replay.brief) renderReplayShots(state.replay.brief);
      return;
    }
    const jump = event.target.closest('[data-jump-round]');
    if (jump) {
      const t = jump.dataset.jumpT === '' ? null : Number(jump.dataset.jumpT);
      setReplayFocus(Number(jump.dataset.jumpRound), Number.isFinite(t) ? t : null);
      return;
    }
    const roundRow = event.target.closest('.replay-round-row[data-round]');
    if (roundRow) { setReplayFocus(Number(roundRow.dataset.round), null); return; }
    const shotRow = event.target.closest('.replay-shot-row[data-round][data-t]');
    if (shotRow && shotRow.dataset.round) {
      const rn = Number(shotRow.dataset.round);
      const tt = Number(shotRow.dataset.t);
      // 同一回合内点某一枪：只挪定位，不再切换回合（切换会把它关掉）。
      if (state.replay.focusRound === rn) {
        state.replay.focusT = tt;
        renderJumpNote();
        shotRow.classList.add('flash');
        setTimeout(() => shotRow.classList.remove('flash'), 1600);
      } else {
        setReplayFocus(rn, tt);
      }
    }
  });
  document.addEventListener('error', (event) => {
    if (event.target instanceof HTMLImageElement) event.target.style.display = 'none';
  }, true);
  $$('.nav-item[data-page]').forEach((button) => button.addEventListener('click', () => {
    // 点左侧「英雄分析」= 回到完整英雄榜，不能把顶部搜索里的单个英雄筛选一直带着。
    if (button.dataset.page === 'agents' && state.filters.agent !== 'all') {
      state.filters.agent = 'all';
      $('#agentFilter').value = 'all';
    }
    switchPage(button.dataset.page);
  }));
  document.addEventListener('click', (event) => {
    const back = event.target.closest('[data-map-back]');
    if (back) { closeMapDetail(); return; }
    const heat = event.target.closest('[data-heat]');
    if (heat) {
      event.stopPropagation();
      state.heatmapMode = heat.dataset.heat === 'death' ? 'death' : 'kill';
      if (!$('#mapDetailView').hidden && $('#mapDetailView .heatmap-block')) {
        $$('#mapDetailView .heatmap-switch button').forEach((button) => button.classList.toggle('active', button.dataset.heat === state.heatmapMode));
        paintHeatmaps($('#mapDetailView'));
      } else if (state.page === 'maps') renderMaps();
      return;
    }
    const go = event.target.closest('[data-go]');
    if (go) switchPage(go.dataset.go);
    const map = event.target.closest('.map-analysis-card[data-map],.map-preview[data-map]');
    if (map) {
      if (state.page === 'maps') {
        openMapDetail(map.dataset.map);
      } else {
        state.filters.map = map.dataset.map;
        $('#mapFilter').value = state.filters.map;
        switchPage('maps');
        renderAll();
      }
      return;
    }
    const agent = event.target.closest('[data-agent]');
    if (agent) {
      state.filters.agent = agent.dataset.agent;
      $('#agentFilter').value = state.filters.agent;
      renderAll();
      toast(`已筛选英雄：${agent.dataset.agent}`);
      return;
    }
    const match = event.target.closest('[data-match]');
    if (match) openMatch(match.dataset.match);
    const pageButton = event.target.closest('[data-page-number]');
    if (pageButton) {
      state.matchPage = Number(pageButton.dataset.pageNumber);
      renderMatches();
    }
    const close = event.target.closest('[data-close]');
    if (close) closeModal(close.dataset.close);
    const expand = event.target.closest('#drawerExpandButton');
    if (expand) {
      const drawer = expand.closest('.match-drawer');
      const wide = drawer.classList.toggle('wide');
      expand.textContent = wide ? '收起' : '宽屏';
      expand.title = wide ? '恢复默认宽度' : '宽屏查看详情';
    }
    const windowButton = event.target.closest('[data-window]');
    if (windowButton) api[windowButton.dataset.window]();
  });
  $('#rangeFilter').addEventListener('change', (e) => { state.filters.days = Number(e.target.value); state.matchPage = 1; renderAll(); });
  $('#modeFilter').addEventListener('change', (e) => { state.filters.mode = e.target.value; state.matchPage = 1; renderAll(); });
  $('#seasonFilter').addEventListener('change', (e) => { state.filters.season = e.target.value; state.matchPage = 1; renderAll(); });
  // 生涯页内的赛幕筛选：与顶部筛选栏是同一个 state，改任意一处都同步另一处。
  $('#careerSeasonSelect')?.addEventListener('change', (e) => {
    state.filters.season = e.target.value;
    state.matchPage = 1;
    if ($('#seasonFilter')) $('#seasonFilter').value = e.target.value;
    renderAll();
  });
  $('#mapFilter').addEventListener('change', (e) => { state.filters.map = e.target.value; state.matchPage = 1; renderAll(); });
  $('#agentFilter').addEventListener('change', (e) => { state.filters.agent = e.target.value; state.matchPage = 1; renderAll(); });
  let searchTimer;
  $('#matchSearch').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { state.filters.query = e.target.value.trim(); state.matchPage = 1; renderMatches(); }, 160);
  });
  $('#mapSort').addEventListener('change', renderMaps);
  $('#agentSort').addEventListener('change', renderAgents);
  $$('.chart-panel .chart-switch button, .chart-switch:not(#careerTrendSwitch) button').forEach((button) => button.addEventListener('click', () => {
    state.chartMetric = button.dataset.metric;
    renderTrendChart(filteredMatches({ analysis: true }), currentSummary());
  }));
  $$('#careerTrendSwitch button').forEach((button) => button.addEventListener('click', () => {
    state.careerTrendMetric = button.dataset.metric;
    renderCareer();
  }));
  $('#syncButton').addEventListener('click', syncData);
  $('#importButton').addEventListener('click', importData);
  $('#dataImportButton').addEventListener('click', importData);
  $('#exportButton').addEventListener('click', exportData);
  bindDeepEvents();
  $('#replayImportButton')?.addEventListener('click', () => importReplay());
  $('#replaySwitchSelf')?.addEventListener('click', () => {
    if (!(state.replay.slots || []).length) { toast('这份回放没解出十人视角，无法切换。', 'error'); return; }
    state.replay.pickingSelf = true;
    renderReplay();
  });
  $('#replayPickSelfGrid')?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-pick-slot]');
    if (!btn) return;
    chooseReplaySelf(Number(btn.getAttribute('data-pick-slot')));
  });
  // 一键重解析上次那场：路径由主进程记住，不弹对话框。
  $('#replayLastButton')?.addEventListener('click', () => {
    const last = state.replay.env && state.replay.env.last;
    if (!last || !last.file) { toast('还没记住上次的回放，先选一个文件。', 'error'); return; }
    importReplay({ filePath: last.file });
  });
  $('#replayDemoButton')?.addEventListener('click', loadDemoReplay);
  $('#reportPdfButton')?.addEventListener('click', () => exportReport('pdf'));
  $('#reportImageButton')?.addEventListener('click', () => exportReport('image'));
  $('#reportRange')?.addEventListener('change', updateReportStat);
  $('#checkUpdateButton')?.addEventListener('click', checkUpdate);
  $('#downloadUpdateButton')?.addEventListener('click', () => {
    if (updateState?.hasUpdate && typeof api.downloadUpdate === 'function') {
      downloadUpdate().catch((error) => toast(`下载失败：${error.message}`, 'error'));
      return;
    }
    const url = updateState?.downloadUrl || aboutInfo.releasesUrl;
    api.openExternal(url).catch((error) => toast(`打开下载页失败：${error.message}`, 'error'));
  });
  $('#accountCard').addEventListener('click', openAccountModal);
  $('#accountList').addEventListener('click', async (event) => {
    const del = event.target.closest('[data-delete-account]');
    if (del) {
      confirmDeleteAccount(del.dataset.deleteAccount, del.dataset.accountLabel || '该账号');
      return;
    }
    const button = event.target.closest('[data-switch-account]');
    if (!button) return;
    try {
      setState(await api.switchAccount(button.dataset.switchAccount));
      closeModal('accountModal');
      toast('已切换账号，数据已隔离加载。');
    } catch (error) { toast(error.message, 'error'); }
  });
  $('#accountAddButton').addEventListener('click', () => { closeModal('accountModal'); openWegameLogin(); });
  $('#accountLogoutButton').addEventListener('click', () => { closeModal('accountModal'); disconnectWegame(); });
  $('#emptyConnectButton').addEventListener('click', openWegameLogin);
  $('#demoConnectButton').addEventListener('click', openWegameLogin);
  $('#dataWegameConnect')?.addEventListener('click', openWegameLogin);
  $('#dataWegameSync')?.addEventListener('click', syncWegameCareer);
  $('#dataWegameDisconnect')?.addEventListener('click', disconnectWegame);
  $('#emptyDemoButton').addEventListener('click', loadDemo);
  $('#wegameConnectBtn')?.addEventListener('click', openWegameLogin);
  $('#wegameSyncBtn')?.addEventListener('click', syncWegameCareer);
  $('#wegameDisconnectBtn')?.addEventListener('click', disconnectWegame);
  $('#wegameCancelQrButton')?.addEventListener('click', cancelWegameQr);
  $$('[data-wegame-provider]').forEach((button) => button.addEventListener('click', () => setWegameProvider(button.dataset.wegameProvider)));
  $('#formatHelpButton').addEventListener('click', () => openModal('formatModal'));
  $('#downloadTemplateButton').addEventListener('click', downloadTemplate);
  $('#settingsButton').addEventListener('click', () => openModal('settingsModal'));
  $('#openSettingsButton').addEventListener('click', () => openModal('settingsModal'));
  $('#saveSettingsButton').addEventListener('click', saveSettings);
  $('#modalSettingTheme').addEventListener('change', previewSettings);
  $('#modalSettingFontScale').addEventListener('change', previewSettings);
  $('#themeQuickButton').addEventListener('click', cycleTheme);
  $('#resetButton').addEventListener('click', () => confirmAction({
    title: '确认清除本机数据？', text: '这会删除全部战绩、个人档案与加密登录态。导出备份后也无法自动恢复，此操作不可撤销。', okText: '确认清除',
    onOk: async () => { setState(await api.resetData()); toast('本机数据已清除。'); },
  }));
  $('#confirmCancel').addEventListener('click', () => closeModal('confirmModal'));
  $('#deleteAccountCancel').addEventListener('click', () => closeModal('deleteAccountModal'));
  $$('.modal-backdrop,.drawer-backdrop,.confirm-backdrop').forEach((backdrop) => backdrop.addEventListener('click', (event) => {
    if (event.target !== backdrop) return;
    if (backdrop.id === 'wegameLoginModal') cancelWegameQr();
    else closeModal(backdrop.id);
  }));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      const open = $$('.modal-backdrop:not([hidden]),.drawer-backdrop:not([hidden]),.confirm-backdrop:not([hidden])');
      if (open.length) {
        const top = open.at(-1);
        if (top.id === 'wegameLoginModal') cancelWegameQr();
        else closeModal(top.id);
      } else if (!$('#mapDetailView').hidden) {
        closeMapDetail();
      }
    }
  });
  api.onWegameQrCreated?.(({ image, provider }) => {
    $('#wegameQrImage').src = image;
    $('#wegameQrImage').hidden = false;
    $('#wegameQrPlaceholder').hidden = true;
    const name = provider === 'qq' ? 'QQ' : '微信';
    $('#wegameQrStatus').innerHTML = `<span class="status-dot"></span><span>等待${name}扫码</span>`;
    $('#wegameLoginWarning').hidden = true;
  });
  api.onWegameQrStatus?.(({ status, message }) => {
    $('#wegameQrStatus').innerHTML = status === 'scanned'
      ? '<span class="status-dot" style="background:var(--gold)"></span><span>已扫码，请在手机上确认</span>'
      : status === 'confirming'
        ? '<span class="spinner"></span><span>正在读取 WeGame 票据…</span>'
        : `<span class="status-dot"></span><span>${esc(message)}</span>`;
  });
  api.onWegameSyncProgress?.(({ done, total, name }) => {
    const progress = $('#wegameProgress');
    progress.hidden = false;
    progress.textContent = `正在同步赛幕 ${done}/${total} · ${name || ''}`;
  });
  // 后台自动续期成功：只更新连接态，不重绘整页，避免打断正在操作的表单。
  api.onWegameAuthRefreshed?.(({ status }) => {
    state.data.wegameCredential = { ...(state.data.wegameCredential || {}), ...(status || {}), expired: false };
    renderDataWegameCard();
    renderWegameSection();
  });
  // 后台续期失败（ct 到期或被别处登录踢掉）：只能重新扫码，立刻把入口露出来。
  api.onWegameAuthExpired?.(({ message }) => {
    markWegameExpiredLocally(message || 'WeGame 登录已过期，请重新扫码授权。');
    notifyWegameExpired();
  });
  api.onDataChanged(setState);
  api.onSettingsChanged((settings) => {
    state.data.settings = { ...(state.data.settings || {}), ...settings };
    renderDataPage();
    renderFilterOptions();
    renderAll();
  });
  api.onThemeChanged(({ theme, dark }) => applyTheme({ theme: theme || state.data.settings?.theme, dark }));
  api.onNotice(({ message, type }) => toast(message, type || 'warning'));
}

async function saveSettings() {
  // 重复的设置控件已只保留在偏好设置弹窗里，保存一律读弹窗真值。
  const patch = {
    theme: $('#modalSettingTheme').value,
    defaultRange: Number($('#modalSettingRange').value),
    compactRows: $('#modalSettingCompact').checked,
    reduceMotion: $('#modalSettingMotion').checked,
    pageSize: Number($('#modalSettingPageSize').value),
    syncDays: Number($('#modalSettingSyncDays').value),
    syncPages: Number($('#modalSettingSyncPages').value),
    defaultMode: $('#modalSettingMode').value,
    fontScale: $('#modalSettingFontScale').value,
  };
  try {
    const settings = await api.saveSettings(patch);
    state.data.settings = settings;
    state.filters.days = settings.defaultRange;
    state.filters.mode = settings.defaultMode || 'all';
    state.pageSize = settings.pageSize || 10;
    applyTheme({ theme: settings.theme, dark: settings.themeDark });
    applyFontScale(settings.fontScale);
    renderDataPage();
    renderFilterOptions();
    renderAll();
    // 保存成功：清空预览快照，让关闭弹窗时不再还原。
    settingsPreview = null;
    closeModal('settingsModal');
    toast('偏好设置已保存。');
  } catch (error) { toast(error.message, 'error'); }
}

async function cycleTheme() {
  const current = state.data.settings?.theme || 'dark';
  const next = current === 'dark' ? 'light' : current === 'light' ? 'system' : 'dark';
  try {
    const settings = await api.saveSettings({ theme: next });
    state.data.settings = { ...(state.data.settings || {}), ...settings };
    applyTheme({ theme: settings.theme, dark: settings.themeDark });
    renderDataPage();
    toast(`主题已切换：${next === 'system' ? '跟随系统' : next === 'light' ? '浅色' : '深色'}。`);
  } catch (error) { toast(error.message, 'error'); }
}

async function init() {
  hydrateIcons();
  bindEvents();
  try {
    const [data, assets] = await Promise.all([api.getState(), api.getAssets()]);
    state.data = data;
    state.assets = assets;
    A.registerSeasonLabels(data.careerSeasons);
    buildAliasIndex(assets);
    state.filters.days = Number(data.settings?.defaultRange ?? 180);
    state.filters.mode = data.settings?.defaultMode || 'all';
    state.pageSize = Number(data.settings?.pageSize) || 10;
    applyTheme({ theme: data.settings?.theme || 'dark', dark: data.themeDark });
    renderAll();
    loadAboutInfo();
    if (data.wegameCredential?.expired) {
      // 右下角直接给出「重新扫码」按钮，进软件第一眼就能恢复授权。
      notifyWegameExpired();
    } else if (data.wegameCredential?.linked && !data.isDemo && data.matches.length) {
      toast(`欢迎回来，${data.profile?.gameName || '玩家'}。`);
    }
  } catch (error) {
    toast(`初始化失败：${error.message}`, 'error');
  }
}

init();
