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
  maps: ['MAP ANALYTICS', '地图分析', '找到你的主场，也找到最需要练的那张图。'],
  agents: ['AGENT ANALYTICS', '英雄分析', '用数据看清，谁才是你的本命英雄。'],
  career: ['CAREER ARCHIVE', '生涯档案', '所有赛季、所有段位，都留在这份档案里。'],
  data: ['DATA & PRIVACY', '数据管理', '连接、备份或清除数据，决定权始终在你。'],
};

const state = {
  data: { matches: [], profile: null, isDemo: false, settings: {} },
  assets: { maps: [], agents: [], ranks: [] },
  filters: { days: 180, mode: 'all', season: 'all', map: 'all', agent: 'all', outcome: 'all', query: '' },
  page: 'overview',
  chartMetric: 'acs',
  careerTrendMetric: 'acs',
  matchPage: 1,
  pageSize: 10,
  syncing: false,
  qrBusy: false,
  qrGeneration: 0,
  loginProvider: 'wechat',
  scoreboards: new Map(),
};

const assetIndex = { maps: new Map(), agents: new Map() };

// 掌瓦的地图/英雄中文名与官方资料基本一致，但偶有出入（K/O、大小写、空格）。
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
    getAssets: async () => ({ ...clone(preview.assets), ranks: clone(preview.assets.ranks || []) }),
    loadDemo: async () => clone(preview.data),
    resetData: async () => ({ ...clone(preview.data), matches: [], profile: null, isDemo: false }),
    saveSettings: async (patch) => ({ ...(preview.data.settings || {}), ...patch, themeDark: patch.theme === 'light' ? false : true }),
    startQr: async () => {
      if (new URLSearchParams(location.search).has('previewhold')) return new Promise(() => {});
      throw new Error('浏览器预览模式无法扫码，请使用桌面版。');
    },
    cancelQr: async () => true,
    logout: async () => ({ ...clone(preview.data), credential: { linked: false, expired: false, expiresAt: null } }),
    sync: async () => { throw new Error('浏览器预览模式无法同步，请使用桌面版。'); },
    enrichDetails: async () => { throw new Error('浏览器预览模式无法补全详情，请使用桌面版。'); },
    enrichRounds: async () => { throw new Error('浏览器预览模式无法补全攻守数据，请使用桌面版。'); },
    getScoreboard: async (matchId) => {
      const m = (preview.data.matches || []).find((x) => x.id === matchId);
      return { matchId, players: [], weapons: m?.weapons || [], message: '浏览器预览模式不加载其他玩家战绩。' };
    },
    getRounds: async (matchId) => {
      const m = (preview.data.matches || []).find((x) => x.id === matchId);
      return { matchId, rounds: m?.roundLog || [], attack: m?.sideStats?.attack || null, defense: m?.sideStats?.defense || null, kast: m?.kast ?? null, weapons: m?.weapons || [] };
    },
    importData: async () => { throw new Error('浏览器预览模式无法读取文件，请使用桌面版。'); },
    exportData: async () => { throw new Error('浏览器预览模式无法导出文件，请使用桌面版。'); },
    exportReport: async () => { throw new Error('浏览器预览模式无法生成报告，请使用桌面版。'); },
    minimize: () => {}, maximize: () => {}, close: () => {},
    onQrCreated: noopEvent, onQrStatus: noopEvent, onSyncProgress: noopEvent, onEnrichProgress: noopEvent,
    onDataChanged: noopEvent, onSettingsChanged: noopEvent, onThemeChanged: noopEvent, onNotice: noopEvent,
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

function toast(message, type = 'success') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `${icon(type === 'error' ? 'alert' : type === 'warning' ? 'info' : 'check')}<span>${esc(message)}</span>`;
  $('#toastStack').appendChild(el);
  hydrateIcons(el);
  setTimeout(() => el.remove(), 4200);
}

function setState(next) {
  state.data = next || state.data;
  state.data.matches = Array.isArray(state.data.matches) ? state.data.matches : [];
  renderAll();
}

function filteredMatches() {
  const filters = { ...state.filters };
  if (state.page !== 'matches') filters.query = '';
  return A.filterMatches(state.data.matches, filters);
}

function currentSummary() {
  return A.summarize(filteredMatches());
}

function renderAll() {
  renderAccount();
  renderFilterOptions();
  renderOverview();
  renderMatches();
  renderMaps();
  renderAgents();
  renderCareer();
  renderDataPage();
  updateVisibility();
  hydrateIcons();
}

function profileAvatar() {
  const profile = state.data.profile;
  // 只用掌瓦/游戏账号头像；掌瓦没给就显示首字母，不再拿常用英雄头像冒充账号头像。
  return profile?.avatar || null;
}

