const QQ_AUTH = require('./qq-auth.json');

const UA = 'Mozilla/5.0 (Linux; Android 12; 23117RK66C Build/V417IR; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/101.0.4951.61 Mobile Safari/537.36';
const HEADERS = {
  'User-Agent': UA,
  'Accept-Language': 'zh-CN,zh;q=0.9',
  'X-Requested-With': 'com.tencent.apps.valorant',
  Referer: 'https://openmobile.qq.com/',
};
const KEY_NAMES = ['redirect_uri_key', 'keystr', 'key', 'uikey', 'superkey', 'supertoken'];
const KEY_DOMAINS = ['xui.ptlogin2.qq.com', 'ssl.ptlogin2.qq.com', 'ptlogin4.openmobile.qq.com', 'openmobile.qq.com', 'connect.qq.com'];

function xloginUrl() {
  const url = new URL(QQ_AUTH.xlogin);
  url.searchParams.set('time', String(Math.floor(Date.now() / 1000)));
  return url.href;
}

function qrToken(qrsig) {
  let n = 0;
  for (const char of qrsig) n = (n * 33 + char.codePointAt(0)) & 0x7fffffff;
  return String(n);
}

function isAllowedUrl(value) {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return host === 'qq.com' || host.endsWith('.qq.com');
  } catch { return false; }
}

