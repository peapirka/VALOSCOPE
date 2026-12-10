#!/usr/bin/env bash
# 发布 GitHub Release（本机没有 gh，push 代理不通时同样可用）。
# 用法：bash scripts/release-gh.sh            # 取 package.json 版本
#      bash scripts/release-gh.sh 1.30.8
# 约定：正文 dist/release-body-v<ver 去点>.md，安装包 dist/v<ver>/VALOSCOPE-Setup-<ver>.exe
set -euo pipefail
cd "$(dirname "$0")/.."

VER="${1:-$(node -p "require('./package.json').version")}"
TAG="v${VER}"
FLAT="${VER//./}"
BODY="dist/release-body-v${FLAT}.md"
ASSET="dist/${TAG}/VALOSCOPE-Setup-${VER}.exe"
REPO="peapirka/VALOSCOPE"
API="https://api.github.com/repos/${REPO}"

[ -f "$BODY" ] || { echo "MISSING body: $BODY" >&2; exit 1; }
[ -f "$ASSET" ] || { echo "MISSING asset: $ASSET" >&2; exit 1; }

TOKEN="$(printf 'protocol=https\nhost=github.com\n\n' | git credential fill 2>/dev/null | sed -n 's/^password=//p')"
[ -n "$TOKEN" ] || { echo "NO token from git credential" >&2; exit 1; }

json_field() { python -c "import json,sys;print(json.load(sys.stdin).get('$1',''))"; }

PAYLOAD="$(python - "$TAG" "$BODY" <<'PY'
import json, sys
tag, body_path = sys.argv[1], sys.argv[2]
body = open(body_path, encoding='utf-8').read()
# prerelease:false + make_latest:"true" 必须在创建时就带上，事后 PATCH 不会改 latest 指向
print(json.dumps({'tag_name': tag, 'name': tag, 'body': body,
                  'prerelease': False, 'make_latest': 'true'}, ensure_ascii=False))
PY
)"

RESP="$(curl -sS -X POST -H "Authorization: token ${TOKEN}" -H "Accept: application/vnd.github+json" \
  -H "Content-Type: application/json" -d "$PAYLOAD" "${API}/releases")"
RID="$(printf '%s' "$RESP" | json_field id)"

if [ -z "$RID" ]; then
  echo "CREATE failed, trying existing tag ${TAG}" >&2
  printf '%s\n' "$RESP" | head -c 400 >&2
  RID="$(curl -sS -H "Authorization: token ${TOKEN}" -H "Accept: application/vnd.github+json" \
    "${API}/releases/tags/${TAG}" | json_field id)"
  [ -n "$RID" ] || { echo "NO release id for ${TAG}" >&2; exit 1; }
  # 已存在则更新正文并强制重新指向 latest
  curl -sS -X PATCH -H "Authorization: token ${TOKEN}" -H "Accept: application/vnd.github+json" \
    -H "Content-Type: application/json" -d "$PAYLOAD" "${API}/releases/${RID}" > /dev/null
fi

echo "RELEASE_ID=${RID}"

# 同名产物已存在会 422，视为成功（内容已随上次上传）
if curl -sS -H "Authorization: token ${TOKEN}" -H "Accept: application/vnd.github+json" \
  "${API}/releases/${RID}/assets" | python -c "
import json,sys,os
name=os.path.basename('${ASSET}')
print('FOUND' if any(a['name']==name for a in json.load(sys.stdin)) else 'ABSENT')
" | grep -q FOUND; then
  echo "ASSET_ALREADY_PRESENT=$(basename "$ASSET")"
else
  echo "UPLOADING $(basename "$ASSET") $(stat -c %s "$ASSET" 2>/dev/null || echo '?') bytes"
  UP="$(curl -sS --max-time 1800 -X POST \
    -H "Authorization: token ${TOKEN}" -H "Accept: application/vnd.github+json" \
    -H "Content-Type: application/octet-stream" \
    --data-binary "@${ASSET}" \
    "https://uploads.github.com/repos/${REPO}/releases/${RID}/assets?name=$(basename "$ASSET")")"
  echo "UPLOAD_STATE=$(printf '%s' "$UP" | json_field state)"
fi

LATEST="$(curl -sS -H "Authorization: token ${TOKEN}" -H "Accept: application/vnd.github+json" \
  "${API}/releases/latest" | json_field tag_name)"
echo "LATEST_TAG=${LATEST}"
echo "URL=https://github.com/${REPO}/releases/tag/${TAG}"