function renderAccount() {
  const profile = state.data.profile;
  const linked = state.data.credential?.linked;
  $('#sidebarName').textContent = profile?.gameName || '未连接账号';
  $('#sidebarRank').textContent = linked ? (profile?.rank || '已连接 · 点击同步') : profile ? (state.data.isDemo ? '示例账号 · 点击连接' : '本地档案 · 点击连接') : '连接掌上无畏契约';
  const avatar = profileAvatar();
  $('#sidebarAvatar').innerHTML = avatar
    ? `<img src="${esc(avatar)}" alt="${esc(profile?.gameName || '头像')}"/>`
    : esc((profile?.gameName || 'S').slice(0, 1).toUpperCase());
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
    <div class="account-row-copy"><strong>${esc(account.label)}${account.active ? ' · 当前' : ''}</strong><span>${esc(account.rank || '本地档案')} · ${account.records} 场对局 · ${account.linked ? '已保存登录态' : '未登录'}</span></div>
    <div class="account-row-actions">${account.active ? '<span class="pill">使用中</span>' : `<button class="button ghost small" data-switch-account="${esc(account.id)}">切换</button>`}<button class="button ghost small account-delete" data-delete-account="${esc(account.id)}" data-account-label="${esc(account.label)}" title="删除该账号">删除</button></div>
  </div>`).join('');
  hydrateIcons(host);
}

function renderFilterOptions() {
  const maps = [...new Set(state.data.matches.map((m) => m.map))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  const agents = [...new Set(state.data.matches.map((m) => m.agent))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  const seasons = [...new Set(state.data.matches.map((m) => m.season).filter(Boolean))];
  seasons.sort((a, b) => String(b).localeCompare(String(a)));
  fillSelect($('#seasonFilter'), seasons, '全部赛幕', state.filters.season);
  fillSelect($('#mapFilter'), maps, '全部地图', state.filters.map);
  fillSelect($('#agentFilter'), agents, '全部英雄', state.filters.agent);
  $('#rangeFilter').value = String(state.filters.days);
  $('#modeFilter').value = state.filters.mode;
  $('#matchSearch').value = state.filters.query;
}

function fillSelect(select, values, allLabel, selected) {
  select.innerHTML = `<option value="all">${allLabel}</option>` + values.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('');
  select.value = values.includes(selected) ? selected : 'all';
  if (!values.includes(selected) && selected !== 'all') {
    if (select.id === 'mapFilter') state.filters.map = 'all';
    if (select.id === 'agentFilter') state.filters.agent = 'all';
    if (select.id === 'seasonFilter') state.filters.season = 'all';
  }
}

function updateVisibility() {
  const hasData = state.data.matches.length > 0;
  $('#emptyState').hidden = hasData;
  $('#pageContent').hidden = !hasData;
  $('#filterBar').hidden = !hasData;
  $('#demoBanner').hidden = !state.data.isDemo;
}

function renderOverview() {
  const matches = filteredMatches();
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
  const kastNote = s.kast === null ? '掌瓦未提供 KAST 真值'
    : s.kast >= 75 ? `强项 · 交火参与充分${ref('kast', 1, '%')}`
      : s.kast >= 65 ? `交火参与稳定${ref('kast', 1, '%')}`
        : `偏低 · 注意补枪与沟通${ref('kast', 1, '%')}`;
  const metrics = [
    {
      label: '战斗评分 / 表现评分', title: 'ACS 战斗评分来自掌瓦列表或记分板真值（按回合加权）；表现评分来自掌瓦记分板真值，综合 ACS/KD/KDA/胜负，两者同为场均输出参考',
      value: fmt(s.acs, 0), unit: 'ACS', secondary: { value: fmt(s.rating, 0), unit: '评分', title: '表现评分：掌瓦记分板真值' },
      sub: (s.acsDelta === null ? '场均战斗评分' : `近 5 场 ${s.acsDelta >= 0 ? '+' : ''}${s.acsDelta.toFixed(1)}`) + ref('acs', 0),
      icon: 'bolt', accent: '#ff4655', cls: s.acsDelta >= 0 ? 'positive' : 'negative', est: s.acsEstimated,
    },
    { label: 'KILL / DEATH', title: 'KDR = 击杀÷死亡，与 KD 同口径；K/D 越高代表每次死亡换到的击杀越多', value: fmt(s.kd, 2), unit: 'K/D', sub: `${fmt(s.avgKills, 1)} 击杀 / ${fmt(s.avgDeaths, 1)} 死亡${ref('kdr', 2)}`, icon: 'crosshair', accent: '#5eead4' },
    {
      label: 'KPR / DPR', title: 'KPR = 击杀÷回合数，衡量每回合稳定输出；DPR = 死亡÷回合数，越低代表每回合送掉的命越少',
      value: fmt(s.rates?.kpr, 2), unit: 'KPR', secondary: { value: fmt(s.rates?.dpr, 2), unit: 'DPR', title: 'DPR = 死亡÷回合数，越低越好' },
      sub: `${s.rates?.kills ?? 0} 杀 / ${s.rates?.deaths ?? 0} 死 / ${s.rates?.rounds ?? 0} 回合${ref('kpr', 2)}`, icon: 'crosshair', accent: '#7dd3fc',
    },
    { label: '首杀率', title: '首杀率 = 首杀数÷回合数，首杀数来自掌瓦记分板真值', value: fmt(s.firstKills?.rate, 1), unit: '%', sub: s.firstKills?.samples ? `${s.firstKills.total} 次首杀 / ${s.firstKills.rounds} 回合${ref('firstKillRate', 1, '%')}` : '掌瓦未提供首杀真值', icon: 'target', accent: '#8aa8ff' },
    { label: 'WIN RATE', title: '胜率 = 胜场÷（胜场+负场），平局不计入', value: fmt(s.winRate, 0), unit: '%', sub: `${s.count} 场有效统计`, icon: 'trophy', accent: '#e9c46a' },
    { label: '场均伤害', title: 'ADR = 回合伤害÷回合数，来自掌瓦记分板真值', value: fmt(s.adr, 0), unit: 'ADR', sub: s.adr === null ? '掌瓦未提供，需在详情中补全' : `回合加权 · ${s.samples?.adr ?? 0} 场真值${ref('adr', 0)}`, icon: 'bolt', accent: '#ff9f68' },
    { label: 'KAST', title: 'KAST = 击杀/助攻/存活/被交易回合占比，掌瓦「选手」回合接口原值', value: fmt(s.kast, 1), unit: '%', sub: kastNote, icon: 'heart', accent: '#65b7ff' },
    {
      label: '爆头率', title: '爆头率（精准击败）= 爆头击败÷总击败，只取掌瓦记分板真值，缺失不估算',
      value: fmt(s.hs, 1), unit: '%', sub: s.samples?.hs ? `${s.samples.hs} 场掌瓦真值${ref('hs', 1, '%')}` : '掌瓦未提供爆头率真值，需在详情中补全',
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
  renderRadar(s);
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
  const dots = points.map((p) => `<circle cx="${p[0]}" cy="${p[1]}" r="2.3" fill="${color}" stroke="#151d29" stroke-width="1.5"/>`).join('');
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

function renderRadar(s) {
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
  const kast = s.kast;
  const kastReading = kast === null ? 'KAST 暂无真值' : kast >= 75 ? 'KAST 处于强项区间（≥75%），交火参与充分' : kast >= 65 ? 'KAST 稳定，仍有提升空间' : 'KAST 偏低，优先补枪与沟通';
  $('#combatNote').textContent = `首杀率=首杀数/回合数（${fkSamples} 场真值派生）。${kastReading}；KAST 为掌瓦回合接口原值。`;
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
    return `<tr data-match="${esc(m.id)}"><td>${resultBadge(m.outcome)}</td><td><div class="match-map">${mapSrc ? `<img class="match-map-thumb" src="${mapSrc}" alt=""/>` : '<div class="match-map-thumb"></div>'}<div><strong>${esc(m.map)}</strong><span>${esc(A.formatDate(m.startedAt))}</span></div></div></td><td><div class="agent-cell">${agentSrc ? `<img src="${agentSrc}" alt=""/>` : ''}<span>${esc(m.agent)}</span></div></td><td><span class="pill">${esc(m.modeLabel)}</span></td><td class="kda-cell"><strong>${m.kills}</strong><span> / ${m.deaths} / ${m.assists}</span></td><td class="stat-num">${fmt(kd, 2)}</td><td class="stat-num">${fmt(m.kda || ((m.kills + m.assists) / Math.max(1, m.deaths)), 2)}</td><td>${m.acs === null ? '<span style="color:var(--muted-2)">—</span>' : `<span class="score-badge">${m.acs.toFixed(0)}</span>`}</td>${full ? `<td class="stat-num">${adrCell}</td>` : ''}</tr>`;
  }).join('');
  return `<div class="table-wrap"><table><thead><tr><th>结果</th><th>地图 / 时间</th><th>英雄</th><th>模式</th><th>K / D / A</th><th>KD</th><th>KDA</th><th>ACS</th>${full ? '<th>ADR</th>' : ''}</tr></thead><tbody>${rows}</tbody></table></div>`;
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

function renderMaps() {
  let maps = A.breakdown(filteredMatches(), 'map');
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
    return `<article class="map-analysis-card" data-map="${esc(m.name)}"><div class="map-analysis-cover">${src ? `<img src="${src}" alt="${esc(m.name)}"/>` : ''}<div class="map-analysis-title"><h3>${esc(m.name)}</h3><span>${m.count} 场 · ${m.wins} 胜 ${m.losses} 负</span></div></div><div class="map-analysis-body"><div class="map-analysis-main"><div><strong>${m.winRate.toFixed(0)}<small style="font-size:12px;color:var(--muted)">%</small></strong><span> 胜率</span></div><span>ACS ${fmt(m.acs, 0)}</span></div>${sideHtml}<div class="map-analysis-stats"><div><span>KD</span><strong>${m.kd.toFixed(2)}</strong></div><div><span>KDA</span><strong>${m.kda.toFixed(2)}</strong></div><div><span>ADR</span><strong>${fmt(m.adr, 0)}</strong></div><div><span>爆头率</span><strong>${fmt(m.hs, 1)}${m.hs === null ? '' : '%'}</strong></div><div><span>首杀/场</span><strong>${m.avgFirstKills === null ? '—' : m.avgFirstKills.toFixed(1)}</strong></div><div><span>首杀胜率</span><strong>${fkWin}</strong></div><div><span>下包/场</span><strong>${m.avgPlants === null ? '—' : m.avgPlants.toFixed(1)}</strong></div><div><span>拆包/场</span><strong>${m.avgDefuses === null ? '—' : m.avgDefuses.toFixed(1)}</strong></div><div><span>总回合</span><strong>${m.totalRounds === null ? '—' : m.totalRounds}</strong></div></div></div></article>`;
  }).join('') : '<div class="panel" style="padding:40px;color:var(--muted);grid-column:1/-1;text-align:center">当前筛选范围还没有地图数据。</div>';
}

function renderAgents() {
  let agents = A.breakdown(filteredMatches(), 'agent');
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
  const dots = coords.map((c, i) => `<circle cx="${c[0].toFixed(1)}" cy="${c[1].toFixed(1)}" r="3.4" fill="${conf.color}" stroke="#151d29" stroke-width="1.6"><title>${esc(valid[i].label)} · ${valid[i].value.toFixed(conf.digits)}${conf.suffix} · ${valid[i].wins}胜${valid[i].losses}负 · ${valid[i].count}场</title></circle>`).join('');
  const valueLabels = coords.map((c, i) => `<text x="${c[0].toFixed(1)}" y="${(c[1] - 9).toFixed(1)}" text-anchor="middle" fill="#c7d0dc" font-size="9">${valid[i].value.toFixed(conf.digits)}${conf.suffix}</text>`).join('');
  const xLabels = points.map((p, i) => `<text x="${xAt(i).toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="#7c8798" font-size="9">${esc(p.label)}</text>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="100%" preserveAspectRatio="none"><defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${conf.color}" stop-opacity=".22"/><stop offset="1" stop-color="${conf.color}" stop-opacity="0"/></linearGradient></defs>${grid}${area ? `<path d="${area}" fill="url(#${gid})"/>` : ''}${avgLine}<path d="${line}" fill="none" stroke="${conf.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${dots}${valueLabels}${xLabels}</svg>`;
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
    const dots = valid.map((p) => `<circle cx="${xAt(p.i).toFixed(1)}" cy="${yAt(p.v).toFixed(1)}" r="3" fill="${series.conf.color}" stroke="#151d29" stroke-width="1.4"><title>${esc(labels[p.i])} · ${series.conf.label} ${p.v.toFixed(series.conf.digits)}${series.conf.suffix}</title></circle>`).join('');
    return {
      lines: `<path d="${path(valid)}" fill="none" stroke="${series.conf.color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/><path d="${path(rolling)}" fill="none" stroke="${series.conf.color}" stroke-width="1.4" stroke-dasharray="4 4" opacity=".55"/>`,
      dots,
    };
  };
  const a = drawSeries(seriesA), b = drawSeries(seriesB);
  if (!a.lines && !b.lines) return '<div class="trend-empty">当前没有可绘制的赛幕真值数据</div>';
  const grid = [0, .5, 1].map((r) => `<line x1="${L}" y1="${T + r * (H - T - B)}" x2="${W - R}" y2="${T + r * (H - T - B)}" stroke="rgba(255,255,255,.06)" stroke-dasharray="3 5"/>`).join('');
  const xLabels = labels.map((label, i) => `<text x="${(labels.length > 1 ? L + i * (W - L - R) / (labels.length - 1) : (W - L - R) / 2 + L).toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="#7c8798" font-size="9">${esc(label)}</text>`).join('');
  const legend = [seriesA, seriesB].map((s) => `<span style="display:inline-flex;align-items:center;gap:5px"><i style="width:12px;height:2px;background:${s.conf.color};display:inline-block"></i>${s.conf.label}</span>`).join('');
  return `<div class="chart-legend" style="margin-bottom:4px">${legend}<span style="margin-left:auto">虚线=3 赛幕滚动均值</span></div><svg viewBox="0 0 ${W} ${H}" width="100%" height="100%" preserveAspectRatio="none">${grid}${a.lines}${b.lines}${a.dots}${b.dots}${xLabels}</svg>`;
}

