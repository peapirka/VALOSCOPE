#!/usr/bin/env bash
# 把 GitHub 已发布版本的安装包同步到夸克网盘固定文件夹。
#
# 用法：
#   bash scripts/sync-quark.sh              # 同步 package.json 里的当前版本
#   bash scripts/sync-quark.sh 1.30.7       # 同步指定版本
#   bash scripts/sync-quark.sh --check      # 只检查网盘里是否已有该版本，不传
#
# 固定的分享链接（文件夹分享，内容随文件夹更新，链接不变）：
#   https://pan.quark.cn/s/8c65e1162960
#
# 依赖：夸克网盘 skill 的 CLI（node scripts/quark-drive.cjs）

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
QUARK_DIR="${QUARK_DIR:-C:/Users/Administrator/.workbuddy/skills/quarkclouddrive}"
CLI="$QUARK_DIR/scripts/quark-drive.cjs"
FOLDER_FID="${QUARK_FOLDER_FID:-4ced583fea7641e69179a33c2534380b}"
SHARE_URL="https://pan.quark.cn/s/8c65e1162960"
SESSION_INPUT="把最新版本上传到夸克网盘，保持分享链接不变"
SESSION_ID="$(date +%s)-$RANDOM"

CHECK_ONLY=0
VERSION=""
for arg in "$@"; do
  case "$arg" in
    --check) CHECK_ONLY=1 ;;
    *) VERSION="$arg" ;;
  esac
done

if [ -z "$VERSION" ]; then
  VERSION="$(python -c "import json,sys;print(json.load(open(sys.argv[1],encoding='utf-8'))['version'])" "$ROOT/package.json")"
fi

EXE="$ROOT/dist/v$VERSION/VALOSCOPE-Setup-$VERSION.exe"
if [ ! -f "$EXE" ]; then
  echo "找不到安装包：$EXE"
  echo "先跑打包：npm run build"
  exit 1
fi

if [ ! -f "$CLI" ]; then
  echo "找不到夸克网盘 CLI：$CLI"
  echo "先执行：bash \"$QUARK_DIR/scripts/install.sh\""
  exit 1
fi

run_cli() {
  ( cd "$QUARK_DIR" && node scripts/quark-drive.cjs "$@" \
      --session-input "$SESSION_INPUT" --session-id "$SESSION_ID" )
}

echo "== 目标版本 v$VERSION =="
echo "安装包：$EXE ($(stat -c %s "$EXE") 字节)"

# 读网盘文件夹现有文件，判断该版本是否已存在
# 临时目录统一转成 Windows 路径：Git Bash 的 /tmp 与原生 node/python 不共享
TMP_WIN="$(cygpath -m "${TEMP:-/tmp}")"
TMP_OUT="$TMP_WIN/qd-sync-$$.txt"
run_cli share-detail --url "$SHARE_URL" --pdir-fid "$FOLDER_FID" > "$TMP_OUT" 2>/dev/null || true
python - "$TMP_OUT" "$VERSION" <<'PY'
import json, sys
raw = open(sys.argv[1], 'rb').read().decode('utf-8', 'replace')
version = sys.argv[2]
names = []
for line in raw.splitlines():
    line = line.strip()
    if not line.startswith('{'):
        continue
    try:
        d = json.loads(line)
    except Exception:
        continue
    if d.get('type') != 'result':
        continue
    for f in d.get('data', {}).get('files', []):
        names.append(f.get('filename') or '')
print("网盘现有 %d 项：" % len(names))
for n in names:
    print("  -", n)
print("EXISTS=%s" % ('1' if any(version in n and n.endswith('.exe') for n in names) else '0'))
PY
rm -f "$TMP_OUT" 2>/dev/null || true

if [ "$CHECK_ONLY" = "1" ]; then
  echo ""
  echo "== 顺带验证分享链接（只读，不改动）=="
  bash "$ROOT/scripts/check-quark-link.sh" --dry || true
  echo "仅检查模式，未上传。"
  exit 0
fi

# 上传安装包
echo "== 上传安装包 =="
run_cli upload --file-path "$EXE" --parent-fid "$FOLDER_FID"

# 生成纯文本更新日志一并上传（有对应 Release 正文时）
BODY="$ROOT/dist/release-body-v${VERSION//./}.md"
if [ ! -f "$BODY" ]; then
  BODY="$ROOT/dist/v$VERSION/release-body.md"
fi
if [ -f "$BODY" ]; then
  NOTES="$TMP_WIN/更新日志 v$VERSION.txt"
  python - "$BODY" "$NOTES" <<'PY'
import pathlib, re, sys
src = pathlib.Path(sys.argv[1]).read_text(encoding='utf-8')
txt = re.sub(r'^#{1,6}\s*', '', src, flags=re.M).replace('**', '')
pathlib.Path(sys.argv[2]).write_text(txt, encoding='utf-8')
print("更新日志已生成：", sys.argv[2])
PY
  echo "== 上传更新日志 =="
  run_cli upload --file-path "$NOTES" --parent-fid "$FOLDER_FID"
else
  echo "未找到 v$VERSION 的更新日志正文，跳过。"
fi

echo ""
echo "== 验证分享链接 =="
# 每次同步后都验一次链接：链接是用户唯一入口，传完却打不开等于没发。
# 失效时该脚本会自动重建分享并回写代码（需要重新打包才体现在界面上）。
bash "$ROOT/scripts/check-quark-link.sh" || {
  echo ""
  echo "警告：分享链接校验未通过，见上方输出。"
}

echo ""
echo "== 完成 =="
echo "固定分享链接（永久有效，下次发版不变）："
echo "  $SHARE_URL"
