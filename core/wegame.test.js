const test = require('node:test');
const assert = require('node:assert/strict');
const {
  CookieJar, parseSeasonReport, credentialStatus, isRefreshDue, refreshDelayMs, WegameError,
  syncCareer, loadSeasons, GAMEINFO_URL,
  buildAssetNames, battleToRawMatch, scoreboardFromDetail, getBattleList, eventCoords,
  calcPtqrtoken, parsePtuiCallback, extractQqIdentity,
  createQrQq, pollQrQq, exchangeTicketQq, absorbTiming, pickTimingValue,
  renewByQqSession, qqLoginInfo, refreshTicket, refreshTicketOnce, expiresAtOf, syncBattles,
} = require('./wegame');

test('cookie jar absorbs set-cookie and builds the request header', () => {
  const jar = new CookieJar();
  jar.absorb(new Headers({ 'set-cookie': 'tgp_ticket=abc123; Path=/; HttpOnly' }));
  jar.absorb({ getSetCookie: () => ['tgp_id=42; Path=/', 'ct=token-9'] });
  assert.equal(jar.get('tgp_ticket'), 'abc123');
  assert.match(jar.header(), /tgp_ticket=abc123/);
  assert.match(jar.header(), /tgp_id=42/);
  assert.match(jar.header(), /ct=token-9/);
});

test('absorbTiming picks ct from data.ct top level', () => {
  const cred = {};
  const gotCt = absorbTiming(cred, { ct: 'ct-top', refresh_wt_span: 1800, expires: 604800 }, null);
  assert.equal(gotCt, true);
  assert.equal(cred.ct, 'ct-top');
  assert.equal(cred.refresh_wt_span, 1800);
  assert.equal(cred.expires, 604800);
});

test('absorbTiming falls back to data.ct_info.ct (real login response shape)', () => {
  const cred = {};
  // 顶层有其它时效字段但没 ct；ct 藏在 ct_info 里——这正是旧代码漏掉、导致重启就过期的形态。
  const gotCt = absorbTiming(cred, {
    refresh_wt_span: 1800, refresh_ct_span: 21600, expires: 604800, server_time: 100,
    ct_info: { ct: 'ct-nested', wt: 'ticket-x' },
  }, null);
  assert.equal(gotCt, true);
  assert.equal(cred.ct, 'ct-nested');
  assert.equal(cred.refresh_wt_span, 1800);
  assert.equal(cred.expires, 604800);
});

test('absorbTiming falls back to ct from cookie jar', () => {
  const cred = {};
  const jar = new CookieJar({ ct: 'ct-cookie' });
  const gotCt = absorbTiming(cred, { expires: 604800 }, jar);
  assert.equal(gotCt, true);
  assert.equal(cred.ct, 'ct-cookie');
});

test('absorbTiming does not overwrite an existing ct with a lower-priority source', () => {
  const cred = { ct: 'ct-first' };
  const jar = new CookieJar({ ct: 'ct-cookie' });
  absorbTiming(cred, { ct_info: { ct: 'ct-nested' } }, jar);
  assert.equal(cred.ct, 'ct-first');
});

test('pickTimingValue returns undefined when no source has the key', () => {
  assert.equal(pickTimingValue('ct', { expires: 1 }, new CookieJar()), undefined);
});

test('parses a season report without inventing missing values', () => {
  const raw = {
    season: {
      name: '2026赛季 第六幕',
      stats: { gamenum: 100, winnum: 58, winrate: 0.58, scoreAvg: 231, damageAvg: 15600, killsAvg: 18.2, firstBlood: 240, fiveKills: 3 },
      overview: { kda: 1.34, head_shot_rate: 0.32, gametime: 72000, itier_rank: 21, max_itier_rank: 24 },
      kast: 0.76,
    },
  };
  const row = parseSeasonReport(raw, { sid: 'abc', name: '2026赛季 第六幕' });
  assert.equal(row.games, 100);
  assert.equal(row.wins, 58);
  assert.equal(row.winrate, 58);
  assert.equal(row.acs, 231);
  assert.equal(row.kda, 1.34);
  // 只给 KDA 时绝不把 KDA 当 KD：KD 需要击杀与死亡总数，缺了就留 null。
  assert.equal(row.kd, null);
  assert.equal(row.killsTotal, null);
  assert.equal(row.deathsTotal, null);
  assert.equal(row.headshotRate, 32);
  assert.equal(row.kast, 76);
  assert.equal(row.rankTier, 21);
  assert.equal(row.rankTierMax, 24);
  assert.equal(row.playHours, 20);
  // 战报没给的 ADR/首杀总数之外的字段保持 null，不估算。
  const sparse = parseSeasonReport({ season: { stats: { gamenum: 4 } } }, { sid: 'x' });
  assert.equal(sparse.games, 4);
  assert.equal(sparse.acs, null);
  assert.equal(sparse.winrate, null);
});

test('normalizes percent values already expressed as 0-100', () => {
  const row = parseSeasonReport({
    season: {
      stats: { gamenum: 10, winnum: 6, winrate: 60 },
      overview: { head_shot_rate: 31 },
      kast: 75,
    },
  }, {});
  assert.equal(row.winrate, 60);
  assert.equal(row.headshotRate, 31);
  assert.equal(row.kast, 75);
});

