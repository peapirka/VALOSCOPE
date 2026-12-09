/* 一次性脚本：用本地真实对局数据生成一份报告 PNG 示例图。
 * 运行：env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron.cmd scripts/render-real-report.js
 * 不走登录、不发网络请求，只读 %APPDATA%/VALOSCOPE 无畏档案/accounts/local/valoscope-data.json。 */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
global.window = {};
const A = require(path.join(ROOT, 'core', 'analytics.js'));
require(path.join(ROOT, 'renderer', 'report.js'));

function loadAssets() {
  const assetDir = path.join(ROOT, 'assets');
  const read = (file) => JSON.parse(fs.readFileSync(path.join(assetDir, file), 'utf8'));
  let masks = {};
  try { masks = read('minimap-masks.json'); } catch { /* 无遮罩也能渲染 */ }
  const weaponsJson = read('weapons.json');
  const weapons = {};
  for (const w of (Array.isArray(weaponsJson) ? weaponsJson : weaponsJson.data) || []) {
    if (w && w.uuid && w.name) weapons[String(w.uuid).toLowerCase()] = String(w.name);
  }
  return {
    maps: read('maps.json').data.map((m) => ({ ...m, minimapMask: masks[m.uuid] || null })),
    agents: read('agents.json').data,
    ranks: read('ranks.json').data,
    weapons,
  };
}

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const dataPath = path.join(app.getPath('appData'), 'VALOSCOPE 无畏档案', 'accounts', 'local', 'valoscope-data.json');
  const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
  const matches = data.matches || [];
  console.log('本地对局', matches.length, '段位', data.profile?.rankTier);
  if (!matches.length) { console.error('本地没有对局数据'); app.quit(); return; }

  const assets = loadAssets();
  const html = window.ValoReport.buildReport(data, assets, { days: 180 });
  const assetDir = path.join(ROOT, 'assets');
  const inlined = html.replace(/ASSET:\/\/(maps|agents|ranks|brand)\/([A-Za-z0-9_.-]+)/g, (match, kind, file) => {
    const safe = String(file).replace(/[^A-Za-z0-9_.-]/g, '');
    const full = path.join(assetDir, kind, safe);
    if (fs.existsSync(full)) return 'file:///' + full.replace(/\\/g, '/');
    return 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
  });
  const tmpHtml = path.join(app.getPath('temp'), `valoscope-sample-${Date.now()}.html`);
  fs.writeFileSync(tmpHtml, inlined, 'utf8');

  const BASE_W = 1200;
  const win = new BrowserWindow({
    width: BASE_W, height: 1700, show: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true, offscreen: false, deviceScaleFactor: 2 },
  });
  await win.loadURL('file:///' + tmpHtml.replace(/\\/g, '/'), { waitUntil: 'load' });
  await new Promise((r) => setTimeout(r, 400));
  const cssHeight = await win.webContents.executeJavaScript('Math.max(document.body.scrollHeight, document.documentElement.scrollHeight)');
  await win.setContentSize(BASE_W, Math.min(Math.max(cssHeight, 800), 30000));
  await new Promise((r) => setTimeout(r, 300));
  const image = await win.webContents.capturePage();
  const outDir = path.join(ROOT, 'promo', 'shots');
  fs.mkdirSync(outDir, { recursive: true });
  const pngPath = path.join(outDir, 'report-sample-real.png');
  fs.writeFileSync(pngPath, image.toPNG());
  console.log('已输出', pngPath, image.getSize());
  win.destroy();
  try { fs.unlinkSync(tmpHtml); } catch { /* ignore */ }
  app.quit();
}).catch((err) => { console.error(err); app.quit(); });
