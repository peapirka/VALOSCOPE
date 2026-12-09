/* 一次性脚本：用本机真实数据截图「深度复盘」页，供验收与宣传使用。
 * 运行：env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron.cmd scripts/capture-deep.js --disable-gpu --no-sandbox
 * 不登录、不发网络请求、不写业务数据；只读本地 store 与 assets。 */
const { app, BrowserWindow, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'promo', 'shots');
app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const area = screen.getPrimaryDisplay().workAreaSize;
  const log = [];
  const writeLog = () => fs.writeFileSync(path.join(ROOT, 'deep-capture.log'), log.join('\n'), 'utf8');
  const win = new BrowserWindow({
    width: Math.min(1480, area.width),
    height: Math.min(1600, area.height),
    show: false,
    backgroundColor: '#090d14',
    webPreferences: {
      preload: path.join(__dirname, 'deep-capture-preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      // 截图 preload 要读本机 store 与 assets，沙箱下拿不到 node:fs，
      // 少了这一行会静默退回演示数据，截出来的图全是假的。
      sandbox: false,
      offscreen: false,
    },
  });
  const errors = [];  win.webContents.on('console-message', (...args) => {
    const event = args[0];
    const message = event && typeof event === 'object' && 'message' in event ? event.message : args[2];
    const level = event && typeof event === 'object' && 'level' in event ? event.level : args[1];
    if (level === 'error' || Number(level) >= 3) errors.push(String(message || '').slice(0, 300));
  });
  // 每次截图前再置顶一次并等一帧，避免拿到上一屏的旧帧
  const grab = async (file) => {
    win.moveTop();
    await new Promise((r) => setTimeout(r, 600));
    fs.writeFileSync(path.join(OUT, file), (await win.webContents.capturePage()).toPNG());
  };

  await win.loadFile(path.join(ROOT, 'renderer', 'index.html'));
  // show:false 的窗口不会产生新的合成帧，capturePage 会返回加载时那一帧的旧画面（
  // 之前截出来一直是总览页就是这个原因）。窗口被遮挡时系统也会暂停绘制，
  // 所以必须真的显示并置顶，才拿得到当前页面。
  win.show();
  win.setAlwaysOnTop(true);
  win.moveTop();
  await new Promise((r) => setTimeout(r, 1500));

  const info = await win.webContents.executeJavaScript(`(() => ({
    matches: document.querySelectorAll('[data-page="deep"]').length,
    pageHidden: document.querySelector('#page-deep')?.hidden,
  }))()`);
  log.push(`初始 ${JSON.stringify(info)}`);
  writeLog();

  await win.webContents.executeJavaScript(`(async () => {
    switchPage('deep');
    await new Promise((r) => setTimeout(r, 1200));
  })()`);
  const stats = await win.webContents.executeJavaScript(`(() => ({
    pageHidden: document.querySelector('#page-deep')?.hidden,
    title: document.querySelector('#pageTitle')?.textContent,
    samples: document.querySelector('#deepSamples')?.textContent,
    kpis: document.querySelectorAll('#deepContactBody .deep-kpi').length,
    deathRows: document.querySelectorAll('#deepDeathBody .deep-row').length,
    peerRows: document.querySelectorAll('#deepPeerBody .deep-peer-row').length,
    rounds: document.querySelectorAll('#deepTimeline .deep-round').length,
    findings: document.querySelectorAll('#deepDiagnosis .deep-finding').length,
    targets: document.querySelectorAll('#deepTargetBody .deep-suggest-row').length,
    height: document.querySelector('.main')?.scrollHeight,
    view: document.querySelector('.main')?.clientHeight,
  }))()`);
  log.push(`页面 ${JSON.stringify(stats)}`);
  writeLog();
  await grab('deep-top.png');

  // 四张卡片整块（含底边）再抓一张，验收底边对齐
  const grid = await win.webContents.executeJavaScript(`(() => {
    const main = document.querySelector('.main');
    const grid = document.querySelector('#page-deep .deep-grid');
    const overflow = grid.getBoundingClientRect().bottom - main.getBoundingClientRect().bottom;
    main.scrollTop = Math.max(0, main.scrollTop + overflow + 18);
    return { overflow: Math.round(overflow), scrollTop: main.scrollTop };
  })()`);
  log.push(`卡片块 ${JSON.stringify(grid)}`);
  writeLog();
  await grab('deep-cards.png');

  // 滚到下半部分（单场复盘 + 目标）再抓一张
  await win.webContents.executeJavaScript(`(() => {
    const main = document.querySelector('.main');
    const review = document.querySelector('#page-deep .deep-review');
    if (main && review) main.scrollTop = review.offsetTop - 40;
  })()`);
  await new Promise((r) => setTimeout(r, 700));
  await grab('deep-review.png');

  // 浅色主题再抓一张，检查配色（预览通道没有 saveSettings，直接调渲染层的 applyTheme）
  await win.webContents.executeJavaScript(`(async () => {
    applyTheme({ theme: 'light' });
    const main = document.querySelector('.main');
    if (main) main.scrollTop = 0;
    await new Promise((r) => setTimeout(r, 600));
  })()`);
  await new Promise((r) => setTimeout(r, 600));
  await grab('deep-light.png');

  log.push(`console errors ${JSON.stringify(errors.slice(0, 5))}`);
  log.push(`shots ${fs.readdirSync(OUT).filter((f) => f.startsWith('deep-')).join(', ')}`);
  writeLog();
  app.quit();
});
