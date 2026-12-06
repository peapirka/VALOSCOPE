const crypto = require('node:crypto');
const { parseStartedAt, normalizeScoreboard } = require('./analytics');

const BASE_URL = 'https://app.mval.qq.com';
const SDK_TICKET_URL = `${BASE_URL}/go/auth/get_sdk_ticket`;
const WECHAT_QR_URL = 'https://open.weixin.qq.com/connect/sdk/qrconnect';
const WECHAT_POLL_URL = 'https://long.open.weixin.qq.com/connect/l/qrconnect';
const WECHAT_APPID = 'wxcbb49f1f39656c2a';
const WECHAT_MCODE = '69028af6dca2c107f4f58290100011b1a303';
const QQ_MCODE = '132f0a77d34402abc8463d60100011d19b0e';
const APPID = 102061775;
const MAPPID = 10200;
const DEVICE_NAME = '22041216C';
const USER_AGENT = 'mval/2.4.0.10053 Channel/10068 Manufacturer/Xiaomi Mozilla/5.0 (Linux; Android 14; 23117RK66C Build/V417IR; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/101.0.4951.61 Mobile Safari/537.36';
const EMPTY_COOKIE = 'clientType=9; openid=null; access_token=null;';
const QQ_EMPTY_COOKIE = 'clientType=9; uin=o0; appid=102061775; acctype=qc; openid=null; access_token=null; userId=0; accountType=5; tid=0';

class MvalError extends Error {
  constructor(message, code = null, loginExpired = false) {
    super(message);
    this.name = 'MvalError';
    this.code = code;
    this.loginExpired = loginExpired;
  }
}

function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

function randomDigits(length = 8) {
  let out = '';
  for (let i = 0; i < length; i += 1) out += Math.floor(Math.random() * 10);
  return out;
}

function sha1(text) {
  return crypto.createHash('sha1').update(text).digest('hex');
}

function buildCookie(credential = {}) {
  return [
    'clientType=9',
    `uin=o${credential.uin || 0}`,
    `appid=${APPID}`,
    `acctype=${credential.acctype || 'wx'}`,
    `openid=${credential.openid || ''}`,
    `access_token=${credential.access_token || 'null'}`,
    `userId=${credential.userId || ''}`,
    'accountType=5',
    `tid=${credential.tid || ''}`,
  ].join('; ');
}

function translateError(raw) {
  const code = raw?.result;
  const message = String(raw?.err_msg || raw?.errMsg || raw?.msg || '');
  const lower = message.toLowerCase();
  if (lower.includes('wrong scene') || lower.includes('invalid scene')) {
    return new MvalError('掌瓦返回了不匹配的游戏角色，请确认账号已绑定端游《无畏契约》。', code);
  }
  if (code === 1018) return new MvalError('请求过于频繁，请稍等一分钟再同步。', code);
  if (code === 1203) return new MvalError('掌上无畏契约未展示该战绩，请在 App 内开启战绩展示。', code);
  if (code === 1001 || code === 1003 || code === 999999 || /login|ticket|登录/i.test(message)) {
    return new MvalError('掌上无畏契约登录态已失效，请重新扫码同步。', code, true);
  }
  return new MvalError(`掌上无畏契约接口返回错误${code === undefined ? '' : `（${code}）`}，可能是渠道参数已更新。`, code);
}

async function request(path, { body, headers = {}, timeout = 20000, check = true, signal } = {}) {
  const finalHeaders = {
    Accept: '*/*',
    'Accept-Language': 'zh-CN,zh;q=0.9',
    'Content-Type': 'application/json',
    'User-Agent': USER_AGENT,
    ...headers,
  };
  let response;
  try {
    response = await fetch(`${BASE_URL}${path}?source_game_zone=agame&game_zone=agame`, {
      method: 'POST', headers: finalHeaders,
      body: JSON.stringify(body || {}), signal: signal || AbortSignal.timeout(timeout),
    });
  } catch (error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') {
      throw new MvalError('连接掌上无畏契约超时，请检查网络后重试。');
    }
    throw new MvalError(`无法连接掌上无畏契约：${error.message}`);
  }
  let raw;
  try {
    raw = await response.json();
  } catch {
    throw new MvalError(`掌上无畏契约返回了无法识别的内容（HTTP ${response.status}）。`);
  }
  if (check && raw?.result !== 0) throw translateError(raw);
  return raw;
}

