/* 一次性性能探针（渲染层）：用本机真实数据加载界面，量首屏、重绘、切页与内存。
 * 运行：env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron.cmd scripts/perf-render.js --disable-gpu --no-sandbox
 * 只读数据、不发请求、不写盘、不截图。
 * 每个函数先预热一次再计时，量的是「日常重复操作」的稳态耗时，而不是首次冷启动。 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    show: true,
    backgroundColor: '#090d14',
    webPreferences: {
      preload: path.join(__dirname, 'deep-capture-preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      offscreen: false,
    },
  });
  const errors = [];
  win.webContents.on('console-message', (...args) => {
    const event = args[0];
    const message = event && typeof event === 'object' && 'message' in event ? event.message : args[2];
    const level = event && typeof event === 'object' && 'level' in event ? event.level : args[1];
    if (level === 'error' || Number(level) >= 3) errors.push(String(message || '').slice(0, 200));
  });

  const t0 = Date.now();
  await win.loadFile(path.join(ROOT, 'renderer', 'index.html'));
  const loaded = Date.now() - t0;
  await new Promise((r) => setTimeout(r, 300));

  const report = await win.webContents.executeJavaScript(`(() => {
    const time = (fn) => { const a = performance.now(); fn(); return +(performance.now() - a).toFixed(1); };
    const steady = (fn) => { time(fn); return time(fn); };
    const out = { steadyMs: {}, pageSwitchMs: {}, nodes: 0, heapMB: null };

    switchPage('overview');
    const names = ['renderAccount','renderFilterOptions','renderOverview','renderMatches','renderDeep','renderMaps','renderAgents','renderCareer','renderDataPage','renderDataWegameCard','updateVisibility','hydrateIcons'];
    for (const n of names) {
      const f = window[n];
      out.steadyMs[n] = typeof f === 'function' ? steady(f) : 'missing';
    }
    out.steadyMs.renderAll = steady(renderAll);

    // 真实交互路径：切到某页后改筛选（会走 renderAll）
    for (const p of ['overview','matches','deep','maps','agents','career','data']) {
      switchPage(p);
      out.pageSwitchMs['filter@' + p] = time(() => { state.filters.mode = 'competitive'; renderAll(); });
      state.filters.mode = 'all'; renderAll();
    }

    switchPage('overview');
    out.pageSwitchMs['switch overview'] = steady(() => switchPage('overview'));
    for (const p of ['matches','deep','maps','agents','career','data','overview']) {
      out.pageSwitchMs['switch ' + p] = steady(() => switchPage(p));
    }

    out.nodes = document.querySelectorAll('*').length;
    if (performance.memory) out.heapMB = +(performance.memory.usedJSHeapSize / 1048576).toFixed(1);
    return out;
  })()`);

  console.log('loadFile + 首屏:', loaded, 'ms');
  console.log(JSON.stringify(report, null, 2));
  console.log('console errors:', errors.length, errors.slice(0, 3));

  win.destroy();
  app.quit();
}).catch((e) => { console.error(e); app.quit(); });