test('refreshDelayMs 按 nextRefreshAt 排期，过期立即续期，最长不超过 25 分钟', () => {
  const now = Date.now();
  // 没有 ct 或已被判失效：不能自动续期，交给重新扫码。
  assert.equal(refreshDelayMs(null), null);
  assert.equal(refreshDelayMs({ tgp_ticket: 't' }), null);
  assert.equal(refreshDelayMs({ ct: 'c', needsRelogin: true }), null);
  // 有排期就按排期提前换票（秒级时间戳，允许 2 秒误差）。
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) <= 2000, `${actual} 应接近 ${expected}`);
  near(refreshDelayMs({ ct: 'c', nextRefreshAt: Math.floor(now / 1000) + 600 }, now), 600000);
  // 已过期（排期在过去）时不能等，给了下限但也只等几秒。
  assert.equal(refreshDelayMs({ ct: 'c', nextRefreshAt: Math.floor(now / 1000) - 600 }, now), 5000);
  // 没有排期就按上次续期 + 80% 短票寿命估：600 秒 → 480 秒。
  near(refreshDelayMs({ ct: 'c', authRefreshedAt: Math.floor(now / 1000), refresh_wt_span: 600 }, now), 480000);
  // 寿命再长也不会超过 25 分钟，避免长时间不检查导致短票先过期。
  assert.equal(refreshDelayMs({ ct: 'c', authRefreshedAt: Math.floor(now / 1000), refresh_wt_span: 3600 }, now), 1500000);
});

test('credential status and refresh scheduling', () => {
  const now = Math.floor(Date.now() / 1000);
  assert.deepEqual(credentialStatus(null), { linked: false, expired: false, expiresAt: null });
  const valid = credentialStatus({ tgp_ticket: 't', expires: now + 3600 });
  assert.equal(valid.linked, true);
  assert.equal(valid.expired, false);
  assert.equal(credentialStatus({ tgp_ticket: 't', needsRelogin: true }).expired, true);
  assert.equal(isRefreshDue({ ct: 'c', authRefreshedAt: now, refresh_wt_span: 1800 }), false);
  assert.equal(isRefreshDue({ ct: 'c', nextRefreshAt: now - 10 }), true);
  assert.equal(isRefreshDue({ tgp_ticket: 't' }), false);
});

test('expires is relative seconds, not an absolute timestamp', () => {
  const now = Math.floor(Date.now() / 1000);
  // 实测 WeGame 返回 expires=604800（7天）。旧版当绝对时间戳会得到 1970 年并误判过期。
  const fresh = { tgp_ticket: 't', expires: 604800, savedAt: now * 1000, needsRelogin: false };
  const status = credentialStatus(fresh);
  assert.equal(status.expired, false);
  assert.equal(status.expiresAt, now * 1000 + 604800 * 1000);
  // 兼容历史绝对秒 / 绝对毫秒数据。
  assert.equal(credentialStatus({ tgp_ticket: 't', expires: now + 3600 }).expired, false);
  assert.equal(credentialStatus({ tgp_ticket: 't', expires: now * 1000 + 3600000 }).expired, false);
  // 真实过期的相对秒数仍要判过期。
  assert.equal(credentialStatus({ tgp_ticket: 't', expires: 60, savedAt: (now - 3600) * 1000 }).expired, true);
});

test(' WegameError carries auth invalid flag', () => {
  const error = new WegameError('expired', true);
  assert.equal(error.authInvalid, true);
  assert.equal(error.name, 'WegameError');
});

test('syncCareer walks every season and reports real fields', async () => {
  const originalFetch = global.fetch;
  const gameinfo = {
    seasons: [
      { id: 'sid-1', name: '2026赛季 第六幕', current: 1 },
      { id: 'sid-2', name: '2026赛季 第五幕', current: 0 },
      { id: '255', name: '全部', current: 0 },
    ],
  };
  const calls = [];
  global.fetch = async (url, options) => {
    if (String(url).startsWith(GAMEINFO_URL)) {
      return new Response(JSON.stringify(gameinfo), { status: 200 });
    }
    const body = JSON.parse(options.body);
    calls.push({ url: String(url), body });
    if (String(url).includes('GetRoleInfo')) {
      return new Response(JSON.stringify({ result: 0, data: { role_info: { subject: 'subject-me', name: '示例玩家' } } }), { status: 200 });
    }
    return new Response(JSON.stringify({
      result: 0,
      data: {
        season: {
          stats: { gamenum: 50, winnum: 30, winrate: 0.6, scoreAvg: 230, damageAvg: 15000 },
          overview: { kda: 1.3, head_shot_rate: 0.29, itier_rank: 20, max_itier_rank: 22 },
          kast: 0.74,
        },
      },
    }), { status: 200 });
  };
  try {
    const progress = [];
    const result = await syncCareer(
      { tgp_id: '42', tgp_ticket: 'ticket', savedAt: Date.now() },
      { onProgress: (item) => progress.push(item) },
    );
    assert.equal(result.subject, 'subject-me');
    assert.equal(result.seasons.length, 2, '255 全部不应作为赛幕请求');
    assert.equal(result.seasons[0].games, 50);
    assert.equal(result.seasons[0].winrate, 60);
    assert.equal(result.seasons[0].kast, 74);
    assert.equal(result.seasons[0].rankTierMax, 22);
    assert.equal(progress.length, 2);
    assert.equal(progress.at(-1).done, 2);
    const reports = calls.filter((call) => call.url.includes('GetBattleReport'));
    assert.equal(reports.length, 2);
    assert.deepEqual(reports[0].body, { sid: 'sid-1', queueID: 'competitive', subject: 'subject-me', from_src: 'valorant_web' });
    assert.equal(result.queueID, 'competitive');
    assert.equal(result.total.games, 100, '生涯总量应由各赛幕场次相加');
    assert.equal(result.total.seasons, 2);
  } finally {
    global.fetch = originalFetch;
  }
});

