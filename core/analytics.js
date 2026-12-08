const SCORED_MODES = new Set(['competitive', 'unrated', 'premier', 'swiftplay']);

const MODE_LABELS = {
  competitive: '竞技模式', unrated: '普通模式', premier: '巅峰之刃',
  swiftplay: '极速模式', deathmatch: '乱斗模式', teamdeathmatch: '团队乱斗',
  replication: '复刻模式', snowball: '雪球大战', custom: '自定义', unknown: '其他模式',
  spikerush: '爆能快攻', ggteam: '武装升级', skirmish2v2: '斗牛2v2',
  dodgeball: '夺还模式', skirmishascension1v1: '1v1模式', skirmishascension2v2: '2v2模式',
  fortcollins: '回防模式', abilitydraftarena: '异变轮战', valaram: '爆能大乱斗',
};

const MODE_ALIASES = {
  competitive: 'competitive', ranked: 'competitive', rank: 'competitive', '竞技': 'competitive', '竞技模式': 'competitive', '排位': 'competitive',
  unrated: 'unrated', normal: 'unrated', '普通': 'unrated', '普通模式': 'unrated',
  premier: 'premier', '巅峰之刃': 'premier', '巅峰': 'premier',
  swiftplay: 'swiftplay', swift: 'swiftplay', '快速': 'swiftplay', '快速模式': 'swiftplay', '极速': 'swiftplay',
  deathmatch: 'deathmatch', dm: 'deathmatch', '死斗': 'deathmatch', '死斗模式': 'deathmatch', '团队死斗': 'deathmatch',
  teamdeathmatch: 'teamdeathmatch', team_deathmatch: 'teamdeathmatch', teamdm: 'teamdeathmatch', tdm: 'teamdeathmatch', '团队乱斗': 'teamdeathmatch',
  replication: 'replication', '复刻': 'replication', '复刻模式': 'replication',
  snowball: 'snowball', '雪球': 'snowball', '雪球大战': 'snowball',
  custom: 'custom', '自定义': 'custom', '自定': 'custom',
  hurm: 'teamdeathmatch', teamdeathmatch2: 'teamdeathmatch',
  spikerush: 'spikerush', '爆能快攻': 'spikerush',
  ggteam: 'ggteam', '武装升级': 'ggteam',
  skirmish2v2: 'skirmish2v2', '斗牛2v2': 'skirmish2v2',
  dodgeball: 'dodgeball', '夺还模式': 'dodgeball',
  skirmishascension1v1: 'skirmishascension1v1', '1v1模式': 'skirmishascension1v1',
  skirmishascension2v2: 'skirmishascension2v2', '2v2模式': 'skirmishascension2v2',
  fortcollins: 'fortcollins', '回防模式': 'fortcollins',
  abilitydraftarena: 'abilitydraftarena', '异变轮战': 'abilitydraftarena',
  valaram: 'valaram', '爆能大乱斗': 'valaram',
};

function num(value, fallback = 0) {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(String(value).replace('%', '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : fallback;
}

function firstNumber(obj, keys, fallback = null) {
  for (const key of keys) {
    if (obj?.[key] !== undefined && obj?.[key] !== null && obj?.[key] !== '') return num(obj[key], fallback);
  }
  return fallback;
}

function firstString(obj, keys, fallback = '') {
  for (const key of keys) {
    const value = obj?.[key];
    if (value !== undefined && value !== null && String(value).trim()) return String(value).trim();
  }
  return fallback;
}

// 掌瓦把图片地址放在不同层级的字段里；这里做一次浅层搜索，避免漏掉头像。
function firstImage(obj, keys, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 2) return null;
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === 'string' && /^(https?:)?\/\//.test(value)) return value;
    if (value && typeof value === 'object') {
      const nested = firstImage(value, keys, depth + 1);
      if (nested) return nested;
    }
  }
  return null;
}

// ACS 的合理区间。掌瓦 score_avg 在回合制模式里是 ACS，在死斗等模式里却是整场总分；
// 非回合制模式一律不把 score_avg 当 ACS，看不见就留空，绝不估算。
const ACS_MIN = 30;
const ACS_MAX = 800;
function validAcs(value) {
  const n = num(value, NaN);
  return Number.isFinite(n) && n >= ACS_MIN && n <= ACS_MAX ? Math.round(n) : null;
}
// WeGame 单场 kast 字段实测恒为 0（占位），0 不能当真值；只接受 0<v<=100。
function validKast(value) {
  const n = num(value, NaN);
  return Number.isFinite(n) && n > 0 && n <= 100 ? n : null;
}

// 旧版本留下的估算函数：保留导出兼容历史数据，但统计口径不再调用它们。
// ADR 来自记分板 damage（回合伤害），KAST 掌瓦当前接口没有提供，不能凭 KDA 推。
function estimateAdr() { return null; }
function estimateKast() { return null; }
function estimateHs() { return null; }
function estimateAcs() { return null; }
function performanceRating() { return null; }

function normalizeOutcome(value) {
  const text = String(value ?? '').trim().toLowerCase();
  if (['win', 'won', 'victory', '胜', '胜利', '获胜', 'w'].includes(text)) return 'win';
  if (['loss', 'lost', 'defeat', '负', '失败', '落败', 'l'].includes(text)) return 'loss';
  if (['draw', 'tie', '平', '平局', '和', 'd'].includes(text)) return 'draw';
  return 'unknown';
}

function parseKda(value) {
  if (Array.isArray(value)) return value.slice(0, 3).map((v) => Math.max(0, num(v)));
  const parts = String(value ?? '').split('/');
  if (parts.length >= 3) return parts.slice(0, 3).map((v) => Math.max(0, num(v)));
  return [0, 0, 0];
}

