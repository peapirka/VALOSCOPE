'use strict';

const { normalizePlayer } = require('./analytics');
const ACS = require('./acs');

// WeGame（tgp_ticket）授权与生涯赛幕接口。
// 与掌瓦 mval 是两套独立登录态：掌瓦扫码只覆盖近 2 个月对战列表；
// WeGame 网页登录才能按官方赛幕 UUID 拉到全生涯每个赛幕的汇总真值。
// 所有票据只在本机使用，绝不写日志、绝不随数据导出。

const WEGAME_HOME = 'https://www.wegame.com.cn/helper/valorant/';
const QR_CONNECT = 'https://open.weixin.qq.com/connect/qrconnect';
const QR_IMAGE = 'https://open.weixin.qq.com/connect/qrcode/';
const QR_POLL = 'https://lp.open.weixin.qq.com/connect/l/qrconnect';
const CALLBACK = 'https://www.wegame.com.cn/login/callback.html';
const LOGIN_BY_WECHAT = 'https://www.wegame.com.cn/api/middle/clientapi/auth/login_by_wechat';
const LOGIN_BY_QQ = 'https://www.wegame.com.cn/api/middle/clientapi/auth/login_by_qq';
const REFRESH_URL = 'https://www.wegame.com.cn/api/middle/clientapi/auth/refresh_client_ticket';
const API_BASE = 'https://www.wegame.com.cn/api/v1/';
const GAMEINFO_URL = 'https://jsonschema.qpic.cn/2487025e6794be31c0e2e2b2cb4f5b22/f7d304f4c282ecdbe2fd1119cc115739/gameInfo';
const APP_ID = 'wx911818d5d92affa8';
const REDIRECT_URI = `${CALLBACK}?t=wx&c=0&a=0`;
const QR_STYLE = 'https://wegame.gtimg.com/g.55555-r.c4663/lib/login-sdk/qrcode.css';
const FROM_SRC = 'valorant_web';

// QQ 扫码（ptlogin2）。appid/daid/clienttype 来自 WeGame 官方登录 SDK。
const QQ_PT_APPID = '1600001063';
const QQ_PT_DAID = '733';
const QQ_CLIENT_TYPE = '1000005';
const QQ_QR_SHOW = 'https://ssl.ptlogin2.qq.com/ptqrshow';
const QQ_QR_LOGIN = 'https://ssl.ptlogin2.qq.com/ptqrlogin';
const QQ_XLOGIN = 'https://xui.ptlogin2.qq.com/cgi-bin/xlogin';
const QQ_CALLBACK = `${CALLBACK}?t=qq&l=zh_CN&ct=${QQ_CLIENT_TYPE}&u=${encodeURIComponent('https://www.wegame.com.cn/helper/valorant/')}`;
const QQ_REFERER = `${QQ_XLOGIN}?appid=${QQ_PT_APPID}&daid=${QQ_PT_DAID}&s_url=${encodeURIComponent(QQ_CALLBACK)}&style=20&target=self&hide_close_icon=1&hide_border=1&lang=zh_CN`;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const CREDENTIAL_COOKIE_KEYS = ['tgp_id', 'tgp_ticket', 'tgp_env', 'tgp_user_type', 'tgp_third_openid', '_qimei_uuid42', '_qimei_fingerprint', '_qimei_q36', '_qimei_h38'];
const TIMING_KEYS = ['ct', 'refresh_wt_span', 'refresh_ct_span', 'expires', 'server_time'];

// 换票接口把续期票据 ct 放在哪儿并不稳定：见过 data.ct 顶层，也见过 data.ct_info.ct，
// 还有随 Set-Cookie 下发的。只认 data.ct 会让 ct 静默丢失，自动续期从此空转、短票一过期就要重扫。
// 统一从「data 顶层 → data.ct_info → Cookie」依次兜底，三级都不重复覆盖已有值。
function pickTimingValue(key, data, jar) {
  const candidates = [data, data?.ct_info, data?.data];
  for (const src of candidates) {
    if (!src || typeof src !== 'object') continue;
    const value = src[key];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  if (jar?.get) {
    // ct 在 Cookie 里可能就叫 ct，也可能带前缀；都认，避免换票链路把它漏掉。
    for (const cookieKey of [key, `tgp_${key}`, `wegame_${key}`]) {
      const value = jar.get(cookieKey);
      if (value !== undefined && value !== null && value !== '') return value;
    }
  }
  return undefined;
}

// 把换票响应里的时效/续期字段写进 credential，ct 走三级兜底。返回是否成功拿到 ct。
// 已有值（尤其是先前从更可靠来源取到的 ct）不被低优先级来源覆盖。
function absorbTiming(credential, data, jar) {
  for (const key of TIMING_KEYS) {
    if (credential[key] !== undefined && credential[key] !== null && credential[key] !== '') continue;
    const value = pickTimingValue(key, data, jar);
    if (value !== undefined && value !== null && value !== '') credential[key] = value;
  }
  return Boolean(credential.ct);
}

class WegameError extends Error {
  constructor(message, authInvalid = false) {
    super(message);
    this.name = 'WegameError';
    this.authInvalid = authInvalid;
  }
}

function nowSeconds() { return Math.floor(Date.now() / 1000); }

function randomState() {
  const chars = 'abcdef0123456789';
  let out = '';
  for (let i = 0; i < 8; i += 1) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

// Node fetch 不带 cookie jar；扫码链路必须跨请求保持同一会话，否则换票失败。
class CookieJar {
  constructor(initial = {}) {
    this.store = new Map(Object.entries(initial || {}));
  }

  absorb(headers) {
    let cookies = [];
    if (typeof headers?.getSetCookie === 'function') cookies = headers.getSetCookie();
    else if (headers?.get) {
      const raw = headers.get('set-cookie');
      if (raw) cookies = [raw];
    }
    for (const raw of cookies) {
      const pair = String(raw).split(';')[0];
      const idx = pair.indexOf('=');
      if (idx > 0) this.store.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
    }
  }

  header() {
    return [...this.store].map(([key, value]) => `${key}=${value}`).join('; ');
  }

  get(name) { return this.store.get(name) || ''; }

  toObject() { return Object.fromEntries(this.store); }

  static from(obj) { return new CookieJar(obj); }
}

const QQ_HOST_SUFFIXES = ['.qq.com', '.wegame.com.cn'];

function isTrustedQqUrl(value) {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return QQ_HOST_SUFFIXES.some((suffix) => host === suffix.slice(1) || host.endsWith(suffix));
  } catch { return false; }
}

// fetch 的 redirect:'follow' 只返回最后一跳的响应头，ptlogin2 在 check_sig/jump 上写入的
// p_skey 会被丢掉。这里逐跳手动跟随并吸收 Set-Cookie，票据才有机会落到 jar。
async function httpGetChain(startUrl, { jar, headers = {}, timeout = 20000, maxHops = 12 } = {}) {
  const hops = [];
  const visited = new Set();
  let current = startUrl;
  while (current && hops.length < maxHops && !visited.has(current)) {
    if (!isTrustedQqUrl(current)) break;
    visited.add(current);
    hops.push(current);
    let response;
    try {
      response = await fetch(current, {
        method: 'GET',
        redirect: 'manual',
        headers: { 'user-agent': UA, ...(jar ? { cookie: jar.header() } : {}), ...headers },
        signal: AbortSignal.timeout(timeout),
      });
    } catch { break; }
    jar?.absorb(response.headers);
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) break;
      try { current = new URL(location, current).href; } catch { break; }
      continue;
    }
    break;
  }
  return { hops, finalUrl: hops.at(-1) || startUrl };
}

async function httpGet(url, { jar, headers = {}, timeout = 20000 } = {}) {
  let response;
  try {
    response = await fetch(url, {
      redirect: 'follow',
      headers: { 'user-agent': UA, ...(jar ? { cookie: jar.header() } : {}), ...headers },
      signal: AbortSignal.timeout(timeout),
    });
  } catch (error) {
    throw new WegameError(`连接 WeGame 失败：${error.message}`);
  }
  jar?.absorb(response.headers);
  return response;
}

async function httpPost(url, { body, jar, headers = {}, timeout = 20000 } = {}) {
  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      redirect: 'follow',
      headers: {
        'user-agent': UA, 'content-type': 'application/json',
        accept: '*/*', ...(jar ? { cookie: jar.header() } : {}), ...headers,
      },
      body: JSON.stringify(body || {}),
      signal: AbortSignal.timeout(timeout),
    });
  } catch (error) {
    throw new WegameError(`连接 WeGame 失败：${error.message}`);
  }
  jar?.absorb(response.headers);
  return response;
}

