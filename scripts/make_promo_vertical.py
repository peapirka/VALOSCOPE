#!/usr/bin/env python3
"""生成 VALOSCOPE 30 秒竖屏介绍片（1080x1920 / 60fps）。

画面全部来自软件真实截图（演示数据），逐帧渲染，不插帧、不 AI 生成。
用法：python scripts/make_promo_vertical.py [ffmpeg路径] [输出mp4路径] [--bgm 音源]
"""

import os
import subprocess
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS_DIR = os.path.join(ROOT, "docs", "screenshots")
SMOKE_DIR = r"C:/Users/Administrator/AppData/Local/Temp/valoscope-smoke-output"
ICON = os.path.join(ROOT, "assets", "icon.png")
FONT_BD = r"C:/Windows/Fonts/msyhbd.ttc"
FONT_RG = r"C:/Windows/Fonts/msyh.ttc"

W, H, FPS = 1080, 1920, 60
OVERLAP = 24  # 0.4s 交叉淡入（60fps）
RED = (244, 70, 79, 255)
WHITE = (242, 244, 250, 255)
MUTED = (180, 188, 205, 255)


def smoother(t):
    """五阶平滑曲线：首尾一阶、二阶导数均为 0。"""
    t = max(0.0, min(1.0, t))
    return t * t * t * (t * (t * 6 - 15) + 10)


def font(size, bold=False):
    return ImageFont.truetype(FONT_BD if bold else FONT_RG, size)


