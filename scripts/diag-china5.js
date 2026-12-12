/**
 * 国服 .vrf 第五层诊断：跨版本梯度对比
 * 看 13.06 → 13.11 是「逐步变差」还是「某个版本断崖」
 */
import fs from 'node:fs';
import path from 'node:path';
import * as mod from '@windowsedd/valo-replay-parser';

const dir = process.argv[2];
const files = process.argv.slice(3);
if (!dir || !files.length) {
  console.log('用法: node scripts/diag-china5.js "<demos 目录>" <file1.vrf> [file2.vrf ...]');
  process.exit(1);
}

const printable = (s) => typeof s === 'string' && s.length >= 2 && /^[\x20-\x7e]{2,}$/.test(s);

function stringsOf(obj, out, depth = 0) {
  if (!obj || depth > 2) return;
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'string') out.push([k, v]);
    else if (v && typeof v === 'object' && !Array.isArray(v)) stringsOf(v, out, depth + 1);
  }
}

for (const f of files) {
  const p = path.join(dir, f);
  let out, err = null;
  try {
    out = mod.parseReplayForApp(new Uint8Array(fs.readFileSync(p)), { mode: mod.ParseMode.Full });
  } catch (e) {
    err = e.message;
  }
  const h = out?.replay?.Header || {};
  const branch = (h.Branch || '').split('+').pop() || '?';
  const recs = out?.exportRecords || [];
  const types = {};
  for (const r of recs) types[r.type] = (types[r.type] || 0) + 1;
  const strs = [];
  for (const r of recs) for (const fld of r.fields || []) if (typeof fld.Value === 'string') strs.push(fld.Value);
  const readable = strs.filter(printable).length;
  console.log(
    [f.slice(0, 8), branch, (out?.channelOpens || []).length + ' ch', recs.length + ' exp',
     (out?.movement || []).length + ' move', `${readable}/${strs.length} 可读串`,
     err ? 'ERR:' + err.slice(0, 40) : ''].join(' | ')
  );
  const top = Object.entries(types).sort((a, b) => b[1] - a[1]).slice(0, 4);
  if (top.length) console.log('         ' + top.map(([k, v]) => `${k}×${v}`).join(', '));
  if (strs.length) console.log('         字符串样例: ' + strs.slice(0, 4).map((s) => JSON.stringify(String(s).slice(0, 24))).join(' '));
}
