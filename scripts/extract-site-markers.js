#!/usr/bin/env node
/* 从官方 displayIcon PNG 提取黄色部署区（spike site）像素质心。
   纯 Node 实现（zlib 解 PNG），不依赖 Pillow。输出 assets/site-markers.json。
   用法：node scripts/extract-site-markers.js                */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const ROOT = path.dirname(__dirname);
const MAPS = path.join(ROOT, 'assets', 'maps.json');
const MINIMAPS = path.join(ROOT, 'assets', 'minimaps');
const OUT = path.join(ROOT, 'assets', 'site-markers.json');

function decodePNG(file) {
  const b = fs.readFileSync(file);
  let off = 8, W = 0, H = 0; const idat = [];
  while (off < b.length) {
    const len = b.readUInt32BE(off), type = b.slice(off + 4, off + 8).toString('ascii');
    if (type === 'IHDR') { W = b.readUInt32BE(off + 8); H = b.readUInt32BE(off + 12); }
    if (type === 'IDAT') idat.push(b.slice(off + 8, off + 8 + len));
    off += 12 + len;
    if (type === 'IEND') break;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = 4, stride = W * bpp;
  const px = Buffer.alloc(H * stride);
  let p = 0;
  for (let y = 0; y < H; y++) {
    const f = raw[p++];
    for (let x = 0; x < stride; x++) {
      const v = raw[p++];
      const a = x >= bpp ? px[y * stride + x - bpp] : 0;
      const bb = y > 0 ? px[(y - 1) * stride + x] : 0;
      const c = (x >= bpp && y > 0) ? px[(y - 1) * stride + x - bpp] : 0;
      let val;
      if (f === 0) val = v;
      else if (f === 1) val = v + a;
      else if (f === 2) val = v + bb;
      else if (f === 3) val = v + ((a + bb) >> 1);
      else { const pa = Math.abs(bb - c), pb = Math.abs(a - c), pc = Math.abs(a + bb - 2 * c); const pr = (pa <= pb && pa <= pc) ? a : (pb <= pc ? bb : c); val = v + pr; }
      px[y * stride + x] = val & 255;
    }
  }
  return { W, H, px };
}

// 官方 displayIcon 上部署区是橄榄黄 [151,151,115]。按颜色连通域提取质心。
function siteMarkers(file) {
  const { W, H, px } = decodePNG(file);
  const yellow = Buffer.alloc(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, r = px[i], g = px[i + 1], b = px[i + 2], a = px[i + 3];
    if (a > 200 && r > 130 && g > 130 && b < 140 && Math.abs(r - g) < 28 && (r - b) > 22) yellow[y * W + x] = 1;
  }
  const seen = Buffer.alloc(W * H); const comps = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!yellow[y * W + x] || seen[y * W + x]) continue;
    let n = 0, sx = 0, sy = 0; const q = [[x, y]]; seen[y * W + x] = 1;
    while (q.length) {
      const [cx, cy] = q.pop(); n++; sx += cx; sy += cy;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        if (yellow[ny * W + nx] && !seen[ny * W + nx]) { seen[ny * W + nx] = 1; q.push([nx, ny]); }
      }
    }
    if (n > 1500) comps.push({ n, x: +(sx / n / W).toFixed(5), y: +(sy / n / H).toFixed(5) });
  }
  // 合并靠得很近的连通域（同一包点被墙线切块），按面积加权
  const merged = [];
  for (const c of comps.sort((a, b) => b.n - a.n)) {
    const near = merged.find((m) => Math.hypot(m.x - c.x, m.y - c.y) < 0.06);
    if (near) { const t = near.n + c.n; near.x = +((near.x * near.n + c.x * c.n) / t).toFixed(5); near.y = +((near.y * near.n + c.y * c.n) / t).toFixed(5); near.n = t; }
    else merged.push({ ...c });
  }
  return merged.sort((a, b) => a.y - b.y || a.x - b.x).map((m) => ({ x: m.x, y: m.y }));
}

const maps = JSON.parse(fs.readFileSync(MAPS, 'utf8')).data || [];
const out = {};
for (const m of maps) {
  const f = path.join(MINIMAPS, (m.uuid || '') + '.png');
  if (!m.uuid || !fs.existsSync(f)) continue;
  const sites = siteMarkers(f);
  if (sites.length) { out[m.uuid] = sites; console.log((m.displayName || m.uuid).padEnd(10), sites.map((s) => `(${s.x},${s.y})`).join(' ')); }
}
fs.writeFileSync(OUT, JSON.stringify({ note: '官方 displayIcon 黄色部署区像素质心（base 坐标系），由 scripts/extract-site-markers.js 提取，运行时只读。', maps: out }, null, 2));
console.log('\n写入', OUT, '共', Object.keys(out).length, '张图');
