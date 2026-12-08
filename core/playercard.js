// WeGame 的角色信息只给官方玩家卡面 uuid（role_info.card），不直接给头像 URL。
// 这里把卡面换成 valorant-api 的 1:1 displayIcon，并缓存到本机，离线也能显示头像。
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cardUrl(card) {
  const id = String(card || '');
  return UUID_RE.test(id) ? `https://media.valorant-api.com/playercards/${id}/displayicon.png` : null;
}

async function readable(file) {
  try {
    const stat = await fs.stat(file);
    return stat.isFile() && stat.size > 100;
  } catch {
    return false;
  }
}

// 优先用随包附带的卡面，其次本机缓存，最后才联网下载；全部失败时退回官方 URL
// （渲染进程仍可直连显示），不把失效路径写进档案。
async function ensureCardImage(card, cacheDir, { bundledDir = '' } = {}) {
  const url = cardUrl(card);
  if (!url) return null;
  const id = String(card);
  if (bundledDir) {
    const bundled = path.join(bundledDir, `${id}.png`);
    if (await readable(bundled)) return pathToFileURL(bundled).href;
  }
  const cached = path.join(cacheDir, `${id}.png`);
  if (await readable(cached)) return pathToFileURL(cached).href;
  try {
    await fs.mkdir(cacheDir, { recursive: true });
    const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) return url;
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length < 100 || buffer.length > 2 * 1024 * 1024) return url;
    await fs.writeFile(cached, buffer);
    return pathToFileURL(cached).href;
  } catch {
    return url;
  }
}

module.exports = { cardUrl, ensureCardImage, UUID_RE };
