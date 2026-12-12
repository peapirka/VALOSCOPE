'use strict';

// 回放目录探测：国服（WeGame）、国际版（Riot 客户端）、以及常见自定义安装位置。
// 设计成纯函数并注入文件系统操作，主进程只负责喂真实 fs，单测可喂假目录树。
//
// 背景：国服回放落在
//   <盘符>:\WeGameApps\rail_apps\无畏契约（<版本后缀>） (<appid>)\live\ShooterGame\Saved\Demos
// 其中「（异变轮战上线）」这类后缀随赛季变化、appid 也可能变，所以必须按通配枚举，
// 不能写死一条路径——写死的那条过两个版本就失效了。

const path = require('node:path');

// 国际版固定位置（%LOCALAPPDATA%\VALORANT\Saved\Demos）
function internationalDemos(env) {
  const local = env?.LOCALAPPDATA || '';
  if (!local) return [];
  return [path.win32.join(local, 'VALORANT', 'Saved', 'Demos')];
}

// 国服：枚举每个盘的 WeGameApps\rail_apps\*，向下拼 live\ShooterGame\Saved\Demos。
// 只认名字里含「无畏契约」或 Valorant 的 rail_apps 子目录，避免把其它 WeGame 游戏算进来。
function chinaDemos(drives, readDir) {
  const out = [];
  for (const drive of drives || []) {
    const railRoot = path.win32.join(drive, 'WeGameApps', 'rail_apps');
    let entries = [];
    try {
      entries = readDir(railRoot) || [];
    } catch {
      continue;
    }
    for (const entry of entries) {
      const name = typeof entry === 'string' ? entry : entry?.name;
      if (!name) continue;
      if (!/无畏契约|valorant/i.test(name)) continue;
      out.push(path.win32.join(railRoot, name, 'live', 'ShooterGame', 'Saved', 'Demos'));
    }
  }
  return out;
}

// 每个目录的可用性：存在 + 里面有多少 .vrf + 最新那场的修改时间。
function inspectDir(dir, deps) {
  const readDir = deps.readDir;
  const statFile = deps.statFile;
  let names = [];
  try {
    names = readDir(dir) || [];
  } catch {
    return null;
  }
  const vrf = names
    .map((entry) => (typeof entry === 'string' ? entry : entry?.name))
    .filter((name) => name && /\.vrf$/i.test(name));
  let newest = 0;
  let newestFile = '';
  for (const name of vrf) {
    const full = path.win32.join(dir, name);
    let mtime = 0;
    try {
      mtime = Number(statFile(full)?.mtimeMs) || 0;
    } catch {
      mtime = 0;
    }
    if (mtime >= newest) { newest = mtime; newestFile = full; }
  }
  return { dir, count: vrf.length, newest, newestFile, files: vrf };
}

// 返回所有可用回放目录，按「最新回放时间」倒序——用户最新打的那场永远排第一。
function discoverDemoDirs(deps = {}) {
  const readDir = deps.readDir || (() => []);
  const statFile = deps.statFile || (() => null);
  const existsDir = deps.existsDir || (() => false);
  const drives = deps.drives || [];
  const env = deps.env || process.env;

  const candidates = [...internationalDemos(env), ...chinaDemos(drives, readDir)];
  const seen = new Set();
  const found = [];
  for (const dir of candidates) {
    const key = dir.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (!existsDir(dir)) continue;
    const info = inspectDir(dir, { readDir, statFile });
    if (!info || !info.count) continue;
    found.push(info);
  }
  found.sort((a, b) => b.newest - a.newest);
  return found;
}

// 本地固定盘符（Windows）：枚举 A–Z，跳过软驱与光驱的经典位置，靠调用方的 existsDir 兜底。
function listDrives() {
  const out = [];
  for (let i = 67; i <= 90; i += 1) out.push(`${String.fromCharCode(i)}:\\`);
  return out;
}

// 上次用过的文件还在不在——用来决定界面要不要显示「继续分析上次那场」。
function resolveLastDemo(lastFile, deps = {}) {
  if (!lastFile) return null;
  const statFile = deps.statFile || (() => null);
  try {
    const stat = statFile(lastFile);
    if (!stat) return null;
    return {
      file: lastFile,
      dir: path.win32.dirname(lastFile),
      name: path.win32.basename(lastFile),
      size: Number(stat.size) || 0,
      mtime: Number(stat.mtimeMs) || 0,
    };
  } catch {
    return null;
  }
}

module.exports = { discoverDemoDirs, resolveLastDemo, listDrives, internationalDemos, chinaDemos, inspectDir };