test('loadSeasons skips the all-time pseudo season', async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => new Response(JSON.stringify({
    seasons: [{ id: 'a', name: 'A', current: 1 }, { id: '255', name: '全部', current: 0 }],
  }), { status: 200 });
  try {
    const seasons = await loadSeasons();
    assert.deepEqual(seasons, [{ sid: 'a', name: 'A', current: true }]);
  } finally {
    global.fetch = originalFetch;
  }
});

test('calcPtqrtoken matches the ptlogin2 31-bit hash', () => {
  let expected = 0;
  const qrsig = 'd559b3d2355c9e7a';
  for (const ch of qrsig) expected += (expected << 5) + ch.charCodeAt(0);
  expected &= 2147483647;
  assert.equal(calcPtqrtoken(qrsig), expected);
  assert.ok(calcPtqrtoken(qrsig) >= 0 && calcPtqrtoken(qrsig) <= 2147483647);
  assert.equal(calcPtqrtoken(''), 0);
});

test('parsePtuiCallback decodes waiting, expired and success states', () => {
  const waiting = parsePtuiCallback("ptuiCB('66','0','','0','二维码未失效。', '')");
  assert.equal(waiting.code, '66');
  assert.equal(waiting.redirect, '');
  const expired = parsePtuiCallback("ptuiCB('65','0','','0','二维码已失效。', '')");
  assert.equal(expired.code, '65');
  const bs = String.fromCharCode(92);
  const ok = parsePtuiCallback(`ptuiCB('0','0','https:${bs}/${bs}/www.wegame.com.cn${bs}/login${bs}/callback.html?t=qq${bs}x26uin=o0123','0','登录成功！', '')`);
  assert.equal(ok.code, '0');
  assert.equal(ok.redirect, 'https://www.wegame.com.cn/login/callback.html?t=qq&uin=o0123');
  assert.equal(parsePtuiCallback('garbage'), null);
});

test('extractQqIdentity strips o0 prefix and reads skey variants', () => {
  assert.deepEqual(extractQqIdentity({ p_uin: 'o0123456789', p_skey: '@abc' }), { uin: '123456789', sig: '@abc' });
  assert.deepEqual(extractQqIdentity({ puin: 'o07654321', pskey: 'key2' }), { uin: '7654321', sig: 'key2' });
  assert.deepEqual(extractQqIdentity({}), { uin: '', sig: '' });
});

test('QQ QR flow: create -> poll -> exchange returns a usable credential', async () => {
  const originalFetch = global.fetch;
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  global.fetch = async (url, options = {}) => {
    const u = String(url);
    if (u.includes('xui.ptlogin2.qq.com/cgi-bin/xlogin')) {
      const headers = new Headers();
      headers.append('set-cookie', 'pt_login_sig=login-sig-1; Domain=.qq.com; Path=/');
      return new Response('<script>g_login_sig=encodeURIComponent("login-sig-1")</script>', { status: 200, headers });
    }
    if (u.includes('ptqrshow')) {
      return new Response(png, { status: 200, headers: { 'set-cookie': 'qrsig=abc-xyz; Path=/' } });
    }
    if (u.includes('ptqrlogin')) {
      assert.match(u, /login_sig=login-sig-1/);
      assert.match(u, /ptredirect=0/);
      return new Response("ptuiCB('0','0','https://www.wegame.com.cn/login/callback.html?t=qq','0','登录成功！', '')", { status: 200 });
    }
    if (u.includes('callback.html')) {
      return new Response('<html>ok</html>', { status: 200, headers: { 'set-cookie': 'p_uin=o09999; Path=/; Domain=.qq.com' } });
    }
    if (u.includes('/helper/valorant/')) {
      return new Response('<html>home</html>', { status: 200 });
    }
    if (u.includes('login_by_qq')) {
      const body = JSON.parse(options.body);
      assert.equal(body.login_info.qq_info_type, 6);
      assert.equal(body.login_info.uin, '9999');
      assert.equal(body.login_info.sig, '@sig');
      assert.equal(body.clienttype, '1000005');
      return new Response(JSON.stringify({ code: 0, data: { user_id: 555, wt: 'qq-ticket', env: 'online', ct: 'ct-q', result: 0, error_code: 0 } }), {
        status: 200,
        headers: { 'set-cookie': 'tgp_id=555; Path=/', 'set-cookie2': 'tgp_ticket=qq-ticket; Path=/' },
      });
    }
    throw new Error('unexpected fetch: ' + u);
  };
  try {
    const { image, session } = await createQrQq();
    assert.ok(image.startsWith('data:image/png;base64,'));
    assert.equal(session.provider, 'qq');
    assert.ok(session.token > 0);
    // 让 poll 的回调链携带 p_skey（通过 URL 参数兜底），cookie 只有 p_uin。
    const polled = await pollQrQq(session);
    assert.equal(polled.status, 'confirmed');
    const redirect = polled.redirect + '&p_skey=%40sig';
    const credential = await exchangeTicketQq(session, redirect);
    assert.equal(credential.tgp_id, '555');
    assert.equal(credential.tgp_ticket, 'qq-ticket');
    assert.equal(credential.ct, 'ct-q');
    assert.ok(credential.savedAt);
    // QQ 网页扫码拿不到 ct 时，长效会话凭据必须存下来供重启后静默重登。
    assert.ok(credential.qqSession, 'QQ 换票应保存 qqSession');
    assert.equal(credential.qqSession.uin, '9999');
    assert.equal(credential.qqSession.sig, '@sig');
  } finally {
    global.fetch = originalFetch;
  }
});

