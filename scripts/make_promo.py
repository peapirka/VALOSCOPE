#!/usr/bin/env python3
"""生成 VALOSCOPE 30 秒产品介绍片。

使用真实软件截图（演示数据）逐帧合成，不依赖 AI 生成画面。
用法：python scripts/make-promo.py [ffmpeg路径] [输出mp4路径]
"""

import math
import os
import subprocess
import sys
import wave
import array

from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS_DIR = os.path.join(ROOT, "docs", "screenshots")
SMOKE_DIR = r"C:/Users/Administrator/AppData/Local/Temp/valoscope-smoke-output"
ICON = os.path.join(ROOT, "assets", "icon.png")
FONT_BD = r"C:/Windows/Fonts/msyhbd.ttc"
FONT_RG = r"C:/Windows/Fonts/msyh.ttc"

W, H, FPS = 1920, 1080, 60
OVERLAP = 24  # 0.4s 交叉淡入（60fps）
RED = (244, 70, 79, 255)
RED_DIM = (244, 70, 79, 90)
WHITE = (242, 244, 250, 255)
MUTED = (180, 188, 205, 255)
DARK = (10, 11, 16, 255)


def ease(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def smoother(t):
    """五阶平滑曲线：首尾一阶、二阶导数均为 0，转场与推镜更丝滑。"""
    t = max(0.0, min(1.0, t))
    return t * t * t * (t * (t * 6 - 15) + 10)


def font(size, bold=False):
    return ImageFont.truetype(FONT_BD if bold else FONT_RG, size)


def glow(size, color, alpha=90):
    """生成柔和径向光晕。"""
    s = 180
    g = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(g)
    for r in range(s // 2, 0, -3):
        a = int(alpha * (r / (s / 2)) ** 2 * 0.12)
        d.ellipse((s // 2 - r, s // 2 - r, s // 2 + r, s // 2 + r), fill=(color[0], color[1], color[2], a))
    g = g.filter(ImageFilter.GaussianBlur(22))
    return g.resize((size, size), Image.Resampling.LANCZOS)


def make_background(strong_glow=False):
    grad = Image.new("RGB", (1, H))
    for y in range(H):
        t = y / (H - 1)
        grad.putpixel((0, y), (int(19 - 10 * t), int(20 - 11 * t), int(28 - 15 * t)))
    bg = grad.resize((W, H)).convert("RGBA")
    g = glow(1500, RED, 130 if strong_glow else 55)
    bg.alpha_composite(g, (W - 1500, -180))
    return bg


BG = make_background(False)
BG_INTRO = make_background(True)


def load_shot(name, size):
    candidates = [
        os.path.join(SHOTS_DIR, name),
        os.path.join(SMOKE_DIR, name),
    ]
    path = next((p for p in candidates if os.path.exists(p)), None)
    if not path:
        raise FileNotFoundError(name)
    im = Image.open(path).convert("RGBA")
    # 放大 14% 留出缓慢推近（缩放）+ 平移空间
    target = (int(size[0] * 1.14), int(size[1] * 1.14))
    return im.resize(target, Image.Resampling.LANCZOS)


def rounded_shot(frame, src, xy, size, radius=16, t=0.5):
    x, y = xy
    p = smoother(t)
    # 缓慢推近：裁剪窗口从 100% 缩到 94%，画面逐渐放大 6%
    cw = int(size[0] * (1.0 - 0.06 * p))
    ch = int(size[1] * (1.0 - 0.06 * p))
    max_dx, max_dy = src.width - cw, src.height - ch
    dx = int(max_dx * p)
    dy = int(max_dy * (1 - p) * 0.6)
    cut = src.crop((dx, dy, dx + cw, dy + ch)).resize(size, Image.Resampling.LANCZOS)

    sh = Image.new("RGBA", (size[0] + 60, size[1] + 60), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle((30, 30, 30 + size[0], 30 + size[1]), radius=radius, fill=(0, 0, 0, 170))
    sh = sh.filter(ImageFilter.GaussianBlur(24))
    frame.alpha_composite(sh, (x - 30, y - 30))

    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), radius=radius, fill=255)
    frame.paste(cut, (x, y), mask)
    d = ImageDraw.Draw(frame)
    d.rounded_rectangle((x - 1, y - 1, x + size[0], y + size[1]), radius=radius, outline=(255, 255, 255, 42), width=2)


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
         lines=["八项核心指标，一眼看清状态", "表现评分 · 双趋势曲线 · 同段位参考"], size=(1180, 755), xy=(630, 165)),
    dict(kind="app", dur=4.2, img="maps.png", tag="02 / MAP INSIGHTS", title="地图分析",
         lines=["攻守胜率 · KAST · 爆头率", "每张地图单独拆解，找到真正短板"], size=(1180, 755), xy=(630, 165)),
    dict(kind="app", dur=4.0, img="smoke-drawer-wide.png", tag="03 / MATCH DETAIL", title="单局复盘",
         lines=["十人记分板 · 逐回合时间线", "宽屏详情，逐局看清每次交火"], size=(1180, 755), xy=(630, 165)),
    dict(kind="app", dur=4.2, img="career.png", tag="04 / CAREER", title="生涯档案",
         lines=["分赛幕数据 · 段位历史", "双曲线走势，看见自己的成长"], size=(1180, 755), xy=(630, 165)),
    dict(kind="app", dur=5.0, img="report.png", tag="05 / REPORT", title="分析报告",
         lines=["仅竞技模式，附分析结语", "PDF / 2x 高清图片一键导出"], size=(720, 768), xy=(900, 150)),
    dict(kind="app", dur=3.4, img="smoke-font-settings.png", tag="06 / PRIVACY", title="本地优先",
         lines=["深浅主题 · 四档字号 · 实时预览", "战绩与登录态只保存在这台电脑"], size=(1180, 755), xy=(630, 165)),
    dict(kind="outro", dur=3.8),
]


def render_intro(local):
    frame = BG_INTRO.copy()
    d = ImageDraw.Draw(frame)
    a = smoother(local / 0.7)
    b = smoother((local - 0.25) / 0.7)

    icon = Image.open(ICON).convert("RGBA")
    side = int(250 * (0.86 + 0.14 * a))
    icon = icon.resize((side, side), Image.Resampling.LANCZOS)
    mask = Image.new("L", (side, side), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, side - 1, side - 1), radius=int(side * 0.22), fill=int(255 * a))
    frame.paste(icon, (W // 2 - side // 2, 205), mask)

    f1 = font(104, True)
    spaced(d, (W // 2, 520), "VALOSCOPE", f1, (255, 255, 255, int(255 * b)), spacing=13, center=True)
    d.text((W // 2, 650), "无 畏 档 案", font=font(40), fill=(244, 246, 252, int(255 * b)), anchor="ma")
    c = smoother((local - 0.9) / 0.6)
    d.text((W // 2, 770), "把每一场对局，看得更清楚", font=font(34), fill=MUTED[:3] + (int(220 * c),), anchor="ma")
    return frame


def render_outro(local):
    frame = BG_INTRO.copy()
    d = ImageDraw.Draw(frame)
    a = smoother(local / 0.6)
    icon = Image.open(ICON).convert("RGBA").resize((150, 150), Image.Resampling.LANCZOS)
    mask = Image.new("L", (150, 150), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, 149, 149), radius=33, fill=int(255 * a))
    frame.paste(icon, (W // 2 - 75, 190), mask)

    spaced(d, (W // 2, 400), "VALOSCOPE", font(72, True), (255, 255, 255, int(255 * a)), spacing=10, center=True)
    d.text((W // 2, 495), "无畏档案 · 战绩分析", font=font(34), fill=MUTED[:3] + (int(255 * a),), anchor="ma")
    b = smoother((local - 0.5) / 0.6)
    d.text((W // 2, 620), "数据只在本机 · 隐私由你掌控", font=font(38, True), fill=(255, 255, 255, int(255 * b)), anchor="ma")
    d.text((W // 2, 710), "github.com/peapirka/VALOSCOPE", font=font(30), fill=(244, 70, 79, int(255 * b)), anchor="ma")
    d.text((W // 2, 765), "Releases 下载 · v1.9.8 · Windows x64", font=font(24), fill=MUTED[:3] + (int(200 * b),), anchor="ma")
    return frame


def render_app(shot, local):
    frame = BG.copy()
    src = load_shot(shot["img"], shot["size"])
    rounded_shot(frame, src, shot["xy"], shot["size"], t=local / shot["dur"])

    d = ImageDraw.Draw(frame)
    a = smoother(local / 0.5)
    off = int((1 - a) * 18)
    x = 92

    d.rounded_rectangle((x, 208, x + 5, 268), radius=3, fill=(244, 70, 79, int(255 * a)))
    d.text((x + 26, 204), shot["tag"], font=font(25, True), fill=(244, 70, 79, int(255 * a)))
    d.text((x, 250 + off), shot["title"], font=font(72, True), fill=(255, 255, 255, int(255 * a)))
    b = smoother((local - 0.22) / 0.55)
    for i, line in enumerate(shot["lines"]):
        d.text((x, 400 + off + i * 60), line, font=font(28), fill=MUTED[:3] + (int(255 * b),))

    d.text((92, 88), "VALOSCOPE", font=font(26, True), fill=(255, 255, 255, 210))
    d.text((92, 122), "无畏档案", font=font(18), fill=MUTED)
    return frame


def render_shot(shot):
    return [render_intro(i / FPS) if shot["kind"] == "intro"
            else render_outro(i / FPS) if shot["kind"] == "outro"
            else render_app(shot, i / FPS)
            for i in range(int(shot["dur"] * FPS))]


def make_audio(path):
    rate = 44100
    n = int(rate * 30)
    out = array.array("h", [0]) * n
    chords = [(130.81, 155.56, 196.00), (103.83, 130.81, 155.56),
              (87.31, 130.81, 174.61), (98.00, 116.54, 146.83)]
    tau = 2 * math.pi
    for i in range(n):
        t = i / rate
        fs = chords[min(3, int(t / 7.5))]
        v = 0.0
        for f in fs:
            v += math.sin(tau * f * t) * 0.28 + math.sin(tau * f * 2.003 * t) * 0.05
        v /= len(fs)
        ph = t % 0.75
        pulse = math.exp(-ph * 13) * math.sin(tau * 55 * t) * 0.10
        env = min(1.0, t / 1.2) * min(1.0, (30 - t) / 2.5)
        out[i] = int(max(-1, min(1, (v + pulse) * env * 0.45)) * 32767)
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(out.tobytes())


def main():
    ffmpeg = sys.argv[1] if len(sys.argv) > 1 else ""
    if not ffmpeg:
        try:
            import imageio_ffmpeg
            ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
        except ImportError:
            print("需要 ffmpeg 路径，或安装 imageio-ffmpeg")
            sys.exit(2)
    output = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, "docs", "VALOSCOPE-promo.mp4")
    wav = os.path.join(os.path.dirname(output), "_promo-audio.wav")
    if "--bgm" in sys.argv:
        bgm = os.path.abspath(sys.argv[sys.argv.index("--bgm") + 1])
        print("BGM 保持原速并裁剪到 30 秒...", flush=True)
        subprocess.run(
            [ffmpeg, "-y", "-i", bgm,
             "-af", "volume=0.5,afade=t=in:st=0:d=1.2,afade=t=out:st=28:d=2",
             "-t", "30", "-ar", "44100", "-ac", "1", wav],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    else:
        print("生成音轨...", flush=True)
        make_audio(wav)

    total = sum(int(s["dur"] * FPS) for s in SHOTS) - OVERLAP * (len(SHOTS) - 1)
    cmd = [ffmpeg, "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "%dx%d" % (W, H),
           "-r", str(FPS), "-i", "-", "-i", wav,
           "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p",
           "-c:a", "aac", "-b:a", "128k", "-shortest", "-movflags", "+faststart", output]
    print("逐帧合成并流式编码（%d 帧 / %dfps）..." % (total, FPS), flush=True)
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    written = 0
    prev_tail = None
    last = len(SHOTS) - 1
    try:
        for idx, shot in enumerate(SHOTS):
            frames = render_shot(shot)
            if idx == 0:
                # 首镜头尾部 OVERLAP 帧要让位给下一段转场，不写入
                stream = frames[:-OVERLAP]
            else:
                stream = []
                for k in range(OVERLAP):
                    alpha = smoother((k + 1) / OVERLAP)
                    stream.append(Image.blend(prev_tail[k], frames[k], alpha))
                # 中间镜头尾部同样让位；末镜头保留到结束
                stream.extend(frames[OVERLAP:] if idx == last else frames[OVERLAP:-OVERLAP])
            for frame in stream:
                proc.stdin.write(frame.convert("RGB").tobytes())
                written += 1
            prev_tail = frames[-OVERLAP:]
            del frames, stream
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
