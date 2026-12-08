// 生成 64×64 小地图轮廓遮罩，并按 maps.json 的 orientation 旋转到与热力点同一坐标系。
// 遮罩只用于过滤落在白色空白区域外的坐标，不参与统计。
// 原始方向的遮罩保存在 minimap-masks-base.json；minimap-masks.json 始终是旋转后的结果，
// 这样重复运行不会二次旋转。
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const N = 64;

function rotateMask(mask, orientation) {
  if (orientation === 'none' || !orientation) return mask;
  const rows = [];
  for (let r = 0; r < N; r += 1) {
    let line = '';
    for (let c = 0; c < N; c += 1) {
      let sr = r;
      let sc = c;
      if (orientation === 'cw') { sr = N - 1 - c; sc = r; }
      else if (orientation === 'ccw') { sr = c; sc = N - 1 - r; }
      else if (orientation === 'r180') { sr = N - 1 - r; sc = N - 1 - c; }
      line += mask[sr][sc];
    }
    rows.push(line);
  }
  return rows;
}

function main() {
  const mapsFile = path.join(ROOT, 'assets', 'maps.json');
  const payload = JSON.parse(fs.readFileSync(mapsFile, 'utf8'));
  const maskFile = path.join(ROOT, 'assets', 'minimap-masks.json');
  const baseFile = path.join(ROOT, 'assets', 'minimap-masks-base.json');
  const current = JSON.parse(fs.readFileSync(maskFile, 'utf8'));
  let base = current;
  if (fs.existsSync(baseFile)) base = JSON.parse(fs.readFileSync(baseFile, 'utf8'));
  else fs.writeFileSync(baseFile, JSON.stringify(current), 'utf8');

  const next = {};
  let changed = 0;
  for (const map of payload.data) {
    if (!map.uuid || !base[map.uuid]) continue;
    const rotated = rotateMask(base[map.uuid], map.orientation || 'none');
    next[map.uuid] = rotated;
    if (current[map.uuid] && rotated.join('') !== current[map.uuid].join('')) changed += 1;
  }
  fs.writeFileSync(maskFile, JSON.stringify(next), 'utf8');
  console.log(`masks written: ${Object.keys(next).length}, changed ${changed}`);
}

main();