test('exchangeTicketQq keeps p_skey written on an intermediate check_sig hop', async () => {
  const originalFetch = global.fetch;
  const seen = [];
  global.fetch = async (url, options = {}) => {
    const u = String(url);
    seen.push(u);
    if (u.includes('/check_sig')) {
      const headers = new Headers();
      headers.set('location', 'https://www.wegame.com.cn/login/callback.html?t=qq');
      headers.append('set-cookie', 'p_uin=o012345; Domain=.qq.com; Path=/');
      headers.append('set-cookie', 'p_skey=@sig-check; Domain=.qq.com; Path=/');
      return new Response(null, { status: 302, headers });
    }
    if (u.includes('callback.html')) return new Response('<html>ok</html>', { status: 200 });
    if (u.includes('/helper/valorant/')) return new Response('<html>home</html>', { status: 200 });
    if (u.includes('login_by_qq')) {
      const body = JSON.parse(options.body);
      assert.equal(body.login_info.uin, '12345');
      assert.equal(body.login_info.sig, '@sig-check');
      return new Response(JSON.stringify({ code: 0, data: { user_id: 12345, wt: 'qq-ticket-2', env: 'online', result: 0, error_code: 0 } }), {
        status: 200, headers: { 'set-cookie': 'tgp_id=12345; Path=/; tgp_ticket=qq-ticket-2; Path=/' },
      });
    }
    throw new Error('unexpected fetch: ' + u);
  };
  try {
    const credential = await exchangeTicketQq(
      { provider: 'qq', token: 1, cookies: {} },
      'https://ssl.ptlogin2.qq.com/check_sig?uin=o012345&ptsigx=abc&s_url=https%3A%2F%2Fwww.wegame.com.cn%2F',
    );
    assert.equal(credential.tgp_id, '12345');
    assert.equal(credential.tgp_ticket, 'qq-ticket-2');
    assert.ok(seen.some((url) => url.includes('check_sig')));
    assert.ok(seen.some((url) => url.includes('callback.html')));
  } finally {
    global.fetch = originalFetch;
  }
});

test('exchangeTicketQq retries check_sig when the first hop omits the session cookie', async () => {
  const originalFetch = global.fetch;
  const seen = [];
  global.fetch = async (url, options = {}) => {
    const u = String(url);
    seen.push(u);
    if (u.startsWith('https://ssl.ptlogin2.qq.com/check_sig')) return new Response('', { status: 200 });
    if (u.startsWith('https://ptlogin2.qq.com/check_sig')) {
      const headers = new Headers();
      headers.append('set-cookie', 'p_uin=o07777; Domain=.qq.com; Path=/');
      headers.append('set-cookie', 'p_skey=@retry-sig; Domain=.qq.com; Path=/');
      return new Response('', { status: 200, headers });
    }
    if (u.includes('/helper/valorant/')) return new Response('<html>home</html>', { status: 200 });
    if (u.includes('login_by_qq')) {
      const body = JSON.parse(options.body);
      assert.equal(body.login_info.uin, '7777');
      assert.equal(body.login_info.sig, '@retry-sig');
      return new Response(JSON.stringify({ code: 0, data: { user_id: 7777, wt: 'qq-ticket-3', result: 0, error_code: 0 } }), {
        status: 200, headers: { 'set-cookie': 'tgp_id=7777; Path=/; tgp_ticket=qq-ticket-3; Path=/' },
      });
    }
    throw new Error('unexpected fetch: ' + u);
  };
  try {
    const credential = await exchangeTicketQq(
      { provider: 'qq', token: 1, cookies: {} },
      'https://ssl.ptlogin2.qq.com/check_sig?uin=o07777&ptsigx=retry&s_url=https%3A%2F%2Fwww.wegame.com.cn%2F',
    );
    assert.equal(credential.tgp_ticket, 'qq-ticket-3');
    assert.ok(seen.some((url) => url.startsWith('https://ptlogin2.qq.com/check_sig')));
  } finally {
    global.fetch = originalFetch;
  }
});

