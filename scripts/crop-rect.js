// 交付前目视校验用：按矩形裁切 PNG。用法：npx electron scripts/crop-rect.js <png> x y w h <out>
const { app, nativeImage } = require('electron');
const fs = require('node:fs');

app.whenReady().then(() => {
  const [src, x, y, w, h, out] = process.argv.slice(2);
  const image = nativeImage.createFromPath(src);
  const part = image.crop({ x: Number(x), y: Number(y), width: Number(w), height: Number(h) });
  fs.writeFileSync(out, part.toPNG());
  console.log(JSON.stringify({ out, from: image.getSize() }));
  app.quit();
});
