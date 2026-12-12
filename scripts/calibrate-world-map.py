#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""为每张地图标定「游戏世界坐标 → 小地图像素」的变换。

为什么需要标定：
    官方 valorant-api 的每张图只给 scale（xMultiplier / yMultiplier）和
    scaleToAdd，但那套常量对应的是 API 自己的世界原点；国服回放里的角色坐标
    原点与之不同（实测同一张图差半个象限），所以只靠 scale 会把整片点云推到图外。
    朝向也不统一：小地图 PNG 相对官方坐标系是转了 90° 的。

怎么标定（不靠猜）：
    1. 用官方 callouts —— 它们是 28 个「这个坐标一定在地图上」的真值点；
    2. 用官方 scale 把它们投到 0..1；
    3. 在 8 种二面体朝向 × 平移网格上穷举，取「落在小地图可走区域（PNG alpha>0）
       的点最多」的那组；
    4. 打分留在输出里（calloutHit / calloutTotal），低于阈值的图不写标定，
       渲染层会退回「不铺底图」的保守画法，不硬凑。

输出：assets/world-calib.json（纯数据，运行时只读不算）
"""
import json
import os
import sys

try:
    from PIL import Image
except ImportError:
    sys.exit('需要 Pillow：python -m pip install pillow')

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MAPS = os.path.join(ROOT, 'assets', 'maps.json')
OUT = os.path.join(ROOT, 'assets', 'world-calib.json')

GRID = 120          # 遮罩采样网格
STEP = 0.02         # 平移搜索步长
REACH = 6           # 平移局部细化半径（步数）
WIDE = 10           # 二次搜索时的平移半径（步数）
SCALES = (0.9, 0.95, 1.0, 1.05, 1.1)  # 二次搜索时的各轴缩放候选
MIN_RATE = 0.85     # callout 命中率低于这个就不写标定

TRANSFORMS = {
    'none': lambda u, v: (u, v),
    'r180': lambda u, v: (1 - u, 1 - v),
    'cw': lambda u, v: (v, 1 - u),
    'ccw': lambda u, v: (1 - v, u),
    'mirrorX': lambda u, v: (1 - u, v),
    'mirrorY': lambda u, v: (u, 1 - v),
    'transpose': lambda u, v: (v, u),
    'antitranspose': lambda u, v: (1 - v, 1 - u),
}


def load_mask(uuid):
    path = os.path.join(ROOT, 'assets', 'minimaps', uuid + '.png')
    if not os.path.exists(path):
        return None
    img = Image.open(path).convert('RGBA')
    px = img.load()
    w, h = img.size
    grid = []
    for i in range(GRID):
        row = []
        for j in range(GRID):
            x = min(w - 1, int((j + 0.5) / GRID * w))
            y = min(h - 1, int((i + 0.5) / GRID * h))
            row.append(px[x, y][3] > 0)
        grid.append(row)
    return grid


def on_floor(grid, dx, dy):
    ix = int(dx * GRID)
    iy = int(dy * GRID)
    if 0 <= ix < GRID and 0 <= iy < GRID and grid[iy][ix]:
        return 1
    return 0


def centroid(grid):
    n = 0
    sx = 0.0
    sy = 0.0
    for i in range(GRID):
        for j in range(GRID):
            if grid[i][j]:
                n += 1
                sx += (j + 0.5) / GRID
                sy += (i + 0.5) / GRID
    if not n:
        return 0.5, 0.5
    return sx / n, sy / n


def calibrate(row, grid):
    callouts = row.get('callouts') or []
    points = []
    for c in callouts:
        loc = c.get('location') or {}
        try:
            points.append((float(loc['x']), float(loc['y'])))
        except (KeyError, TypeError, ValueError):
            continue
    if len(points) < 5:
        return None
    xm = float(row['xMultiplier'])
    ym = float(row['yMultiplier'])
    xa = float(row['xScalarToAdd'])
    ya = float(row['yScalarToAdd'])
    cx, cy = centroid(grid)
    total = len(points)

    def score(name, sx, sy, tx, ty):
        fn = TRANSFORMS[name]
        hit = 0
        for x, y in points:
            p = fn(x * xm + xa, y * ym + ya)
            hit += on_floor(grid, p[0] * sx + tx, p[1] * sy + ty)
        return hit

    def search(names, scales, reach):
        best = None
        for name in names:
            fn = TRANSFORMS[name]
            mapped = [fn(x * xm + xa, y * ym + ya) for x, y in points]
            mx = sum(p[0] for p in mapped) / total
            my = sum(p[1] for p in mapped) / total
            for sx in scales:
                for sy in scales:
                    # 以「质心对齐到地图质心」为起点，避免在错误象限里空转
                    base_x = cx - mx * sx
                    base_y = cy - my * sy
                    for i in range(-reach, reach + 1):
                        for j in range(-reach, reach + 1):
                            tx = base_x + i * STEP
                            ty = base_y + j * STEP
                            hit = sum(
                                on_floor(grid, p[0] * sx + tx, p[1] * sy + ty)
                                for p in mapped
                            )
                            if best is None or hit > best['hit']:
                                best = {
                                    'hit': hit, 'orientation': name,
                                    'scaleX': round(sx, 3), 'scaleY': round(sy, 3),
                                    'offsetX': round(tx, 4), 'offsetY': round(ty, 4),
                                }
        return best

    # 第一轮：按官方 scale、只搜朝向与平移（覆盖绝大多数图）
    best = search(TRANSFORMS.keys(), (1.0,), REACH)
    # 第二轮：官方 scale 有偏差的图（小地图按非等比拉伸导出），补搜各轴缩放。
    # 必须遍历全部朝向 —— 缩放变了，最优朝向也会跟着变（深海明珠就是转 90° 才对）。
    if best is None or best['hit'] / total < 0.95:
        wide = search(TRANSFORMS.keys(), SCALES, WIDE)
        if wide and (best is None or wide['hit'] > best['hit']):
            best = wide
    if best is None:
        return None
    return {
        'orientation': best['orientation'],
        'scaleX': best['scaleX'],
        'scaleY': best['scaleY'],
        'offsetX': best['offsetX'],
        'offsetY': best['offsetY'],
        'calloutHit': best['hit'],
        'calloutTotal': total,
        'rate': round(best['hit'] / total, 3),
    }


def main():
    with open(MAPS, encoding='utf-8') as fh:
        rows = json.load(fh).get('data') or []
    out = {}
    skipped = []
    for row in rows:
        uuid = row.get('uuid')
        name = row.get('displayName') or uuid
        if not uuid:
            continue
        grid = load_mask(uuid)
        if grid is None:
            skipped.append(f'{name}: 缺小地图素材')
            continue
        calib = calibrate(row, grid)
        if not calib:
            skipped.append(f'{name}: 没有可用 callouts')
            continue
        if calib['rate'] < MIN_RATE:
            skipped.append(f"{name}: callout 命中率 {calib['rate']:.0%} < {MIN_RATE:.0%}（朝向/素材对不上，宁可不铺底图）")
            continue
        out[uuid] = dict(calib, name=name)
        print(f"{name:10s} {calib['orientation']:14s} 平移({calib['offsetX']:+.3f},{calib['offsetY']:+.3f}) "
              f"callout {calib['calloutHit']}/{calib['calloutTotal']} = {calib['rate']:.0%}")

    payload = {
        'note': '每张图的世界坐标→小地图变换，由官方 callouts 与小地图 alpha 拟合得出；运行时只读不算。',
        'method': 'official-scale → 8 rotations × translation grid → max callouts on walkable area',
        'minRate': MIN_RATE,
        'maps': out,
    }
    with open(OUT, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=1)
    print(f'\n写入 {OUT}：{len(out)} 张图')
    for line in skipped:
        print('  跳过', line)


if __name__ == '__main__':
    main()
