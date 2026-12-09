// 一次性截图脚本的 preload：把本机真实数据塞进渲染层的「浏览器预览」通道，
// 这样 app.js 会走 createPreviewApi()，不需要登录、不发网络请求、也不写盘。
const { contextBridge } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const readAsset = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', file), 'utf8'));
const list = (json) => (Array.isArray(json) ? json : json.data || []);

const dataPath = path.join(process.env.APPDATA || '', 'VALOSCOPE 无畏档案', 'accounts', 'local', 'valoscope-data.json');
const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));

// 截图要跟软件启动后的样子一致：主进程启动时会补齐记分板的英雄名与阵营，
// 这里照做一遍，否则截出来还是「未知英雄」。
const { repairWegameScoreboards } = require(path.join(ROOT, 'core', 'analytics.js'));
const agentNames = new Map(list(readAsset('agents.json'))
  .filter((a) => a && a.uuid && a.displayName)
  .map((a) => [String(a.uuid), String(a.displayName)]));
if (Array.isArray(data.matches)) repairWegameScoreboards(data.matches, agentNames);

let masks = {};
try { masks = readAsset('minimap-masks.json'); } catch { /* 无遮罩也能渲染 */ }
const weapons = {};
for (const w of list(readAsset('weapons.json'))) {
  if (w && w.uuid && w.name) weapons[String(w.uuid).toLowerCase()] = String(w.name);
}

const assets = {
  maps: list(readAsset('maps.json')).map((m) => ({ ...m, minimapMask: masks[m.uuid] || null })),
  agents: list(readAsset('agents.json')),
  ranks: list(readAsset('ranks.json')),
  weapons,
};

contextBridge.exposeInMainWorld('VALOSCOPE_PREVIEW', { data, assets });
