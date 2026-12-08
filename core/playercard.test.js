const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { cardUrl, ensureCardImage, UUID_RE } = require('./playercard');

const CARD = '746af199-4127-119d-2fc2-1baa3ac144f0';

test('player card URL accepts only official uuid', () => {
  assert.equal(UUID_RE.test(CARD), true);
  assert.equal(cardUrl(CARD), `https://media.valorant-api.com/playercards/${CARD}/displayicon.png`);
  assert.equal(cardUrl(''), null);
  assert.equal(cardUrl('../../etc/passwd'), null);
});

test('ensureCardImage prefers bundled card and does not touch the network', async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'valoscope-card-'));
  const bundledDir = path.join(base, 'bundled');
  const cacheDir = path.join(base, 'cache');
  await fs.mkdir(bundledDir);
  await fs.writeFile(path.join(bundledDir, `${CARD}.png`), Buffer.alloc(200, 1));
  const result = await ensureCardImage(CARD, cacheDir, { bundledDir });
  assert.match(result, /^file:\/\//);
  assert.match(result, new RegExp(CARD));
  await assert.rejects(fs.stat(path.join(cacheDir, `${CARD}.png`)));
});

test('ensureCardImage returns null without a card', async () => {
  assert.equal(await ensureCardImage(null, os.tmpdir()), null);
  assert.equal(await ensureCardImage('not-a-uuid', os.tmpdir()), null);
});