function parseStartedAt(value, now = Date.now()) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;

  if (typeof value === 'number' || /^\d{9,16}$/.test(String(value).trim())) {
    const n = Number(value);
    if (!Number.isFinite(n)) return null;
    if (n >= 1e14 && n < 1e17) return Math.floor(n / 1000);
    if (n >= 1e11 && n < 1e14) return Math.floor(n);
    if (n >= 1e9 && n < 1e11) return Math.floor(n * 1000);
  }

  let text = String(value).trim();
  if (!text) return null;
  // 掌瓦的时间常见格式是「11-28 21:35:12」，不带年份；JS 会误判成 2001 年。
  const shortDate = text.match(/^(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (shortDate) {
    const current = new Date(now);
    let year = current.getFullYear();
    const [, mm, dd, hh = '00', mi = '00', ss = '00'] = shortDate;
    let candidate = new Date(year, Number(mm) - 1, Number(dd), Number(hh), Number(mi), Number(ss)).getTime();
    if (candidate > now + 3 * 86400000) {
      candidate = new Date(year - 1, Number(mm) - 1, Number(dd), Number(hh), Number(mi), Number(ss)).getTime();
    }
    return Number.isFinite(candidate) ? candidate : null;
  }

  const isoLike = /^\d{4}-\d{1,2}-\d{1,2}T/.test(text);
  if (!isoLike) {
    text = text.replace('年', '-').replace('月', '-').replace('日', ' ').replace(/\./g, '-').trim();
  }
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function isoStartedAt(value, now = Date.now()) {
  const time = parseStartedAt(value, now);
  return time === null ? null : new Date(time).toISOString();
}

// 国服赛幕起始时间（来自官方停机更新公告），用于按赛幕筛选与生涯分幕统计。
// 日期为该赛幕竞技模式正式开启日，之后一个自然日为边界。
const SEASONS = [
  // 国服从 2023 年上线。早年赛幕官方公告多以「版本更新」形式发布，这里按版本周期给出近似锚点，
  // 仅用于对局分组；掌瓦数据自带 season_id / act_id 时优先采用真实值。
  { id: '2023-a1', label: '2023赛季 · 第一幕', start: '2023-03-07' },
  { id: '2023-a2', label: '2023赛季 · 第二幕', start: '2023-04-12' },
  { id: '2023-a3', label: '2023赛季 · 第三幕', start: '2023-05-24' },
  { id: '2023-a4', label: '2023赛季 · 第四幕', start: '2023-07-05' },
  { id: '2023-a5', label: '2023赛季 · 第五幕', start: '2023-08-16' },
  { id: '2023-a6', label: '2023赛季 · 第六幕', start: '2023-09-27' },
  { id: '2023-a7', label: '2023赛季 · 第七幕', start: '2023-11-08' },
  { id: '2023-a8', label: '2023赛季 · 第八幕', start: '2023-12-20' },
  { id: '2024-a1', label: '2024赛季 · 第一幕', start: '2024-01-31' },
  { id: '2024-a2', label: '2024赛季 · 第二幕', start: '2024-03-13' },
  { id: '2024-a3', label: '2024赛季 · 第三幕', start: '2024-04-24' },
  { id: '2024-a4', label: '2024赛季 · 第四幕', start: '2024-06-05' },
  { id: '2024-a5', label: '2024赛季 · 第五幕', start: '2024-07-17' },
  { id: '2024-a6', label: '2024赛季 · 第六幕', start: '2024-08-28' },
  { id: '2024-a7', label: '2024赛季 · 第七幕', start: '2024-10-09' },
  { id: '2024-a8', label: '2024赛季 · 第八幕', start: '2024-11-20' },
  { id: '2025-a1', label: '2025赛季 · 第一幕', start: '2025-01-08' },
  { id: '2025-a2', label: '2025赛季 · 第二幕', start: '2025-03-05' },
  { id: '2025-a3', label: '2025赛季 · 第三幕', start: '2025-05-07' },
  { id: '2025-a4', label: '2025赛季 · 第四幕', start: '2025-07-09' },
  { id: '2025-a5', label: '2025赛季 · 第五幕', start: '2025-09-10' },
  { id: '2025-a6', label: '2025赛季 · 第六幕', start: '2025-11-12' },
  { id: '2026-a1', label: '2026赛季 · 第一幕', start: '2026-01-08' },
  { id: '2026-a2', label: '2026赛季 · 第二幕', start: '2026-03-19' },
  { id: '2026-a3', label: '2026赛季 · 第三幕', start: '2026-04-30' },
  { id: '2026-a4', label: '2026赛季 · 第四幕', start: '2026-06-18' },
  { id: '2026-a5', label: '2026赛季 · 第五幕', start: '2026-08-20' },
  { id: '2026-a6', label: '2026赛季 · 第六幕', start: '2026-10-15' },
].map((season) => ({ ...season, startMs: Date.parse(`${season.start}T00:00:00+08:00`) }));

function seasonForStartedAt(startedAt, raw = {}) {
  // 数据自带赛幕标识时优先采用，避免官方公告时间与接口口径不一致。
  const direct = firstString(raw, ['season_id', 'seasonId', 'act_id', 'actId', 'season', 'act_name'], null);
  if (direct && direct !== '0' && direct !== 'null') return String(direct);
  const time = parseStartedAt(startedAt);
  if (time === null) return null;
  let current = null;
  for (const season of SEASONS) {
    if (time >= season.startMs) current = season.id;
    else break;
  }
  return current;
}

// WeGame 赛幕 id 是 UUID，界面不能用它当用户可见文案。同步后把 sid -> 官方名称注册进来。
const seasonNameOverrides = new Map();
function registerSeasonLabels(rows) {
  seasonNameOverrides.clear();
  for (const row of rows || []) {
    if (row?.sid && row?.name) seasonNameOverrides.set(String(row.sid), String(row.name));
  }
}
// 把「2026赛季 第六幕」压成「V26第六幕」，走势图横轴不会挤成一团。
function shortSeasonName(name) {
  const text = String(name || '').trim();
  const match = text.match(/(20\d{2})\s*赛季\s*[·・\-]*\s*(第?[一二三四五六七八九十\d]+幕)/);
  return match ? `V${match[1].slice(2)}${match[2]}` : text;
}
function seasonLabel(id) {
  if (!id) return '未知赛幕';
  const registered = seasonNameOverrides.get(String(id));
  if (registered) return shortSeasonName(registered);
  return shortSeasonName(SEASONS.find((season) => season.id === id)?.label || String(id));
}

function normalizeMode(raw) {
  const rawMode = firstString(raw, ['game_enum', 'mode', 'game_mode', 'queueId'], 'unrated');
  const key = rawMode.toLowerCase().replace(/[\s_]+/g, '');
  const mode = MODE_ALIASES[key] || MODE_ALIASES[rawMode.toLowerCase()] || 'unknown';
  return { mode, modeLabel: MODE_LABELS[mode] || raw.game_mode || rawMode };
}

function normalizeMatch(raw, index = 0) {
  const [kdaKills, kdaDeaths, kdaAssists] = parseKda(raw.kda);
  const kills = firstNumber(raw, ['kills', 'kill', 'k'], kdaKills);
  const deaths = firstNumber(raw, ['deaths', 'death', 'd'], kdaDeaths);
  const assists = firstNumber(raw, ['assists', 'assist', 'a'], kdaAssists);
  const { mode, modeLabel } = normalizeMode(raw);
  const startedAt = isoStartedAt(raw.startedAt || raw.game_start || raw.time || raw.gameStartTime || raw.createdAt || raw.match_time);
  const map = firstString(raw, ['map', 'mapName', 'hero_map'], firstString(raw.used_map, ['name', 'map_name'], '未知地图'));
  const agent = firstString(raw, ['agent', 'agentName', 'hero_name', 'heroName'], '未知英雄');
  const agentId = firstString(raw, ['agentId', 'characterId', 'hero_id', 'heroId'], null);
  const mapId = firstString(raw, ['mapId', 'used_map_id'], firstString(raw.used_map, ['id', 'uuid'], null));
  const id = String(raw.id || raw.battle_id || raw.match_id || raw.matchId || `match-${startedAt}-${index}`);
  const outcome = normalizeOutcome(raw.outcome || raw.result_title || raw.result);
  // 掌瓦列表接口只有 score_avg（回合制模式即 ACS）。ADR/KAST/爆头率/表现评分都不在列表里，
  // 一律留空等单局记分板的真值；死斗等模式的 score_avg 是整场总分，绝不当 ACS 用。
  const listedFields = flattenFields(raw);
  const pctOf = (v) => {
    const n = num(v, NaN);
    return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
  };
  const reportedAcs = SCORED_MODES.has(mode)
    ? (firstNumber(raw, ['acs', 'score_avg', 'combatScore'], null)
      ?? semanticFind(listedFields, /(score_avg|combat.?score|^acs$|acs_score)/i, (v) => num(v, NaN) >= ACS_MIN && num(v, NaN) <= ACS_MAX))
    : null;
  const directAcs = validAcs(reportedAcs);
  const directAdr = firstNumber(raw, ['adr', 'damagePerRound', 'averageDamagePerRound'], null);
  const directKast = validKast(firstNumber(raw, ['kast', 'kastPct', 'killAssistTradeDamagePct'], null))
    ?? validKast(semanticFind(listedFields, KEY_KAST, (v) => validKast(v) !== null));
  const directHs = firstNumber(raw, ['hs', 'headshotRate', 'headshotPct', 'headshot_percent', 'headshot_rate'], null)
    ?? pctOf(semanticFind(listedFields, KEY_HS, (v) => pctOf(v) !== null));
  // 表现评分（Performance Score，13.06 起取代 ACS）：WeGame 的 performanceScore
  // = statsScore÷回合，是界面上的几百量级真值，battleToRawMatch 以 rating 字段传入。
  // 只认显式字段，绝不与派生的 ACS 混用；掌瓦表现评分是 0-500 档位分，kda_score 是 KD 不是评分。
  const reportedRating = firstNumber(raw, ['rating', 'performance_score', 'score_rating'], null);
  const rating = reportedRating === null ? null : Math.round(num(reportedRating, NaN) * 10) / 10;
  const grade = raw.score_level || raw.scoreLevel || {};
  return {
    id, mode, modeLabel,
    battleId: firstString(raw, ['battle_id'], null),
    matchId: firstString(raw, ['match_id', 'matchId'], null),
    map, mapId, agent, agentId, outcome,
    kills, deaths, assists,
    acs: directAcs,
    acsEstimated: Boolean(raw.acsEstimated),
    adr: directAdr,
    adrEstimated: false,
    kast: directKast,
    kastEstimated: false,
    hs: directHs,
    hsEstimated: false,
    rating,
    ratingEstimated: false,
    grade: firstString(grade, ['level', 'grade', 'name'], null),
    avatar: firstImage(raw, ['avatar', 'avatar_url', 'role_icon', 'head_img', 'icon']),
    firstKills: firstNumber(raw, ['firstKills', 'first_kills', 'firstKill']),
    plants: firstNumber(raw, ['plants', 'plant', 'plantsGame']),
    defuses: firstNumber(raw, ['defuses', 'defuse', 'defusesGame']),
    clutch: firstNumber(raw, ['clutch', 'clutchWins'], null),
    tier: firstNumber(raw, ['tier', 'competitive_tier'], null),
    tierName: firstString(raw, ['tier_name', 'rankName'], null),
    score: firstNumber(raw, ['score', 'totalScore']),
    roundsWon: firstNumber(raw, ['roundsWon', 'round_won']),
    roundsLost: firstNumber(raw, ['roundsLost', 'round_fail']),
    duration: firstNumber(raw, ['duration', 'gameLength', 'game_length']),
    season: seasonForStartedAt(startedAt, raw),
    startedAt, source: raw.source || '掌上无畏契约',
    // 攻守真值：来自掌瓦「选手」tab 的 player/rounds 接口，补全前为 null，绝不估算。
    sideStats: raw.sideStats || null,
    roundLog: raw.roundLog || null,
    weapons: raw.weapons || null,
    // WeGame 单码同步留下的本地真值：十人记分板、逐回合击杀事件、当前账号 subject。
    // 这些数据不涉及新的统计推断，归一化时必须原样保留，否则地图热力图会在升级后消失。
    scoreboard: Array.isArray(raw.scoreboard) ? raw.scoreboard : null,
    killEvents: Array.isArray(raw.killEvents) ? raw.killEvents : null,
    subject: raw.subject ? String(raw.subject) : null,
    raw,
  };
}

function normalizeMatches(input) {
  let list = [];
  if (Array.isArray(input)) list = input;
  else if (Array.isArray(input?.matches)) list = input.matches;
  else if (Array.isArray(input?.battle_list)) list = input.battle_list;
  else if (Array.isArray(input?.data?.battle_list)) list = input.data.battle_list;
  else if (Array.isArray(input?.data?.list)) list = input.data.list;
  return list.filter((m) => m && typeof m === 'object').map(normalizeMatch);
}

function mergeMatches(existing = [], incoming = []) {
  const map = new Map();
  for (const match of [...existing, ...incoming]) {
    const current = map.get(match.id);
    if (!current) map.set(match.id, match);
    else map.set(match.id, { ...current, ...match, raw: match.raw || current.raw });
  }
  return [...map.values()].sort((a, b) => {
    const ta = Date.parse(a.startedAt) || 0;
    const tb = Date.parse(b.startedAt) || 0;
    return tb - ta;
  });
}

// WeGame 重复同步：同一个 subject（游戏角色唯一标识）的历史对局按 id 合并，
// 新拉取的结果覆盖同 id 的旧字段，窗口外的老对局继续保留。
// 换号时旧 subject 的对局不能混进新账号，否则两份数据会互相污染。
function mergeSyncedMatches(existing = [], incoming = [], subject = '', previousSubject = '') {
  const current = String(subject || '');
  const previous = String(previousSubject || '');
  const kept = (Array.isArray(existing) ? existing : []).filter((match) => {
    const own = match && match.subject ? String(match.subject) : '';
    if (current && own && own !== current) return false;
    if (current && previous && previous !== current && (!own || own === previous)) return false;
    return true;
  });
  return mergeMatches(kept, Array.isArray(incoming) ? incoming : []);
}

// 启动时对已落盘对局做一次性迁移。两条铁律：
// 1) 本地真值字段（roundLog/scoreboard/killEvents/subject/weapons）绝不能被 raw 派生的
//    null 覆盖——这些字段是同步时附加在 match 顶层的，raw（battleToRawMatch 的输出）里没有，
//    旧实现用 {...match, ...normalizeMatch(match.raw)} 会把它们抹成 null 并写回磁盘，
//    导致重启后对战详情、攻守胜率、热力图全部消失，必须重新同步才恢复。
// 2) 评分迁移只针对 v1.24 之前的旧数据（旧 ACS 字段里装的是几百量级的 performanceScore、
//    rating 为空）。当前版本同步的数据 acsEstimated=true 且 rating 有真值，一律原样保留，
//    否则反复启动会把表现评分按旧公式来回改写。
function migrateStoredMatches(matches, { source = 'WeGame' } = {}) {
  if (!Array.isArray(matches)) return { matches, migrated: 0 };
  const LOCAL_TRUTH = ['roundLog', 'scoreboard', 'killEvents', 'subject', 'weapons'];
  let migrated = 0;
  const next = matches.map((match) => {
    if (!match || typeof match !== 'object' || !match.raw) return match;
    const fresh = normalizeMatch(match.raw);
    const keepTrue = (key, flag) => (match[flag] === false && match[key] !== null && match[key] !== undefined)
      ? match[key] : fresh[key];
    // 旧数据判定：WeGame 来源 + 旧 ACS 是有限数值 + 未标记为派生 + rating 缺失。
    // 只有这种「旧 performanceScore 被写进 acs」的数据才需要反向迁移。
    const isLegacyScore = match.source === source
      && match.acsEstimated !== true
      && (match.rating === null || match.rating === undefined)
      && Number.isFinite(Number(match.acs)) && Number(match.acs) > 0;
    let acs = keepTrue('acs', 'acsEstimated');
    let rating = keepTrue('rating', 'ratingEstimated');
    // 非旧数据必须保留原派生标记，不能重置成 false——否则报告会把派生 ACS 误标成真值。
    let acsEstimated = match.acsEstimated === true;
    if (isLegacyScore) {
      const oldPerf = Number(match.acs);
      const view = match.raw?.detail || {};
      const me = (view.players || []).find((p) => String(p.subject) === String(match.subject))
        || view.playerGameView || {};
      const dmg = Number(me.totalDamage);
      const rounds = Number(me.statsRoundsPlayed) || (Number(match.roundsWon) || 0) + (Number(match.roundsLost) || 0);
      let derivedAcs = null;
      if (Number.isFinite(dmg) && rounds > 0) {
        const kill = Number(me.statsKills) || 0;
        const assist = Number(me.statsAssists) || 0;
        const multi = Number(me.tripleKillCount || 0) + 2 * Number(me.quadraKillCount || 0)
          + 3 * Number(me.pentaKillCount || 0) + 4 * Number(me.sixKillCount || 0);
        derivedAcs = (dmg + kill * 110 + assist * 25 + multi * 50) / rounds;
      }
      if (derivedAcs !== null) { acs = derivedAcs; acsEstimated = true; }
      rating = oldPerf;
    }
    const result = {
      ...match,
      ...fresh,
      id: match.id,
      acs,
      adr: keepTrue('adr', 'adrEstimated'),
      // WeGame 旧版把 0 占位当真值写盘；0% 不是有效 KAST。
      kast: match.source === source && match.kast === 0 ? null : keepTrue('kast', 'kastEstimated'),
      hs: keepTrue('hs', 'hsEstimated'),
      rating,
      acsEstimated,
      adrEstimated: false, kastEstimated: false, hsEstimated: false, ratingEstimated: false,
    };
    // 本地真值以已落盘数据为准；只有落盘缺失时才回退到 fresh 里的值。
    for (const key of LOCAL_TRUTH) {
      if (match[key] !== null && match[key] !== undefined) result[key] = match[key];
      else result[key] = fresh[key] ?? null;
    }
    // 任何字段变化都要计入，避免迁移结果写回后仍有字段被悄悄改写。
    const changed = ['acs', 'adr', 'kast', 'hs', 'rating', 'acsEstimated', ...LOCAL_TRUTH]
      .some((key) => match[key] !== result[key]);
    if (changed) migrated += 1;
    return result;
  });
  return { matches: next, migrated };
}

function kd(matches) {
  const kills = matches.reduce((s, m) => s + m.kills, 0);
  const deaths = matches.reduce((s, m) => s + m.deaths, 0);
  return deaths > 0 ? kills / deaths : kills;
}

function kda(matches) {
  const kills = matches.reduce((s, m) => s + m.kills, 0);
  const assists = matches.reduce((s, m) => s + m.assists, 0);
  const deaths = matches.reduce((s, m) => s + m.deaths, 0);
  return deaths > 0 ? (kills + assists) / deaths : kills + assists;
}

function mean(matches, key) {
  const values = matches.map((m) => m[key]).filter((v) => typeof v === 'number' && v > 0);
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

// 掌瓦的赛季 ADR/ACS 是「总伤害 ÷ 总回合」，不是把每场 ADR 直接平均。
// 用回合加权，短局和长局才不会等权；没有回合数时退回简单平均。
function weightedMean(matches, key) {
  let damage = 0;
  let rounds = 0;
  for (const match of matches) {
    const value = match[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) continue;
    const count = (Number(match.roundsWon) || 0) + (Number(match.roundsLost) || 0);
    if (count > 0) {
      damage += value * count;
      rounds += count;
    }
  }
  if (rounds > 0) return damage / rounds;
  return mean(matches, key);
}

function winRate(matches) {
  const decisive = matches.filter((m) => m.outcome === 'win' || m.outcome === 'loss');
  if (!decisive.length) return 0;
  return decisive.filter((m) => m.outcome === 'win').length / decisive.length * 100;
}

// 生涯分幕只统计竞技模式。乱斗/极速/斗牛等模式的 score_avg 不是 ACS，
// 混进来会把 ADR、ACS、评分全部污染；掌瓦的「生涯数据」也是竞技口径。
// 攻守胜率：每场 player/rounds 给出逐回合 is_attack(0/1) + is_win(0/1)。
// 统计口径与掌瓦一致：进攻回合赢下的比例 = 进攻胜率，防守同理。
// 没有回合明细的场次不参与统计，绝不估算。
// 首杀分析（真值派生，不估算）：
// 首杀次数来自掌瓦 first_kill_count；首杀率 = 首杀总数 / 真实回合总数。
// 首杀转化 = 有首杀的场次里获胜的比例。个人「首死」掌瓦接口未提供，不统计、不估算。
function firstKillSummary(matches) {
  let firstKills = 0, rounds = 0, samples = 0;
  let withFk = 0, withFkWins = 0;
  // 逐回合首杀：WeGame 的事件顺序给出每回合第一个击杀，按「有首杀的回合」算回合胜率。
  let fkRounds = 0, fkRoundWins = 0, roundSamples = 0;
  for (const match of matches || []) {
    const fk = num(match?.firstKills, NaN);
    const won = num(match?.roundsWon, 0) + num(match?.roundsLost, 0);
    if (Number.isFinite(fk)) {
      firstKills += Math.max(0, fk);
      rounds += won;
      samples += 1;
      if (fk > 0) { withFk += 1; if (match?.outcome === 'win') withFkWins += 1; }
    }
    for (const round of match?.roundLog || []) {
      const personal = num(round?.firstKill, NaN);
      if (!Number.isFinite(personal)) continue;
      roundSamples += 1;
      if (personal === 1) {
        fkRounds += 1;
        if (num(round.is_win, 0) === 1) fkRoundWins += 1;
      }
    }
  }
  const matchWinRate = withFk ? withFkWins / withFk * 100 : null;
  const roundWinRate = fkRounds ? fkRoundWins / fkRounds * 100 : null;
  return {
    total: firstKills, rounds, samples,
    perMatch: samples ? firstKills / samples : null,
    rate: rounds ? firstKills / rounds * 100 : null,
    // 首杀后胜率优先用回合口径；没有逐回合首杀时才回退到「有首杀的场次胜率」。
    winRate: roundWinRate ?? matchWinRate,
    basis: roundWinRate !== null ? 'round' : matchWinRate !== null ? 'match' : null,
    matchWinRate, roundWinRate,
    fkRounds, fkRoundWins, roundSamples,
    withFk, withFkWins,
  };
}

// 节奏指标：全部由掌瓦已有的击杀/死亡/回合数直接派生，不引入新估算。
// KDR = 击杀÷死亡（与 KD 同口径，单独列出只为说明）；KPR = 击杀÷回合；DPR = 死亡÷回合。
function rateSummary(matches) {
  let kills = 0, deaths = 0, rounds = 0, killSamples = 0, roundSamples = 0;
  for (const match of matches || []) {
    const k = num(match?.kills, NaN), d = num(match?.deaths, NaN);
    const r = num(match?.roundsWon, 0) + num(match?.roundsLost, 0);
    if (Number.isFinite(k) && Number.isFinite(d)) { kills += Math.max(0, k); deaths += Math.max(0, d); killSamples += 1; }
    if (r > 0) { rounds += r; roundSamples += 1; }
  }
  return {
    kills, deaths, rounds, killSamples, roundSamples,
    kdr: deaths > 0 ? kills / deaths : null,
    kpr: rounds > 0 ? kills / rounds : null,
    dpr: rounds > 0 ? deaths / rounds : null,
  };
}

// 攻守拆分：回合日志逐回合给出 is_attack / is_win / kills / deaths / damage，
// 因此可以严谨算出攻守各自的 ADR、KPR、DPR；首杀只有全场总数，不能拆边，保持 null。
function sideSplit(matches) {
  const sides = {
    attack: { rounds: 0, wins: 0, kills: 0, deaths: 0, damage: 0, samples: 0, fkRounds: 0, fkRoundWins: 0, fkRoundSamples: 0 },
    defense: { rounds: 0, wins: 0, kills: 0, deaths: 0, damage: 0, samples: 0, fkRounds: 0, fkRoundWins: 0, fkRoundSamples: 0 },
  };
  for (const match of matches || []) {
    const log = (match?.roundLog || []).filter((r) => num(r?.round_num, -1) >= 0);
    if (!log.length) continue;
    let touched = false;
    for (const round of log) {
      const key = num(round.is_attack, 0) === 1 ? 'attack' : 'defense';
      const row = sides[key];
      row.rounds += 1;
      row.wins += num(round.is_win, 0) === 1 ? 1 : 0;
      row.kills += Math.max(0, num(round.kills, 0));
      row.deaths += Math.max(0, num(round.deaths, 0));
      row.damage += Math.max(0, num(round.damage, 0));
      if (Number.isFinite(num(round.firstKill, NaN))) {
        row.fkRoundSamples += 1;
        if (num(round.firstKill, 0) === 1) {
          row.fkRounds += 1;
          if (num(round.is_win, 0) === 1) row.fkRoundWins += 1;
        }
      }
      touched = true;
    }
    if (touched) sides.attack.samples += 1, sides.defense.samples += 1;
  }
  const finish = (row) => ({
    ...row,
    winRate: row.rounds ? row.wins / row.rounds * 100 : null,
    adr: row.rounds ? row.damage / row.rounds : null,
    kpr: row.rounds ? row.kills / row.rounds : null,
    dpr: row.rounds ? row.deaths / row.rounds : null,
    // WeGame 逐回合事件里取每回合首个击杀，才有按攻守拆的首杀数据；没有就留空。
    firstKillRate: row.fkRoundSamples ? row.fkRounds / row.fkRoundSamples * 100 : null,
    firstKillWinRate: row.fkRounds ? row.fkRoundWins / row.fkRounds * 100 : null,
  });
  return { attack: finish(sides.attack), defense: finish(sides.defense) };
}

// 同段位参考线只取本人历史里记分板返回的 competitive_tier 真值；
// 不是全服大样本，展示时必须写明「本人同段位历史均值」，样本不足不给线。
function sameTierBaseline(matches) {
  const groups = new Map();
  for (const match of matches || []) {
    const tier = num(match?.tier, NaN);
    if (!Number.isFinite(tier) || match.mode !== 'competitive') continue;
    if (!groups.has(tier)) groups.set(tier, []);
    groups.get(tier).push(match);
  }
  const result = {};
  for (const [tier, rows] of groups) {
    if (rows.length < 3) continue;
    const rates = rateSummary(rows);
    result[tier] = {
      count: rows.length,
      acs: weightedMean(rows, 'acs'), adr: weightedMean(rows, 'adr'),
      kast: mean(rows, 'kast'), hs: mean(rows, 'hs'),
      kd: kd(rows), kda: kda(rows), winRate: winRate(rows),
      kdr: rates.kdr, kpr: rates.kpr, dpr: rates.dpr,
      firstKillRate: firstKillSummary(rows).rate,
    };
  }
  return result;
}

function sideWinRates(matches) {
  let attackWins = 0, attackRounds = 0, defenseWins = 0, defenseRounds = 0;
  let samples = 0;
  for (const match of matches || []) {
    const rounds = match?.roundLog || match?.sideStats?.rounds;
    if (!Array.isArray(rounds) || !rounds.length) continue;
    let has = false;
    for (const round of rounds) {
      // round_num=-1 是掌瓦的「数据总览」行，不是真实回合，必须排除。
      const roundNum = Number(round?.round_num ?? round?.roundNum ?? 0);
      if (roundNum < 0) continue;
      const isAttack = Number(round?.is_attack ?? round?.isAttack);
      const isWin = Number(round?.is_win ?? round?.isWin);
      if (isAttack !== 0 && isAttack !== 1) continue;
      has = true;
      if (isAttack === 1) { attackRounds += 1; if (isWin === 1) attackWins += 1; }
      else { defenseRounds += 1; if (isWin === 1) defenseWins += 1; }
    }
    if (has) samples += 1;
  }
  return {
    attackWinRate: attackRounds ? attackWins / attackRounds * 100 : null,
    defenseWinRate: defenseRounds ? defenseWins / defenseRounds * 100 : null,
    attackRounds, defenseRounds, attackWins, defenseWins, samples,
  };
}

// 汇总每武器表现：击杀、伤害、爆头率（爆头率按击杀数加权更接近真实）。
function weaponSummary(matches) {
  const byName = new Map();
  for (const match of matches || []) {
    if (!Array.isArray(match?.weapons)) continue;
    const rounds = num(match?.roundsWon, 0) + num(match?.roundsLost, 0);
    for (const weapon of match.weapons) {
      const name = weapon?.name || '未知武器';
      if (!byName.has(name)) byName.set(name, { name, icon: weapon?.icon || null, kills: 0, damage: 0, hsWeighted: 0, hsKills: 0, matches: 0, rounds: 0, seen: new Set() });
      const row = byName.get(name);
      const kills = Math.max(0, num(weapon?.kills, 0));
      row.kills += kills;
      row.damage += Math.max(0, num(weapon?.damage, 0));
      row.matches += 1;
      if (rounds > 0 && !row.seen.has(match.id)) { row.seen.add(match.id); row.rounds += rounds; }
      const rate = num(weapon?.headshotRate, NaN);
      if (Number.isFinite(rate) && rate >= 0 && rate <= 100 && kills > 0) {
        row.hsWeighted += rate * kills;
        row.hsKills += kills;
      }
      if (!row.icon && weapon?.icon) row.icon = weapon.icon;
    }
  }
  return [...byName.values()].map((row) => ({
    name: row.name, icon: row.icon, kills: row.kills, damage: row.damage, matches: row.matches,
    // 每武器 ADR = 该武器总伤害 ÷ 有武器数据的对局总回合；死亡数掌瓦没有按武器拆分，不做 KDR。
    adr: row.rounds ? row.damage / row.rounds : null,
    // 每武器 KPR = 该武器击杀 ÷ 有该武器记录的对局回合；比 ADR 更能说明这把枪的产出。
    kpr: row.rounds ? row.kills / row.rounds : null,
    rounds: row.rounds || null,
    kdr: null,
    headshotRate: row.hsKills ? row.hsWeighted / row.hsKills : null,
  })).sort((a, b) => b.kills - a.kills);
}

function competitiveOnly(matches) {
  return (matches || []).filter((match) => match?.mode === 'competitive');
}

function sampleCounts(matches) {
  const count = (key) => matches.filter((m) => typeof m[key] === 'number' && Number.isFinite(m[key]) && m[key] > 0).length;
  return { acs: count('acs'), adr: count('adr'), kast: count('kast'), hs: count('hs'), rating: count('rating') };
}

function seasonSummary(matches) {
  const groups = new Map();
  for (const match of competitiveOnly(matches)) {
    const key = match.season || 'unknown';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(match);
  }
  return [...groups.entries()].map(([id, rows]) => ({
    id, label: seasonLabel(id), count: rows.length, mode: 'competitive',
    samples: sampleCounts(rows),
    summary: summarizeBase(rows),
  })).sort((a, b) => String(b.id).localeCompare(String(a.id)));
}

// 把 summarize 拆成基础版，避免 seasonSummary 递归调用自身。
function summarizeBase(matches) {
  const wins = matches.filter((m) => m.outcome === 'win').length;
  const losses = matches.filter((m) => m.outcome === 'loss').length;
  return {
    count: matches.length, wins, losses, winRate: winRate(matches),
    kd: kd(matches), kda: kda(matches),
    acs: weightedMean(matches, 'acs'), adr: weightedMean(matches, 'adr'),
    kast: mean(matches, 'kast'), hs: mean(matches, 'hs'), rating: mean(matches, 'rating'),
    firstKills: firstKillSummary(matches),
    rates: rateSummary(matches),
    clutchWins: matches.reduce((s, m) => s + (num(m?.clutch, NaN) > 0 ? num(m.clutch, 0) : 0), 0),
    tier: num(matches.find((m) => Number.isFinite(num(m?.tier, NaN)))?.tier, NaN) || null,
    samples: sampleCounts(matches),
  };
}

function summarize(matches) {
  const wins = matches.filter((m) => m.outcome === 'win').length;
  const losses = matches.filter((m) => m.outcome === 'loss').length;
  const draws = matches.filter((m) => m.outcome === 'draw').length;
  const recent = matches.slice(0, 5);
  const previous = matches.slice(5, 10);
  const recentAcs = mean(recent, 'acs');
  const previousAcs = mean(previous, 'acs');
  let streak = 0;
  let streakType = null;
  for (const match of matches.slice(0, 12)) {
    if (match.outcome !== 'win' && match.outcome !== 'loss') continue;
    if (!streakType) streakType = match.outcome;
    if (match.outcome !== streakType) break;
    streak += 1;
  }
  return {
    count: matches.length, wins, losses, draws,
    winRate: winRate(matches), kd: kd(matches), kda: kda(matches),
    avgKills: mean(matches, 'kills') || 0,
    avgDeaths: mean(matches, 'deaths') || 0,
    avgAssists: mean(matches, 'assists') || 0,
    acs: weightedMean(matches, 'acs'), adr: weightedMean(matches, 'adr'),
    kast: mean(matches, 'kast'), hs: mean(matches, 'hs'),
    rating: mean(matches, 'rating'),
    samples: sampleCounts(matches),
    acsEstimated: matches.length > 0 && matches.every((m) => m.acsEstimated),
    adrEstimated: matches.length > 0 && matches.every((m) => m.adrEstimated),
    kastEstimated: matches.length > 0 && matches.every((m) => m.kastEstimated),
    hsEstimated: matches.length === 0 || matches.every((m) => m.hsEstimated),
    ratingEstimated: matches.length > 0 && matches.every((m) => m.ratingEstimated),
    avgRoundDiff: matches.length ? matches.reduce((s, m) => s + m.roundsWon - m.roundsLost, 0) / matches.length : 0,
    acsDelta: recentAcs !== null && previousAcs !== null ? recentAcs - previousAcs : null,
    streak, streakType,
    sides: sideWinRates(matches),
    sideSplit: sideSplit(matches),
    rates: rateSummary(matches),
    clutchWins: matches.reduce((s, m) => s + (num(m?.clutch, NaN) > 0 ? num(m.clutch, 0) : 0), 0),
    tier: num(matches.find((m) => Number.isFinite(num(m?.tier, NaN)))?.tier, NaN) || null,
    sameTierBaseline: sameTierBaseline(matches),
    firstKills: firstKillSummary(matches),
    weapons: weaponSummary(matches),
    seasons: seasonSummary(matches),
  };
}

function breakdown(matches, key) {
  const groups = new Map();
  for (const match of matches) {
    const name = match[key] || (key === 'agent' ? '未知英雄' : '未知地图');
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(match);
  }
  return [...groups.entries()].map(([name, rows]) => {
    const summary = summarize(rows);
    // 首杀/下包/拆包：只有列表或记分板给了真值才统计，没有就留空，不猜。
    const fkRows = rows.filter((m) => typeof m.firstKills === 'number' && Number.isFinite(m.firstKills));
    const plantRows = rows.filter((m) => typeof m.plants === 'number' && Number.isFinite(m.plants));
    const defuseRows = rows.filter((m) => typeof m.defuses === 'number' && Number.isFinite(m.defuses));
    const meanOf = (arr, field) => arr.length ? arr.reduce((sum, m) => sum + m[field], 0) / arr.length : null;
    const fkWinRows = fkRows.filter((m) => m.firstKills > 0);
    const rounds = rows.reduce((sum, m) => sum + (num(m.roundsWon) + num(m.roundsLost)), 0);
    return {
      name, count: rows.length, wins: summary.wins, losses: summary.losses,
      winRate: summary.winRate, kd: summary.kd, kda: summary.kda,
      acs: summary.acs, adr: summary.adr, kast: summary.kast, hs: summary.hs, rating: summary.rating,
      adrEstimated: summary.adrEstimated, kastEstimated: summary.kastEstimated, hsEstimated: summary.hsEstimated,
      avgKills: summary.avgKills, avgDeaths: summary.avgDeaths, avgAssists: summary.avgAssists,
      avgFirstKills: meanOf(fkRows, 'firstKills'), firstKillSamples: fkRows.length,
      firstKillRate: rounds ? fkRows.reduce((sum, m) => sum + m.firstKills, 0) / rounds * 100 : null,
      firstKillWinRate: fkWinRows.length ? fkWinRows.filter((m) => m.outcome === 'win').length / fkWinRows.length * 100 : null,
      avgPlants: meanOf(plantRows, 'plants'), avgDefuses: meanOf(defuseRows, 'defuses'),
      totalRounds: rounds || null,
      sides: sideWinRates(rows),
      sideSplit: sideSplit(rows),
      rates: rateSummary(rows),
      clutchWins: summary.clutchWins,
      latest: rows[0],
    };
  }).sort((a, b) => b.count - a.count || b.winRate - a.winRate);
}

function breakdownBy(matches, key, childKey) {
  return breakdown(matches, key).map((row) => ({
    ...row,
    children: breakdown(matches.filter((m) => m[key] === row.name), childKey),
  }));
}

function mapAgentBreakdown(matches) {
  return breakdownBy(matches, 'map', 'agent');
}

function localDateKey(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// 走势按「对局序列」而不是固定日历天数：这样筛选竞技模式后，
// 只要范围内有竞技对局就能看到走势，不会因为某几天没有比赛而整块空白。
// matches 需是按时间从新到旧排列。
function timeline(matches, limit = 14) {
  const rows = matches
    .filter((match) => (typeof match.acs === 'number' && Number.isFinite(match.acs)) || (typeof match.rating === 'number' && Number.isFinite(match.rating)))
    .slice(0, Math.max(1, limit))
    .slice()
    .reverse()
    .map((match) => ({
      date: formatDate(match.startedAt, false),
      acs: typeof match.acs === 'number' && Number.isFinite(match.acs) ? match.acs : null,
      rating: typeof match.rating === 'number' && Number.isFinite(match.rating) ? match.rating : null,
      wins: match.outcome === 'win' ? 1 : 0,
      losses: match.outcome === 'loss' ? 1 : 0,
      count: 1,
      map: match.map,
      agent: match.agent,
    }));
  return rows;
}

function filterMatches(matches, filters = {}) {
  const now = Date.now();
  const range = Number(filters.days || 0);
  return matches.filter((m) => {
    if (filters.mode && filters.mode !== 'all' && m.mode !== filters.mode) return false;
    if (filters.season && filters.season !== 'all' && m.season !== filters.season) return false;
    if (filters.map && filters.map !== 'all' && m.map !== filters.map) return false;
    if (filters.agent && filters.agent !== 'all' && m.agent !== filters.agent) return false;
    if (filters.outcome && filters.outcome !== 'all' && m.outcome !== filters.outcome) return false;
    if (filters.query) {
      const q = String(filters.query).toLowerCase();
      if (!`${m.map} ${m.agent} ${m.modeLabel}`.toLowerCase().includes(q)) return false;
    }
    if (range > 0) {
      const time = Date.parse(m.startedAt);
      if (!Number.isFinite(time) || now - time > range * 86400000) return false;
    }
    return true;
  });
}

function formatDate(value, withTime = true) {
  const time = parseStartedAt(value);
  if (time === null) return '时间未知';
  const date = new Date(time);
  const pad = (n) => String(n).padStart(2, '0');
  const base = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return withTime ? `${base} ${pad(date.getHours())}:${pad(date.getMinutes())}` : base;
}

function relativeDate(value) {
  const time = parseStartedAt(value);
  if (time === null) return '时间未知';
  const diff = Date.now() - time;
  if (diff < 3600000) return `${Math.max(1, Math.floor(diff / 60000))} 分钟前`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)} 小时前`;
  if (diff < 7 * 86400000) return `${Math.floor(diff / 86400000)} 天前`;
  return formatDate(time, false);
}

const PLAYER_LIKE_KEYS = ['kills', 'deaths', 'assists', 'kda', 'score_avg', 'acs', 'hero_name', 'heroName', 'hero_id', 'agent_name', 'agentName', 'character_name', 'role_name', 'player_name', 'name'];
const PLAYER_ARRAY_KEYS = ['players', 'list', 'data', 'scoreboard', 'detail', 'role_list', 'user_list', 'game_player_list', 'player_info', 'records', 'teams', 'red_team', 'blue_team', 'team_list', 'battle_list'];

// 掌瓦私有接口的字段名从未公开，不同版本还会变。固定 key 列表一旦对不上，
// 英雄就会全变「未知」、爆头率/头像全部丢失。这里改成按「字段名语义 + 值的类型」
// 双维度去识别，兼容 role_hero_name / HeadShotRate / avatarUrl 这类变体。
const IMAGE_RE = /\.(png|jpe?g|gif|webp)(\?|$)|^data:image|\/\/(.img|cdn|qq.com|gtimg)/i;
const KEY_HERO = /(hero|agent|character|champion|role_hero|特工|英雄)/i;
const KEY_AVATAR = /(avatar|head.?img|head.?icon|role.?icon|hero.?icon|photo|portrait|头像|icon)/i;
// 注意：不能用裸的 'hs'，否则 deaths / assist 之类的字段会被误命中。
const KEY_HS = /(head.*shot|^hs$|hs[_percent_rate]|hsRatio|爆头|精准命中)/i;
const KEY_KAST = /(kast|k.?a.?s.?t)/i;
const KEY_RATING = /(rating|score|评分|表现|combat.?score|acs)/i;
const KEY_NAME = /(nick|role_name|player_name|user.?name|game.?name|name|昵称|玩家)/i;

// 把对象里所有标量字段摊平成 [{key, value}]，递归层次有限，避免把整个响应破平。
function flattenFields(obj, depth = 0, out = []) {
  if (!obj || typeof obj !== 'object' || depth > 3) return out;
  for (const [key, value] of Object.entries(obj)) {
    if (value === null || value === undefined) continue;
    if (Array.isArray(value) || (typeof value === 'object' && !(value instanceof Date))) {
      flattenFields(value, depth + 1, out);
    } else {
      out.push({ key, value });
    }
  }
  return out;
}

// 从摊平的字段里按「键名匹配 + 值合法」找第一个可用值。
function semanticFind(fields, keyRe, valueTest) {
  for (const field of fields) {
    if (!keyRe.test(field.key)) continue;
    if (valueTest && !valueTest(field.value)) continue;
    return field.value;
  }
  return null;
}

// 玩家判定不依赖固定 key：只要一个对象同时「有 KDA 特征」和「有名字特征」就算玩家。
// 这是对抗掌瓦字段名变化的根本手段——字段名可以变，但一个十人记分板的语义不会变。
const KDA_SIGNALS = ['kills', 'kill', 'deaths', 'death', 'assists', 'assist', 'kda', 'k_d_a', 'score_avg', 'acs'];
const NAME_SIGNALS = ['user_name', 'role_name', 'player_name', 'nickname', 'user_nick', 'userName', 'gameName', 'game_name', 'name', 'nick'];

function looksLikePlayer(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const hasKda = KDA_SIGNALS.some((key) => value[key] !== undefined);
  const hasName = NAME_SIGNALS.some((key) => value[key] !== undefined);
  if (hasKda && hasName) return true;
  // 语义扫描：摊平后同时能找到 KDA 数值与名字字符串。
  if (hasKda || hasName) {
    const fields = flattenFields(value);
    const kda = fields.some((f) => /kda|kill|death|assist/i.test(f.key) || /^\d+\/\d+\/\d+$/.test(String(f.value)));
    const named = fields.some((f) => NAME_SIGNALS.includes(f.key) && typeof f.value === 'string');
    if (kda && named) return true;
  }
  return false;
}

function collectPlayers(value, depth = 0, out = []) {
  if (!value || depth > 7) return out;
  if (Array.isArray(value)) {
    for (const item of value) {
      if (looksLikePlayer(item)) out.push(item);
      else collectPlayers(item, depth + 1, out);
    }
    return out;
  }
  if (typeof value === 'object') {
    // 逐个字段递归，不再限制必须是预设的数组 key。
    for (const child of Object.values(value)) collectPlayers(child, depth + 1, out);
  }
  return out;
}

function normalizePlayer(raw, index, context = {}) {
  const [kdaKills, kdaDeaths, kdaAssists] = parseKda(raw.kda || raw.k_d_a);
  const fields = flattenFields(raw);
  const asText = (v) => (v === null || v === undefined ? null : String(v).trim() || null);
  const asUrl = (v) => (asText(v) && IMAGE_RE.test(String(v)) ? String(v) : null);
  const asPct = (v) => {
    const n = num(v, NaN);
    return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 10) / 10 : null;
  };

  const name = firstString(raw, ['user_name', 'role_name', 'player_name', 'nickname', 'name', 'userName', 'gameName', 'game_name'], '')
    || asText(semanticFind(fields, KEY_NAME, (v) => typeof v === 'string' && v.length <= 40 && !IMAGE_RE.test(v)))
    || `玩家 ${index + 1}`;
  const isSelf = Boolean(
    raw.is_me === 1 || raw.is_self || raw.isSelf || raw.self ||
    (context.selfName && (name === context.selfName || name.startsWith(`${context.selfName}#`))) ||
    (context.selfId && String(raw.game_role_id || raw.role_id || raw.user_id || '') === String(context.selfId)),
  );
  const rawTeam = firstString(raw, ['team_id', 'teamId', 'team', 'camp', 'side', 'group'], '')
    || asText(semanticFind(fields, /(team|camp|side|阵营|队伍)/i, (v) => typeof v === 'string' && v.length <= 12));
  let team = rawTeam;
  if (rawTeam) {
    if (context.myTeam && rawTeam.toLowerCase() === String(context.myTeam).toLowerCase()) team = '我方';
    else if (/blue/i.test(rawTeam) && context.myTeam !== 'Red') team = '我方';
    else if (/red/i.test(rawTeam)) team = '敌方';
  }
  if (!team && context.total > 1 && typeof context.selfIndex === 'number') {
    team = index === context.selfIndex ? '我方' : '敌方';
  }
  const kills = firstNumber(raw, ['kills', 'kill', 'k'], kdaKills);
  const deaths = firstNumber(raw, ['deaths', 'death', 'd'], kdaDeaths);
  const assists = firstNumber(raw, ['assists', 'assist', 'a'], kdaAssists);

  // 掌瓦记分板把英雄放在 used_agent 里；同时兼容 hero/agent 及字段名未知的情况。
  const heroObj = [raw.used_agent, raw.hero, raw.agent, raw.hero_info, raw.character]
    .find((value) => value && typeof value === 'object' && !Array.isArray(value)) || {};
  const agent = firstString(heroObj, ['name', 'hero_name', 'heroName', 'agent_name', 'displayName'], null)
    || firstString(raw, ['hero_name', 'heroName', 'agent_name', 'agentName', 'character_name'], null)
    || (typeof raw.hero === 'string' ? raw.hero : null)
    || (typeof raw.agent === 'string' ? raw.agent : null)
    || asText(semanticFind(fields, KEY_HERO, (v) => typeof v === 'string' && v.length >= 1 && v.length <= 24 && !IMAGE_RE.test(v)))
    || '未知英雄';
  const agentId = firstString(heroObj, ['id', 'uuid', 'hero_id', 'agentId'], null)
    || firstString(raw, ['hero_id', 'agentId', 'characterId', 'uuid'], null)
    || asText(semanticFind(fields, /(hero_id|agent_id|character_id|role_hero_id)/i, (v) => typeof v !== 'object'));

  // 英雄头像优先取 used_agent.avatar（headicon 大头图），icon 为半身图兜底。
  const avatar = asUrl(firstString(heroObj, ['avatar', 'icon', 'displayIcon', 'image'], null))
    || firstImage(raw, ['avatar', 'avatar_url', 'role_icon', 'head_img', 'head_icon', 'icon', 'img', 'hero_icon'])
    || firstImage(heroObj, ['icon', 'avatar', 'displayIcon', 'image'])
    || asUrl(semanticFind(fields, KEY_AVATAR, (v) => typeof v === 'string' && IMAGE_RE.test(v)))
    || asUrl(semanticFind(fields, /./, (v) => typeof v === 'string' && IMAGE_RE.test(v)));

  // 真值口径：head_shots_rate 是百分比（total_head_shots 是命中次数，不能当爆头率）；
  // damage 是掌瓦的「回合伤害」即 ADR；performance_score 是 0-500 的表现评分。
  const hsRaw = firstNumber(raw, ['head_shots_rate', 'headshot_rate', 'headshotPct', 'headshot_percent', 'headshot', 'head_shot_rate', 'hs'], null)
    ?? semanticFind(fields, KEY_HS, (v) => num(v, NaN) >= 0 && num(v, NaN) <= 100);
  const kastRaw = firstNumber(raw, ['kast', 'kast_rate', 'kastValue'], null)
    ?? semanticFind(fields, KEY_KAST, (v) => validKast(v) !== null);
  const ratingRaw = firstNumber(raw, ['performance_score', 'rating', 'score_rating'], null)
    ?? semanticFind(fields, /(performance.?score|表现评分)/i, (v) => num(v, NaN) >= 0 && num(v, NaN) <= 600);
  const weapons = collectWeaponStats(raw);

  return {
    name, isSelf, team,
    agent, agentId, avatar,
    kills, deaths, assists,
    acs: validAcs(firstNumber(raw, ['score_avg', 'acs', 'combat_score'], null)),
    adr: firstNumber(raw, ['adr', 'damage', 'damage_per_round', 'average_damage_per_round'], null),
    kast: validKast(kastRaw),
    hs: asPct(hsRaw),
    rating: ratingRaw === null ? null : Math.round(num(ratingRaw, NaN) * 10) / 10,
    grade: firstString(raw, ['performance_rating'], null),
    firstKills: firstNumber(raw, ['first_kill_count', 'first_kills', 'firstKills'], null),
    plants: firstNumber(raw, ['plant_count', 'plants'], null),
    defuses: firstNumber(raw, ['defuse_count', 'defuses'], null),
    // 掌瓦记分板只给残局胜场数，没有「1v1/1v2/1v≥3」机会数，不能算胜率。
    clutch: firstNumber(raw, ['clutch', 'clutch_win', 'clutchWins'], null),
    tier: firstNumber(raw, ['competitive_tier', 'tier'], null),
    tierName: firstString(raw, ['tier_name', 'tierName'], null),
    score: firstNumber(raw, ['total_score', 'score'], null),
    headshotHits: firstNumber(raw, ['total_head_shots'], null),
    weapons,
    raw,
  };
}

// 武器爆头率：掌瓦记分板里通常挂在每个玩家下的 weapon / weapon_stats / guns 等数组里。
// 同样不猜固定 key，按数组元素的字段语义识别武器名、击杀、爆头率。
const KEY_WEAPON = /(weapon|weapons|gun|guns|武器|枪)/i;

function collectWeaponStats(raw, depth = 0) {
  if (!raw || typeof raw !== 'object' || depth > 4) return [];
  const out = [];
  const pickWeapons = (value, keyName = '') => {
    if (!Array.isArray(value)) return;
    for (const item of value) {
      if (!item || typeof item !== 'object') continue;
      const f = flattenFields(item);
      const weaponName = firstString(item, ['weapon_name', 'weaponName', 'name', 'gun_name', 'weapon', 'id'], '')
        || asTextSafe(semanticFind(f, /(name|weapon|gun|武器)/i, (v) => typeof v === 'string' && v.length <= 30 && !IMAGE_RE.test(v)));
      if (!weaponName) continue;
      const hs = pctSafe(semanticFind(f, KEY_HS, (v) => num(v, NaN) >= 0 && num(v, NaN) <= 100))
        ?? firstNumber(item, ['headshot_rate', 'headshotPct', 'hs'], null);
      const kills = firstNumber(item, ['kills', 'kill', 'k'], null)
        ?? pctSafe(semanticFind(f, /(kill|击杀)/i, (v) => num(v, NaN) >= 0 && num(v, NaN) <= 200));
      if (hs === null && kills === null) continue;
      out.push({ name: weaponName, kills, hs });
    }
  };
  for (const [key, value] of Object.entries(raw)) {
    if (Array.isArray(value) && KEY_WEAPON.test(key)) pickWeapons(value, key);
    else if (value && typeof value === 'object' && depth < 4) out.push(...collectWeaponStats(value, depth + 1));
  }
  // 去重（同武器保留有爆头率的那条）。
  const seen = new Map();
  for (const w of out) {
    const prev = seen.get(w.name);
    if (!prev || (prev.hs === null && w.hs !== null)) seen.set(w.name, w);
  }
  return [...seen.values()].slice(0, 12);
}

function asTextSafe(v) {
  return v === null || v === undefined ? null : String(v).trim() || null;
}
function pctSafe(v) {
  const n = num(v, NaN);
  return Number.isFinite(n) && n >= 0 && n <= 200 ? Math.round(n * 10) / 10 : null;
}

function normalizeScoreboard(raw, context = {}) {
  const payload = raw?.data ?? raw;
  const found = collectPlayers(payload);
  const unique = [];
  const seen = new Set();
  for (const player of found) {
    const key = firstString(player, ['game_role_id', 'role_id', 'user_id', 'player_id'], '')
      || firstString(player, NAME_SIGNALS, '')
      || asTextSafe(semanticFind(flattenFields(player), KEY_NAME, (v) => typeof v === 'string'));
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(player);
  }
  const myTeam = firstString(payload?.detail || {}, ['my_team', 'team'], null);
  const players = unique.map((player, index) => normalizePlayer(player, index, {
    ...context,
    myTeam,
    selfIndex: unique.findIndex((p) => p.is_me === 1 || p.is_self || p.isSelf || p.self
      || (context.selfId && String(p.role_id || p.game_role_id || '') === String(context.selfId))
      || (context.selfName && firstString(p, NAME_SIGNALS) === context.selfName)),
  }));
  return players.sort((a, b) => Number(b.isSelf) - Number(a.isSelf) || (b.acs || 0) - (a.acs || 0));
}

// 段位编号 -> 中文名。国服掌瓦/WeGame 与本项目段位图标统一用 3=黑铁一、5=黑铁三、
// 6=青铜一、24=神话三、27=辐能战魂 这套（与 rankTierFromText 的 baseMap 一致）。
// 界面此前直接显示「段位 5」就是没做这层映射。
const TIER_NAMES = {
  0: '未定级',
  3: '黑铁一', 4: '黑铁二', 5: '黑铁三',
  6: '青铜一', 7: '青铜二', 8: '青铜三',
  9: '白银一', 10: '白银二', 11: '白银三',
  12: '黄金一', 13: '黄金二', 14: '黄金三',
  15: '铂金一', 16: '铂金二', 17: '铂金三',
  18: '钻石一', 19: '钻石二', 20: '钻石三',
  21: '超凡一', 22: '超凡二', 23: '超凡三',
  24: '神话一', 25: '神话二', 26: '神话三', 27: '辐能战魂',
};
function rankLabel(tier) {
  const value = Math.round(Number(tier));
  if (!Number.isFinite(value) || value <= 0) return '未定级';
  return TIER_NAMES[value] || (value > 27 ? '辐能战魂' : `段位 ${value}`);
}

// ---- 击杀 / 死亡热力图 ----
// WeGame GetRoundDetail 的 events 带坐标。不同版本字段命名不完全一致，这里统一读取；
// 如果只有击杀者坐标没有受害者坐标，死亡点就沿用该坐标并标记 approximate，
// 界面必须明确说明「死亡位置为击杀者记录的近似坐标」，不能伪装成受害者真值。
function coordAt(obj, paths) {
  for (const path of paths) {
    const value = path.split('.').reduce((node, key) => (node == null ? null : node[key]), obj);
    if (value === null || value === undefined || value === '') continue;
    const number = Number(value);
    if (Number.isFinite(number)) return number;
  }
  return null;
}

function eventLocations(event) {
  const killX = coordAt(event, ['killerLocationX', 'killX', 'killerX', 'x', 'killerLocation.x', 'killer.x']);
  const killY = coordAt(event, ['killerLocationY', 'killY', 'killerY', 'y', 'killerLocation.y', 'killer.y']);
  const victimX = coordAt(event, [
    'victimLocationX', 'deathX', 'victimX', 'victimLocation.x',
    'victim.x', 'victim.location.x', 'deathLocation.x',
  ]);
  const victimY = coordAt(event, [
    'victimLocationY', 'deathY', 'victimY', 'victimLocation.y',
    'victim.y', 'victim.location.y', 'deathLocation.y',
  ]);
  const kill = killX !== null && killY !== null ? { x: killX, y: killY } : null;
  const trueDeath = victimX !== null && victimY !== null ? { x: victimX, y: victimY } : null;
  return {
    kill,
    death: trueDeath || kill,
    deathApprox: !trueDeath && Boolean(kill),
  };
}

// 从 valorant-api 的 callouts（官方点位真值）推导地图坐标边界。
// 官方 x/yScalarToAdd 只对部分地图与 callouts 坐标系一致（如幽邃地窟、盐海矿镇），
// 其余地图（如隐世修所、裂变峡谷）用它会把全部点算到图外。callouts 的 min/max
// 是每张地图自带的真值范围，按它归一化能让所有官方点位 100% 落在 0..1。
function mapBounds(mapMeta) {
  if (!mapMeta) return null;
  const points = (mapMeta.callouts || [])
    .map((callout) => callout?.location)
    .filter((loc) => loc && Number.isFinite(Number(loc.x)) && Number.isFinite(Number(loc.y)));
  if (points.length < 2) return null;
  const xs = points.map((loc) => Number(loc.x));
  const ys = points.map((loc) => Number(loc.y));
  const xmin = Math.min(...xs);
  const xmax = Math.max(...xs);
  const ymin = Math.min(...ys);
  const ymax = Math.max(...ys);
  if (xmax <= xmin || ymax <= ymin) return null;
  const padX = (xmax - xmin) * 0.02;
  const padY = (ymax - ymin) * 0.02;
  return { xmin: xmin - padX, xmax: xmax + padX, ymin: ymin - padY, ymax: ymax + padY };
}

// 把游戏内坐标映射到 0..1 的小地图位置。优先用 callouts 推导的真实边界；
// 没有 callouts 的地图才回退官方 multiplier 参数；两者都没有就不画点，不猜坐标。
function mapPoint(x, y, mapMeta) {
  if (!mapMeta) return null;
  const px = Number(x);
  const py = Number(y);
  if (!Number.isFinite(px) || !Number.isFinite(py)) return null;
  const bounds = mapBounds(mapMeta);
  let nx;
  let ny;
  if (bounds) {
    nx = (px - bounds.xmin) / (bounds.xmax - bounds.xmin);
    ny = 1 - (py - bounds.ymin) / (bounds.ymax - bounds.ymin);
  } else {
    const mx = Number(mapMeta.xMultiplier);
    const my = Number(mapMeta.yMultiplier);
    if (!Number.isFinite(mx) || !Number.isFinite(my) || mx === 0 || my === 0) return null;
    nx = px * mx + Number(mapMeta.xScalarToAdd || 0);
    ny = py * my + Number(mapMeta.yScalarToAdd || 0);
  }
  if (!Number.isFinite(nx) || !Number.isFinite(ny) || nx < 0 || nx > 1 || ny < 0 || ny > 1) return null;
  // valorant-api 的 displayIcon 与 callouts/game 坐标差一次反对角翻转：
  // 不翻转时包点会变成竖向排列，击杀点大量落到地图外的白色区域。
  // 用官方 callouts 的 A/B/C 区质心对齐 displayIcon 包点后确认此变换。
  const aligned = bounds ? { x: 1 - ny, y: 1 - nx } : { x: nx, y: ny };
  // 再按地图朝向旋转成战术板习惯：包点横向、守方在下、攻方在上。
  return orientPoint(aligned, mapMeta.orientation);
}

// 小地图整体旋转（顺时针角度以图片视觉方向为准）。点与底图必须用同一个函数，
// 否则旋转后热力点会和地图错位。orientation 由官方 callouts 的包点/攻守出生点推导。
function orientPoint(point, orientation) {
  if (!point) return null;
  switch (orientation) {
    case 'cw': return { x: 1 - point.y, y: point.x };
    case 'ccw': return { x: point.y, y: 1 - point.x };
    case 'r180': return { x: 1 - point.x, y: 1 - point.y };
    default: return point;
  }
}

// 64x64 小地图遮罩：把落在灰色地图轮廓外的点丢掉，避免热力晕染到白底。
function maskContains(mask, x, y) {
  if (!mask || !Array.isArray(mask)) return true;
  const size = mask.length;
  if (!size) return true;
  const col = Math.min(size - 1, Math.max(0, Math.floor(x * size)));
  const row = String(mask[Math.min(size - 1, Math.max(0, Math.floor(y * size)))]);
  return row[col] === '1';
}

function heatmapPoints(matches, {
  map = null, mapId = null, subject = null, type = 'kill', mapMeta = null, mask = null,
} = {}) {
  if (!subject || !mapMeta) return [];
  const wanted = type === 'death' ? 'death' : 'kill';
  const points = [];
  for (const match of matches || []) {
    if (map && match.map !== map) continue;
    if (mapId && match.mapId && match.mapId !== mapId) continue;
    for (const event of match.killEvents || []) {
      const actor = wanted === 'kill' ? event?.killer : event?.victim;
      if (!actor || String(actor) !== String(subject)) continue;
      const locations = eventLocations(event);
      const source = locations[wanted];
      if (!source) continue;
      const point = mapPoint(source.x, source.y, mapMeta);
      if (!point || !maskContains(mask, point.x, point.y)) continue;
      points.push({
        ...point,
        matchId: match.id,
        roundNum: Number(event.roundNum ?? -1),
        approximate: wanted === 'death' && locations.deathApprox,
      });
    }
  }
  return points;
}

// 从逐回合击杀事件聚合本人武器击杀数，作为 GetWeapon 失败时的兜底。
// events[].weaponId 是 valorant-api 的武器 uuid，weaponNames 是 uuid→中文名映射。
// rounds 传本批事件覆盖的回合数（不是整场回合数，避免只抓到 12 回合却按 24 回合算 KPR）。
// 只统计 killer === subject 的事件；没有武器名/id 的事件跳过，绝不估算。
function weaponsFromEvents(events, subject, weaponNames = {}, rounds = null) {
  if (!subject || !Array.isArray(events)) return [];
  const byId = new Map();
  for (const event of events) {
    if (!event || String(event.killer || '') !== String(subject)) continue;
    const id = String(event.weaponId || event.weapon || '').trim();
    if (!id) continue;
    const name = weaponNames[id] || weaponNames[id.toLowerCase()] || null;
    if (!name) continue; // 没有名字就不猜，避免 uuid 直接显示成武器名。
    byId.set(name, (byId.get(name) || 0) + 1);
  }
  const roundCount = Number.isFinite(Number(rounds)) && Number(rounds) > 0 ? Number(rounds) : null;
  return [...byId.entries()]
    .map(([name, kills]) => ({
      name, kills, rounds: roundCount,
      kpr: roundCount ? kills / roundCount : null,
      icon: null, headshotRate: null, damage: null,
    }))
    .sort((a, b) => b.kills - a.kills);
}

const analytics = {
  num, normalizeOutcome, normalizeMatch, normalizeMatches, mergeMatches, mergeSyncedMatches, normalizePlayer, migrateStoredMatches,
  summarize, breakdown, breakdownBy, mapAgentBreakdown,
  filterMatches, timeline, kd, kda, winRate, formatDate, relativeDate,
  competitiveOnly, sampleCounts, sideWinRates, sideSplit, firstKillSummary, weaponSummary, weaponsFromEvents,
  rateSummary, sameTierBaseline,
  parseStartedAt, isoStartedAt, normalizeMode, normalizeScoreboard,
  estimateAcs, estimateAdr, estimateKast, performanceRating, seasonForStartedAt, seasonLabel,
  registerSeasonLabels, shortSeasonName, validAcs, validKast, collectWeaponStats,
  eventLocations, mapBounds, mapPoint, orientPoint, heatmapPoints, maskContains,
  SEASONS, MODE_LABELS, MODE_ALIASES, SCORED_MODES, rankLabel, TIER_NAMES,
};

if (typeof module !== 'undefined' && module.exports) module.exports = analytics;
if (typeof window !== 'undefined') window.ValoAnalytics = analytics;
