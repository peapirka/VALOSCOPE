// 交付前目视校验用：把导出报告长图切成 N 段，便于逐段看图核对版面。
// 用法：env -u ELECTRON_RUN_AS_NODE npx electron scripts/crop-report.js <png> [段数]
const { app, nativeImage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

app.whenReady().then(() => {
  const src = process.argv[2] || path.join(app.getPath('temp'), 'valoscope-smoke-output', 'smoke-report.png');
  const pieces = Math.max(1, Number(process.argv[3]) || 5);
  const image = nativeImage.createFromPath(src);
  const { width, height } = image.getSize();
  const dir = path.dirname(src);
  for (let i = 0; i < pieces; i += 1) {
    const top = Math.round((height / pieces) * i);
    const bottom = Math.round((height / pieces) * (i + 1));
    const part = image.crop({ x: 0, y: top, width, height: bottom - top });
    fs.writeFileSync(path.join(dir, `report-slice-${i}.png`), part.toPNG());
  }
  console.log(JSON.stringify({ src, width, height, pieces }));
  app.quit();
});
