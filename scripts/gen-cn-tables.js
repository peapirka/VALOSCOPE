/**
 * 从国服解析器源码里抽出三张字节替代表，生成 JS 模块（base64 存储，避免手抄错）
 * 源：ValorantSeededTransformHelpers.cs
 */
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync('.tmp-cn/Helpers.cs', 'utf8');

function extract(name) {
  const re = new RegExp(`SubstituteTable${name}\\s*=\\s*Convert\\.FromHexString\\(([\\s\\S]*?)\\);`);
  const m = src.match(re);
  if (!m) throw new Error('找不到表: ' + name);
  const hex = [...m[1].matchAll(/"([0-9a-fA-F]*)"/g)].map((x) => x[1]).join('');
  const buf = Buffer.from(hex, 'hex');
  if (buf.length !== 256) throw new Error(`表 ${name} 长度 ${buf.length}，应为 256`);
  // 自检：必须是 0..255 的一个排列
  const seen = new Set(buf);
  if (seen.size !== 256) throw new Error(`表 ${name} 不是排列（去重后 ${seen.size} 项）`);
  return buf;
}

const t8 = extract('8');
const t32 = extract('32');
const t64 = extract('64');

const out = `/**
 * 国服回放负载变换的字节替代表（自动从 ValorantReplayParser-CN 抽取）
 * 来源：Monesy696/ValorantReplayParser-CN，MIT License
 * 三张表均为 0..255 的排列，已校验。
 * 用 base64 存，省体积也避免转义问题。
 */

const B64_8 = '${t8.toString('base64')}';
const B64_32 = '${t32.toString('base64')}';
const B64_64 = '${t64.toString('base64')}';

function toBytes(b64) {
  const bin = typeof atob === 'function'
    ? atob(b64)
    : Buffer.from(b64, 'base64').toString('binary');
  const out = new Uint8Array(256);
  for (let i = 0; i < 256; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const SubstituteTable8 = toBytes(B64_8);
const SubstituteTable32 = toBytes(B64_32);
const SubstituteTable64 = toBytes(B64_64);

const api = { SubstituteTable8, SubstituteTable32, SubstituteTable64 };

if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') window.ValoCnTables = api;
export { SubstituteTable8, SubstituteTable32, SubstituteTable64 };
`;

fs.writeFileSync(path.resolve('core/vrf-cn-tables.js'), out, 'utf8');
console.log('已生成 core/vrf-cn-tables.js');
console.log('表长度:', t8.length, t32.length, t64.length);
console.log('前 8 字节 T8 :', [...t8.subarray(0, 8)].map((x) => x.toString(16).padStart(2, '0')).join(' '));
console.log('前 8 字节 T64:', [...t64.subarray(0, 8)].map((x) => x.toString(16).padStart(2, '0')).join(' '));