test('pollQrQq maps expired and scanned states', async () => {
  const originalFetch = global.fetch;
  const session = { provider: 'qq', token: 123, cookies: {} };
  global.fetch = async () => new Response("ptuiCB('65','0','','0','二维码已失效。', '')", { status: 200 });
  try {
    await assert.rejects(() => pollQrQq(session), /过期/);
    // 67 表示「已扫码，等待手机确认」，必须继续轮询，不能误判为取消授权。
    global.fetch = async () => new Response("ptuiCB('67','0','','0','二维码认证中。', '')", { status: 200 });
    assert.deepEqual(await pollQrQq(session), { status: 'scanned' });
  } finally {
    global.fetch = originalFetch;
  }
});

test('buildAssetNames maps WeGame mapId and characterId to Chinese names', () => {
  const info = {
    maps: [{ mapId: '/Game/Maps/Triad/Triad', name: { cn: '隐世修所', en: 'HAVEN' } }],
    agents: [{ id: 8, name: { cn: '星礈', en: 'Astra' } }],
  };
  const assets = buildAssetNames(info);
  assert.equal(assets.maps.get('/Game/Maps/Triad/Triad').name, '隐世修所');
  assert.equal(assets.agents.get('8').name, '星礈');
  // 本地素材用官方 uuid 索引，WeGame battle 的 characterId 就是官方 uuid。
  const withLocal = buildAssetNames(info, {
    agents: [{ uuid: '41fb69c1-4189-7b37-f117-bcaf1e96f1bf', displayName: '星礈' }],
  });
  assert.equal(withLocal.agents.get('41fb69c1-4189-7b37-f117-bcaf1e96f1bf').name, '星礈');
});

test('battleToRawMatch maps Performance Score as rating, derives ACS from damage/kills, keeps KAST empty', () => {
  const assets = buildAssetNames({
    maps: [{ mapId: '/Game/Maps/Triad/Triad', name: { cn: '隐世修所', en: 'HAVEN' } }],
    agents: [{ id: 8, name: { cn: '星礈', en: 'Astra' } }],
  });
  const battle = {
    apEventId: 'battle-1', matchId: 'match-1', dtEventTime: '2026-11-07 15:11:03',
    subject: 'me', mapId: '/Game/Maps/Triad/Triad', characterId: '8', wonMatch: 1,
    statsKills: 18, statsDeaths: 9, statsAssists: 7, statsScore: '6281',
    roundsPlayed: 18, roundsWon: 13, firstKillCount: 2, competitiveTier: 7,
    performanceScore: '348.95', isCompleted: 1,
  };
  const detail = {
    players: [{
      subject: 'me', totalHeadshots: 13, totalBodyshots: 35, totalLegshots: 4,
      totalDamage: 3221, firstKillCount: 5, plantCount: 2, defuseCount: 1, clutchCount: 1,
    }],
  };
  const row = battleToRawMatch(battle, assets, detail);
  assert.equal(row.id, 'battle-1');
  assert.equal(row.map, '隐世修所');
  assert.equal(row.agent, '星礈');
  assert.equal(row.outcome, 'win');
  assert.equal(row.kills, 18);
  assert.equal(row.firstKills, 5);
  // 表现评分 = WeGame performanceScore 真值；ACS 按伤害/击杀/助攻真值派生，两者不再同数。
  assert.equal(row.rating, 348.95);
  assert.equal(row.ratingEstimated, false);
  assert.ok(Math.abs(row.acs - (3221 + 18 * 110 + 7 * 25) / 18) < 0.001);
  assert.equal(row.acsEstimated, true);
  assert.ok(Math.abs(row.adr - 3221 / 18) < 0.001);
  assert.ok(Math.abs(row.hs - (13 / 52) * 100) < 0.001);
  assert.equal(row.plants, 2);
  assert.equal(row.defuses, 1);
  assert.equal(row.clutch, 1);
  assert.equal(row.roundsWon, 13);
  assert.equal(row.roundsLost, 5);
  // WeGame kast 字段实测恒为 0（占位），绝不当真值显示。
  assert.equal(row.kast, null);
  assert.equal(row.source, 'WeGame');

  // 没有 detail 时只保留列表真值：表现评分仍由 statsScore/rounds 得出，
  // ACS 无伤害真值则留空不估算，其余留空。
  const sparse = battleToRawMatch(battle, assets);
  assert.equal(sparse.rating, 348.95);
  assert.equal(sparse.acs, null);
  assert.equal(sparse.hs, null);
  assert.equal(sparse.adr, null);
});

test('eventCoords keeps victim location when present and marks fallback death points', () => {
  const trueDeath = eventCoords({ killerLocationX: 100, killerLocationY: 200, victimLocationX: 300, victimLocationY: 400 });
  assert.deepEqual(trueDeath.kill, { x: 100, y: 200 });
  assert.deepEqual(trueDeath.death, { x: 300, y: 400 });
  assert.equal(trueDeath.deathApprox, false);

  const fallback = eventCoords({ killX: 100, killY: 200, deathX: 0 });
  assert.deepEqual(fallback.death, { x: 100, y: 200 });
  assert.equal(fallback.deathApprox, true);
});

