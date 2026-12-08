'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { compareVersions, parseRelease, checkForUpdate, isOfficialAssetUrl, RELEASES_URL } = require('./updater');

test('compareVersions handles v prefixes and numeric segments', () => {
  assert.equal(compareVersions('1.24.0', 'v1.9.8'), 1);
  assert.equal(compareVersions('v1.9.8', '1.24.0'), -1);
  assert.equal(compareVersions('1.24.0', '1.24.0'), 0);
  assert.equal(compareVersions('1.24', '1.24.0'), 0);
  assert.equal(compareVersions('1.25.0', '1.24.9'), 1);
});

test('parseRelease picks exe asset and decides hasUpdate', () => {
  const release = {
    tag_name: 'v1.9.8',
    html_url: 'https://github.com/peapirka/VALOSCOPE/releases/tag/v1.9.8',
    published_at: '2026-12-07T11:52:30Z',
    body: '修复若干问题',
    assets: [
      { name: 'notes.txt', browser_download_url: 'https://example/notes.txt' },
      { name: 'VALOSCOPE-Setup-1.9.8.exe', browser_download_url: 'https://example/setup.exe' },
    ],
  };
  const parsed = parseRelease(release, '1.24.0');
  assert.equal(parsed.latest, '1.9.8');
  assert.equal(parsed.hasUpdate, false);
  assert.equal(parsed.downloadName, 'VALOSCOPE-Setup-1.9.8.exe');
  assert.equal(parsed.downloadUrl, 'https://example/setup.exe');
  assert.equal(parseRelease(release, '1.0.0').hasUpdate, true);
  assert.equal(parseRelease(null, '1.0.0'), null);
  assert.equal(parseRelease({ tag_name: '' }, '1.0.0'), null);
});

test('in-app download only accepts official release assets', () => {
  assert.equal(isOfficialAssetUrl('https://github.com/peapirka/VALOSCOPE/releases/download/v1.26.0/VALOSCOPE-Setup-1.26.0.exe'), true);
  assert.equal(isOfficialAssetUrl('https://objects.githubusercontent.com/github-release/download?token=abc'), true);
  assert.equal(isOfficialAssetUrl('https://github.com/peapirka/VALOSCOPE/releases/latest'), false);
  assert.equal(isOfficialAssetUrl('https://evil.example/setup.exe'), false);
  assert.equal(isOfficialAssetUrl('http://github.com/peapirka/VALOSCOPE/releases/download/v1/setup.exe'), false);
  assert.equal(isOfficialAssetUrl('not a url'), false);
});

test('checkForUpdate returns structured error instead of throwing', async () => {
  const offline = await checkForUpdate('1.24.0', async () => { throw new Error('no network'); });
  assert.equal(offline.hasUpdate, false);
  assert.equal(offline.url, RELEASES_URL);
  assert.match(offline.error, /no network/);

  const badStatus = await checkForUpdate('1.24.0', async () => ({ ok: false, status: 403 }));
  assert.match(badStatus.error, /403/);

  const ok = await checkForUpdate('1.24.0', async () => ({
    ok: true,
    json: async () => ({ tag_name: 'v1.30.0', html_url: 'https://github.com/x/y/releases/tag/v1.30.0', assets: [] }),
  }));
  assert.equal(ok.hasUpdate, true);
  assert.equal(ok.latest, '1.30.0');
});