def glow(size, color, alpha):
    s = 180
    g = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(g)
    for r in range(s // 2, 0, -3):
        a = int(alpha * (r / (s / 2)) ** 2 * 0.12)
        d.ellipse((s // 2 - r, s // 2 - r, s // 2 + r, s // 2 + r),
                  fill=(color[0], color[1], color[2], a))
    g = g.filter(ImageFilter.GaussianBlur(22))
    return g.resize((size, size), Image.Resampling.LANCZOS)


def make_background(strong=False):
    grad = Image.new("RGB", (1, H))
    for y in range(H):
        t = y / (H - 1)
        grad.putpixel((0, y), (int(19 - 10 * t), int(20 - 11 * t), int(28 - 15 * t)))
    bg = grad.resize((W, H)).convert("RGBA")
    size = 1300
    g = glow(size, RED, 140 if strong else 60)
    bg.alpha_composite(g, (W - size + 120, -260))
    return bg


BG = make_background(False)
BG_INTRO = make_background(True)


_SHOT_CACHE = {}


def load_shot(name, size):
    key = (name, size)
    if key not in _SHOT_CACHE:
        path = next((p for p in (os.path.join(SHOTS_DIR, name), os.path.join(SMOKE_DIR, name))
                     if os.path.exists(p)), None)
        if not path:
            raise FileNotFoundError(name)
        im = Image.open(path).convert("RGBA")
        _SHOT_CACHE[key] = im.resize((int(size[0] * 1.14), int(size[1] * 1.14)),
                                     Image.Resampling.LANCZOS)
    return _SHOT_CACHE[key]


def rounded_shot(frame, src, xy, size, t, radius=16):
    x, y = xy
    p = smoother(t)
    cw = int(size[0] * (1.0 - 0.06 * p))
    ch = int(size[1] * (1.0 - 0.06 * p))
    dx = int((src.width - cw) * p)
    dy = int((src.height - ch) * (1 - p) * 0.6)
    cut = src.crop((dx, dy, dx + cw, dy + ch)).resize(size, Image.Resampling.LANCZOS)

    sh = Image.new("RGBA", (size[0] + 60, size[1] + 60), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle((30, 30, 30 + size[0], 30 + size[1]),
                                         radius=radius, fill=(0, 0, 0, 170))
    frame.alpha_composite(sh.filter(ImageFilter.GaussianBlur(24)), (x - 30, y - 30))

    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size[0] - 1, size[1] - 1),
                                           radius=radius, fill=255)
    frame.paste(cut, (x, y), mask)
    ImageDraw.Draw(frame).rounded_rectangle((x - 1, y - 1, x + size[0], y + size[1]),
                                            radius=radius, outline=(255, 255, 255, 42), width=2)


def spaced(draw, xy, text, fnt, fill, spacing=10, center=False):
    widths = [draw.textlength(c, font=fnt) for c in text]
    total = sum(widths) + spacing * (len(text) - 1)
    x = xy[0] - total / 2 if center else xy[0]
    for ch, w in zip(text, widths):
        draw.text((x, xy[1]), ch, font=fnt, fill=fill)
        x += w + spacing
    return total


SHOTS = [
    dict(kind="intro", dur=3.6),
    dict(kind="app", dur=4.6, img="overview.png", tag="01 / OVERVIEW", title="全局总览",
         lines=["八项核心指标，一眼看清状态", "表现评分 · 双趋势曲线 · 同段位参考"],
         size=(940, 600), xy=(70, 750)),
    dict(kind="app", dur=4.2, img="maps.png", tag="02 / MAP INSIGHTS", title="地图分析",
         lines=["攻守胜率 · KAST · 爆头率", "每张地图单独拆解，找到真正短板"],
         size=(940, 600), xy=(70, 750)),
    dict(kind="app", dur=4.0, img="smoke-drawer-wide.png", tag="03 / MATCH DETAIL", title="单局复盘",
         lines=["十人记分板 · 逐回合时间线", "宽屏详情，逐局看清每次交火"],
         size=(940, 600), xy=(70, 750)),
    dict(kind="app", dur=4.2, img="career.png", tag="04 / CAREER", title="生涯档案",
         lines=["分赛幕数据 · 段位历史", "双曲线走势，看见自己的成长"],
         size=(940, 600), xy=(70, 750)),
    dict(kind="app", dur=5.0, img="report.png", tag="05 / REPORT", title="分析报告",
         lines=["仅竞技模式，附分析结语", "PDF / 2x 高清图片一键导出"],
         size=(760, 810), xy=(160, 690)),
    dict(kind="app", dur=3.4, img="smoke-font-settings.png", tag="06 / PRIVACY", title="本地优先",
         lines=["深浅主题 · 四档字号 · 实时预览", "战绩与登录态只保存在这台电脑"],
         size=(940, 600), xy=(70, 750)),
    dict(kind="outro", dur=3.8),
]


def render_intro(local):
    frame = BG_INTRO.copy()
    d = ImageDraw.Draw(frame)
    a = smoother(local / 0.7)
    b = smoother((local - 0.25) / 0.7)

    icon = Image.open(ICON).convert("RGBA")
    side = int(260 * (0.86 + 0.14 * a))
    icon = icon.resize((side, side), Image.Resampling.LANCZOS)
    mask = Image.new("L", (side, side), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, side - 1, side - 1),
                                           radius=int(side * 0.22), fill=int(255 * a))
    frame.paste(icon, (W // 2 - side // 2, 550), mask)

    spaced(d, (W // 2, 950), "VALOSCOPE", font(82, True),
           (255, 255, 255, int(255 * b)), spacing=10, center=True)
    d.text((W // 2, 1060), "无 畏 档 案", font=font(38),
           fill=(244, 246, 252, int(255 * b)), anchor="ma")
    c = smoother((local - 0.9) / 0.6)
    d.text((W // 2, 1170), "把每一场对局，看得更清楚", font=font(32),
           fill=MUTED[:3] + (int(220 * c),), anchor="ma")
    return frame


def render_outro(local):
    frame = BG_INTRO.copy()
    d = ImageDraw.Draw(frame)
    a = smoother(local / 0.6)
    icon = Image.open(ICON).convert("RGBA").resize((170, 170), Image.Resampling.LANCZOS)
    mask = Image.new("L", (170, 170), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, 169, 169), radius=38, fill=int(255 * a))
    frame.paste(icon, (W // 2 - 85, 560), mask)

    spaced(d, (W // 2, 830), "VALOSCOPE", font(66, True),
           (255, 255, 255, int(255 * a)), spacing=8, center=True)
    d.text((W // 2, 925), "无畏档案 · 战绩分析", font=font(32),
           fill=MUTED[:3] + (int(255 * a),), anchor="ma")
    b = smoother((local - 0.5) / 0.6)
    d.text((W // 2, 1080), "数据只在本机 · 隐私由你掌控", font=font(36, True),
           fill=(255, 255, 255, int(255 * b)), anchor="ma")
    d.text((W // 2, 1190), "github.com/peapirka/VALOSCOPE", font=font(28),
           fill=(244, 70, 79, int(255 * b)), anchor="ma")
    d.text((W // 2, 1250), "Releases 下载 · v1.9.8", font=font(22),
           fill=MUTED[:3] + (int(200 * b),), anchor="ma")
    return frame


def render_app(shot, local):
    frame = BG.copy()
    rounded_shot(frame, load_shot(shot["img"], shot["size"]),
                 shot["xy"], shot["size"], t=local / shot["dur"])

    d = ImageDraw.Draw(frame)
    a = smoother(local / 0.5)
    off = int((1 - a) * 16)
    x = 70
    d.rounded_rectangle((x, 236, x + 5, 288), radius=3,
                        fill=(244, 70, 79, int(255 * a)))
    d.text((x + 24, 232), shot["tag"], font=font(24, True),
           fill=(244, 70, 79, int(255 * a)))
    d.text((x, 302 + off), shot["title"], font=font(72, True),
           fill=(255, 255, 255, int(255 * a)))
    b = smoother((local - 0.22) / 0.55)
    for i, line in enumerate(shot["lines"]):
        d.text((x, 440 + off + i * 52), line, font=font(27),
               fill=MUTED[:3] + (int(255 * b),))

    d.text((x, 1660), "数据只在本机 · 隐私由你掌控", font=font(26),
           fill=MUTED[:3] + (int(210 * a),))
    d.text((x, 1720), "VALOSCOPE  /  无畏档案", font=font(20),
           fill=MUTED[:3] + (int(150 * a),))
    return frame


def render_frame(shot, local):
    if shot["kind"] == "intro":
        return render_intro(local)
    if shot["kind"] == "outro":
        return render_outro(local)
    return render_app(shot, local)


def main():
    ffmpeg = sys.argv[1] if len(sys.argv) > 1 else ""
    if not ffmpeg:
        try:
            import imageio_ffmpeg
            ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
        except ImportError:
            print("需要 ffmpeg 路径，或安装 imageio-ffmpeg")
            sys.exit(2)
    output = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, "docs", "VALOSCOPE-promo-vertical.mp4")
    wav = os.path.join(os.path.dirname(output), "_promo-vertical-audio.wav")
    if "--bgm" in sys.argv:
        bgm = os.path.abspath(sys.argv[sys.argv.index("--bgm") + 1])
        print("BGM 原速裁剪到 30 秒...", flush=True)
        subprocess.run(
            [ffmpeg, "-y", "-i", bgm,
             "-af", "volume=0.5,afade=t=in:st=0:d=1.2,afade=t=out:st=28:d=2",
             "-t", "30", "-ar", "44100", "-ac", "1", wav],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    else:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        from make_promo import make_audio
        make_audio(wav)

    total = sum(int(s["dur"] * FPS) for s in SHOTS) - OVERLAP * (len(SHOTS) - 1)
    cmd = [ffmpeg, "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "%dx%d" % (W, H),
           "-r", str(FPS), "-i", "-", "-i", wav,
           "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p",
           "-c:a", "aac", "-b:a", "128k", "-shortest", "-movflags", "+faststart", output]
    print("逐帧合成并流式编码（%d 帧 / %dfps / %dx%d）..." % (total, FPS, W, H), flush=True)
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    written = 0
    prev_tail = None
    last = len(SHOTS) - 1
    try:
        for idx, shot in enumerate(SHOTS):
            n = int(shot["dur"] * FPS)
            tail = []
            for i in range(n):
                f = render_frame(shot, i / FPS)
                write = idx == last or i < n - OVERLAP
                if idx > 0 and i < OVERLAP:
                    out = Image.blend(prev_tail[i], f, smoother((i + 1) / OVERLAP))
                else:
                    out = f
                if write:
                    proc.stdin.write(out.convert("RGB").tobytes())
                    written += 1
                if i >= n - OVERLAP:
                    tail.append(f)
            prev_tail = tail
            print("  镜头 %d/%d 完成，已写入 %d/%d 帧" % (idx + 1, len(SHOTS), written, total), flush=True)
    finally:
        proc.stdin.close()
    assert written == total, "帧数不符：写入 %d，预期 %d" % (written, total)
    err = proc.stderr.read().decode("utf-8", "replace")
    code = proc.wait()
    if code != 0:
        print(err[-3000:])
        sys.exit(code)
    os.remove(wav)
    print("完成：%s（%d 帧 / %.1f 秒）" % (output, total, total / FPS))


if __name__ == "__main__":
    main()
