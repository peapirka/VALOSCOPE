#!/usr/bin/env bash
# 打印「当前最新版」的可直接打开的本地路径，供每次交付时附给用户。
#
# 用法：
#   bash scripts/latest-local.sh          # 人读格式
#   bash scripts/latest-local.sh --plain  # 只输出两行路径，便于脚本取用
#
# 判定依据：dist/v*.*.* 里语义版本最大、且 exe 真实存在的那个目录。
# 不读 package.json——打包产物可能落后于源码版本，用户要的是「能打开的那个」。

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 2

PLAIN=0
[ "${1:-}" = "--plain" ] && PLAIN=1

NEWEST="$(ls -d dist/v[0-9]* 2>/dev/null | python -c "
import os, sys
def key(p):
    v = os.path.basename(p)[1:].split('.')
    return tuple(int(x) if x.isdigit() else 0 for x in v)
cands = [p for p in os.listdir('dist') if p.startswith('v') and os.path.isdir(os.path.join('dist', p))]
cands = [c for c in cands if os.path.exists(os.path.join('dist', c, 'win-unpacked'))]
print(sorted(cands, key=key)[-1] if cands else '')
")"

if [ -z "$NEWEST" ]; then
  echo "没有找到任何打包产物目录（dist/v*/win-unpacked）。"
  exit 1
fi

VERSION="${NEWEST#v}"
PORTABLE=""
for f in "$ROOT/dist/$NEWEST/win-unpacked/"*.exe; do
  case "$(basename "$f")" in
    Uninstall*|*uninstall*) continue ;;
  esac
  PORTABLE="$f"
  break
done
SETUP="$ROOT/dist/$NEWEST/VALOSCOPE-Setup-$VERSION.exe"

if [ -z "$PORTABLE" ] || [ ! -f "$PORTABLE" ]; then
  echo "版本目录 $NEWEST 里没有可执行主程序。"
  exit 1
fi

if [ "$PLAIN" = "1" ]; then
  printf '%s\n' "$(cygpath -w "$PORTABLE" 2>/dev/null || echo "$PORTABLE")"
  [ -f "$SETUP" ] && printf '%s\n' "$(cygpath -w "$SETUP" 2>/dev/null || echo "$SETUP")"
  exit 0
fi

human() { python -c "import os,sys;n=os.path.getsize(sys.argv[1]);print('%.1f MB'%(n/1024/1024))" "$1"; }
win() { cygpath -w "$1" 2>/dev/null || echo "$1"; }

echo "最新版本：v$VERSION"
echo "免安装主程序（双击即用）："
echo "  $(win "$PORTABLE")"
echo "  $(human "$PORTABLE")"
if [ -f "$SETUP" ]; then
  echo "安装包："
  echo "  $(win "$SETUP")"
  echo "  $(human "$SETUP")"
else
  echo "安装包：该版本目录下没有 Setup.exe"
fi