test('getBattleList defaults to all queues with cursor paging and drops incomplete battles', async () => {
  const originalFetch = global.fetch;
  const cred = { tgp_ticket: 'ticket', tgp_id: '1' };
  global.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    // 255 = 全部模式；size 11 用于探测「是否还有下一页」，after 是上一页最后一场的时间游标。
    assert.equal(body.queueID, '255');
    assert.equal(body.size, 11);
    assert.equal(body.after, '20261201093000');
    assert.equal(body.subject, 'me');
    return new Response(JSON.stringify({
      result: { error_code: 0 },
      data: { battles: [
        { apEventId: 'a', isCompleted: 1 },
        { apEventId: 'b', isCompleted: 0 },
      ] },
    }), { status: 200 });
  };
  try {
    const list = await getBattleList(cred, { subject: 'me', after: '20261201093000' });
    assert.equal(list.length, 1);
    assert.equal(list[0].apEventId, 'a');
  } finally {
    global.fetch = originalFetch;
  }
});

test('server-rejected ticket is marked needsRelogin for the UI', async () => {
  const originalFetch = global.fetch;
  const updates = [];
  // 带 ct 的真实凭据：续期接口直接 401 → 判失效并回写 needsRelogin。
  global.fetch = async () => new Response('', { status: 401 });
  try {
    await assert.rejects(() => syncCareer(
      { tgp_id: '42', tgp_ticket: 'ticket', ct: 'ct-1', savedAt: Date.now() },
      { onCredentialUpdate: (next) => updates.push(next) },
    ), /失效|过期|续期失败/);
    assert.ok(updates.length > 0, '失效时必须回写凭据状态');
    assert.ok(updates.every((item) => item.needsRelogin === true));
  } finally {
    global.fetch = originalFetch;
  }
});

test('scoreboardFromDetail resolves Chinese agent names and marks sides by the self team', () => {
  const agents = new Map([['uuid-jett', '捷风'], ['uuid-sage', '贤者']]);
  const players = [
    { subject: 'me', name: '我#1', teamId: 'Red', characterId: 'uuid-jett', statsKills: 20, statsDeaths: 10, statsAssists: 5, statsRoundsPlayed: 18, totalDamage: 3000 },
    { subject: 'mate', name: '队友#2', teamId: 'Red', characterId: 'uuid-sage', statsKills: 12, statsDeaths: 14, statsAssists: 6, statsRoundsPlayed: 18, totalDamage: 2400 },
    { subject: 'rival', name: '对手#3', teamId: 'Blue', characterId: 'uuid-jett', statsKills: 9, statsDeaths: 18, statsAssists: 3, statsRoundsPlayed: 18, totalDamage: 1800 },
  ];
  const board = scoreboardFromDetail(players, { roundsWon: 13, roundsLost: 5 }, 'me', agents);
  assert.equal(board[0].isSelf, true);
  assert.deepEqual(board.map((p) => p.agent).sort(), ['捷风', '捷风', '贤者']);
  // 本人在红队：红队两人都算我方，蓝队算敌方（旧实现把 Blue 硬写成我方，整表是反的）。
  const self = board.find((p) => p.isSelf);
  assert.equal(self.team, '我方');
  assert.equal(board.filter((p) => p.team === '我方').length, 2);
  assert.equal(board.filter((p) => p.team === '敌方').length, 1);
});

test('scoreboardFromDetail keeps unknown agents honest when the uuid is missing from the table', () => {
  const board = scoreboardFromDetail([
    { subject: 'me', name: '我#1', teamId: 'Blue', characterId: 'uuid-unknown', statsKills: 1, statsDeaths: 1, statsAssists: 0 },
  ], { roundsWon: 1, roundsLost: 0 }, 'me', new Map());
  assert.equal(board[0].agent, '未知英雄');
  assert.equal(board[0].team, '我方');
});

test('season KD is kills divided by deaths, never the KDA value', () => {
  // WeGame 赛幕汇总的两个来源：stats.statsKda 与 overview.kda，都是 KDA。
  // KD 必须用击杀/死亡总数相除；只有总数拿不到时才留 null。
  const withTotals = parseSeasonReport({
    season: {
      stats: { gamenum: 10, winnum: 4, winrate: 40, scoreAvg: 326, statsKills: 176, statsDeaths: 112 },
      overview: { kda: 1.565 },
    },
  }, { sid: 'a6' });
  assert.equal(withTotals.kda, 1.565);
  assert.equal(withTotals.killsTotal, 176);
  assert.equal(withTotals.deathsTotal, 112);
  assert.equal(withTotals.kd, 1.571);

  const onlyKda = parseSeasonReport({
    season: { stats: { gamenum: 10, statsKda: 1.565 }, overview: {} },
  }, { sid: 'a6' });
  assert.equal(onlyKda.kda, 1.565);
  assert.equal(onlyKda.kd, null, '只有 KDA 时 KD 必须留空，不能拿 KDA 冒充');
});

