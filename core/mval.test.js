const test = require('node:test');
const assert = require('node:assert/strict');
const { loginByQQ, buildCookie, profileFromRole } = require('./mval');

test('exchanges QQ credentials with the QC account cookie', async () => {
  const originalFetch = global.fetch;
  let captured;
  global.fetch = async (url, options) => {
    captured = { url, options };
    return new Response(JSON.stringify({ result: 0, data: { login_info: { user_id: '123', wt: 'tid', openid: 'openid', uin: 42 } } }), { status: 200 });
  };
  try {
    const credential = await loginByQQ({ openid: 'openid', access_token: 'token' });
    const body = JSON.parse(captured.options.body);
    assert.match(captured.url, /\/go\/auth\/login_by_qq/);
    assert.match(captured.options.headers.Cookie, /acctype=qc/);
    assert.deepEqual(body.login_info, { appid: 102061775, openid: 'openid', qq_info_type: 5, sig: 'token', uin: 0 });
    assert.equal(credential.acctype, 'qc');
    assert.equal(credential.authProvider, 'QQ');
    assert.equal(credential.userId, '123');
    assert.match(buildCookie(credential), /acctype=qc/);
  } finally {
    global.fetch = originalFetch;
  }
});

test('keeps the in-game avatar URL from the role payload', () => {
  const profile = profileFromRole({
    role_name: '示例玩家', tier_text: '钻石 II', game_role_id: 'role-1',
    avatar: 'https://example.com/avatar.png',
  }, { savedAt: 1 });
  assert.equal(profile.gameName, '示例玩家');
  assert.equal(profile.rank, '钻石 II');
  assert.equal(profile.avatar, 'https://example.com/avatar.png');
});
