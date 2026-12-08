'use strict';

// GitHub Releases 检查更新：版本比较与发布信息解析写成纯函数，方便单测。
// 仓库固定为本项目的官方仓库，下载走 releases/latest 页面（用户点开后选资产）。
const REPO = 'peapirka/VALOSCOPE';
const RELEASES_URL = `https://github.com/${REPO}/releases/latest`;
const API_URL = `https://api.github.com/repos/${REPO}/releases/latest`;

// 比较 "1.24.0" / "v1.9.8" 这类版本号：a>b 返回 1，a<b 返回 -1，相等返回 0。
function compareVersions(a, b) {
  const parse = (v) => String(v || '').replace(/^v/i, '').split(/[.+-]/).map((n) => {
    const num = Number(n);
    return Number.isFinite(num) ? num : 0;
  });
  const left = parse(a);
  const right = parse(b);
  const len = Math.max(left.length, right.length);
  for (let i = 0; i < len; i += 1) {
    const l = left[i] || 0;
    const r = right[i] || 0;
    if (l !== r) return l > r ? 1 : -1;
  }
  return 0;
}

// 把 GitHub releases/latest 的 JSON 解析成界面要的最小结构。
function parseRelease(release, currentVersion) {
  if (!release || typeof release !== 'object') return null;
  const latest = String(release.tag_name || '').replace(/^v/i, '');
  if (!latest) return null;
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const exe = assets.find((a) => /\.exe$/i.test(String(a.name || '')) && /setup|installer/i.test(String(a.name || '')))
    || assets.find((a) => /\.exe$/i.test(String(a.name || '')));
  return {
    current: String(currentVersion || ''),
    latest,
    tag: String(release.tag_name || `v${latest}`),
    hasUpdate: compareVersions(latest, currentVersion) > 0,
    url: String(release.html_url || RELEASES_URL),
    downloadUrl: String(exe?.browser_download_url || release.html_url || RELEASES_URL),
    downloadName: String(exe?.name || ''),
    publishedAt: release.published_at ? String(release.published_at) : null,
    notes: String(release.body || '').slice(0, 2000),
  };
}

// 软件内下载只接受官方 GitHub Release 资产；重定向后的 objects.githubusercontent.com 也允许。
function isOfficialAssetUrl(url) {
  let parsed;
  try { parsed = new URL(String(url || '')); } catch { return false; }
  return parsed.protocol === 'https:'
    && ((parsed.hostname === 'github.com' && /^\/peapirka\/VALOSCOPE\/releases\/download\//i.test(parsed.pathname))
      || /\.githubusercontent\.com$/i.test(parsed.hostname));
}

// 实际网络请求：注入 fetch 便于测试。失败统一返回 error 字段，不抛给渲染层。
async function checkForUpdate(currentVersion, fetchImpl = globalThis.fetch) {
  const fallback = { current: String(currentVersion || ''), latest: null, hasUpdate: false, url: RELEASES_URL, downloadUrl: RELEASES_URL, downloadName: '', error: null };
  if (typeof fetchImpl !== 'function') return { ...fallback, error: '当前环境不支持网络请求' };
  try {
    const response = await fetchImpl(API_URL, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'VALOSCOPE-Updater' },
    });
    if (!response?.ok) return { ...fallback, error: `GitHub 返回 ${response?.status || '未知状态'}` };
    const parsed = parseRelease(await response.json(), currentVersion);
    if (!parsed) return { ...fallback, error: 'GitHub 发布信息不完整' };
    return parsed;
  } catch (error) {
    return { ...fallback, error: `检查失败：${String(error?.message || error || '网络不可达')}` };
  }
}

module.exports = { REPO, RELEASES_URL, API_URL, compareVersions, parseRelease, isOfficialAssetUrl, checkForUpdate };
