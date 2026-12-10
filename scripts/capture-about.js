/* 一次性脚本：截图「关于」页并体检两张卡片的等高与夸克入口。
 * 运行：env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/capture-about.js --disable-gpu --no-sandbox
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
  const win = new BrowserWindow({
    width: Math.min(1480, area.width),
    height: Math.min(1000, area.height),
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
    if (level === 'error' || Number(level) >= 3) errors.push(String(message || '').slice(0, 300));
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

  await win.webContents.executeJavaScript(`
    (async () => {
      const nav = document.querySelector('[data-page="about"]');
      if (nav) nav.click();
      await new Promise(r => setTimeout(r, 500));
    })()
  `);
  await new Promise((r) => setTimeout(r, 800));

  const audit = await win.webContents.executeJavaScript(`(() => {
    const cards = [...document.querySelectorAll('.about-card')];
    const box = (el) => el ? el.getBoundingClientRect() : null;
    const alt = document.querySelector('#quarkDownloadLink');
    const actions = document.querySelector('.about-actions');
    const c0 = box(cards[0]), c1 = box(cards[1]);
    return {
      pageHidden: document.querySelector('#page-about')?.hidden,
      cardCount: cards.length,
      cardHeights: cards.map(c => Math.round(c.getBoundingClientRect().height)),
      cardBottoms: cards.map(c => Math.round(c.getBoundingClientRect().bottom)),
      heightDiff: c0 && c1 ? Math.round(Math.abs(c0.height - c1.height)) : null,
      bottomDiff: c0 && c1 ? Math.round(Math.abs(c0.bottom - c1.bottom)) : null,
      quark: alt ? {
        present: true,
        visible: alt.getBoundingClientRect().height > 0,
        href: alt.getAttribute('href'),
        text: alt.textContent.trim(),
        height: Math.round(alt.getBoundingClientRect().height),
      } : { present: false },
      actionsBottomFromCardBottom: actions && cards[0]
        ? Math.round(cards[0].getBoundingClientRect().bottom - actions.getBoundingClientRect().bottom)
        : null,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);

  await grab('about-1307.png');

  // 浅色主题下同一块内容是否仍然清晰可读
  await win.webContents.executeJavaScript(`document.body.classList.add('theme-light')`);
  await new Promise((r) => setTimeout(r, 500));
  const lightAudit = await win.webContents.executeJavaScript(`(() => {
    const alt = document.querySelector('#quarkDownloadLink');
    const cs = alt ? getComputedStyle(alt) : null;
    return alt ? {
      borderColor: cs.borderTopColor, color: cs.color, urlColor: getComputedStyle(alt.querySelector('.about-alt-url')).color,
    } : null;
  })()`);
  await grab('about-1307-light.png');
  await win.webContents.executeJavaScript(`document.body.classList.remove('theme-light')`);

  // 顺带量一下窄屏（单列）是否还把 URL 撑破
  win.setSize(900, 900);
  await new Promise((r) => setTimeout(r, 700));
  const narrow = await win.webContents.executeJavaScript(`(() => {
    const alt = document.querySelector('#quarkDownloadLink');
    return {
      altOverflow: alt ? alt.scrollWidth - alt.clientWidth : null,
      docOverflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);

  console.log('AUDIT ' + JSON.stringify(audit));
  console.log('LIGHT ' + JSON.stringify(lightAudit));
  console.log('NARROW ' + JSON.stringify(narrow));
  console.log('ERRORS ' + JSON.stringify(errors));
  app.exit(0);
});