function renderCareerTrends(matches, seasons) {
  const host = $('#careerTrends');
  if (!host) return;
  const metric = state.careerTrendMetric;
  const conf = CAREER_TREND_METRICS[metric] || CAREER_TREND_METRICS.acs;
  if (!matches.length) {
    host.innerHTML = '<div class="panel" style="padding:28px;text-align:center;color:var(--muted)">暂无竞技对局，跨赛幕走势将在同步战绩后显示。</div>';
    return;
  }
  const points = careerSeasonPoints(matches, metric);
  const covered = points.filter((p) => typeof p.value === 'number' && Number.isFinite(p.value)).length;
  const first = points.find((p) => typeof p.value === 'number' && Number.isFinite(p.value));
  const last = [...points].reverse().find((p) => typeof p.value === 'number' && Number.isFinite(p.value));
  const delta = first && last && first !== last && first.value ? ((last.value - first.value) / Math.abs(first.value) * 100) : null;
  const deltaText = delta === null ? '' : `<span class="pill" style="color:${delta >= 0 ? 'var(--cyan)' : '#ff7a86'}">${delta >= 0 ? '↑' : '↓'} ${Math.abs(delta).toFixed(0)}% 跨赛幕</span>`;
  host.innerHTML = `<article class="panel season-trend-card">
    <div class="season-trend-head"><div><h3>跨赛幕 ${conf.label} 成长曲线</h3><span>每个点代表一个赛幕${covered < points.length ? ` · ${points.length - covered} 个赛幕缺真值，留空不补` : ''}</span></div>${deltaText}</div>
    <div class="season-trend-chart career-cross-chart">${careerTrendSvg(points, metric)}</div>
    <div class="season-trend-foot">${points.map((p) => `<div><span>${esc(p.label)}</span><strong>${typeof p.value === 'number' && Number.isFinite(p.value) ? p.value.toFixed(conf.digits) + conf.suffix : '—'}</strong><small>${p.count} 场</small></div>`).join('')}</div>
  </article>
  <article class="panel season-trend-card">
    <div class="season-trend-head"><div><h3>输出曲线 · ACS + ADR</h3><span>两条线按各自量纲归一化，只看方向；虚线为 3 赛幕滚动均值</span></div></div>
    <div class="season-trend-chart career-cross-chart">${careerDualTrendSvg(
      { points: careerSeasonPoints(matches, 'acs'), conf: CAREER_TREND_METRICS.acs },
      { points: careerSeasonPoints(matches, 'adr'), conf: CAREER_TREND_METRICS.adr })}</div>
  </article>
  <article class="panel season-trend-card">
    <div class="season-trend-head"><div><h3>枪法曲线 · 爆头率 + 首杀率</h3><span>首杀率=首杀数÷回合数，只用掌瓦真值；无真值的赛幕留空不补</span></div></div>
    <div class="season-trend-chart career-cross-chart">${careerDualTrendSvg(
      { points: careerSeasonPoints(matches, 'hs'), conf: CAREER_TREND_METRICS.hs },
      { points: careerSeasonPoints(matches, 'fkr'), conf: CAREER_TREND_METRICS.fkr })}</div>
  </article>`;
  $$('#careerTrendSwitch button').forEach((b) => b.classList.toggle('active', b.dataset.metric === metric));
}

