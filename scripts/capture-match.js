/* 一次性脚本：用本机真实数据截图「对战记录详情」的十人记分板，供验收使用。
 * 运行：env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron.cmd scripts/capture-match.js --disable-gpu --no-sandbox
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
  const writeLog = () => fs.writeFileSync(path.join(ROOT, 'match-capture.log'), log.join('\n'), 'utf8');
  const win = new BrowserWindow({
    width: Math.min(1480, area.width),
    height: Math.min(1600, area.height),
    show: false,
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
    if (level === 'error' || Number(level) >= 3 || String(message).includes('渲染失败')) errors.push(String(message || '').slice(0, 300));
  });
  const grab = async (file) => {
    win.moveTop();
    await new Promise((r) => setTimeout(r, 600));
    fs.writeFileSync(path.join(OUT, file), (await win.webContents.capturePage()).toPNG());
  };

  await win.loadFile(path.join(ROOT, 'renderer', 'index.html'));
  win.show();
  win.setAlwaysOnTop(true);
  win.moveTop();
  await new Promise((r) => setTimeout(r, 1500));

  const opened = await win.webContents.executeJavaScript(`(async () => {
    document.querySelector('[data-page="matches"]')?.click();
    await new Promise((r) => setTimeout(r, 900));
    // 挑一场十人齐全、队伍能分出两组的对局；旧格式（12 人、队伍是 uuid）不拿来验收。
    const matches = (window.VALOSCOPE_PREVIEW?.data?.matches) || [];
    const good = matches.find((m) => Array.isArray(m.scoreboard) && m.scoreboard.length === 10
      && new Set(m.scoreboard.map((p) => p.team)).size === 2
      && (Number(m.roundsWon) || 0) + (Number(m.roundsLost) || 0) >= 13);
    let row = null;
    for (let page = 0; page < 12 && good; page += 1) {
      row = Array.from(document.querySelectorAll('#allMatchesTable [data-match]'))
        .find((el) => el.dataset.match === good.id) || null;
      if (row) break;
      document.querySelector('[data-page-number="' + (page + 2) + '"]')?.click();
      await new Promise((r) => setTimeout(r, 500));
    }
    row?.click();
    await new Promise((r) => setTimeout(r, 1600));
    const body = document.querySelector('#scoreboardBody');
    const table = body?.querySelector('.scoreboard-table');
    const agents = table ? Array.from(table.querySelectorAll('tbody tr')).map((tr) => ({
      hero: tr.querySelector('.agent-cell span')?.textContent || '',
      team: tr.children[2]?.textContent || '',
      self: tr.classList.contains('is-self'),
    })) : [];
    return { row: Boolean(row), table: Boolean(table), agents };
  })()`);
  log.push(`打开详情 ${JSON.stringify(opened)}`);

  // 让记分板整表进入视口：抽屉是独立滚动容器，滚它自己而不是 .main。
  const scrolled = await win.webContents.executeJavaScript(`(() => {
    const body = document.querySelector('#scoreboardBody');
    const table = body?.querySelector('.scoreboard-table');
    if (!table) return { ok: false };
    table.scrollIntoView({ block: 'center' });
    return { ok: true, top: Math.round(table.getBoundingClientRect().top) };
  })()`);
  log.push(`滚动 ${JSON.stringify(scrolled)}`);
  await grab('match-scoreboard.png');
  log.push(`错误 ${JSON.stringify(errors)}`);
  writeLog();
  app.exit(0);
}).catch((error) => {
  try { fs.writeFileSync(path.join(ROOT, 'match-capture.log'), `失败：${error.stack || error.message}`, 'utf8'); } catch { /* 忽略 */ }
  app.exit(1);
});
