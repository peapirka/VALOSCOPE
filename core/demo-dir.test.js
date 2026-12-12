'use strict';

const test = require('node:test');
const assert = require('node:assert');
const D = require('./demo-dir');

// 假文件系统：dirs 是「目录 → 子项数组」，files 是「文件 → {size,mtimeMs}」
function fakeFs(dirs, files = {}) {
  const norm = (p) => String(p).toLowerCase();
  const dirMap = new Map(Object.entries(dirs).map(([k, v]) => [norm(k), v]));
  const fileMap = new Map(Object.entries(files).map(([k, v]) => [norm(k), v]));
  return {
    readDir: (p) => {
      const hit = dirMap.get(norm(p));
      if (!hit) throw new Error('ENOENT ' + p);
      return hit;
    },
    statFile: (p) => fileMap.get(norm(p)) || null,
    existsDir: (p) => dirMap.has(norm(p)),
  };
}

const CN_ROOT = 'E:\\WeGameApps\\rail_apps';
const CN_RAIL = `${CN_ROOT}\\无畏契约（异变轮战上线） (2001715)`;
const CN_DEMOS = `${CN_RAIL}\\live\\ShooterGame\\Saved\\Demos`;
const INT_DEMOS = 'C:\\Users\\K\\AppData\\Local\\VALORANT\\Saved\\Demos';

test('能枚举出国服 Demos 目录（目录名带中文括号与版本后缀）', () => {
  const fs = fakeFs({
    [CN_ROOT]: ['无畏契约（异变轮战上线） (2001715)', '英雄联盟 (10001)'],
    [CN_DEMOS]: ['a.vrf', 'b.vrf', 'readme.txt'],
  }, {
    [`${CN_DEMOS}\\a.vrf`]: { size: 100, mtimeMs: 1000 },
    [`${CN_DEMOS}\\b.vrf`]: { size: 200, mtimeMs: 2000 },
  });
  const found = D.discoverDemoDirs({ ...fs, drives: ['E:\\'], env: {} });
  assert.equal(found.length, 1);
  assert.equal(found[0].dir, CN_DEMOS);
  assert.equal(found[0].count, 2, '只数 .vrf，不数 txt');
  assert.equal(found[0].newestFile, `${CN_DEMOS}\\b.vrf`, '最新那场要挑出来');
});

test('rail_apps 里非无畏契约的游戏目录不参与探测', () => {
  const fs = fakeFs({
    [CN_ROOT]: ['英雄联盟 (10001)', '穿越火线 (5)'],
    'E:\\WeGameApps\\rail_apps\\英雄联盟 (10001)\\live\\ShooterGame\\Saved\\Demos': ['x.vrf'],
  }, {});
  const found = D.discoverDemoDirs({ ...fs, drives: ['E:\\'], env: {} });
  assert.equal(found.length, 0);
});

test('国际版与国服同时存在时，按最新回放时间倒序', () => {
  const fs = fakeFs({
    [CN_ROOT]: ['无畏契约（异变轮战上线） (2001715)'],
    [CN_DEMOS]: ['old.vrf'],
    [INT_DEMOS]: ['new.vrf'],
  }, {
    [`${CN_DEMOS}\\old.vrf`]: { size: 1, mtimeMs: 100 },
    [`${INT_DEMOS}\\new.vrf`]: { size: 1, mtimeMs: 999 },
  });
  const found = D.discoverDemoDirs({
    ...fs, drives: ['E:\\'], env: { LOCALAPPDATA: 'C:\\Users\\K\\AppData\\Local' },
  });
  assert.equal(found.length, 2);
  assert.equal(found[0].dir, INT_DEMOS, '最新的排第一');
  assert.equal(found[1].dir, CN_DEMOS);
});

test('没有 .vrf 的目录不算可用目录', () => {
  const fs = fakeFs({ [CN_ROOT]: ['无畏契约 (1)'], [CN_DEMOS]: ['readme.txt'] }, {});
  assert.deepEqual(D.discoverDemoDirs({ ...fs, drives: ['E:\\'], env: {} }), []);
});

test('多个盘符都会扫，重复目录只出现一次', () => {
  const d = 'D:\\WeGameApps\\rail_apps\\无畏契约 (1)\\live\\ShooterGame\\Saved\\Demos';
  const fs = fakeFs({
    'D:\\WeGameApps\\rail_apps': ['无畏契约 (1)'],
    [d]: ['1.vrf'],
  }, { [`${d}\\1.vrf`]: { size: 5, mtimeMs: 1 } });
  const found = D.discoverDemoDirs({ ...fs, drives: ['C:\\', 'D:\\', 'D:\\'], env: {} });
  assert.equal(found.length, 1);
});

test('resolveLastDemo：文件还在就返回信息，没了返回 null', () => {
  const fs = fakeFs({}, { [`${CN_DEMOS}\\a.vrf`]: { size: 42, mtimeMs: 7 } });
  const ok = D.resolveLastDemo(`${CN_DEMOS}\\a.vrf`, fs);
  assert.equal(ok.name, 'a.vrf');
  assert.equal(ok.dir, CN_DEMOS);
  assert.equal(ok.size, 42);
  assert.equal(D.resolveLastDemo(`${CN_DEMOS}\\gone.vrf`, fs), null);
  assert.equal(D.resolveLastDemo('', fs), null);
});

test('listDrives 覆盖 C 到 Z', () => {
  const drives = D.listDrives();
  assert.equal(drives.length, 24, 'C..Z 共 24 个字母');
  assert.ok(drives.includes('C:\\'));
  assert.ok(drives.includes('E:\\'));
});