function renderCareer() {
  // 生涯档案只按竞技模式统计：乱斗/极速/斗牛的 score_avg 不是 ACS，
  // 混进来会把 ADR、ACS、评分全部带偏。
  const allMatches = state.data.matches;
  const matches = A.competitiveOnly(allMatches);
  const s = A.summarize(matches);
  const samples = s.samples || {};
  const pctText = (value, digits = 1) => (value === null || value === undefined ? '—' : `${Number(value).toFixed(digits)}%`);
  const profile = state.data.profile || {};
  const tier = rankTierFromText(profile.rank, profile.rankTier);
  const rankSrc = rankAsset(tier);
  $('#careerRankEmblem').className = `rank-emblem large ${rankTierClass(tier)}`;
  $('#careerRankEmblem').innerHTML = rankSrc
    ? `<img src="${rankSrc}" alt="${esc(profile.rank || '段位图标')}"/>`
    : icon('trophy');
  $('#careerRank').textContent = profile.rank || '段位未同步';
  $('#careerMeta').textContent = `${profile.gameName || '未连接账号'} · ${profile.region || '国服'} · 等级 ${profile.level || '—'}`;
  $('#careerBadges').innerHTML = [
    ['竞技对局', matches.length], ['胜场', s.wins], ['负场', s.losses],
    ['胜率', matches.length ? `${s.winRate.toFixed(0)}%` : '—'], ['最高连胜', s.streak || 0],
  ].map(([label, value]) => `<div class="career-badge"><span>${label}</span><strong>${value}</strong></div>`).join('');

  const sampleText = (key) => (samples[key] !== undefined
    ? `${samples[key]} 场有真值 / ${matches.length} 场竞技`
    : `${matches.length} 场竞技样本`);
  const baselineTier = s.tier ?? tier ?? null;
  const baseline = baselineTier ? s.sameTierBaseline?.[baselineTier] : null;
  const baseNote = (key, digits = 1, unit = '') => baseline && Number.isFinite(baseline[key])
    ? ` · 同段位均值 ${baseline[key].toFixed(digits)}${unit}` : '';
  const kastRead = s.kast === null ? '' : s.kast >= 75 ? ' · 强项' : s.kast < 65 ? ' · 需提升' : '';
  const metrics = [
    { label: '战斗评分 ACS', value: fmt(s.acs, 0), unit: 'ACS', icon: 'bolt', accent: '#ff4655', sample: 'acs', extra: baseNote('acs', 0) },
    { label: 'K/D', value: fmt(s.kd, 2), unit: '', icon: 'crosshair', accent: '#5eead4', extra: baseNote('kdr', 2) },
    { label: 'KPR', value: fmt(s.rates?.kpr, 2), unit: '杀/回合', icon: 'crosshair', accent: '#7dd3fc', extra: baseNote('kpr', 2) },
    { label: 'DPR', value: fmt(s.rates?.dpr, 2), unit: '死/回合', icon: 'heart', accent: '#fb7185', extra: baseNote('dpr', 2) },
    { label: '胜率', value: matches.length ? fmt(s.winRate, 0) : '—', unit: '%', icon: 'trophy', accent: '#e9c46a', extra: baseNote('winRate', 0, '%') },
    { label: 'ADR', value: fmt(s.adr, 0), unit: '', icon: 'bolt', accent: '#ff9f68', sample: 'adr', extra: baseNote('adr', 0) },
    { label: 'KAST', value: fmt(s.kast, 1), unit: s.kast === null ? '' : '%', icon: 'heart', accent: '#65b7ff', sample: 'kast', extra: kastRead + baseNote('kast', 1, '%') },
    { label: '爆头率', value: fmt(s.hs, 1), unit: '%', icon: 'skull', accent: '#e9c46a', sample: 'hs', extra: baseNote('hs', 1, '%') },
  ];
  $('#careerMetricGrid').innerHTML = metrics.map((m) => `<article class="metric-card" style="--accent:${m.accent}"><div class="metric-top"><span title="${esc(m.title || '')}">${m.label}${m.est ? '<span class="est-tag">估算</span>' : ''}</span>${icon(m.icon)}</div><div class="metric-value">${m.value}<small>${m.unit}</small></div><div class="metric-sub">${m.note || (m.sample ? sampleText(m.sample) : sampleText('count'))}${m.extra || ''}</div></article>`).join('');

  const seasons = s.seasons || [];
  renderCareerTrends(matches, seasons);
  const notice = '<div class="panel" style="padding:12px 16px;margin-bottom:14px;color:var(--muted);font-size:12px;line-height:1.7">'
    + '口径：<strong style="color:var(--text)">仅竞技模式</strong>，与掌瓦生涯数据一致。掌瓦战绩接口自己标注「仅记录 2 个月内的战绩」，'
    + '所以这里只能覆盖当前与上一个赛幕；更早赛幕无法从该接口取得，不做估算。KAST 来自掌瓦「选手」回合接口真值，缺失时留「—」。同段位均值只取本人历史中记分板返回的真实段位分组（≥3 场），不是全服平均；样本不足不显示参考线。KDR=击杀÷死亡，KPR=击杀÷回合，DPR=死亡÷回合，均由真值直接派生。'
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

  const history = state.data.rankHistory || [];
  $('#careerRankHistory').innerHTML = history.length ? `<div class="table-wrap"><table><thead><tr><th>记录时间</th><th>段位</th><th>赛幕</th></tr></thead><tbody>${history.slice().reverse().map((h) => {
    const hTier = rankTierFromText(h.rank, h.rankTier);
    const src = rankAsset(hTier);
    return `<tr class="rank-history-row"><td>${esc(A.formatDate(h.at))}</td><td><div style="display:flex;align-items:center;gap:10px">${src ? `<img src="${src}" alt=""/>` : ''}<strong>${esc(h.rank)}</strong></div></td><td>${esc(A.seasonLabel(h.season))}</td></tr>`;
  }).join('')}</tbody></table></div>` : `<div style="padding:28px;text-align:center;color:var(--muted);font-size:11px">当前段位：<strong style="color:var(--text)">${esc(profile.rank || '未同步')}</strong>。每次同步战绩时会自动记录当前段位，形成历史档案。</div>`;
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

function renderDataPage() {
  const size = new Blob([JSON.stringify(state.data.matches)]).size;
  $('#dataStat').textContent = `${state.data.matches.length} 场对局 · ${(size / 1024).toFixed(1)} KB`;
  const settings = state.data.settings || {};
  const compact = Boolean(settings.compactRows);
  $('#settingCompact').checked = compact;
  $('#modalSettingCompact').checked = compact;
  $('#modalSettingMotion').checked = Boolean(settings.reduceMotion);
  $('#settingRange').value = String(settings.defaultRange ?? 180);
  $('#modalSettingRange').value = String(settings.defaultRange ?? 180);
  $('#settingSyncDays').value = String(settings.syncDays ?? 180);
  $('#modalSettingSyncDays').value = String(settings.syncDays ?? 180);
  $('#modalSettingSyncPages').value = String(settings.syncPages ?? 12);
  $('#modalSettingPageSize').value = String(settings.pageSize ?? 10);
  $('#modalSettingMode').value = settings.defaultMode || 'all';
  $('#modalSettingTheme').value = settings.theme || 'dark';
  const fontScale = FONT_SCALES.includes(settings.fontScale) ? settings.fontScale : 'normal';
  $('#settingFontScale').value = fontScale;
  $('#modalSettingFontScale').value = fontScale;
  applyFontScale(fontScale);
  document.body.classList.toggle('compact', compact);
  document.body.classList.toggle('reduce-motion', Boolean(settings.reduceMotion));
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
  if (page === 'overview') renderOverview();
  if (page === 'matches') renderMatches();
  if (page === 'maps') renderMaps();
  if (page === 'agents') renderAgents();
  if (page === 'career') renderCareer();
  if (page === 'data') renderDataPage();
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
  requestAnimationFrame(() => modal.classList.add('open'));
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

function updateProviderUi() {
  const provider = state.loginProvider;
  const label = provider === 'qq' ? 'QQ' : '微信';
  $$('.login-provider').forEach((button) => {
    const active = button.dataset.provider === provider;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
  });
  $('#loginSubtitle').textContent = `使用${label}扫描二维码，在手机上确认授权。`;
  $('#scanStepLabel').textContent = `${label}扫码`;
}

function openLogin() {
  $('#loginWarning').hidden = true;
  $('#qrExpired').hidden = true;
  $('#qrImage').hidden = true;
  $('#qrPlaceholder').hidden = false;
  $('#qrPlaceholder').innerHTML = `${icon(state.loginProvider)}<span>正在获取二维码…</span>`;
  $('#qrStatus').innerHTML = '<span class="spinner"></span><span>正在连接掌上无畏契约</span>';
  updateProviderUi();
  setSteps(1);
  openModal('loginModal');
  startQr();
}

async function switchLoginProvider(provider) {
  if (!['wechat', 'qq'].includes(provider) || provider === state.loginProvider) return;
  state.loginProvider = provider;
  state.qrGeneration += 1;
  state.qrBusy = false;
  updateProviderUi();
  try { await api.cancelQr(); } catch {}
  $('#loginWarning').hidden = true;
  $('#qrImage').hidden = true;
  $('#qrExpired').hidden = true;
  $('#qrPlaceholder').hidden = false;
  $('#qrPlaceholder').innerHTML = `${icon(provider)}<span>正在获取二维码…</span>`;
  $('#qrStatus').innerHTML = '<span class="spinner"></span><span>正在连接掌上无畏契约</span>';
  setSteps(1);
  await startQr();
}

async function startQr() {
  const generation = ++state.qrGeneration;
  const provider = state.loginProvider;
  state.qrBusy = true;
  $('#refreshQrButton').disabled = true;
  try {
    const result = await api.startQr(provider);
    if (generation !== state.qrGeneration) return;
    if (result?.credential?.linked) {
      state.data = await api.getState();
      closeModal('loginModal');
      await syncData();
    }
  } catch (error) {
    if (generation !== state.qrGeneration) return;
    $('#qrPlaceholder').innerHTML = `${icon('alert')}<span>二维码获取失败</span>`;
    $('#qrStatus').innerHTML = `<span style="color:#ff7a86">${esc(error.message || '请稍后重试')}</span>`;
    $('#qrExpired').hidden = false;
    $('#loginWarning').textContent = error.message || '连接失败，请稍后重试。';
    $('#loginWarning').hidden = false;
  } finally {
    if (generation === state.qrGeneration) {
      state.qrBusy = false;
      $('#refreshQrButton').disabled = false;
    }
  }
}

function setSteps(step) {
  $('#stepScan').classList.toggle('active', step >= 1);
  $('#stepConfirm').classList.toggle('active', step >= 2);
  $('#stepSync').classList.toggle('active', step >= 3);
}

async function cancelQr() {
  state.qrGeneration += 1;
  state.qrBusy = false;
  $('#refreshQrButton').disabled = false;
  try { await api.cancelQr(); } catch {}
  closeModal('loginModal');
}

async function syncData() {
  if (state.syncing) return;
  if (!state.data.credential?.linked) {
    openLogin();
    return;
  }
  if (state.data.credential.expired) {
    toast('登录态已过期，请重新扫码连接。', 'warning');
    openLogin();
    return;
  }
  state.syncing = true;
  $('#syncButton').disabled = true;
  $('#syncButtonText').textContent = '同步中…';
  $('#syncButton [data-icon]')?.classList.add('spin');
  try {
    const result = await api.sync({
      days: Number(state.data.settings?.syncDays) || 180,
      pages: Number(state.data.settings?.syncPages) || 12,
    });
    setState(result);
    const windowText = state.data.syncWindowDays ? ` · 回溯最近 ${state.data.syncWindowDays} 天` : '';
    toast(`同步完成，新增或更新 ${result.fetched || 0} 场战绩${windowText}，补全 ${result.enriched || 0} 场真实详情。`);
  } catch (error) {
    toast(error.message || '同步失败，请稍后重试。', 'error');
    if (/登录态|扫码/.test(error.message || '')) openLogin();
  } finally {
    state.syncing = false;
    $('#syncButton').disabled = false;
    $('#syncButtonText').textContent = '同步战绩';
    $('#syncButton [data-icon]')?.classList.remove('spin');
  }
}

async function enrichData() {
  if (state.syncing) return;
  if (!state.data.credential?.linked) { openLogin(); return; }
  if (state.data.credential.expired) { toast('登录态已过期，请重新扫码连接。', 'warning'); openLogin(); return; }
  state.syncing = true;
  const button = $('#enrichButton');
  const original = button?.innerHTML;
  if (button) { button.disabled = true; button.textContent = '补全中…'; }
  try {
    const result = await api.enrichDetails({ limit: 60 });
    setState(result.state || result);
    toast(`已补全 ${result.enriched || 0} 场真实爆头率 / ADR / 表现评分。`);
  } catch (error) {
    toast(error.message || '补全失败，请稍后重试。', 'error');
    if (/登录态|扫码/.test(error.message || '')) openLogin();
  } finally {
    state.syncing = false;
    if (button && original !== undefined) { button.disabled = false; button.innerHTML = original; }
  }
}

async function enrichRounds() {
  if (!state.data.credential?.linked) { toast('请先扫码连接掌上无畏契约账号。', 'warning'); openLogin(); return; }
  if (state.data.credential.expired) { toast('登录态已过期，请重新扫码连接。', 'warning'); openLogin(); return; }
  const button = $('#enrichRoundsButton');
  const original = button?.innerHTML;
  if (button) { button.disabled = true; button.textContent = '补全中…'; }
  try {
    const result = await api.enrichRounds({ limit: 40 });
    setState(result.state || result);
    toast(`已补全 ${result.enriched || 0} 场竞技的攻守回合 / KAST / 武器真值。`);
  } catch (error) {
    toast(error.message || '补全失败，请稍后重试。', 'error');
    if (/登录态|扫码/.test(error.message || '')) openLogin();
  } finally {
    if (button && original !== undefined) { button.disabled = false; button.innerHTML = original; }
  }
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
    const html = window.ValoReport.buildReport(state.data, state.assets);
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
  const rows = A.mapAgentBreakdown(filteredMatches()).filter((row) => row.name === name);
  const detail = rows[0];
  if (!detail) return;
  const src = mapAsset(detail.name, detail.latest?.mapId);
  const agents = detail.children || [];
  $('#mapDetailContent').innerHTML = `
    <div class="map-detail-cover">${src ? `<img src="${src}" alt="${esc(detail.name)}"/>` : ''}<h2 id="mapDetailTitle">${esc(detail.name)}</h2><span>${detail.count} 场 · ${detail.wins} 胜 ${detail.losses} 负 · 当前筛选范围</span></div>
    <div class="map-detail-grid">
      <div><span>胜率</span><strong>${detail.winRate.toFixed(1)}%</strong></div>
      <div><span>KD</span><strong>${detail.kd.toFixed(2)}</strong></div>
      <div><span>KDA</span><strong>${detail.kda.toFixed(2)}</strong></div>
      <div><span>ACS</span><strong>${fmt(detail.acs, 0)}</strong></div>
      <div><span>爆头率</span><strong>${fmt(detail.hs, 1)}${detail.hs === null ? '' : '%'}</strong></div>
    </div>
    ${detail.sides?.samples ? `<div class="map-side-detail"><div class="msd-item atk"><span>进攻方胜率</span><strong>${detail.sides.attackWinRate === null ? '—' : detail.sides.attackWinRate.toFixed(0) + '%'}</strong><small>${detail.sides.attackWins} / ${detail.sides.attackRounds} 回合</small></div><div class="msd-item def"><span>防守方胜率</span><strong>${detail.sides.defenseWinRate === null ? '—' : detail.sides.defenseWinRate.toFixed(0) + '%'}</strong><small>${detail.sides.defenseWins} / ${detail.sides.defenseRounds} 回合</small></div></div>` : '<div class="scoreboard-note">攻守胜率：补全「选手」回合数据后显示。</div>'}
    <div class="section-heading"><div><span class="section-kicker">AGENT BREAKDOWN</span><h2>这张图上的英雄表现</h2></div></div>
    ${agents.length ? `<div class="table-wrap"><table class="map-agent-table"><thead><tr><th>英雄</th><th>场次</th><th>胜率</th><th>KD</th><th>KDA</th><th>ACS</th></tr></thead><tbody>${agents.map((agent) => {
      const agentSrc = agentAsset(agent.name, agent.latest?.agentId);
      return `<tr><td><div class="agent-cell">${agentSrc ? `<img src="${agentSrc}" alt=""/>` : ''}<span>${esc(agent.name)}</span></div></td><td>${agent.count}</td><td><strong>${agent.winRate.toFixed(1)}%</strong></td><td>${agent.kd.toFixed(2)}</td><td>${agent.kda.toFixed(2)}</td><td>${fmt(agent.acs, 0)}</td></tr>`;
    }).join('')}</tbody></table></div>` : '<div class="scoreboard-note">当前筛选范围内，这张地图还没有英雄明细。</div>'}
    <button class="button ghost full-width" data-close="mapDetailModal" style="margin-top:18px">返回地图分析</button>`;
  openModal('mapDetailModal');
}

function weaponsHtml(weapons, rounds = 0) {
  if (!weapons || !weapons.length) return '';
  const rows = weapons.filter((w) => w.hs !== null || w.kills !== null).sort((a, b) => (b.kills || 0) - (a.kills || 0));
  if (!rows.length) return '';
  // 武器 ADR = 该武器本局伤害 ÷ 本局回合数，伤害和回合数都是真值；死亡没有按武器拆分，不显示 KDR。
  return `<div class="drawer-section-title">WEAPON HEADSHOT · 每种武器爆头率 / ADR</div><div class="table-wrap"><table class="scoreboard-table"><thead><tr><th>武器</th><th>击杀</th><th>ADR</th><th>爆头率</th></tr></thead><tbody>${rows.map((w) => {
    const adr = Number.isFinite(w.adr) ? w.adr : (rounds > 0 && w.damage ? w.damage / rounds : null);
    return `<tr><td><strong>${esc(w.name)}</strong></td><td>${w.kills === null ? '—' : w.kills}</td><td>${fmt(adr, 0)}</td><td>${fmt(w.hs ?? w.headshotRate, 1)}${(w.hs ?? w.headshotRate) === null ? '' : '%'}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}

function scoreboardHtml(result, match) {
  if (!result?.players?.length) {
    return `<div class="scoreboard-note">${esc(result?.message || '当前账号或这条记录没有返回完整记分板。掌上无畏契约可能对部分模式或较旧对局只保留个人数据。')}</div>`;
  }
  const players = result.players;
  const self = players.find((p) => p.isSelf);
  const weapons = result.weapons || self?.weapons || match?.weapons || [];
  return `<div class="table-wrap"><table class="scoreboard-table"><thead><tr><th>玩家</th><th>英雄</th><th>队伍</th><th>K / D / A</th><th>KD</th><th>ACS</th><th>ADR</th><th>KAST</th><th>爆头率</th><th>表现评分</th></tr></thead><tbody>${players.map((p) => {
    const agentSrc = agentAsset(p.agent, p.agentId) || p.avatar;
    const agentName = p.agent === '未知英雄' && p.isSelf && match.agent ? match.agent : p.agent;
    const kd = p.deaths > 0 ? (p.kills / p.deaths).toFixed(2) : fmt(p.kills, 2);
    return `<tr class="${p.isSelf ? 'is-self' : ''}"><td><strong>${esc(p.name)}</strong>${p.isSelf ? ' · 你' : ''}</td><td><div class="agent-cell">${agentSrc ? `<img src="${esc(agentSrc)}" alt=""/>` : ''}<span>${esc(agentName)}</span></div></td><td>${esc(p.team || '—')}</td><td>${p.kills} / ${p.deaths} / ${p.assists}</td><td>${kd}</td><td>${fmt(p.acs, 0)}</td><td>${fmt(p.adr, 0)}</td><td>${fmt(p.kast, 1)}${p.kast === null ? '' : '%'}</td><td>${fmt(p.hs, 1)}${p.hs === null ? '' : '%'}</td><td>${fmt(p.rating, 0)}${p.grade ? `<small> ${esc(p.grade)}</small>` : ''}</td></tr>`;
  }).join('')}</tbody></table></div>${weaponsHtml(weapons, (match.roundsWon || 0) + (match.roundsLost || 0))}<div class="scoreboard-note" style="margin-top:12px">记分板来自掌瓦接口，${esc(match.source || '战绩数据')}。爆头率、ADR 与表现评分为接口真值；掌瓦当前未在该接口返回 KAST，缺失项显示「—」。</div>`;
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
    return `<div class="round-cell ${win ? 'win' : 'loss'}"><span>R${Number(r.round_num) + 1} · ${side} · ${win ? '胜' : '负'}</span><strong>${statParts.join(' / ')}</strong><small>${damage === null ? '伤害 —' : `${damage} 伤害`}</small></div>`;
  }).join('');
  return `<div class="drawer-section-title">ROUND TIMELINE · 逐回合复盘</div><div class="round-timeline">${rows}</div><div class="scoreboard-note" style="margin-top:10px">逐回合数据来自掌瓦「选手」接口；首杀/首死没有逐回合字段，不做标注。</div>`;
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
  $('#drawerContent').innerHTML = `<div class="drawer-hero">${src ? `<img src="${src}" alt=""/>` : ''}<div class="drawer-hero-copy"><h2>${esc(match.map)}</h2><span>${esc(A.formatDate(match.startedAt))} · ${esc(match.modeLabel)}</span></div></div><div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:20px"><div class="agent-main">${agentSrc ? `<img class="agent-portrait" src="${agentSrc}" alt=""/>` : ''}<div><strong>${esc(match.agent)}</strong><span>本局使用英雄</span></div></div>${resultBadge(match.outcome)}</div><div class="drawer-score"><div><span>击杀</span><strong>${match.kills}</strong></div><div><span>死亡</span><strong>${match.deaths}</strong></div><div><span>助攻</span><strong>${match.assists}</strong></div></div><div class="drawer-section-title">COMBAT BREAKDOWN</div><div class="drawer-grid">${stats.map(([label, value]) => `<div><span>${label}</span><strong>${value}</strong></div>`).join('')}</div>${roundTimelineHtml(match)}<div id="weaponBody">${weaponsHtml(match.weapons, (match.roundsWon || 0) + (match.roundsLost || 0))}</div><div class="drawer-section-title">FULL SCOREBOARD</div><div id="scoreboardBody"><div class="scoreboard-note">${state.data.credential?.linked ? '正在读取本局完整记分板…' : '连接账号后可读取本局其他玩家战绩。'}</div></div><div class="drawer-section-title">MATCH INFO</div><div class="drawer-grid"><div><span>数据来源</span><strong>${esc(match.source || '本地导入')}</strong></div><div><span>对局编号</span><strong class="match-id">${esc(match.id || '—')}</strong></div></div>`;
  openModal('matchDrawer');
  hydrateIcons($('#drawerContent'));
  if (!state.data.credential?.linked) return;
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
    if (!$('#matchDrawer').hidden && $('#weaponBody')) {
      const freshWeapons = result?.weapons || freshMatch?.weapons || match.weapons;
      $('#weaponBody').innerHTML = weaponsHtml(freshWeapons);
    }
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

function bindEvents() {
  document.addEventListener('error', (event) => {
    if (event.target instanceof HTMLImageElement) event.target.style.display = 'none';
  }, true);
  $$('.nav-item[data-page]').forEach((button) => button.addEventListener('click', () => switchPage(button.dataset.page)));
  document.addEventListener('click', (event) => {
    const go = event.target.closest('[data-go]');
    if (go) switchPage(go.dataset.go);
    const map = event.target.closest('[data-map]');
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
    renderTrendChart(filteredMatches(), currentSummary());
  }));
  $$('#careerTrendSwitch button').forEach((button) => button.addEventListener('click', () => {
    state.careerTrendMetric = button.dataset.metric;
    renderCareer();
  }));
  $('#syncButton').addEventListener('click', syncData);
  $('#dataSyncButton').addEventListener('click', syncData);
  $('#enrichButton')?.addEventListener('click', enrichData);
  $('#enrichRoundsButton')?.addEventListener('click', enrichRounds);
  api.onEnrichProgress?.((progress) => {
    const button = $('#enrichButton');
    if (button && progress?.total) button.textContent = `补全中 ${progress.done}/${progress.total}`;
  });
  $('#logoutButton').addEventListener('click', () => confirmAction({
    title: '解除账号绑定？', text: '这会删除本机加密保存的掌上无畏契约登录态。已经同步的战绩仍会保留。', okText: '解除绑定',
    onOk: async () => { state.data = await api.logout(); renderAccount(); renderDataPage(); toast('账号绑定已解除，本机战绩仍保留。'); },
  }));
  $('#importButton').addEventListener('click', importData);
  $('#dataImportButton').addEventListener('click', importData);
  $('#exportButton').addEventListener('click', exportData);
  $('#reportPdfButton')?.addEventListener('click', () => exportReport('pdf'));
  $('#reportImageButton')?.addEventListener('click', () => exportReport('image'));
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
  $('#accountAddButton').addEventListener('click', () => { closeModal('accountModal'); openLogin(); });
  $('#accountLogoutButton').addEventListener('click', async () => {
    try {
      setState(await api.logout());
      await renderAccountList();
      toast('已退出当前账号，本机战绩仍完整保留。');
    } catch (error) { toast(error.message, 'error'); }
  });
  $('#emptyConnectButton').addEventListener('click', openLogin);
  $('#demoConnectButton').addEventListener('click', openLogin);
  $('#dataConnectButton').addEventListener('click', openLogin);
  $('#emptyDemoButton').addEventListener('click', loadDemo);
  $('#refreshQrButton').addEventListener('click', openLogin);
  $('#cancelQrButton').addEventListener('click', cancelQr);
  $$('.login-provider').forEach((button) => button.addEventListener('click', () => switchLoginProvider(button.dataset.provider)));
  $('#formatHelpButton').addEventListener('click', () => openModal('formatModal'));
  $('#downloadTemplateButton').addEventListener('click', downloadTemplate);
  $('#settingsButton').addEventListener('click', () => openModal('settingsModal'));
  $('#openSettingsButton').addEventListener('click', () => openModal('settingsModal'));
  $('#saveSettingsButton').addEventListener('click', saveSettings);
  $('#modalSettingTheme').addEventListener('change', previewSettings);
  $('#modalSettingFontScale').addEventListener('change', previewSettings);
  $('#settingRange').addEventListener('change', saveSettings);
  $('#settingCompact').addEventListener('change', saveSettings);
  $('#settingFontScale').addEventListener('change', saveSettings);
  $('#settingSyncDays').addEventListener('change', saveSettings);
  $('#themeQuickButton').addEventListener('click', cycleTheme);
  $('#resetButton').addEventListener('click', () => confirmAction({
    title: '确认清除本机数据？', text: '这会删除全部战绩、个人档案与加密登录态。导出备份后也无法自动恢复，此操作不可撤销。', okText: '确认清除',
    onOk: async () => { setState(await api.resetData()); toast('本机数据已清除。'); },
  }));
  $('#confirmCancel').addEventListener('click', () => closeModal('confirmModal'));
  $('#deleteAccountCancel').addEventListener('click', () => closeModal('deleteAccountModal'));
  $$('.modal-backdrop,.drawer-backdrop,.confirm-backdrop').forEach((backdrop) => backdrop.addEventListener('click', (event) => {
    if (event.target !== backdrop) return;
    if (backdrop.id === 'loginModal') cancelQr();
    else closeModal(backdrop.id);
  }));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      const open = $$('.modal-backdrop:not([hidden]),.drawer-backdrop:not([hidden]),.confirm-backdrop:not([hidden])');
      if (open.length) {
        const top = open.at(-1);
        if (top.id === 'loginModal') cancelQr(); else closeModal(top.id);
      }
    }
  });
  api.onQrCreated(({ image, provider }) => {
    if (provider && provider !== state.loginProvider) return;
    $('#qrImage').src = image;
    $('#qrImage').hidden = false;
    $('#qrPlaceholder').hidden = true;
    $('#qrExpired').hidden = true;
    $('#qrStatus').innerHTML = `<span class="status-dot"></span><span>等待${provider === 'qq' ? 'QQ' : '微信'}扫码</span>`;
    $('#loginWarning').hidden = true;
  });
  api.onQrStatus(({ status, message, provider }) => {
    if (provider && provider !== state.loginProvider) return;
    $('#qrStatus').innerHTML = status === 'scanned' ? '<span class="status-dot" style="background:var(--gold)"></span><span>已扫码，请在手机上确认</span>' : status === 'confirming' ? '<span class="spinner"></span><span>正在读取账号与战绩…</span>' : `<span class="status-dot"></span><span>${esc(message)}</span>`;
    setSteps(status === 'scanned' || status === 'confirming' || status === 'success' ? 2 : 1);
  });
  api.onSyncProgress(({ fetched, total }) => {
    setSteps(3);
    $('#qrStatus').innerHTML = `<span class="spinner"></span><span>正在同步战绩${total ? ` · ${fetched}/${total}` : ` · 已获取 ${fetched} 场`}</span>`;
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
  const modalOpen = !$('#settingsModal').hidden;
  const previous = state.data.settings || {};
  const patch = {
    theme: modalOpen ? $('#modalSettingTheme').value : (previous.theme || 'dark'),
    defaultRange: Number((modalOpen ? $('#modalSettingRange') : $('#settingRange')).value),
    compactRows: (modalOpen ? $('#modalSettingCompact') : $('#settingCompact')).checked,
    reduceMotion: modalOpen ? $('#modalSettingMotion').checked : Boolean(previous.reduceMotion),
    pageSize: Number(modalOpen ? $('#modalSettingPageSize').value : (previous.pageSize || 10)),
    syncDays: Number((modalOpen ? $('#modalSettingSyncDays') : $('#settingSyncDays')).value),
    syncPages: Number(modalOpen ? $('#modalSettingSyncPages').value : (previous.syncPages || 12)),
    defaultMode: modalOpen ? $('#modalSettingMode').value : (previous.defaultMode || 'all'),
    fontScale: (modalOpen ? $('#modalSettingFontScale') : $('#settingFontScale')).value,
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
    if (modalOpen) closeModal('settingsModal');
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
    buildAliasIndex(assets);
    state.filters.days = Number(data.settings?.defaultRange ?? 180);
    state.filters.mode = data.settings?.defaultMode || 'all';
    state.pageSize = Number(data.settings?.pageSize) || 10;
    applyTheme({ theme: data.settings?.theme || 'dark', dark: data.themeDark });
    renderAll();
    if (data.credential?.linked && !data.isDemo && data.matches.length) {
      toast(`欢迎回来，${data.profile?.gameName || '玩家'}。`);
    }
  } catch (error) {
    toast(`初始化失败：${error.message}`, 'error');
  }
}

init();