// 第 1 步：生成微信登录二维码，返回图片 data URL 与会话（含 cookie jar）。
async function createQr() {
  const jar = new CookieJar();
  const state = randomState();
  try {
    await httpGet(WEGAME_HOME, { jar, timeout: 25000 });
    const params = new URLSearchParams({
      appid: APP_ID, scope: 'snsapi_login', redirect_uri: REDIRECT_URI,
      login_type: 'jssdk', self_redirect: 'true', state, style: 'black', href: QR_STYLE,
    });
    const pageResponse = await httpGet(`${QR_CONNECT}?${params}`, {
      jar,
      headers: { accept: 'text/html,application/xhtml+xml', referer: 'https://www.wegame.com.cn/' },
    });
    const page = await pageResponse.text();
    const match = page.match(/\/connect\/qrcode\/([A-Za-z0-9_-]+)/)
      || page.match(/uuid\s*[:=]\s*['"]([^'"]+)['"]/);
    if (!match) throw new WegameError('微信二维码页面没有返回 uuid，请稍后重试。');
    const uuid = match[1];
    const imageResponse = await httpGet(`${QR_IMAGE}${uuid}`, {
      jar,
      headers: { accept: 'image/*,*/*;q=0.8', referer: pageResponse.url },
    });
    const buffer = Buffer.from(await imageResponse.arrayBuffer());
    if (!buffer.length) throw new WegameError('微信二维码内容为空，请重试。');
    const mime = buffer.subarray(0, 3).toString('hex') === 'ffd8ff'
      ? 'image/jpeg' : buffer.subarray(1, 4).toString() === 'PNG' ? 'image/png' : 'image/jpeg';
    return {
      image: `data:${mime};base64,${buffer.toString('base64')}`,
      session: { uuid, state, cookies: jar.toObject() },
    };
  } catch (error) {
    if (error instanceof WegameError) throw error;
    throw new WegameError(`获取 WeGame 二维码失败：${error.message}`);
  }
}

// 第 2 步：轮询扫码状态。wx_errcode 405 且带 wx_code 表示已确认。
async function pollQr(session, { last = null, signal } = {}) {
  if (signal?.aborted) throw new WegameError('本次扫码已取消。');
  const params = new URLSearchParams({ uuid: session.uuid });
  if (last !== null && last !== undefined) params.set('last', String(last));
  const response = await httpGet(`${QR_POLL}?${params}`, {
    jar: CookieJar.from(session.cookies),
    headers: { accept: '*/*', referer: 'https://open.weixin.qq.com/' },
  });
  const text = await response.text();
  const codeMatch = text.match(/wx_errcode\s*=\s*(\d+)/);
  const wxMatch = text.match(/wx_code\s*=\s*['"]([^'"]*)['"]/);
  const code = codeMatch ? Number(codeMatch[1]) : null;
  if (code === null) return { status: 'waiting', last };
  if ((code === 0 || code === 405) && wxMatch?.[1]) {
    return { status: 'confirmed', code: wxMatch[1], last: code };
  }
  if (code === 402) throw new WegameError('二维码已过期，请刷新后重新扫码。');
  if (code === 403) throw new WegameError('你已取消本次授权。');
  return { status: code === 404 ? 'scanned' : 'waiting', last: code };
}

// 第 3 步：用 wx_code 走 WeGame 网页登录，换回 tgp_ticket 与续期票据。
async function exchangeTicket(session, wxCode) {
  const jar = CookieJar.from(session.cookies);
  const callbackParams = new URLSearchParams({
    t: 'wx', c: '0', a: '0', code: wxCode, state: session.state,
  });
  const callbackResponse = await httpGet(`${CALLBACK}?${callbackParams}`, {
    jar, headers: { referer: 'https://open.weixin.qq.com/' },
  });
  const referer = callbackResponse.url;
  const payload = {
    clienttype: '1000005', mappid: '10001', mcode: '',
    config_params: { lang_type: 0 },
    login_info: { wx_info_type: 1, appid: APP_ID, code: wxCode },
  };
  const response = await httpPost(LOGIN_BY_WECHAT, {
    body: payload, jar,
    headers: { origin: 'https://www.wegame.com.cn', referer },
  });
  let body;
  try { body = await response.json(); } catch { throw new WegameError('WeGame 登录返回了无法识别的内容。'); }
  if (String(body?.code) !== '0') throw new WegameError('WeGame 登录失败，请重新扫码授权。', true);
  const data = body?.data || {};
  if (![undefined, null, 0, '0'].includes(data.error_code) || ![undefined, null, 0, '0'].includes(data.result)) {
    throw new WegameError('WeGame 登录票据无效，请重新扫码授权。', true);
  }
  const fallback = {
    tgp_id: data.user_id, tgp_ticket: data.wt, tgp_env: data.env,
    tgp_user_type: data.third_type, tgp_third_openid: data.third_openid,
  };
  const credential = {};
  for (const key of CREDENTIAL_COOKIE_KEYS) {
    const value = jar.get(key) || fallback[key];
    if (value !== undefined && value !== null && String(value) !== '') credential[key] = String(value);
  }
  absorbTiming(credential, data, jar);
  if (!credential.tgp_ticket || !credential.tgp_id) {
    throw new WegameError('WeGame 登录成功但没有返回有效票据，请重试。', true);
  }
  const span = Math.max(600, Number(credential.refresh_wt_span) || 1800);
  const now = nowSeconds();
  credential.savedAt = now * 1000;
  credential.authRefreshedAt = now;
  credential.needsRelogin = false;
  return credential;
}

// 由 qrsig 计算 ptqrtoken（腾讯 ptlogin2 的定长 31 位 hash）。
function calcPtqrtoken(qrsig) {
  let token = 0;
  for (const char of String(qrsig || '')) token += (token << 5) + char.charCodeAt(0);
  return token & 2147483647;
}

