#!/usr/bin/env bash
# 打印当前最新宣传片的本地可打开路径（实时解析，不凭记忆手写）。
# 用法：bash scripts/latest-promo.sh --plain
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIR="$ROOT/promo/v2"
for f in "VALOSCOPE-宣传片-横屏.mp4" "VALOSCOPE-宣传片-竖屏.mp4"; do
  [ -f "$DIR/$f" ] && cygpath -w "$DIR/$f"
done