async function createWechatQr() {
  const ticketRaw = await request('/go/auth/get_sdk_ticket', {
    headers: { 'User-Agent': 'okhttp/4.9.3' },
    body: {
      clienttype: 9,
      config_params: { client_dev_name: DEVICE_NAME, lang_type: 0 },
      mappid: MAPPID, mcode: WECHAT_MCODE, sdk_appid: WECHAT_APPID,
      source_game_zone: 'agame', game_zone: 'agame',
    },
    timeout: 35000,
  });
  const ticket = String(ticketRaw?.data?.ticket || '');
  if (!ticket) throw new MvalError('掌上无畏契约没有返回登录票据，请稍后重试。');
  const nonce = randomDigits();
  const timestamp = String(nowSeconds());
  const signText = `appid=${WECHAT_APPID}&noncestr=${nonce}&sdk_ticket=${ticket}&timestamp=${timestamp}`;
  const query = new URLSearchParams({
    appid: WECHAT_APPID, noncestr: nonce, timestamp,
    scope: 'snsapi_userinfo', signature: sha1(signText),
  });
  let response;
  try {
    response = await fetch(`${WECHAT_QR_URL}?${query}`, {
      headers: { 'User-Agent': 'okhttp/4.9.3' }, signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new MvalError('获取微信二维码失败，请检查网络。');
  }
  const payload = await response.json();
  if (payload.errcode !== 0) throw new MvalError(`微信出码失败：${payload.errmsg || '未知原因'}`);
  const image = String(payload?.qrcode?.qrcodebase64 || '');
  const uuid = String(payload?.uuid || '');
  if (!image || !uuid) throw new MvalError('微信没有返回完整二维码，请重试。');
  const mime = image.startsWith('iVBOR') ? 'image/png' : image.startsWith('/9j/') ? 'image/jpeg' : image.startsWith('R0lGOD') ? 'image/gif' : 'image/jpeg';
  return { uuid, image: `data:${mime};base64,${image}` };
}

async function pollWechat(uuid, signal) {
  let response;
  try {
    response = await fetch(`${WECHAT_POLL_URL}?f=json&uuid=${encodeURIComponent(uuid)}`, {
      headers: { 'User-Agent': 'okhttp/4.9.3' },
      signal: AbortSignal.any([signal, AbortSignal.timeout(35000)]),
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new MvalError('等待微信授权时网络异常，请重新获取二维码。');
  }
  const payload = await response.json();
  const code = Number(payload.wx_errcode);
  if (code === 405 && payload.wx_code) return { status: 'confirmed', code: String(payload.wx_code) };
  if (code === 404) return { status: 'scanned' };
  if (code === 408) return { status: 'waiting' };
  if (code === 402) throw new MvalError('二维码已过期，请点击刷新。');
  if (code === 403) throw new MvalError('你已取消本次扫码。');
  return { status: 'waiting' };
}

async function loginByWechat(code) {
  const raw = await request('/go/auth/login_by_wechat', {
    headers: { Cookie: EMPTY_COOKIE },
    body: {
      clienttype: 9,
      config_params: { client_dev_name: DEVICE_NAME, lang_type: 0 },
      login_info: { appid: WECHAT_APPID, check_third_type: 1, code, wx_info_type: 1 },
      mappid: MAPPID, mcode: WECHAT_MCODE, source_game_zone: 'agame', game_zone: 'agame',
    },
    check: false,
  });
  if (raw?.result !== 0) throw translateError(raw);
  const data = raw.data || {};
  const login = data.login_info || {};
  const credential = {
    openid: String(login.openid || data.openid || ''),
    access_token: String(login.access_token || data.access_token || ''),
    userId: String(login.user_id ?? data.user_id ?? ''),
    tid: String(login.wt ?? data.wt ?? ''),
    uin: Number(login.uin || data.uin || 0),
    acctype: 'wx',
    savedAt: Date.now(),
  };
  if (!credential.userId && !credential.openid) throw new MvalError('掌上无畏契约换票成功，但没有返回有效账号信息。');
  return credential;
}

async function loginByQQ({ openid, access_token }) {
  const raw = await request('/go/auth/login_by_qq', {
    headers: { Cookie: QQ_EMPTY_COOKIE },
    body: {
      clienttype: 9,
      config_params: { client_dev_name: DEVICE_NAME, lang_type: 0 },
      login_info: { appid: APPID, openid, qq_info_type: 5, sig: access_token, uin: 0 },
      mappid: MAPPID, mcode: QQ_MCODE, source_game_zone: 'agame', game_zone: 'agame',
    },
    check: false,
  });
  if (raw?.result !== 0) throw translateError(raw);
  const data = raw.data || {};
  const login = data.login_info || {};
  const credential = {
    openid: String(login.openid || data.openid || openid),
    access_token: String(login.access_token || data.access_token || access_token),
    userId: String(login.user_id ?? data.user_id ?? ''),
    tid: String(login.wt ?? data.wt ?? ''),
    uin: Number(login.uin || data.uin || 0),
    acctype: 'qc',
    authProvider: 'QQ',
    savedAt: Date.now(),
  };
  if (!credential.userId && !credential.openid) throw new MvalError('QQ 换票成功，但没有返回有效账号信息。');
  return credential;
}

function pickPcRole(roles) {
  return roles.find((role) => String(role.gameName || '').trim() === '无畏契约') || roles[0] || null;
}

function firstField(sources, keys) {
  for (const source of sources) {
    for (const key of keys) {
      const value = source?.[key];
      if (value !== undefined && value !== null && String(value).trim()) return String(value).trim();
    }
  }
  return '';
}

function profileFromRole(role, credential, accountData = {}) {
  const sources = [role, accountData, accountData.user_info, accountData.account];
  return {
    gameName: firstField(sources, ['role_name', 'game_name', 'nickname', 'name', 'gameName']) || '无畏契约玩家',
    tagLine: firstField(sources, ['tag_line', 'tagLine', 'role_tag']),
    level: role?.level ?? role?.account_level ?? accountData?.level ?? null,
    rank: firstField(sources, ['tier_text', 'rank', 'rank_name']) || '段位未同步',
    rankTier: role?.tier ?? accountData?.tier ?? null,
    region: '国服',
    roleId: firstField(sources, ['game_role_id', 'role_id', 'roleId']) || null,
    avatar: firstField(sources, ['avatar', 'avatar_url', 'avatarUrl', 'head_img', 'headImg', 'head_url', 'role_icon', 'roleIcon', 'role_head', 'icon', 'img', 'profile_icon', 'photo']) || null,
    source: '掌上无畏契约',
    linkedAt: credential?.savedAt || Date.now(),
  };
}

async function getMainRole(credential) {
  const raw = await request('/go/account/get_main_role_raw', {
    headers: { Cookie: buildCookie(credential) }, body: { _t: nowSeconds() },
  });
  const data = raw?.data || {};
  const role = pickPcRole(data.list || []);
  if (!role) throw new MvalError('掌上无畏契约没有返回游戏角色，请先在 App 内绑定端游角色。');
  return {
    ...(data.user_info || {}),
    ...(data.account || {}),
    ...role,
    scene: role.scene || data.scene || '',
  };
}

async function fetchMatchPage(credential, role, pageNo = 1, baton = '', pageSize = 20) {
  const body = {
    game_role_id: String(role.game_role_id || ''),
    scene: String(role.scene || ''),
    page_no: pageNo, page_size: pageSize, _t: nowSeconds(),
  };
  if (baton) body.baton = baton;
  const raw = await request('/go/agame/career/record/list', {
    headers: { Cookie: buildCookie(credential) }, body,
  });
  return raw?.data || {};
}

async function syncMatches(credential, { days = 180, pages = 12, onProgress } = {}) {
  const role = await getMainRole(credential);
  const roleData = role;
  const all = [];
  const seen = new Set();
  let baton = '';
  let total = null;
  let rawSample = null;
  const cutoff = Date.now() - Math.max(1, Number(days) || 180) * 86400000;
  const maxPages = Math.min(60, Math.max(1, Number(pages) || 12));
  for (let page = 1; page <= maxPages; page += 1) {
    const data = await fetchMatchPage(credential, role, page, baton, 20);
    const list = data.battle_list || data.list || [];
    // 保留第一页原始结构作诊断样本，便于核对列表接口到底给了哪些字段。
    if (page === 1) rawSample = data;
    if (!Array.isArray(list) || !list.length) break;
    let added = 0;
    let oldestOnPage = Infinity;
    for (const match of list) {
      const id = String(match.battle_id || match.match_id || match.id || `${match.time}-${match.kda}`);
      if (seen.has(id)) continue;
      seen.add(id);
      all.push({ ...match, source: '掌上无畏契约' });
      added += 1;
      const time = parseStartedAt(match.time || match.game_start || match.startedAt);
      if (time !== null) oldestOnPage = Math.min(oldestOnPage, time);
    }
    total = data.total ?? data.total_count ?? total;
    onProgress?.({ page, fetched: all.length, total, days });
    baton = String(data.next_baton || '');
    if (!added) break;
    if (oldestOnPage !== Infinity && oldestOnPage < cutoff) break;
    if (list.length < 20 && !baton) break;
  }
  return {
    profile: profileFromRole(role, credential, roleData),
    matches: all,
    fetchedAt: Date.now(),
    total,
    syncedDays: Math.max(1, Number(days) || 180),
    rawSample,
  };
}

async function fetchScoreboard(credential, match, roleOverride = null) {
  const role = roleOverride || await getMainRole(credential);
  const raw = await request('/go/agame/career/record/scoreboard', {
    headers: { Cookie: buildCookie(credential) },
    body: {
      battle_id: String(match?.battleId || match?.raw?.battle_id || ''),
      match_id: String(match?.matchId || match?.raw?.match_id || ''),
      scene: String(role.scene || ''),
      game_role_id: String(role.game_role_id || ''),
      _t: nowSeconds(),
    },
  });
  return raw?.data || {};
}

async function getMatchScoreboard(credential, match, profile, roleOverride = null) {
  const data = await fetchScoreboard(credential, match, roleOverride);
  const players = normalizeScoreboard(data, {
    selfName: profile?.gameName,
    selfId: profile?.roleId,
  });
  // 把接口原始响应一并带出，让主进程落盘诊断，便于以后精确核对字段。
  return { players, raw: data };
}

// 掌瓦「选手」tab：回合级攻防数据 + KAST 真值 + 每武器爆头率。
// 路径由 Frida 抓包确认（见 API_FIELDS.md），列表/记分板接口都不含这些字段。
async function fetchPlayerRounds(credential, match, roleOverride = null) {
  const role = roleOverride || await getMainRole(credential);
  const body = {
    battle_id: String(match?.battleId || match?.raw?.battle_id || ''),
    match_id: String(match?.matchId || match?.raw?.match_id || ''),
    scene: String(role.scene || ''),
    _t: nowSeconds(),
  };
  const raw = await request('/go/agame/career/record/player/rounds', {
    headers: { Cookie: buildCookie(credential) }, body,
  });
  const data = raw?.data || {};
  // 回合数组首条是「数据总览」(round_num=-1)，真正逐回合从第二条开始。
  const rounds = Array.isArray(data.rounds) ? data.rounds.filter((r) => Number(r?.round_num) >= 0) : [];
  const stat = Array.isArray(data.match?.stat) ? data.match.stat : [];
  const kastItem = stat.find((item) => /kast/i.test(String(item?.desc || '')));
  const kastMatch = String(kastItem?.value || '').match(/(\d+(?:\.\d+)?)\s*%/);
  return {
    rounds,
    attack: data.attack_round || null,
    defense: data.defense_round || null,
    kast: kastMatch ? Number(kastMatch[1]) : null,
    usedAgent: data.match?.used_agent || null,
    // 掌瓦「选手」tab 的 match.head_icon 是玩家头像，不是英雄头像。
    headIcon: typeof data.match?.head_icon === 'string' && /^https?:\/\//.test(data.match.head_icon) ? data.match.head_icon : null,
    raw: data,
  };
}

async function fetchRoundOverview(credential, match, roleOverride = null) {
  const role = roleOverride || await getMainRole(credential);
  const body = {
    battle_id: String(match?.battleId || match?.raw?.battle_id || ''),
    match_id: String(match?.matchId || match?.raw?.match_id || ''),
    scene: String(role.scene || ''),
    _t: nowSeconds(),
  };
  const raw = await request('/go/agame/career/record/player/roundoverview', {
    headers: { Cookie: buildCookie(credential) }, body,
  });
  const data = raw?.data || {};
  const weapons = (Array.isArray(data.weapons) ? data.weapons : []).map((item) => {
    const rate = String(item?.head_shot_rate || '').match(/(\d+(?:\.\d+)?)\s*%/);
    return {
      name: item?.used_gun?.name || item?.name || '未知武器',
      icon: item?.used_gun?.icon || item?.icon || null,
      kills: Number(item?.kills) || 0,
      headshotRate: rate ? Number(rate[1]) : null,
      damage: Number(item?.damage) || 0,
    };
  });
  return { weapons, opponents: data.opponents || [], raw: data };
}

// 批量补全单场的攻防/KAST/武器真值。失败跳过，不中断其余对局。
async function enrichRoundDetails(credential, role, matches, { limit = 20, delay = 160, onProgress } = {}) {
  const results = [];
  const targets = matches.slice(0, Math.max(0, Number(limit) || 0));
  for (let i = 0; i < targets.length; i += 1) {
    const match = targets[i];
    try {
      const rounds = await fetchPlayerRounds(credential, match, role);
      await new Promise((resolve) => setTimeout(resolve, 120));
      const overview = await fetchRoundOverview(credential, match, role);
      results.push({
        id: match.id,
        rounds: rounds.rounds,
        attack: rounds.attack,
        defense: rounds.defense,
        kast: rounds.kast,
        headIcon: rounds.headIcon,
        weapons: overview.weapons,
        ok: true,
      });
      onProgress?.({ done: i + 1, total: targets.length, id: match.id, ok: true });
    } catch (error) {
      results.push({ id: match.id, error: error?.message || '读取失败', ok: false });
      onProgress?.({ done: i + 1, total: targets.length, id: match.id, ok: false });
      if (error?.code === 1018 || error?.loginExpired) break;
    }
    if (i < targets.length - 1 && delay > 0) {
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  return results;
}

// 批量补全单局真值。掌瓦只对记分板提供爆头率/ADR/评分，列表接口没有这些字段。
// 每场一次请求，失败的单局跳过，不中断其余对局；限流时直接停下，避免把账号打进冷却。
async function enrichScoreboards(credential, profile, role, matches, { limit = 20, delay = 140, onProgress } = {}) {
  const results = [];
  const targets = matches.slice(0, Math.max(0, Number(limit) || 0));
  for (let i = 0; i < targets.length; i += 1) {
    const match = targets[i];
    try {
      const board = await getMatchScoreboard(credential, match, profile, role);
      results.push({ id: match.id, players: board.players, raw: board.raw });
      onProgress?.({ done: i + 1, total: targets.length, id: match.id, ok: true });
    } catch (error) {
      results.push({ id: match.id, error: error?.message || '读取失败' });
      onProgress?.({ done: i + 1, total: targets.length, id: match.id, ok: false });
      if (error?.code === 1018) break;
      if (error?.loginExpired) break;
    }
    if (i < targets.length - 1 && delay > 0) {
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  return results;
}

// 账号_id 必须由登录凭证稳定派生，避免同一账号换设备/重登后被当成新账号。
function accountIdFromCredential(credential) {
  const provider = credential?.acctype === 'qc' ? 'qq' : 'wx';
  const identity = String(credential?.userId || credential?.openid || credential?.uin || 'unknown');
  return `${provider}-${crypto.createHash('sha1').update(`${provider}:${identity}`).digest('hex').slice(0, 12)}`;
}

function credentialStatus(credential) {
  if (!credential?.savedAt) return { linked: false, expired: false, expiresAt: null };
  const expiresAt = credential.savedAt + 3 * 86400000;
  return { linked: true, expired: Date.now() >= expiresAt, expiresAt };
}

module.exports = {
  MvalError, createWechatQr, pollWechat, loginByWechat, loginByQQ,
  getMainRole, fetchMatchPage, syncMatches, fetchScoreboard, getMatchScoreboard, enrichScoreboards,
  fetchPlayerRounds, fetchRoundOverview, enrichRoundDetails,
  profileFromRole, credentialStatus, buildCookie, accountIdFromCredential,
};