// 解析 ptuiCB('code',...,'redirect','0','message')；redirect 里的 \/ 需还原。
function parsePtuiCallback(text) {
  const match = String(text || '').match(/ptuiCB\(\s*'([^']*)'\s*,\s*'([^']*)'\s*,\s*'([^']*)'\s*,\s*'([^']*)'\s*,\s*'([^']*)'/);
  if (!match) return null;
  return {
    code: match[1],
    redirect: match[3].replace(/\\\//g, '/').replace(/\\x26/g, '&'),
    message: match[5],
  };
}

// 从回调跳转链里提取票据需要的 uin（去 o0 前缀）与 p_skey/cookie。
function extractQqIdentity(params) {
  const raw = String(params?.p_uin || params?.puin || params?.uin || params?.clientuin || params?.pt2gguin || '');
  const uin = raw.replace(/^o0*/, '');
  const sig = String(params?.p_skey || params?.pskey || params?.skey || params?.sig || '');
  return { uin, sig };
}

// 跳转链每一跳的 URL 都可能带 uin/ptsigx；ptsigx 只是换票中间态，不能当 p_skey 用。
function identityFromUrl(value) {
  try {
    const url = new URL(value);
    const params = new URLSearchParams(url.search);
    if (url.hash) {
      for (const [key, val] of new URLSearchParams(url.hash.replace(/^#/, ''))) params.set(key, val);
    }
    return { ...extractQqIdentity(Object.fromEntries(params)), ptsigx: params.get('ptsigx') || '' };
  } catch { return { uin: '', sig: '', ptsigx: '' }; }
}

// QQ 出码：ptqrshow 返回 PNG 与 qrsig cookie，据此算 ptqrtoken。
async function createQrQq() {
  const jar = new CookieJar();
  try {
    // 必须先打开统一登录页：check_sig 换 p_skey 时要用到这一步写入的 pt_login_sig 等会话 cookie。
    const boot = await httpGet(QQ_REFERER, {
      jar, headers: { accept: 'text/html,application/xhtml+xml,*/*' }, timeout: 25000,
    });
    const page = await boot.text();
    const loginSig = decodeURIComponent(
      page.match(/g_login_sig=encodeURIComponent\(\s*"([^"]+)"\s*\)/)?.[1] || jar.get('pt_login_sig') || '',
    );
    const jsver = page.match(/\/monorepo\/([0-9A-Za-z]+)\/ptlogin\/js\//)?.[1] || '20231217';
    const aegis = jar.get('__aegis_uid') || '';
    const params = new URLSearchParams({
      appid: QQ_PT_APPID, daid: QQ_PT_DAID, s_url: QQ_CALLBACK,
      e: '2', l: 'M', s: '3', d: '72', v: '4', t: String(Date.now()), pt_3rd_aid: '0',
    });
    const response = await httpGet(`${QQ_QR_SHOW}?${params}`, {
      jar, headers: { accept: 'image/*,*/*;q=0.8', referer: QQ_REFERER }, timeout: 25000,
    });
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length) throw new WegameError('QQ 二维码内容为空，请重试。');
    const qrsig = jar.get('qrsig');
    if (!qrsig) throw new WegameError('QQ 登录会话未返回有效标识，请重试。');
    const mime = buffer.subarray(0, 3).toString('hex') === 'ffd8ff'
      ? 'image/jpeg' : buffer.subarray(1, 4).toString() === 'PNG' ? 'image/png' : 'image/png';
    return {
      image: `data:${mime};base64,${buffer.toString('base64')}`,
      session: {
        provider: 'qq',
        token: calcPtqrtoken(qrsig),
        cookies: jar.toObject(),
        loginSig,
        jsver,
        aegis,
        expiresIn: 180,
      },
    };
  } catch (error) {
    if (error instanceof WegameError) throw error;
    throw new WegameError(`获取 QQ 二维码失败：${error.message}`);
  }
}

// QQ 轮询：66 未扫描、67 已扫描待手机确认、65 过期、0 成功（redirect 携带登录态）。
// 注意：67 是「二维码认证中」，不是取消授权。误判会导致手机刚扫就报错终止。
async function pollQrQq(session, { signal } = {}) {
  if (signal?.aborted) throw new WegameError('本次扫码已取消。');
  const jar = CookieJar.from(session.cookies);
  const params = new URLSearchParams({
    u1: QQ_CALLBACK, from_ui: '1', type: '1', ptlang: '2052',
    ptqrtoken: String(session.token), daid: QQ_PT_DAID, aid: QQ_PT_APPID,
    pt_uistyle: '40', jsver: session.jsver || '20231217', r: String(Math.random()),
    ptredirect: '0', h: '1', t: '1', g: '1', pt_3rd_aid: '0',
    action: `0-0-${Date.now()}`, device: '2', ptopt: '1',
  });
  const loginSig = session.loginSig || jar.get('pt_login_sig');
  if (loginSig) params.set('login_sig', loginSig);
  const aegis = session.aegis || jar.get('__aegis_uid');
  if (aegis) params.set('aegis_uid', aegis);
  const response = await httpGet(`${QQ_QR_LOGIN}?${params}`, {
    jar, headers: { accept: '*/*', referer: QQ_REFERER }, timeout: 25000,
  });
  const parsed = parsePtuiCallback(await response.text());
  if (!parsed) return { status: 'waiting' };
  if (parsed.code === '65') throw new WegameError('QQ 二维码已过期，请刷新后重新扫码。');
  // 67 = 已扫码、等待手机确认，必须继续轮询；误判为取消是之前扫码失败的根因。
  if (parsed.code === '67') return { status: 'scanned' };
  if (parsed.code === '0') {
    if (!parsed.redirect) throw new WegameError('QQ 登录成功但未返回票据地址，请重试。');
    return { status: 'confirmed', redirect: parsed.redirect };
  }
  if (parsed.code === '66') return { status: 'waiting' };
  return { status: 'scanned' };
}

// QQ 登录会话统一构造：首次换票与后续静默重登都走这里，避免两处 login_info 漂移。
function qqLoginInfo(uin, sig, skey) {
  const info = { qq_info_type: 6, uin, sig };
  if (skey && skey !== sig) info.qqinfo_ext = [{ qq_info_type: 3, sig: skey }];
  return info;
}

// QQ 换票：跟随成功回调跳转，收集 p_uin/p_skey 后调 login_by_qq 换 tgp_ticket。
async function exchangeTicketQq(session, redirectUrl) {
  try {
    const jar = CookieJar.from(session.cookies || {});
    // 逐跳跟随 ptlogin2 回调：check_sig / jump 会在中间跳写入 p_skey，必须逐跳吸收。
    const chain = await httpGetChain(redirectUrl, { jar, headers: { referer: QQ_REFERER }, timeout: 25000 });
    let uin = '';
    let sig = '';
    let ptsigxUrl = '';
    const collect = (found, source = '') => {
      if (found.uin && !uin) uin = found.uin;
      if (found.sig && !sig) sig = found.sig;
      if (found.ptsigx && !ptsigxUrl && source) ptsigxUrl = source;
    };
    collect(extractQqIdentity(jar.toObject()));
    for (const hop of chain.hops) collect(identityFromUrl(hop), hop);
    // 中间跳没拿到 p_skey 时，用 ptsigx 显式再走一次 check_sig（保留原查询参数）。
    if (!sig && ptsigxUrl) {
      try {
        const retry = new URL('https://ptlogin2.qq.com/check_sig');
        retry.search = new URL(ptsigxUrl).search;
        await httpGetChain(retry.href, { jar, headers: { referer: QQ_REFERER }, timeout: 25000 });
        collect(extractQqIdentity(jar.toObject()));
      } catch { /* 重试失败按票据缺失处理，不编造 */ }
    }
    if (!uin || !sig) {
      throw new WegameError('QQ 已确认授权，但登录会话未完整回传（缺少 uin 或会话密钥），请重新扫码；若反复失败请改用微信扫码。', true);
    }
    const wegameJar = new CookieJar();
    await httpGet(WEGAME_HOME, { jar: wegameJar, timeout: 25000 });
    const skey = jar.get('skey') || jar.get('pskey') || '';
    const payload = {
      clienttype: QQ_CLIENT_TYPE, mappid: '10001', mcode: '',
      config_params: { lang_type: 0 },
      login_info: qqLoginInfo(uin, sig, skey),
    };
    const response = await httpPost(LOGIN_BY_QQ, {
      body: payload, jar: wegameJar,
      headers: { origin: 'https://www.wegame.com.cn', referer: `${CALLBACK}` },
    });
    let body;
    try { body = await response.json(); } catch { throw new WegameError('WeGame QQ 登录返回了无法识别的内容。'); }
    if (String(body?.code) !== '0') throw new WegameError('WeGame QQ 登录失败，请重新扫码授权。', true);
    const data = body?.data || {};
    if (![undefined, null, 0, '0'].includes(data.error_code) || ![undefined, null, 0, '0'].includes(data.result)) {
      throw new WegameError('WeGame QQ 登录票据无效，请重新扫码授权。', true);
    }
    const fallback = {
      tgp_id: data.user_id, tgp_ticket: data.wt, tgp_env: data.env,
      tgp_user_type: data.third_type, tgp_third_openid: data.third_openid,
    };
    const credential = {};
    for (const key of CREDENTIAL_COOKIE_KEYS) {
      const value = wegameJar.get(key) || fallback[key];
      if (value !== undefined && value !== null && String(value) !== '') credential[key] = String(value);
    }
    absorbTiming(credential, data, wegameJar);
    if (!credential.tgp_ticket || !credential.tgp_id) {
      throw new WegameError('QQ 登录成功但没有返回有效票据，请重试。', true);
    }
    const now = nowSeconds();
    credential.savedAt = now * 1000;
    credential.authRefreshedAt = now;
    credential.needsRelogin = false;
    // QQ 网页扫码拿不到续期票据 ct，但换票链路里的 uin/sig(p_skey)/skey 是长效会话凭据：
    // 短票过期后用它们重新走一次 login_by_qq 就能静默换新票，不必每天重扫。
    // 三者齐全才保存，避免半截凭据导致重登失败还被误判成授权失效。
    if (uin && sig) credential.qqSession = { uin, sig, skey, savedAt: now * 1000 };
    return credential;
  } catch (error) {
    if (error instanceof WegameError) throw error;
    throw new WegameError(`QQ 换票失败：${error.message}`, true);
  }
}

function cookieHeader(credential) {
  const parts = CREDENTIAL_COOKIE_KEYS
    .filter((key) => credential?.[key])
    .map((key) => `${key}=${credential[key]}`);
  if (!parts.some((part) => part.startsWith('tgp_ticket='))) {
    throw new WegameError('WeGame 授权已失效，请重新扫码。', true);
  }
  return parts.join('; ');
}

function apiHeaders(credential) {
  return {
    accept: 'application/json, text/plain, */*',
    'content-type': 'application/json',
    origin: 'https://www.wegame.com.cn',
    referer: 'https://www.wegame.com.cn/helper/valorant/',
    'trpc-caller': 'wegame.pallas.web.Valorant',
    cookie: cookieHeader(credential),
  };
}

function nextRefreshAt(now, span, key = '') {
  const seconds = Math.max(600, Number(span) || 1800);
  let jitter = 0;
  for (let i = 0; i < key.length; i += 1) jitter += key.charCodeAt(i);
  const delta = ((jitter % 7) - 3) / 100;
  return now + Math.max(300, Math.min(Math.floor(seconds * (0.65 + delta)), Math.floor(seconds * 0.9)));
}

// QQ 网页扫码拿不到 ct，但换票时的 uin/sig(p_skey)/skey 是长效会话凭据。
// 用它们重新走一次 login_by_qq 换全新 tgp_ticket，实现重启后无感续期、不必每天重扫。
// 这条路径在别处登录把 QQ 会话挤掉时会失败，届时按授权失效处理、提示重扫。
async function renewByQqSession(credential, accountKey = '') {
  const session = credential?.qqSession;
  if (!session?.uin || !session?.sig) {
    const error = new WegameError('QQ 会话凭据不完整，请重新扫码授权。', true);
    error.detail = { reason: 'no_qq_session' };
    throw error;
  }
  const jar = new CookieJar();
  await httpGet(WEGAME_HOME, { jar, timeout: 25000 });
  const payload = {
    clienttype: QQ_CLIENT_TYPE, mappid: '10001', mcode: '',
    config_params: { lang_type: 0 },
    login_info: qqLoginInfo(session.uin, session.sig, session.skey),
  };
  const response = await httpPost(LOGIN_BY_QQ, {
    body: payload, jar, headers: { origin: 'https://www.wegame.com.cn', referer: CALLBACK },
  });
  const detail = { status: response.status, via: 'qqSession' };
  if (response.status !== 200) {
    const error = new WegameError('QQ 会话续期失败，请重新扫码授权。', true);
    error.detail = detail;
    throw error;
  }
  let body;
  try { body = await response.json(); }
  catch { throw new WegameError('QQ 会话续期返回异常。', true); }
  if (String(body?.code) !== '0') {
    const error = new WegameError('QQ 登录态已失效，请重新扫码授权。', true);
    error.detail = { ...detail, code: body?.code };
    throw error;
  }
  const data = body?.data || {};
  if (![undefined, null, 0, '0'].includes(data.error_code) || ![undefined, null, 0, '0'].includes(data.result)) {
    const error = new WegameError('QQ 会话续期票据无效，请重新扫码授权。', true);
    error.detail = { ...detail, errorCode: data.error_code, result: data.result };
    throw error;
  }
  const fallback = {
    tgp_id: data.user_id, tgp_ticket: data.wt, tgp_env: data.env,
    tgp_user_type: data.third_type, tgp_third_openid: data.third_openid,
  };
  const next = { ...credential };
  for (const key of CREDENTIAL_COOKIE_KEYS) {
    const value = jar.get(key) || fallback[key];
    if (value !== undefined && value !== null && String(value) !== '') next[key] = String(value);
  }
  absorbTiming(next, data, jar);
  if (!next.tgp_ticket || !next.tgp_id) {
    const error = new WegameError('QQ 会话续期没有返回有效票据，请重新扫码授权。', true);
    error.detail = detail;
    throw error;
  }
  const now = nowSeconds();
  next.authRefreshedAt = now;
  next.savedAt = now * 1000;
  next.needsRelogin = false;
  next.qqSession = session; // 长效会话保住，供下次继续续期
  next.nextRefreshAt = nextRefreshAt(now, next.refresh_wt_span, accountKey);
  return next;
}

// 短票据 tgp_ticket 会过期：优先用 ct 无感续期，没有 ct 时用 QQ 长效会话静默重登。
// 两条路都不通时原样返回，由上层判定是否要求重新扫码。
async function refreshTicket(credential, accountKey = '') {
  if (!credential?.ct) {
    if (credential?.qqSession) return renewByQqSession(credential, accountKey);
    return credential;
  }
  const jar = CookieJar.from(Object.fromEntries(CREDENTIAL_COOKIE_KEYS
    .filter((key) => credential[key]).map((key) => [key, String(credential[key])])));
  const payload = {
    config_params: { lang_type: 0 }, ct: credential.ct,
    local_is_new_user: 0, user_id: String(credential.tgp_id || ''),
  };
  const response = await httpPost(REFRESH_URL, { body: payload, jar, timeout: 25000 });
  // 失败原因带在 error.detail 里：主进程会写进本地 auth 日志，
  // 下次「票据过期」就能分清是 ct 到期、被别处登录踢掉，还是网络问题。
  const detail = { status: response.status };
  if (response.status !== 200) {
    const error = new WegameError('WeGame 续期失败，请重新扫码授权。', true);
    error.detail = detail;
    throw error;
  }
  let body;
  try { body = await response.json(); } catch { throw new WegameError('WeGame 续期返回异常。', true); }
  const data = body?.data && typeof body.data === 'object' ? body.data : {};
  Object.assign(detail, {
    code: body?.code, result: data.result,
    isTimeout: data.is_timeout, state: data.state,
  });
  const invalid = ![undefined, null, 0, '0'].includes(body?.code)
    || ![undefined, null, 0, '0'].includes(data.result)
    || data.is_timeout === 1 || data.state === 'login_from_another_client';
  if (invalid) {
    const error = new WegameError('WeGame 登录态已过期，请重新扫码授权。', true);
    error.detail = detail;
    throw error;
  }
  const info = data.ct_info && typeof data.ct_info === 'object' ? data.ct_info : data;
  const ticket = jar.get('tgp_ticket') || info.wt;
  const newCt = info.ct;
  if (!ticket || !newCt) throw new WegameError('WeGame 续期票据不完整，请重新扫码。', true);
  const next = { ...credential, tgp_ticket: String(ticket), ct: String(newCt) };
  if (jar.get('tgp_id')) next.tgp_id = jar.get('tgp_id');
  for (const key of ['refresh_wt_span', 'refresh_ct_span', 'expires', 'server_time']) {
    if (info[key] !== undefined && info[key] !== '') next[key] = info[key];
  }
  const now = nowSeconds();
  next.authRefreshedAt = now;
  next.savedAt = now * 1000;
  next.needsRelogin = false;
  next.nextRefreshAt = nextRefreshAt(now, next.refresh_wt_span, accountKey);
  return next;
}

// 续期单飞：后台定时器、手动续期、并行同步里的 apiPost 可能同时要求换票。
// 同一账号共享一个进行中的 Promise，避免重复 login_by_qq / refresh 把对方挤下线。
const inflightRefreshes = new Map();
function refreshTicketOnce(credential, accountKey = '') {
  const key = String(accountKey || credential?.tgp_id || 'default');
  const existing = inflightRefreshes.get(key);
  if (existing) return existing;
  const promise = refreshTicket(credential, accountKey).finally(() => {
    if (inflightRefreshes.get(key) === promise) inflightRefreshes.delete(key);
  });
  inflightRefreshes.set(key, promise);
  return promise;
}

function isRefreshDue(credential) {
  if (!credential?.ct && !credential?.qqSession) return false;
  const scheduled = Number(credential.nextRefreshAt);
  if (scheduled) return Date.now() >= scheduled * 1000;
  if (!credential.authRefreshedAt) return true;
  const span = Math.max(600, Number(credential.refresh_wt_span) || 1800) * 1000;
  return Date.now() >= credential.authRefreshedAt * 1000 + span * 0.65;
}

// 后台自动续期的等待时长（毫秒）。短票据只有 30 分钟，软件开着时按 nextRefreshAt 提前换票，
// 没有排期就按上次续期时间 + 80% 短票寿命估。返回 null 表示这个票据已经无法自动续（没有 ct 或已被判失效）。
const AUTO_REFRESH_MIN_MS = 5 * 1000;
const AUTO_REFRESH_MAX_MS = 25 * 60 * 1000;
function refreshDelayMs(credential, now = Date.now()) {
  if ((!credential?.ct && !credential?.qqSession) || credential.needsRelogin) return null;
  const span = Math.max(600, Number(credential.refresh_wt_span) || 1800) * 1000;
  const scheduled = Number(credential.nextRefreshAt);
  const target = Number.isFinite(scheduled) && scheduled > 0
    ? scheduled * 1000
    : (Number(credential.authRefreshedAt) || 0) * 1000 + span * 0.8;
  if (!target) return Math.round(Math.min(AUTO_REFRESH_MAX_MS, span * 0.8));
  return Math.min(AUTO_REFRESH_MAX_MS, Math.max(AUTO_REFRESH_MIN_MS, Math.round(target - now)));
}

// 生涯接口统一 POST 客户端：自动续期一次，401/403 时再强制续期重试一次。
async function apiPost(credential, endpoint, body = {}, { onCredentialUpdate, accountKey = '' } = {}) {
  let current = { ...credential };
  // 服务端判票据失效时，把 needsRelogin 写回凭据并通知上层持久化。
  // 否则本地 expiresAt 还没到，数据页会一直显示「已连接」却没有重新授权入口。
  const invalidate = (cred, error) => {
    const next = { ...cred, needsRelogin: true };
    try { onCredentialUpdate?.(next); } catch { /* 保存失败不影响错误上抛 */ }
    throw error;
  };
  const runRefresh = async (cred) => {
    try {
      const fresh = await refreshTicketOnce(cred, accountKey);
      onCredentialUpdate?.(fresh);
      return fresh;
    } catch (error) {
      if (error.authInvalid) invalidate(cred, error);
      throw error;
    }
  };
  if (isRefreshDue(current)) current = await runRefresh(current);
  const payload = { ...body, from_src: FROM_SRC };
  const call = async (cred, retry) => {
    const response = await httpPost(`${API_BASE}${endpoint}`, {
      body: payload, headers: apiHeaders(cred), timeout: 25000,
    });
    if (response.status === 401 || response.status === 403) {
      if (retry) return call(await runRefresh(cred), false);
      invalidate(cred, new WegameError('WeGame 登录态已失效，请重新扫码授权。', true));
    }
    if (response.status !== 200) throw new WegameError(`WeGame 接口返回 HTTP ${response.status}。`);
    let raw;
    try { raw = await response.json(); }
    catch { throw new WegameError('WeGame 接口返回了无法识别的内容。'); }
    const result = raw?.result;
    const code = Number(result && typeof result === 'object' ? result.error_code : result ?? raw?.error_code ?? 0);
    const message = String(result && typeof result === 'object'
      ? result.error_message || '' : raw?.error_message || raw?.msg || '');
    if (code) {
      const lower = message.toLowerCase();
      const invalid = [401, 403, 1001, 1003, 10001, 10002].includes(code)
        || /login|ticket|auth|登录/.test(lower);
      if (invalid && retry) return call(await runRefresh(cred), false);
      if (invalid) invalidate(cred, new WegameError(message || 'WeGame 登录态已失效，请重新扫码。', true));
      throw new WegameError(message || `WeGame 接口错误（${code}）。`);
    }
    return raw?.data && typeof raw.data === 'object' ? raw.data : raw;
  };
  return call(current, true);
}

async function getRoleInfo(credential, options = {}) {
  const data = await apiPost(credential, 'wegame.pallas.game.ValBattle/GetRoleInfo', {}, options);
  const role = data?.role_info || {};
  const subject = String(role.subject || '');
  if (!subject) throw new WegameError('WeGame 没有返回游戏角色，请先绑定端游账号。');
  // role_info.card 是官方玩家卡面 uuid，用它显示游戏内头像；WeGame 本身不给头像 URL。
  return { subject, name: String(role.name || ''), level: Number(role.level) || 0, card: String(role.card || '') };
}

function number(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

// 把 GetBattleReport 原始响应压成界面需要的赛幕汇总；缺失字段一律留空，不估算。
function parseSeasonReport(raw, meta = {}) {
  const season = raw?.season || {};
  const stats = season.stats || {};
  const overview = season.overview || {};
  const nullable = (value) => (value === undefined || value === null || value === '' ? null : number(value));
  const percent = (value) => (value === null ? null : Math.round(value * 10) / 10);
  // 掌瓦/WeGame 的百分比字段有时给 0.76、有时给 76，统一归一到 0-100。
  const scalePercent = (value) => {
    const raw = nullable(value);
    return percent(raw === null ? null : (raw > 0 && raw <= 1 ? raw * 100 : raw));
  };
  const winrateRaw = nullable(stats.winrate ?? overview.win_rate);
  const games = number(stats.gamenum);
  const wins = number(stats.winnum);
  const winsKnown = stats.winnum !== undefined && stats.winnum !== null && stats.winnum !== '';
  const winrate = percent(winrateRaw !== null
    ? (winrateRaw > 1 ? winrateRaw : winrateRaw * 100)
    : (games && winsKnown ? (wins / games) * 100 : null));
  const hsRaw = nullable(overview.head_shot_rate);
  // KD 与 KDA 是两件事：KDA=（击杀+助攻）÷死亡，KD=击杀÷死亡。
  // WeGame 赛幕汇总直接给的是 KDA（overview.kda / stats.statsKda），
  // 算 KD 还需要击杀与死亡的总数。对局详情里这套命名是 statsKills/statsDeaths，
  // 赛季汇总若同样带总数就直接除出真值；没有就留 null，绝不拿 KDA 冒充 KD。
  const totalOf = (...keys) => {
    for (const key of keys) {
      const value = stats[key] ?? overview[key];
      if (value === undefined || value === null || value === '') continue;
      const parsed = Number(value);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    return null;
  };
  const killsTotal = totalOf('statsKills', 'totalKills', 'killCount', 'killNum', 'kills', 'statsKill');
  const deathsTotal = totalOf('statsDeaths', 'totalDeaths', 'deathCount', 'deathNum', 'deaths', 'statsDeath');
  const kd = killsTotal !== null && deathsTotal !== null
    ? Math.round((killsTotal / deathsTotal) * 1000) / 1000
    : null;
  return {
    sid: meta.sid || '',
    name: meta.name || season.name || '',
    games,
    wins,
    winrate: games ? winrate : null,
    kda: nullable(overview.kda ?? stats.statsKda),
    kd,
    killsTotal,
    deathsTotal,
    acs: nullable(stats.scoreAvg),
    damageAvg: nullable(stats.damageAvg),
    killsAvg: nullable(stats.killsAvg),
    headshotRate: scalePercent(overview.head_shot_rate),
    kast: scalePercent(season.kast),
    firstKills: nullable(stats.firstBlood),
    fiveKills: nullable(stats.fiveKills),
    flawless: nullable(stats.flawlessCount),
    playHours: nullable(overview.gametime) === null ? null : number(overview.gametime) / 3600,
    rankTier: nullable(overview.itier_rank),
    rankTierMax: nullable(overview.max_itier_rank),
  };
}

async function loadSeasons() {
  const response = await httpGet(GAMEINFO_URL, { timeout: 20000 });
  if (response.status !== 200) throw new WegameError('赛幕资料暂时无法获取，请稍后重试。');
  const data = await response.json();
  const rows = Array.isArray(data?.seasons) ? data.seasons : [];
  return rows
    .map((row) => ({
      sid: String(row.id || ''),
      name: String(row.name || ''),
      current: ['1', 'true'].includes(String(row.current || '').toLowerCase()),
    }))
    .filter((row) => row.sid && row.sid !== '255');
}

// 一次拉取全部赛幕的竞技模式汇总。单幕失败不影响其他赛幕；进度实时回传主进程。
// queueID=255 是「全部模式」（实测把乱斗/极速也算进去），竞技模式必须用 competitive。
// 没有竞技场次的赛幕直接丢弃，不占界面格子。
// 武器生涯统计：WeGame「表现统计 → 武器」页的数据源。字段名在不同版本间有差异，
// 这里按别名宽松解析；解析不到就返回空数组，不猜、不补。
function parseWeaponStats(raw) {
  const list = Array.isArray(raw?.weapons) ? raw.weapons : Array.isArray(raw?.list) ? raw.list : [];
  const pick = (row, keys) => {
    for (const key of keys) {
      const value = Number(row?.[key]);
      if (Number.isFinite(value)) return value;
    }
    return null;
  };
  return list
    .filter((row) => !row?.type || String(row.type).toLowerCase() === 'weapon')
    .map((row) => {
      const name = String(row?.name?.cn || row?.name?.zh || row?.name || row?.weaponName || '').trim();
      const kills = pick(row, ['kills', 'kill', 'killCount', 'totalKill']);
      const rounds = pick(row, ['roundsPlayed', 'rounds', 'gamenum', 'gameCount']);
      const kpr = pick(row, ['killAvg', 'killsAvg', 'kpr', 'killsPerRound', 'roundKillsAvg'])
        ?? (kills !== null && rounds ? kills / rounds : null);
      let hs = pick(row, ['head_shot_rate', 'headshotRate', 'hs_rate', 'headShotRate']);
      if (hs !== null && hs <= 1) hs *= 100;
      let purchase = pick(row, ['purchase_rate', 'purchaseRate', 'useage_rate', 'usage_rate', 'appearance_rate']);
      if (purchase !== null && purchase <= 1) purchase *= 100;
      const damage = pick(row, ['damageAvg', 'avgDamage', 'damage']);
      return { name, kills, rounds, kpr, hs, purchase, damage };
    })
    .filter((row) => row.name && (row.kpr !== null || row.kills !== null));
}

async function syncCareer(credential, { subject, onProgress, onCredentialUpdate, accountKey = '' } = {}) {
  const options = { onCredentialUpdate, accountKey };
  let role = null;
  try { role = await getRoleInfo(credential, options); } catch { /* 角色信息失败不影响赛幕汇总 */ }
  const resolved = subject ? { subject: String(subject) } : (role || await getRoleInfo(credential, options));
  const seasons = await loadSeasons();
  const results = [];
  const failures = [];
  for (let i = 0; i < seasons.length; i += 1) {
    const season = seasons[i];
    let row = null;
    try {
      const raw = await apiPost(
        credential, 'wegame.pallas.game.ValBattle/GetBattleReport',
        { sid: season.sid, queueID: 'competitive', subject: resolved.subject }, options,
      );
      row = parseSeasonReport(raw, season);
    } catch (error) {
      failures.push({ sid: season.sid, name: season.name, message: error.message });
      if (error.authInvalid) throw error;
    }
    // 竞技场次为 0 / 缺失的赛幕不展示，也不计入汇总。
    if (row && Number(row.games) > 0) results.push(row);
    onProgress?.({ done: i + 1, total: seasons.length, name: season.name, ok: Boolean(row && Number(row.games) > 0) });
    await new Promise((resolve) => setTimeout(resolve, 90));
  }
  const total = summarizeCareerSeasons(results);
  let weapons = [];
  try {
    const raw = await apiPost(
      credential, 'wegame.pallas.game.ValBattle/GetWeapon', { subject: resolved.subject }, options,
    );
    weapons = parseWeaponStats(raw);
  } catch { /* 武器页不是核心路径，失败时留空 */ }
  return {
    subject: resolved.subject,
    roleName: role?.name || resolved.name || '',
    roleLevel: role?.level || 0,
    roleCard: role?.card || resolved.card || '',
    seasons: results,
    total,
    weapons,
    failures,
    queueID: 'competitive',
    fetchedAt: Date.now(),
  };
}

// 用各赛幕竞技真值汇总出生涯总量：场次/胜场直接相加，比率按场次加权。
// 这样生涯总数据不再只依赖掌瓦近 2 个月明细，能与全赛幕生涯联动。
function summarizeCareerSeasons(rows) {
  const valid = (rows || []).filter((row) => row && Number(row.games) > 0);
  const games = valid.reduce((sum, row) => sum + Number(row.games || 0), 0);
  const weighted = (key) => {
    let sum = 0;
    let weight = 0;
    for (const row of valid) {
      const value = Number(row[key]);
      if (!Number.isFinite(value)) continue;
      sum += value * Number(row.games || 0);
      weight += Number(row.games || 0);
    }
    return weight ? sum / weight : null;
  };
  const wins = valid.reduce((sum, row) => sum + (Number(row.wins) || 0), 0);
  const ranks = valid.map((row) => Number(row.rankTierMax ?? row.rankTier)).filter((v) => Number.isFinite(v) && v > 0);
  // 生涯 KD 用击杀与死亡的总数直接相除；比率加权会把「击杀÷死亡」算错，
  // 而 KDA 的加权平均也换不来 KD。缺总数就留 null，交给界面显示「—」。
  const killsTotal = valid.reduce((sum, row) => sum + (Number(row.killsTotal) || 0), 0);
  const deathsTotal = valid.reduce((sum, row) => sum + (Number(row.deathsTotal) || 0), 0);
  return {
    games,
    wins,
    winRate: games ? (wins / games) * 100 : null,
    kda: weighted('kda'),
    kd: killsTotal > 0 && deathsTotal > 0 ? killsTotal / deathsTotal : null,
    killsTotal: killsTotal || null,
    deathsTotal: deathsTotal || null,
    acs: weighted('acs'),
    damageAvg: weighted('damageAvg'),
    headshotRate: weighted('headshotRate'),
    kast: weighted('kast'),
    firstKills: weighted('firstKills'),
    seasons: valid.length,
    rankTierMax: ranks.length ? Math.max(...ranks) : null,
  };
}

// ---- WeGame 单码对局明细 ----
// 掌瓦与 WeGame 是两套登录态。用户只想扫一个码时，WeGame 官方前端的明细接口
// 足以撑起全部页面：GetBattleList（对局列表，含 KDA/战斗评分/地图/英雄/首杀/胜负/段位）、
// GetRoundList + GetRoundDetail（逐回合攻守、十人记分板、击杀事件坐标）。
// 单场 KAST、每武器爆头率 WeGame 没有单场级真值，一律留空不估算。

let gameInfoCache = null;
async function loadGameInfo() {
  if (gameInfoCache) return gameInfoCache;
  const response = await httpGet(GAMEINFO_URL, { timeout: 20000 });
  if (response.status !== 200) throw new WegameError('游戏资料暂时无法获取，请稍后重试。');
  gameInfoCache = await response.json();
  return gameInfoCache;
}

// WeGame 的地图/英雄中文名与本地素材名不完全一致（如 Triad=隐世修所=盐海矿镇）。
// 建立 mapId/characterId -> {name,enName} 索引，渲染层用 name 命中本地别名表。
function buildAssetNames(info, localAssets = {}) {
  const maps = new Map();
  const agents = new Map();
  for (const row of info?.maps || []) {
    const id = String(row.mapId || row.id || '');
    const name = String(row.name?.cn || row.name?.zh || row.name || '');
    const enName = String(row.name?.en || '');
    if (id) maps.set(id, { name, enName });
  }
  // 本地素材用官方 uuid 索引；WeGame battle 的 characterId 就是官方 uuid。
  for (const row of localAssets.agents || []) {
    const id = String(row.uuid || '');
    const name = String(row.displayName || '');
    if (id && name) agents.set(id, { name, enName: String(row.displayName || '') });
  }
  for (const row of localAssets.maps || []) {
    const id = String(row.uuid || '');
    const name = String(row.displayName || '');
    if (id && name) maps.set(id, { name, enName: String(row.displayName || '') });
  }
  for (const row of info?.agents || []) {
    const id = String(row.characterId || row.id || '');
    const name = String(row.name?.cn || row.name?.zh || row.name || '');
    const enName = String(row.name?.en || '');
    if (id && !agents.has(id)) agents.set(id, { name, enName });
  }
  return { maps, agents };
}

const QUEUE_ALL = '255';

// 对局列表：WeGame 前端用 queueID='255' 表示全部模式，size=11 探测是否还有下一页，
// after 传上一页最后一场 dtEventTime 的 YYYYMMDDHHmmss 游标（网页端同款分页方式）。
async function getBattleList(credential, {
  subject, size = 11, queueID = QUEUE_ALL, after = '', character,
} = {}, options = {}) {
  const body = { subject, queueID, size: Math.min(20, Math.max(1, Number(size) || 11)) };
  if (after) body.after = String(after);
  if (character) body.character = String(character);
  const data = await apiPost(credential, 'wegame.pallas.game.ValBattle/GetBattleList', body, options);
  const battles = Array.isArray(data?.battles) ? data.battles : [];
  return battles.filter((b) => b && Number(b.isCompleted) === 1 && b.apEventId);
}

// dtEventTime "2026-11-07 15:11:03" -> "20261107151103"，WeGame 列表游标格式。
function battleCursor(battle) {
  const digits = String(battle?.dtEventTime || '').replace(/\D/g, '');
  return digits.length >= 14 ? digits.slice(0, 14) : '';
}

// 逐回合概览：isAttack / isRoundWon / roundNum 直接给攻守胜率真值。
async function getRoundList(credential, { apEventId, subject } = {}, options = {}) {
  const data = await apiPost(
    credential, 'wegame.pallas.game.ValBattle/GetRoundList',
    { apEventId, subject }, options,
  );
  return Array.isArray(data?.rounds) ? data.rounds : [];
}

// 单场完整详情：一次返回十人的击杀/伤害/爆头数/首杀/下包/拆包/残局/段位真值。
// 这是 WeGame 客户端战绩页的数据源；不像 kast 占位字段，这些字段都有实际值。
async function getBattleDetail(credential, { apEventId, subject } = {}, options = {}) {
  const data = await apiPost(
    credential, 'wegame.pallas.game.ValBattle/GetBattleDetail',
    { apEventId, subject }, options,
  );
  return data?.battle_detail || null;
}

// 单回合详情：十人记分板 + 击杀事件（含双方坐标，可做击杀热力图）。
async function getRoundDetail(credential, { apEventId, roundNum, subject } = {}, options = {}) {
  const data = await apiPost(
    credential, 'wegame.pallas.game.ValBattle/GetRoundDetail',
    { apEventId, roundNum, subject }, options,
  );
  return data || null;
}

// 击杀事件坐标兼容多种字段命名：WeGame 前端版本会改 protobuf 字段名，
// 但语义只有两种——击杀者位置与受害者位置。没有受害者坐标时保留击杀者坐标，
// 并在事件里标记 approximate，供热力图明确说明这不是受害者真值。
function eventCoord(event, paths) {
  for (const path of paths) {
    const value = path.split('.').reduce((node, key) => (node == null ? null : node[key]), event);
    if (value === null || value === undefined || value === '') continue;
    const number = Number(value);
    if (Number.isFinite(number)) return number;
  }
  return null;
}

function eventCoords(event) {
  const killX = eventCoord(event, ['killerLocationX', 'killX', 'killerX', 'x', 'killerLocation.x', 'killer.x']);
  const killY = eventCoord(event, ['killerLocationY', 'killY', 'killerY', 'y', 'killerLocation.y', 'killer.y']);
  const victimX = eventCoord(event, [
    'victimLocationX', 'deathX', 'victimX', 'victimLocation.x',
    'victim.x', 'victim.location.x', 'deathLocation.x',
  ]);
  const victimY = eventCoord(event, [
    'victimLocationY', 'deathY', 'victimY', 'victimLocation.y',
    'victim.y', 'victim.location.y', 'deathLocation.y',
  ]);
  const kill = killX !== null && killY !== null ? { x: killX, y: killY } : null;
  const hasVictim = victimX !== null && victimY !== null;
  const death = hasVictim ? { x: victimX, y: victimY } : kill;
  return { kill, death, deathApprox: !hasVictim && Boolean(kill) };
}

// 把 WeGame GetBattleDetail 的十人真值规整成记分板展示结构。
// totalHeadshots/totalBodyshots/totalLegshots/totalDamage/firstKillCount/plantCount/
// defuseCount/clutchCount 都是接口真值；kast 字段实测恒为 0 占位，留空不伪装。
function scoreboardFromDetail(players, match, subject, agentNames = new Map()) {
  const rows = players || [];
  // WeGame 的 teamId 是队伍 ID（uuid 或 Blue/Red 两种都有）。本人那一行就是「我方」，
  // 只有十人正好分成两组时才敢这么标；旧格式每行队伍字段各不相同，强行标会全变敌方。
  const teamIds = [...new Set(rows.map((p) => String(p.teamId || '')).filter(Boolean))];
  const selfRow = rows.find((p) => String(p.subject || '') === String(subject || ''));
  const selfTeam = teamIds.length === 2 ? String(selfRow?.teamId || '') : null;
  return rows.map((p, index) => {
    const rounds = Number(p.statsRoundsPlayed) || Number(match.roundsWon || 0) + Number(match.roundsLost || 0) || 0;
    const damage = Number(p.totalDamage);
    const headshots = Number(p.totalHeadshots);
    const bodyshots = Number(p.totalBodyshots);
    const legshots = Number(p.totalLegshots);
    const hits = (Number.isFinite(headshots) ? headshots : 0)
      + (Number.isFinite(bodyshots) ? bodyshots : 0)
      + (Number.isFinite(legshots) ? legshots : 0);
    // 表现评分 = WeGame performanceScore 真值（13.06 起取代 ACS）；
    // ACS = 经典平均战斗分，按同场真值派生，两者不再共用同一个数。
    const rating = Number(p.performanceScore) > 0
      ? Number(p.performanceScore)
      : Number(p.statsScore) > 0 && rounds > 0 ? Number(p.statsScore) / rounds : null;
    const killBonus = Number(p.statsKills) || 0;
    const assistBonus = Number(p.statsAssists) || 0;
    const multiExtra = Number(p.tripleKillCount || 0) + 2 * Number(p.quadraKillCount || 0)
      + 3 * Number(p.pentaKillCount || 0) + 4 * Number(p.sixKillCount || 0);
    const acs = Number.isFinite(damage) && rounds > 0
      ? (damage + killBonus * 110 + assistBonus * 25 + multiExtra * 50) / rounds
      : null;
    const player = normalizePlayer({
      nickname: p.name,
      role_name: p.name,
      teamId: p.teamId,
      characterId: p.characterId,
      // WeGame 只给 characterId（官方 uuid），中文英雄名要用随包英雄表翻；
      // 翻不到时保持「未知英雄」，绝不猜。
      agent: agentNames.get(String(p.characterId || '')) || undefined,
      kills: p.kills ?? p.statsKills,
      deaths: p.deaths ?? p.statsDeaths,
      assists: p.assists ?? p.statsAssists,
      acs,
      adr: Number.isFinite(damage) && rounds > 0 ? damage / rounds : null,
      hs: Number.isFinite(headshots) && hits > 0 ? (headshots / hits) * 100 : null,
      firstKills: Number.isFinite(Number(p.firstKillCount)) ? Number(p.firstKillCount) : null,
      plants: Number.isFinite(Number(p.plantCount)) ? Number(p.plantCount) : null,
      defuses: Number.isFinite(Number(p.defuseCount)) ? Number(p.defuseCount) : null,
      clutch: Number.isFinite(Number(p.clutchCount)) ? Number(p.clutchCount) : null,
      tier: Number(p.competitiveTier) || null,
      score: Number(p.statsScore) || null,
      is_self: String(p.subject || '') === String(subject || '') ? 1 : 0,
    }, index, { myTeam: selfTeam, total: rows.length });
    return { ...player, kast: null, rating, raw: p };
  }).sort((a, b) => Number(b.isSelf) - Number(a.isSelf) || (b.kills || 0) - (a.kills || 0));
}

// 把 WeGame battle 归一成 analytics.normalizeMatch 认识的结构。
// detail 来自 GetBattleDetail：一次返回十人完整真值（含本人 totalHeadshots /
// totalDamage / firstKillCount / plantCount / defuseCount / performanceScore）。
// 没有 detail 时只保留列表真值，其余字段留空，绝不估算。
function battleToRawMatch(battle, assets = { maps: new Map(), agents: new Map() }, detail = null) {
  const mapInfo = assets.maps?.get(String(battle.mapId || ''));
  const agentInfo = assets.agents?.get(String(battle.characterId || ''));
  const rounds = Number(battle.roundsPlayed ?? battle.statsRoundsPlayed) || 0;
  const score = Number(battle.statsScore);
  const me = detail?.players?.find((p) => String(p.subject) === String(battle.subject))
    || detail?.playerGameView || {};
  const headshots = Number(me.totalHeadshots);
  const bodyshots = Number(me.totalBodyshots);
  const legshots = Number(me.totalLegshots);
  const hits = (Number.isFinite(headshots) ? headshots : 0)
    + (Number.isFinite(bodyshots) ? bodyshots : 0)
    + (Number.isFinite(legshots) ? legshots : 0);
  const hsRate = Number.isFinite(headshots) && hits > 0 ? (headshots / hits) * 100 : null;
  const damage = Number(me.totalDamage);
  // 13.06 起 Riot 用 Performance Score（表现评分）取代 ACS。
  // WeGame 的 performanceScore = statsScore / statsRoundsPlayed，界面上就叫「表现评分」，是真值。
  const ratingCandidate = me.performanceScore ?? battle.performanceScore;
  const rating = Number.isFinite(Number(ratingCandidate)) && Number(ratingCandidate) > 0
    ? Number(ratingCandidate)
    : Number.isFinite(score) && rounds > 0 ? score / rounds : null;
  // ACS（经典平均战斗分）WeGame 不直接给，按官方公开口径从真值算：
  // 每回合战斗分 = 伤害(1:1) + 击杀奖励(150/130/110/90/70，按当时存活敌人数，无细分时取 110)
  //              + 多杀额外(+50/次) + 助攻(+25)；ACS = 总战斗分 ÷ 回合数。
  // 这里只用 WeGame 真值 damage/kills/assists，系数公开透明，不做暗箱估算；缺伤害则留空。
  const killBonus = Number(me.statsKills ?? battle.statsKills) || 0;
  const assistBonus = Number(me.statsAssists ?? battle.statsAssists) || 0;
  const multiExtra = Number(me.tripleKillCount || 0) + 2 * Number(me.quadraKillCount || 0)
    + 3 * Number(me.pentaKillCount || 0) + 4 * Number(me.sixKillCount || 0);
  const acs = Number.isFinite(damage) && rounds > 0
    ? (damage + killBonus * 110 + assistBonus * 25 + multiExtra * 50) / rounds
    : null;
  return {
    id: String(battle.apEventId),
    battleId: String(battle.apEventId),
    matchId: String(battle.matchId || ''),
    // dtEventTime 形如 2026-11-07 15:11:03，带年份，可直接解析。
    startedAt: String(battle.dtEventTime || ''),
    map: mapInfo?.name || '未知地图',
    mapId: String(battle.mapId || ''),
    agent: agentInfo?.name || '未知英雄',
    agentId: String(battle.characterId || ''),
    outcome: Number(battle.wonMatch) === 1 ? 'win' : 'loss',
    kills: Number(battle.statsKills) || 0,
    deaths: Number(battle.statsDeaths) || 0,
    assists: Number(battle.statsAssists) || 0,
    acs,
    acsEstimated: true, // ACS 由伤害/击杀/助攻真值按公开公式派生，非 WeGame 直接给的值。
    adr: Number.isFinite(damage) && rounds > 0 ? damage / rounds : null,
    // WeGame 的 kast 字段实测恒为 0（占位），不是真值，绝不当成 0% 显示。
    kast: null,
    hs: hsRate,
    // 表现评分 = WeGame performanceScore 真值（13.06 起取代 ACS，界面几百量级）。
    rating,
    ratingEstimated: false,
    firstKills: Number.isFinite(Number(me.firstKillCount)) ? Number(me.firstKillCount) : (Number(battle.firstKillCount) || 0),
    plants: Number.isFinite(Number(me.plantCount)) ? Number(me.plantCount) : null,
    defuses: Number.isFinite(Number(me.defuseCount)) ? Number(me.defuseCount) : null,
    clutch: Number.isFinite(Number(me.clutchCount)) ? Number(me.clutchCount) : null,
    // 官方经济评分：回合制模式为 0-100 量级（竞技实测 42-101），乱斗类按击杀经济计分、量纲不同，
    // 由 normalizeMatch 按模式过滤，死斗不提供时保持 null。
    economyScore: Number.isFinite(Number(me.economyScore)) && Number(me.economyScore) > 0 ? Number(me.economyScore) : null,
    tier: Number(battle.competitiveTier) || null,
    score: Number.isFinite(score) ? score : null,
    roundsWon: Number(battle.roundsWon) || 0,
    roundsLost: rounds ? rounds - Number(battle.roundsWon || 0) : null,
    duration: Number(battle.gameLengthMillis) || null,
    season: detail?.playerGameView?.seasonId || battle.season || null,
    source: 'WeGame',
    // 逐场使用真实队列，不再全部标成竞技；normalizeMatch 会把 hurm 归到团队乱斗。
    mode: String(battle.queueId || 'competitive'),
    queueId: String(battle.queueId || ''),
    raw: battle,
    detail,
  };
}

// 抓一批对局；onProgress 回传进度。每场先用 GetBattleDetail 拿十人真值，
// 再用 GetRoundList + GetRoundDetail 拿逐回合攻守与击杀坐标。
// 单场 KAST 在 WeGame 接口里恒为 0 占位，保持留空不估算。
// 限流并发执行：结果与原数组一一对应，避免 1440 次逐回合串行请求把同步拖成十几分钟。
async function mapPool(items, limit, worker) {
  const out = new Array(items.length);
  let cursor = 0;
  const size = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: size }, async () => {
    for (;;) {
      const index = cursor++;
      if (index >= items.length) break;
      out[index] = await worker(items[index], index);
    }
  }));
  return out;
}

async function syncBattles(credential, {
  subject, size = 11, days = 60, maxMatches = 120, roundListLimit = 60, roundDetailLimit = 10,
  localAssets, onProgress, onCredentialUpdate, accountKey = '',
} = {}) {
  const options = { onCredentialUpdate, accountKey };
  const resolved = subject ? { subject: String(subject) } : await getRoleInfo(credential, options);
  const info = await loadGameInfo();
  const assets = buildAssetNames(info, localAssets);
  const cutoff = Date.now() - Math.max(1, Number(days) || 60) * 86400000;

  // 全部模式 + 游标翻页：网页端同款 after=YYYYMMDDHHmmss，每页 11 场用来探测是否到底。
  const battles = [];
  const seen = new Set();
  let after = '';
  for (let page = 0; page < 30; page += 1) {
    const list = await getBattleList(credential, {
      subject: resolved.subject, size, queueID: QUEUE_ALL, after,
    }, options);
    if (!list.length) break;
    for (const battle of list) {
      const id = String(battle.apEventId);
      if (seen.has(id)) continue;
      const time = Date.parse(String(battle.dtEventTime || '').replace(' ', 'T'));
      if (Number.isFinite(time) && time < cutoff) continue;
      seen.add(id);
      battles.push(battle);
      if (battles.length >= maxMatches) break;
    }
    onProgress?.({ stage: 'list', page: page + 1, fetched: battles.length });
    if (battles.length >= maxMatches) break;
    const oldest = list[list.length - 1];
    const age = Date.parse(String(oldest.dtEventTime || '').replace(' ', 'T'));
    if (Number.isFinite(age) && age < cutoff) break;
    const next = battleCursor(oldest);
    if (!next || next === after) break;
    if (list.length < Math.min(20, Math.max(1, Number(size) || 11))) break;
    after = next;
  }

  // 一次请求一场的完整详情（十人真值），先全部拿到再重建 matches，
  // 这样失败的单场只留列表真值，不影响其他场。
  let detailDone = 0;
  const detailResults = await mapPool(battles, 3, async (battle) => {
    let detail = null;
    try {
      detail = await getBattleDetail(
        credential, { apEventId: battle.apEventId, subject: resolved.subject }, options,
      );
    } catch { /* 单场失败只留列表真值 */ }
    detailDone += 1;
    onProgress?.({ stage: 'detail', done: detailDone, total: battles.length, fetched: battles.length });
    return detail;
  });
  const battleDetails = new Map(battles.map((battle, index) => [String(battle.apEventId), detailResults[index]]));
  const matches = battles.map((b) => battleToRawMatch(b, assets, battleDetails.get(String(b.apEventId))));
  const details = [];
  let roundListDone = 0;
  let roundDetailDone = 0;
  for (const match of matches) {
    if (match.mode !== 'competitive') {
      details.push({ id: match.id, ok: false, message: '非竞技模式暂无逐回合数据。' });
      continue;
    }
    if (roundListDone >= roundListLimit) continue;
    roundListDone += 1;
    const apEventId = String(match.battleId);
    try {
      const rounds = await getRoundList(credential, { apEventId, subject: resolved.subject }, options);
      const roundLog = rounds
        .filter((r) => Number(r?.roundNum ?? -1) >= 0)
        .map((r) => ({
          round_num: Number(r.roundNum),
          is_attack: Number(r.isAttack),
          is_win: Number(r.isRoundWon) === 1 ? 1 : 0,
          result: r.roundResult || null,
          kills: null, deaths: null, damage: null, firstKill: null,
        }));
      const events = [];
      // 逐回合逐人数据只取最近若干场，控制请求量；roundLog 本身覆盖整场。
      if (roundDetailDone < roundDetailLimit) {
        roundDetailDone += 1;
        const byRound = new Map(roundLog.map((row) => [row.round_num, row]));
        // 取整场全部回合：旧版只取最后 12 回合，导致逐回合复盘前半场全是「—」，
        // 击杀热力点也只覆盖后半场。逐回合接口本身是逐回合请求，全取才能完整复盘；
        // 小并发拉取后按原回合序回填，事件顺序与串行时完全一致。
        const validRounds = rounds.filter((r) => {
          const n = Number(r?.roundNum);
          return Number.isFinite(n) && n >= 0;
        });
        const roundDetails = await mapPool(validRounds, 3, (r) => getRoundDetail(
          credential, { apEventId, roundNum: Number(r.roundNum), subject: resolved.subject }, options,
        ).catch(() => null));
        validRounds.forEach((r, index) => {
          const roundNum = Number(r.roundNum);
          const roundDetail = roundDetails[index];
          if (!roundDetail) return;
          const roundEvents = roundDetail.events || [];
          const self = (roundDetail.players || []).find((p) => String(p.subject) === String(resolved.subject));
          const selfTeam = self?.teamId ? String(self.teamId) : '';
          const sorted = roundEvents.slice().sort((a, b) => (Number(a.gametime) || 0) - (Number(b.gametime) || 0));
          const firstKill = sorted[0];
          const row = byRound.get(roundNum);
          if (row) {
            row.kills = self ? Number(self.kill) || 0 : null;
            row.damage = self ? Number(self.score) || 0 : null;
            // 逐回合助攻数（接口真值）：legacy ACS 复现需要它，旧版解析时丢弃了。
            row.assists = self ? Number(self.assist) || 0 : null;
            row.deaths = roundEvents.filter((ev) => String(ev.victim) === String(resolved.subject)).length;
            if (firstKill) {
              row.firstKill = String(firstKill.killer) === String(resolved.subject) ? 1 : 0;
              row.teamFirstBlood = selfTeam && String(firstKill.teamId) === selfTeam ? 1 : 0;
            }
          }
          for (const ev of roundEvents) {
            const coords = eventCoords(ev);
            events.push({
              roundNum,
              killer: String(ev.killer || ''),
              victim: String(ev.victim || ''),
              weaponId: String(ev.finishingDamageId || ''),
              // x/y 保留历史字段名（击杀者坐标），deathX/deathY 是受害者位置或近似位置。
              x: coords.kill?.x ?? 0,
              y: coords.kill?.y ?? 0,
              deathX: coords.death?.x ?? coords.kill?.x ?? 0,
              deathY: coords.death?.y ?? coords.kill?.y ?? 0,
              deathApprox: coords.deathApprox,
              team: String(ev.teamId || ''),
              gametime: Number(ev.gametime) || 0,
            });
          }
        });
      }
      details.push({ id: match.id, ok: true, rounds, roundLog, events });
    } catch (error) {
      details.push({ id: match.id, ok: false, message: error.message });
    }
    onProgress?.({ stage: 'rounds', done: roundListDone, total: Math.min(matches.length, roundListLimit), fetched: battles.length });
  }
  return {
    subject: resolved.subject,
    matches,
    details,
    battleDetails: [...battleDetails.entries()].map(([id, detail]) => ({ id, detail })),
    assets: { maps: [...assets.maps], agents: [...assets.agents] },
    fetchedAt: Date.now(),
    source: 'WeGame',
  };
}

// WeGame 登录接口返回的 expires 是「相对秒数」（实测 604800 = 7 天），不是绝对时间戳。
// 旧版直接 expires*1000 会得到 1970 年，导致有效票据被误判为过期、同步按钮永远点不动。
// 兼容历史数据里可能出现的绝对秒 / 绝对毫秒时间戳。
function expiresAtOf(credential) {
  if (!credential) return null;
  const raw = credential.expires;
  if (raw === undefined || raw === null || raw === '') return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return null;
  if (value >= 1e12) return value;          // 绝对毫秒时间戳
  if (value >= 1e9) return value * 1000;    // 绝对秒时间戳
  // 相对秒数：以保存/刷新/服务器时间为基准累加。
  // 以最近一次成功换票的时间为基准：authRefreshedAt 每次 ct 续期都会更新，
  // 而 savedAt 在旧版 ct 续期路径里不更新，若优先读 savedAt 会在首次扫码满 7 天后
  // 把「刚刚续期成功」的票据误判成过期。
  const base = (Number(credential.authRefreshedAt) ? Number(credential.authRefreshedAt) * 1000 : 0)
    || Number(credential.savedAt)
    || (Number(credential.server_time) ? Number(credential.server_time) * 1000 : 0);
  if (!base) return null;
  return base + value * 1000;
}

function credentialStatus(credential) {
  if (!credential?.tgp_ticket) return { linked: false, expired: false, expiresAt: null };
  const expiresAt = expiresAtOf(credential)
    ?? (Number(credential.authRefreshedAt)
      ? (Number(credential.authRefreshedAt) + Math.max(600, Number(credential.refresh_wt_span) || 1800)) * 1000
      : null);
  return {
    linked: true,
    expired: Boolean(credential.needsRelogin) || (Number.isFinite(expiresAt) && Date.now() >= expiresAt),
    expiresAt: Number.isFinite(expiresAt) ? expiresAt : null,
  };
}

module.exports = {
  WegameError, CookieJar, createQr, pollQr, exchangeTicket, refreshTicket, refreshTicketOnce,
  createQrQq, pollQrQq, exchangeTicketQq, calcPtqrtoken, parsePtuiCallback, extractQqIdentity,
  renewByQqSession, qqLoginInfo,
  isRefreshDue, refreshDelayMs, getRoleInfo, parseSeasonReport, loadSeasons, syncCareer,
  credentialStatus, expiresAtOf, absorbTiming, pickTimingValue, summarizeCareerSeasons, GAMEINFO_URL,
  loadGameInfo, buildAssetNames, getBattleList, battleCursor, getBattleDetail, getRoundList, getRoundDetail,
  battleToRawMatch, scoreboardFromDetail, syncBattles, eventCoords, apiPost, parseWeaponStats,
};
