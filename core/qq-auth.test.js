const test = require('node:test');
const assert = require('node:assert/strict');
const { qrToken, extractCredentials } = require('./qq-auth');

test('computes QQ ptqrtoken with signed 32-bit accumulation', () => {
  assert.equal(qrToken('abc'), '108966');
  assert.equal(qrToken(''), '0');
});

test('extracts QQ openid and access token from auth callback', () => {
  const result = extractCredentials('auth://tauth.qq.com/?#access_token=ABC123&openid=USER456&expires_in=7776000');
  assert.deepEqual(result, { openid: 'USER456', access_token: 'ABC123' });
});

test('decodes escaped callback delimiters', () => {
  const result = extractCredentials('auth:\\/\\/tauth.qq.com\\/?#access_token=TOKEN\\x26openid=OPENID');
  assert.deepEqual(result, { openid: 'OPENID', access_token: 'TOKEN' });
});

test('does not accept incomplete credentials', () => {
  assert.equal(extractCredentials('auth://tauth.qq.com/?#access_token=TOKEN'), null);
  assert.equal(extractCredentials(''), null);
});
