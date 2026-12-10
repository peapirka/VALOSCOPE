#!/usr/bin/env bash
# 验证夸克网盘固定分享链接是否还能正常打开；失效则自动重建链接并回写到代码里。
#
# 用法：
#   bash scripts/check-quark-link.sh          # 验证；失效时自动重建并改代码
#   bash scripts/check-quark-link.sh --dry    # 只验证，失效也不改任何文件
#
# 判断「可用」的三条硬条件：
#   1) share-detail 返回 code=0（链接能被服务端解析）
#   2) share_info.status=1（分享处于正常状态，非取消/封禁）
#   3) expired_at 晚于当前时间 且 文件数 >= 1（不是空壳文件夹）
#
# 链接失效时的处置：对同一文件夹重新建「公开 + 永久」分享，拿到新地址后回写到
#   scripts/sync-quark.sh 的 SHARE_URL / 注释
#   renderer/index.html  的 #quarkDownloadLink href 与可见网址
#   main.js              冒烟断言里的地址（否则冒烟会直接挂）
# 回写后需要重新打包才会体现在界面上，脚本会明确提示。

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
QUARK_DIR="${QUARK_DIR:-C:/Users/Administrator/.workbuddy/skills/quarkclouddrive}"
FOLDER_FID="${QUARK_FOLDER_FID:-4ced583fea7641e69179a33c2534380b}"
SHARE_URL="${QUARK_SHARE_URL:-https://pan.quark.cn/s/8c65e1162960}"
SESSION_INPUT="验证夸克网盘分享链接是否可用"
SESSION_ID="$(date +%s)-$RANDOM"

DRY=0
for arg in "$@"; do
  case "$arg" in
    --dry) DRY=1 ;;
  esac
done

TMP_WIN="$(cygpath -m "${TEMP:-/tmp}")"
TMP_OUT="$TMP_WIN/qd-linkcheck-$$.txt"

cd "$QUARK_DIR" || { echo "找不到夸克网盘目录：$QUARK_DIR"; exit 2; }

node scripts/quark-drive.cjs share-detail --url "$SHARE_URL" --pdir-fid "$FOLDER_FID" \
  --session-input "$SESSION_INPUT" --session-id "$SESSION_ID" > "$TMP_OUT" 2>/dev/null

VERDICT="$(python - "$TMP_OUT" "$SHARE_URL" <<'PY'
import json, sys, time

raw = open(sys.argv[1], 'rb').read().decode('utf-8', 'replace')
url = sys.argv[2]
code, status, expired, count, names = None, None, None, 0, []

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
    code = d.get('code')
    data = d.get('data') or {}
    si = data.get('share_info') or {}
    status = si.get('status', status)
    expired = si.get('expired_at', expired)
    count = data.get('file_count') or si.get('all_file_num') or count
    for f in data.get('files') or []:
        names.append(f.get('filename') or '')

now_ms = int(time.time() * 1000)
problems = []
if code != 0:
    problems.append('接口返回 code=%s' % code)
if status not in (1, '1', None):
    problems.append('分享状态异常 status=%s' % status)
if expired is not None and str(expired).isdigit() and int(expired) < now_ms:
    problems.append('链接已过期 expired_at=%s' % expired)
if not count:
    problems.append('文件夹为空或读不到文件列表')

print('SHARE_URL=%s' % url)
print('CODE=%s' % code)
print('STATUS=%s' % status)
print('EXPIRED_AT=%s' % expired)
print('FILE_COUNT=%s' % count)
for n in names:
    print('  FILE=%s' % n)
print('VERDICT=%s' % ('OK' if not problems else 'BROKEN'))
if problems:
    print('PROBLEM=%s' % '; '.join(problems))
PY
)"

echo "$VERDICT"

if echo "$VERDICT" | grep -q "^VERDICT=OK$"; then
  echo ""
  echo "LINK_OK $SHARE_URL"
  rm -f "$TMP_OUT" 2>/dev/null || true
  exit 0
fi

echo ""
echo "链接不可用，需要重建。"
if [ "$DRY" = "1" ]; then
  echo "DRY_RUN 已跳过重建与回写。"
  rm -f "$TMP_OUT" 2>/dev/null || true
  exit 1
fi

# 对同一文件夹重建公开永久分享
NEW_OUT="$TMP_WIN/qd-newshare-$$.txt"
node scripts/quark-drive.cjs share "$FOLDER_FID" --title "VALOSCOPE 无畏档案 · 最新版" \
  --url-type 1 --expired-type 1 \
  --session-input "重建夸克网盘分享链接" --session-id "$SESSION_ID" > "$NEW_OUT" 2>/dev/null

NEW_URL="$(python - "$NEW_OUT" <<'PY'
import json, sys
raw = open(sys.argv[1], 'rb').read().decode('utf-8', 'replace')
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
    if d.get('code') == 0:
        u = (d.get('data') or {}).get('share_url')
        if u:
            print(u)
            break
PY
)"

rm -f "$TMP_OUT" "$NEW_OUT" 2>/dev/null || true

if [ -z "$NEW_URL" ]; then
  echo "LINK_FAIL 重建分享也失败了，需要人工到夸克 App 里检查文件夹是否还在。"
  exit 1
fi

echo "新链接：$NEW_URL"

# 回写到代码：脚本常量、界面入口、冒烟断言
python - "$ROOT" "$SHARE_URL" "$NEW_URL" <<'PY'
import pathlib, re, sys

root, old, new = pathlib.Path(sys.argv[1]), sys.argv[2], sys.argv[3]
old_id = old.rsplit('/', 1)[-1]
new_id = new.rsplit('/', 1)[-1]

targets = ['scripts/sync-quark.sh', 'renderer/index.html', 'main.js']
for rel in targets:
    p = root / rel
    if not p.exists():
        continue
    s = p.read_text(encoding='utf-8')
    before = s
    s = s.replace(old, new)
    s = s.replace('pan.quark.cn/s/' + old_id, 'pan.quark.cn/s/' + new_id)
    if s != before:
        p.write_text(s, encoding='utf-8')
        print('  已回写:', rel)
PY

echo ""
echo "LINK_ROTATED $NEW_URL"
echo "注意：界面里的入口要重新打包（npm run build）才会变，源码已改好。"