test('career KD divides summed kills by summed deaths instead of averaging ratios', () => {
  const { summarizeCareerSeasons } = require('./wegame');
  const total = summarizeCareerSeasons([
    { games: 10, wins: 4, kda: 1.565, killsTotal: 176, deathsTotal: 112 },
    { games: 30, wins: 15, kda: 0.9, killsTotal: 300, deathsTotal: 400 },
  ]);
  assert.equal(total.games, 40);
  // 176+300 / 112+400 = 476/512 = 0.9297，比逐幕比率取平均更接近真值。
  assert.ok(Math.abs(total.kd - 476 / 512) < 1e-9);
  assert.equal(total.killsTotal, 476);
  assert.equal(total.deathsTotal, 512);

  const noTotals = summarizeCareerSeasons([
    { games: 10, wins: 4, kda: 1.565 },
  ]);
  assert.equal(noTotals.kd, null);
});

test('qqLoginInfo uses p_skey as sig and keeps skey as qqinfo_ext', () => {
  const info = qqLoginInfo('12345', '@pskey', '@skey');
  assert.equal(info.qq_info_type, 6);
  assert.equal(info.uin, '12345');
  assert.equal(info.sig, '@pskey');
  assert.equal(info.qqinfo_ext.length, 1);
  assert.equal(info.qqinfo_ext[0].sig, '@skey');
  const same = qqLoginInfo('12345', '@sig', '@sig');
  assert.equal(same.qqinfo_ext, undefined);
});

test('isRefreshDue and refreshDelayMs treat qqSession as renewable without ct', () => {
  const now = Math.floor(Date.now() / 1000);
  const sess = { uin: '12345', sig: '@pskey' };
  assert.equal(isRefreshDue({ tgp_ticket: 't', qqSession: sess, authRefreshedAt: now - 2000, refresh_wt_span: 1800 }), true);
  assert.equal(isRefreshDue({ tgp_ticket: 't', qqSession: sess, authRefreshedAt: now, refresh_wt_span: 1800 }), false);
  assert.notEqual(refreshDelayMs({ tgp_ticket: 't', qqSession: sess }), null);
  assert.equal(refreshDelayMs({ tgp_ticket: 't', qqSession: sess, needsRelogin: true }), null);
  assert.equal(refreshDelayMs({ tgp_ticket: 't' }), null);
});

test('renewByQqSession silently re-logins and returns a fresh ticket', async () => {
  const originalFetch = global.fetch;
  const seen = [];
  global.fetch = async (url, options = {}) => {
    const u = String(url);
    seen.push(u);
    if (u.includes('/helper/valorant/')) return new Response('<html>home</html>', { status: 200 });
    if (u.includes('login_by_qq')) {
      const body = JSON.parse(options.body);
      assert.equal(body.login_info.uin, '12345');
      assert.equal(body.login_info.sig, '@pskey');
      return new Response(JSON.stringify({
        code: 0,
        data: {
          user_id: 12345, wt: 'fresh-ticket', env: 'online',
          result: 0, error_code: 0, refresh_wt_span: 1800, refresh_ct_span: 21600,
        },
      }), { status: 200, headers: { 'set-cookie': 'tgp_id=12345; Path=/' } });
    }
    throw new Error('unexpected fetch: ' + u);
  };
  try {
    const credential = {
      tgp_ticket: 'old-ticket', tgp_id: '12345',
      qqSession: { uin: '12345', sig: '@pskey', skey: '@skey', savedAt: 1 },
      savedAt: 1, authRefreshedAt: 1,
    };
    const next = await renewByQqSession(credential, 'testkey');
    assert.equal(next.tgp_ticket, 'fresh-ticket');
    assert.equal(next.needsRelogin, false);
    assert.ok(next.authRefreshedAt > 1);
    assert.ok(next.nextRefreshAt > 0);
    assert.equal(next.qqSession.sig, '@pskey');
    assert.ok(seen.some((u) => u.includes('login_by_qq')));
  } finally {
    global.fetch = originalFetch;
  }
});

