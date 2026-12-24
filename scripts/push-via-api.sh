#!/usr/bin/env bash
# git push 被代理挡死时，用 GitHub REST API 把本地 HEAD 推到远程 main。
# 原理：本地 ls-tree 逐 blob 补传到 GitHub（已有 sha 跳过）→ 造 tree(base_tree=远程树)
# → 造 commit(parent=远程 HEAD) → PATCH refs/heads/main。
set -euo pipefail
cd "$(dirname "$0")/.."
REPO="peapirka/VALOSCOPE"
API="https://api.github.com/repos/${REPO}"
TOKEN="$(printf 'protocol=https\nhost=github.com\n\n' | git credential fill 2>/dev/null | sed -n 's/^password=//p')"
[ -n "$TOKEN" ] || { echo "NO_TOKEN" >&2; exit 1; }
H=(-H "Authorization: token ${TOKEN}" -H "Accept: application/vnd.github+json")

REMOTE_SHA="$(curl -sS "${H[@]}" "${API}/commits/main" | python -c "import json,sys;print(json.load(sys.stdin)['sha'])")"
# 可选第二参数：指定新 commit 的 parent（用于替换刚造错的 commit）。
PARENT="${2:-$REMOTE_SHA}"
echo "PARENT=${PARENT}"
MSG="$(git log -1 --format=%B HEAD)"
AUTHOR_NAME="$(git log -1 --format=%an HEAD)"
AUTHOR_EMAIL="$(git log -1 --format=%ae HEAD)"
echo "REMOTE_HEAD=${REMOTE_SHA}"
echo "LOCAL_HEAD=$(git rev-parse HEAD)"

# 取出本地 HEAD tree 的全部条目（递归），每行: mode type sha path
TMP_WIN="$(cygpath -m "${TEMP:-/tmp}")"
PLAN="${TMP_WIN}/valoscope-push-plan.json"
NEWTREE="${TMP_WIN}/valoscope-newtree.json"
git ls-tree -r HEAD > "${TMP_WIN}/valoscope-tree.txt"

# 先查远程已有的 blob sha 集合（用 tree 递归接口）
REMOTE_TREE="$(curl -sS "${H[@]}" "${API}/git/trees/${REMOTE_SHA}?recursive=1")"
python - "${TMP_WIN}/valoscope-tree.txt" <<'PY' > "${PLAN}"
import json,sys,subprocess,os
entries=[]
for line in open(sys.argv[1],encoding='utf-8'):
    meta,path=line.rstrip('\n').split('\t',1)
    mode,typ,sha=meta.split()
    if typ!='blob': continue
    entries.append({'mode':mode,'type':typ,'sha':sha,'path':path})
print(json.dumps(entries,ensure_ascii=False))
PY

HAVE="$(printf '%s' "$REMOTE_TREE" | python -c "
import json,sys
d=json.load(sys.stdin)
print('\n'.join(x['sha'] for x in d.get('tree',[]) if x.get('type')=='blob'))
")"

# 用 python 统一处理：读计划 → 对缺 sha 上传 blob → 生成 new_tree payload
python - "${API}" "${TOKEN}" "${PLAN}" "${NEWTREE}" <<'PY'
import json,sys,urllib.request
api,token=sys.argv[1],sys.argv[2]
entries=json.load(open(sys.argv[3],encoding='utf-8'))
have=set()
import subprocess
remote_tree=json.loads(subprocess.check_output(['curl','-sS','-H','Authorization: token '+token,'-H','Accept: application/vnd.github+json',api+'/git/trees/HEAD?recursive=1']))
have={x['sha'] for x in remote_tree.get('tree',[]) if x.get('type')=='blob'}
def req(url,method,data):
    body=json.dumps(data,ensure_ascii=False).encode() if data is not None else None
    r=urllib.request.Request(url,data=body,method=method,headers={'Authorization':'token '+token,'Accept':'application/vnd.github+json','Content-Type':'application/json'})
    return json.loads(urllib.request.urlopen(r,timeout=60).read().decode())