function restored(value) {
  return String(value || '').replace(/\\\//g, '/').replace(/\\x26|\\u0026/g, '&');
}

function extractCredentials(text) {
  const value = restored(text).replace('#', '&');
  const match = value.match(/(auth:\/\/[^\s"'<>]+)/);
  const query = (match ? match[1] : value).split('?')[1] || '';
  const fields = new URLSearchParams(query);
  const openid = fields.get('openid');
  const access_token = fields.get('access_token');
  return openid && access_token ? { openid, access_token } : null;
}

function nextHop(body) {
  const text = restored(body);
  const patterns = [
    /(?:window\.)?location(?:\.href)?\s*(?:=|\.replace\(|\.assign\()\s*["']([^"']+)["']/i,
    /http-equiv=["']?refresh["']?[^>]*?content=["'][^"']*?url=([^"']+)["']/i,
    /window\.location\s*=\s*["']([^"']+)["']/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    const candidate = match?.[1]?.trim();
    if (candidate && !/^(?:about:|javascript:|data:|#)/i.test(candidate)) return candidate;
  }
  return '';
}

class QrSession {
  constructor(signal) {
    this.signal = signal;
    this.cookies = [];
    this.qrsig = '';
    this.loginSig = '';
    this.aegis = '';
    this.jsver = '28d22679';
    this.openloginData = '';
    this.xlogin = xloginUrl();
  }

  storeCookies(response, requestUrl) {
    const host = new URL(requestUrl).hostname;
    for (const raw of response.headers.getSetCookie?.() || []) {
      const [pair, ...attrs] = raw.split(';');
      const index = pair.indexOf('=');
      if (index < 1) continue;
      const cookie = {
        name: pair.slice(0, index).trim(), value: pair.slice(index + 1).trim(),
        domain: host, path: '/', hostOnly: true,
      };
      const domainAttr = attrs.map((s) => s.trim()).find((s) => /^domain=/i.test(s));
      const pathAttr = attrs.map((s) => s.trim()).find((s) => /^path=/i.test(s));
      if (domainAttr) {
        cookie.domain = domainAttr.slice(7).replace(/^\./, '').toLowerCase();
        cookie.hostOnly = false;
      }
      if (pathAttr) cookie.path = pathAttr.slice(5) || '/';
      this.cookies = this.cookies.filter((c) => !(c.name === cookie.name && c.domain === cookie.domain && c.path === cookie.path));
      this.cookies.push(cookie);
    }
  }

  cookieHeader(url) {
    const target = new URL(url);
    const list = this.cookies.filter((cookie) => {
      const domainMatch = target.hostname === cookie.domain || (!cookie.hostOnly && target.hostname.endsWith(`.${cookie.domain}`));
      return domainMatch && target.pathname.startsWith(cookie.path);
    });
    const manual = target.hostname === 'xui.ptlogin2.qq.com' ? ['accountType=5', 'clientType=9'] : [];
    return [...new Set([...manual, ...list.map((c) => `${c.name}=${c.value}`)])].join('; ');
  }

  getCookie(name, domain = '') {
    const found = this.cookies.find((c) => c.name === name && (!domain || c.domain === domain));
    return found?.value || '';
  }

  async request(url, options = {}) {
    const target = new URL(url, this.xlogin);
    if (options.params) for (const [key, value] of Object.entries(options.params)) target.searchParams.set(key, value);
    if (target.protocol !== 'https:' || !isAllowedUrl(target.href)) throw new Error('QQ 登录跳转到了非腾讯域名，已停止。');
    const timeout = AbortSignal.timeout(options.timeout || 20000);
    const signal = this.signal ? AbortSignal.any([this.signal, timeout]) : timeout;
    let response;
    try {
      response = await fetch(target.href, {
        method: options.method || 'GET', redirect: 'manual', signal,
        headers: { ...HEADERS, Accept: '*/*', ...(this.cookieHeader(target.href) ? { Cookie: this.cookieHeader(target.href) } : {}), ...options.headers },
        body: options.body,
      });
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new Error(`QQ 登录网络异常：${error.message}`);
    }
    this.storeCookies(response, target.href);
    return response;
  }

  buildOpenloginData() {
    const source = new URL(this.xlogin).searchParams;
    const q = (key, fallback = '') => source.get(key) || fallback;
    const pairs = [
      ['which', ''], ['refer_cgi', q('refer_cgi', 'm_authorize')], ['response_type', q('response_type', 'token')],
      ['client_id', q('client_id', QQ_AUTH.thirdAid)], ['state', ''], ['display', ''], ['openapi', '1011'],
      ['switch', q('switch', '1')], ['src', '1'], ['sdkv', q('sdkv', '3.5.17.lite')], ['sdkp', q('sdkp', 'a')],
      ['tid', this.getCookie('idt') || String(Math.floor(Date.now() / 1000))], ['pf', q('pf', 'openmobile_android')],
      ['need_pay', '0'], ['browser', '0'], ['browser_error', ''], ['serial', ''], ['token_key', ''],
      ['redirect_uri', q('redirect_uri', 'auth://tauth.qq.com/')], ['sign', q('sign')], ['time', q('time')],
      ['status_version', ''], ['status_os', q('status_os', '12')], ['status_machine', q('status_machine')],
      ['page_type', '1'], ['has_auth', '1'], ['update_auth', '1'], ['auth_time', String(Date.now())],
      ['loginfrom', ''], ['h5sig', q('h5sig')], ['loginty', q('loginty', '6')],
    ];
    return new URLSearchParams(pairs).toString();
  }

  async create() {
    const pageResponse = await this.request(this.xlogin, { headers: { Accept: 'text/html,*/*', Cookie: 'accountType=5; clientType=9' } });
    const page = await pageResponse.text();
    this.loginSig = decodeURIComponent(page.match(/g_login_sig=encodeURIComponent\(\s*"([^"]+)"\s*\)/)?.[1] || this.getCookie('pt_login_sig'));
    this.aegis = this.getCookie('__aegis_uid');
    this.jsver = page.match(/\/monorepo\/([0-9A-Za-z]+)\/ptlogin\/js\//)?.[1] || this.jsver;
    this.openloginData = this.buildOpenloginData();
    const query = new URLSearchParams({
      s: '8', e: '0', appid: QQ_AUTH.appid, type: '0', t: String(Date.now() / 1000),
      u1: 'https://connect.qq.com', daid: QQ_AUTH.daid, pt_3rd_aid: QQ_AUTH.thirdAid,
    });
    const imageResponse = await this.request(`${QQ_AUTH.qrShow}?${query}`, {
      headers: { Referer: this.xlogin, Accept: 'image/webp,image/*,*/*;q=0.8' },
    });
    const image = Buffer.from(await imageResponse.arrayBuffer());
    if (image.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
      throw new Error(`QQ 没有返回二维码图片（HTTP ${imageResponse.status}），请稍后重试。`);
    }
    this.qrsig = this.getCookie('qrsig');
    if (!this.qrsig) throw new Error('QQ 出码成功但缺少会话标识，请重试。');
    return `data:image/png;base64,${image.toString('base64')}`;
  }

  keyCandidates(url) {
    const found = [];
    const seen = new Set();
    const add = (value) => {
      const key = String(value || '').trim();
      if (key && !seen.has(key)) { seen.add(key); found.push(key); }
    };
    let parsed;
    try { parsed = new URL(restored(url)); } catch { parsed = null; }
    if (parsed) {
      for (const name of KEY_NAMES) {
        add(parsed.searchParams.get(name));
        add(new URLSearchParams(parsed.hash.replace(/^#/, '')).get(name));
      }
      if (!parsed.search && !parsed.hash) add(restored(url));
    }
    for (const domain of KEY_DOMAINS) for (const name of KEY_NAMES) add(this.getCookie(name, domain));
    return found;
  }

  async extractFromBody(body) {
    const direct = extractCredentials(body);
    if (direct) return direct;
    const auth = restored(body).match(/(auth:\/\/tauth\.qq\.com\/[^\s"'<>]+)/)?.[1];
    return auth ? extractCredentials(auth) : null;
  }

  async exchangeWithKey(url) {
    for (const key of this.keyCandidates(url)) {
      const response = await this.request(QQ_AUTH.exchange, {
        params: { keystr: key }, timeout: 12000, headers: { Referer: 'https://imgcache.qq.com/' },
      });
      const result = await this.extractFromBody(await response.text());
      if (result) return result;
    }
    return null;
  }

  async poll() {
    const params = new URLSearchParams({
      u1: 'https://connect.qq.com', from_ui: '1', type: '1', ptlang: '2052', ptqrtoken: qrToken(this.qrsig),
      daid: QQ_AUTH.daid, aid: QQ_AUTH.appid, pt_3rd_aid: QQ_AUTH.thirdAid,
      pt_openlogin_data: this.openloginData, pt_uistyle: '35', jsver: this.jsver,
      r: String(Date.now() / 1000), device: '2', ptopt: '1',
    });
    if (this.loginSig) params.set('login_sig', this.loginSig);
    if (this.aegis) params.set('aegis_uid', this.aegis);
    const response = await this.request(`${QQ_AUTH.qrPoll}?${params}`, {
      headers: { 'User-Agent': `${UA} tencent_game_emulator`, Referer: this.xlogin },
    });
    const text = await response.text();
    const match = text.match(/ptuiCB\('([^']*)','([^']*)','([^']*)','([^']*)','([^']*)'/);
    if (!match) return { status: 'waiting' };
    const code = match[1];
    if (code === '65') throw new Error('QQ 二维码已失效，请刷新后重试。');
    if (code === '66' || code === '67') return { status: 'waiting' };
    if (code !== '0') return { status: 'waiting' };
    const target = restored(match[3]);
    let result = null;
    let current = target;
    const visited = new Set();
    for (let hop = 0; hop < 12 && current && !visited.has(current); hop += 1) {
      visited.add(current);
      result = extractCredentials(current);
      if (result || current.startsWith('auth://') || !isAllowedUrl(current)) break;
      let redirect;
      try {
        const redirectResponse = await this.request(current, { timeout: 12000, headers: { Referer: this.xlogin } });
        const body = await redirectResponse.text();
        redirect = restored(redirectResponse.headers.get('location') || nextHop(body));
        if (!redirect) {
          const auth = restored(body).match(/(auth:\/\/tauth\.qq\.com\/[^\s"'<>]+)/)?.[1];
          result = auth ? extractCredentials(auth) : await this.extractFromBody(body);
        }
      } catch (error) {
        if (error.name === 'AbortError') throw error;
        break;
      }
      if (result) break;
      if (!redirect) break;
      current = new URL(redirect, current).href;
    }
    result = result || await this.exchangeWithKey(current || target);
    if (!result) throw new Error('QQ 已确认授权，但没有取到登录凭据，请重新扫码。');
    return { status: 'confirmed', ...result };
  }
}

module.exports = { QrSession, qrToken, extractCredentials };
