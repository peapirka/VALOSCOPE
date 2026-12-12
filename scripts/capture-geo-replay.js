/* 一次性验收脚本：把「几何口径」的真实分析结果灌进回放页，真渲染一遍，
 * 抓错误 + 截图。不登录、不发网络请求，只读 promo/tmp/geo-view.json。
 * 运行：env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron.cmd scripts/capture-geo-replay.js --disable-gpu --no-sandbox
 */
const { app, BrowserWindow, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'promo', 'shots');
app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const area = screen.getPrimaryDisplay().workAreaSize;
  const win = new BrowserWindow({
    width: Math.min(1400, area.width),
    height: Math.min(1500, area.height),
    show: false,
    backgroundColor: '#090d14',
    webPreferences: { preload: path.join(__dirname, 'deep-capture-preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: false },
  });
  const errors = [];
  win.webContents.on('console-message', (...args) => {
    const ev = args[0];
    const message = ev && typeof ev === 'object' && 'message' in ev ? ev.message : args[2];
    const level = ev && typeof ev === 'object' && 'level' in ev ? ev.level : args[1];
    if (level === 'error' || Number(level) >= 3) errors.push(String(message || '').slice(0, 300));
  });
  await win.loadFile(path.join(ROOT, 'renderer', 'index.html'));
  win.show();
  win.setAlwaysOnTop(true);
  await new Promise((r) => setTimeout(r, 1200));

  const view = JSON.parse(fs.readFileSync(path.join(ROOT, 'promo', 'tmp', 'geo-view.json'), 'utf8'));
  const payload = JSON.stringify(view);
  const res = await win.webContents.executeJavaScript(`(() => {
    try {
      const v = ${payload};
      state.replay = state.replay || {};
      state.replay.view = v;
      state.replay.loading = false;
      state.replay.error = '';
      state.replay.needSelf = false;
      state.replay.vitals = { version: '13.09', branch: 'release-china-13.09', moves: v.samples.moves, withView: v.samples.moves, rounds: v.rounds.length, mapName: '隐世修所', timestamp: '' };
      if (typeof switchPage === 'function') switchPage('replay');
      renderReplay();
      if (typeof switchPage === 'function') switchPage('replay');
      const rows = document.querySelectorAll('#replayRounds .replay-round-row').length;
      const metrics = document.querySelectorAll('#replayMetrics .metric-row, #replayMetrics [class*="metric-row"]').length;
      const shotRows = document.querySelectorAll('#replayShots .replay-shot, #replayShots tr, #replayShots [class*="shot-row"]').length;
      const head = (document.querySelector('#briefHeadline') || {}).textContent || '';
      const score = (document.querySelector('#briefScore') || {}).textContent || '';
      const empty = (document.querySelector('#replayEmpty') || {}).hidden;
      const recRows = document.querySelectorAll('#replayRecent').length;
      return { ok: true, rows, metrics, shotRows, head: head.slice(0, 80), score: score.slice(0, 60), emptyHidden: empty, recRows };
    } catch (e) { return { ok: false, error: String(e && e.stack || e).slice(0, 400) }; }
  })()`);
  console.log('RENDER', JSON.stringify(res));
  await win.webContents.executeJavaScript("switchPage('replay'); 1");
  await new Promise((r) => setTimeout(r, 900));
  fs.writeFileSync(path.join(OUT, 'real-replay-geo.png'), (await win.webContents.capturePage()).toPNG());
  // 滚到指标表再补一张，用户一眼能看到数
  await win.webContents.executeJavaScript("document.querySelector('#replayMetrics')?.scrollIntoView({block:'start'}); 1");
  await new Promise((r) => setTimeout(r, 500));
  fs.writeFileSync(path.join(OUT, 'real-replay-geo-metrics.png'), (await win.webContents.capturePage()).toPNG());
  // 攻防两段复盘：对齐战绩之后这两块才有真实回合，必须留一张证据
  await win.webContents.executeJavaScript("document.querySelector('#replaySides')?.scrollIntoView({block:'start'}); 1");
  await new Promise((r) => setTimeout(r, 500));
  fs.writeFileSync(path.join(OUT, 'real-replay-geo-sides.png'), (await win.webContents.capturePage()).toPNG());
  // 回合列表：胜负与攻防列
  await win.webContents.executeJavaScript("document.querySelector('#replayRounds')?.scrollIntoView({block:'start'}); 1");
  await new Promise((r) => setTimeout(r, 500));
  fs.writeFileSync(path.join(OUT, 'real-replay-geo-rounds.png'), (await win.webContents.capturePage()).toPNG());
  console.log('ERRORS', JSON.stringify(errors.slice(0, 8)));
  app.exit(0);
});