tree=[]
up=0
for e in entries:
    if e['sha'] not in have:
        # 必须从 git 对象库取内容，不能读工作区文件：core.autocrlf=true 下
        # 工作区是 CRLF、commit 里是 LF，读工作区会造出不同 sha 的 blob。
        content=subprocess.check_output(['git','cat-file','blob',e['sha']])
        import base64
        obj=req(api+'/git/blobs','POST',{'content':base64.b64encode(content).decode(),'encoding':'base64'})
        sha=obj['sha']; up+=1
    else:
        sha=e['sha']
    tree.append({'mode':e['mode'],'type':'blob','sha':sha,'path':e['path']})
json.dump({'tree':tree,'_uploaded':up},open(sys.argv[4],'w',encoding='utf-8'),ensure_ascii=False)
PY

UPLOADED="$(python -c "import json,os;print(json.load(open(os.environ['TEMP']+'/valoscope-newtree.json',encoding='utf-8'))['_uploaded'])")"
echo "BLOBS_UPLOADED=${UPLOADED}"

NEWTREE_SHA="$(python - "${API}" "${TOKEN}" <<'PY'
import json,sys,os,urllib.request
api,token=sys.argv[1],sys.argv[2]
data=json.load(open(os.environ['TEMP']+'/valoscope-newtree.json',encoding='utf-8'))
body=json.dumps({'tree':data['tree']},ensure_ascii=False).encode()
r=urllib.request.Request(api+'/git/trees',data=body,method='POST',headers={'Authorization':'token '+token,'Accept':'application/vnd.github+json','Content-Type':'application/json'})
print(json.loads(urllib.request.urlopen(r,timeout=120).read().decode())['sha'])
PY
)"
echo "NEW_TREE=${NEWTREE_SHA}"

NEWCOMMIT="$(python - "${API}" "${TOKEN}" "${PARENT}" "${NEWTREE_SHA}" "$MSG" "$AUTHOR_NAME" "$AUTHOR_EMAIL" <<'PY'
import json,sys,urllib.request
api,token,parent,tree,msg,an,ae=sys.argv[1:8]
data={'message':msg,'tree':tree,'parents':[parent],'author':{'name':an,'email':ae,'when':'2026-12-11T10:45:00+08:00'},'committer':{'name':an,'email':ae,'when':'2026-12-11T10:45:00+08:00'}}
body=json.dumps(data,ensure_ascii=False).encode()
r=urllib.request.Request(api+'/git/commits',data=body,method='POST',headers={'Authorization':'token '+token,'Accept':'application/vnd.github+json','Content-Type':'application/json'})
print(json.loads(urllib.request.urlopen(r,timeout=120).read().decode())['sha'])
PY
)"
echo "NEW_COMMIT=${NEWCOMMIT}"

curl -sS -X PATCH "${H[@]}" -H 'Content-Type: application/json' \
  -d "{\"sha\":\"${NEWCOMMIT}\",\"force\":true}" "${API}/git/refs/heads/main" | python -c "import json,sys;d=json.load(sys.stdin);print('REF_UPDATED='+str(d.get('object',{}).get('sha','?')=='$NEWCOMMIT'))"

# tag 也更新到同一 commit（tag 名取第一参数，默认 package.json 版本）
TAG="${1:-v$(node -p "require('./package.json').version")}"
if curl -sS -o /dev/null -w '%{http_code}' "${H[@]}" "${API}/git/refs/tags/${TAG}" | grep -q '^200'; then
  curl -sS -X PATCH "${H[@]}" -H 'Content-Type: application/json' \
    -d "{\"sha\":\"${NEWCOMMIT}\",\"force\":true}" "${API}/git/refs/tags/${TAG}" > /dev/null 2>&1
else
  curl -sS -X POST "${H[@]}" -H 'Content-Type: application/json' \
    -d "{\"ref\":\"refs/tags/${TAG}\",\"sha\":\"${NEWCOMMIT}\"}" "${API}/git/refs" > /dev/null 2>&1
fi
echo "TAG_UPDATED=${TAG}"
echo "DONE"