test('renewByQqSession rejects when QQ session was invalidated', async () => {
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/helper/valorant/')) return new Response('<html>home</html>', { status: 200 });
    if (u.includes('login_by_qq')) {
      return new Response(JSON.stringify({ code: 0, data: { result: 11001, error_code: 8010063, errmsg: '会话失效' } }), { status: 200 });
    }
    throw new Error('unexpected fetch: ' + u);
  };
  try {
    await assert.rejects(
      () => renewByQqSession({ qqSession: { uin: '1', sig: 'x' } }),
      (err) => err instanceof WegameError && err.authInvalid === true,
    );
    await assert.rejects(
      () => renewByQqSession({ tgp_ticket: 't' }),
      (err) => err instanceof WegameError && err.detail?.reason === 'no_qq_session',
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test('ct refresh updates savedAt so a long-lived ticket never expires 7 days after first scan', async () => {
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes('refresh_client_ticket')) {
      return new Response(JSON.stringify({
        code: 0,
        data: { result: 0, ct: 'new-ct', wt: 'fresh-ticket', refresh_wt_span: 1800, expires: 604800 },
      }), { status: 200, headers: { 'set-cookie': 'tgp_ticket=fresh-ticket' } });
    }
    throw new Error('unexpected fetch: ' + u);
  };
  try {
    const old = {
      tgp_ticket: 'old-ticket', tgp_id: '12345', ct: 'old-ct',
      savedAt: 1, authRefreshedAt: 1, expires: 604800,
    };
    const next = await refreshTicket(old, 'long-lived');
    assert.equal(next.tgp_ticket, 'fresh-ticket');
    assert.equal(next.ct, 'new-ct');
    assert.ok(next.savedAt > 1, 'ct 续期必须同步刷新 savedAt');
    assert.ok(next.authRefreshedAt > 1);
    assert.equal(credentialStatus(next).expired, false);
  } finally {
    global.fetch = originalFetch;
  }
});

test('expiresAtOf prefers the latest authRefreshedAt over a stale savedAt', () => {
  const now = Math.floor(Date.now() / 1000);
  const stamp = expiresAtOf({ expires: 604800, savedAt: 1, authRefreshedAt: now });
  assert.equal(stamp, now * 1000 + 604800 * 1000);
  assert.equal(expiresAtOf({ expires: 604800, savedAt: 1 }), 1 + 604800 * 1000);
  assert.equal(expiresAtOf({ expires: 604800 }), null);
});

test('refreshTicketOnce collapses concurrent refreshes into one network call', async () => {
  const originalFetch = global.fetch;
  let calls = 0;
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/helper/valorant/')) return new Response('<html>home</html>', { status: 200 });
    if (u.includes('login_by_qq')) {
      calls += 1;
      await new Promise((r) => setTimeout(r, 40));
      return new Response(JSON.stringify({
        code: 0,
        data: { user_id: 12345, wt: 'fresh-ticket', result: 0, refresh_wt_span: 1800 },
      }), { status: 200, headers: { 'set-cookie': 'tgp_id=12345' } });
    }
    throw new Error('unexpected fetch: ' + u);
  };
  try {
    const cred = { tgp_ticket: 'old', qqSession: { uin: '12345', sig: '@p' } };
    const [a, b] = await Promise.all([
      refreshTicketOnce(cred, 'dedup-key'),
      refreshTicketOnce(cred, 'dedup-key'),
    ]);
    assert.equal(calls, 1);
    assert.equal(a.tgp_ticket, 'fresh-ticket');
    assert.equal(b.tgp_ticket, 'fresh-ticket');
  } finally {
    global.fetch = originalFetch;
  }
});

test('syncBattles fetches round details with bounded concurrency but preserves round order', async () => {
  const originalFetch = global.fetch;
  let active = 0;
  let peak = 0;
  global.fetch = async (url, options = {}) => {
    const u = String(url);
    const body = options.body ? JSON.parse(options.body) : {};
    active += 1;
    peak = Math.max(peak, active);
    const done = () => { active -= 1; };
    try {
      if (u.includes('/gameInfo') || u.includes('qpic.cn')) {
        return new Response(JSON.stringify({}), { status: 200 });
      }
      if (u.includes('GetBattleList')) {
        return new Response(JSON.stringify({ result: { error_code: 0 }, data: { battles: [
          { apEventId: 'b1', isCompleted: 1, dtEventTime: '2026-12-01 10:00:00', queueId: 'competitive', subject: 'me', roundsPlayed: 3 },
        ] } }), { status: 200 });
      }
      if (u.includes('GetBattleDetail')) {
        return new Response(JSON.stringify({ result: { error_code: 0 }, data: { battle_detail: { players: [] } } }), { status: 200 });
      }
      if (u.includes('GetRoundList')) {
        return new Response(JSON.stringify({ result: { error_code: 0 }, data: { rounds: [
          { roundNum: 0, isAttack: 1, isRoundWon: 1 },
          { roundNum: 1, isAttack: 1, isRoundWon: 0 },
          { roundNum: 2, isAttack: 0, isRoundWon: 1 },
        ] } }), { status: 200 });
      }
      if (u.includes('GetRoundDetail')) {
        // 故意让后面的回合先返回，验证结果仍按回合序回填。
        const delay = [40, 20, 5][body.roundNum] || 0;
        if (delay) await new Promise((r) => setTimeout(r, delay));
        return new Response(JSON.stringify({ result: { error_code: 0 }, data: {
          events: [{ killer: 'me', victim: 'e' + body.roundNum, teamId: 'Red', gametime: 10 }],
          players: [{ subject: 'me', kill: 1, assist: body.roundNum + 1, score: 400 }],
        } }), { status: 200 });
      }
      throw new Error('unexpected fetch: ' + u);
    } finally {
      done();
    }
  };
  try {
    const result = await syncBattles({ tgp_ticket: 't', tgp_id: '1' }, { subject: 'me', roundDetailLimit: 1 });
    assert.equal(result.matches.length, 1);
    const detail = result.details[0];
    assert.equal(detail.ok, true);
    assert.deepEqual(detail.events.map((e) => e.roundNum), [0, 1, 2]);
    assert.deepEqual(detail.roundLog.map((r) => r.assists), [1, 2, 3]);
    assert.ok(peak <= 3, '并发不得超过 3，实际峰值 ' + peak);
    assert.ok(peak > 1, '逐回合请求应并发执行，实际峰值 ' + peak);
  } finally {
    global.fetch = originalFetch;
  }
});
