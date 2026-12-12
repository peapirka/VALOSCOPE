/**
 * 国服 .vrf 负载反混淆变换（China 13.x）
 *
 * 来源：Monesy696/ValorantReplayParser-CN（MIT License），逐版本按 C# 源码移植：
 *   VersionedTransforms/ValorantSeededTransformChina13_05.cs
 *   VersionedTransforms/ValorantSeededTransformChina13_09.cs
 *   VersionedTransforms/ValorantSeededTransformChina13_10.cs
 *   VersionedTransforms/ValorantSeededTransformChina13_11.cs
 * 上游 michel-giehl/ValorantReplayParser 只带国际版 12.10/12.11，
 * 国服分支 release-china-* 每一版都换过运算顺序。
 *
 * 四个版本的差异全部集中在「一轮怎么解码」，其余（PRNG 初始化、状态推进、
 * 末字节掩码）只是常数不同：
 *   13.05  纯加减 + 循环移位，不查表
 *   13.09  按位反转 + 取反 + 字节替代表
 *   13.10  相邻位交换 + 逐字节位反转，不查表
 *   13.11  取反/加减/查表混合（最早移植的那版）
 *
 * 用法：
 *   const out = applyChinaTransform(payload, bitCount, seed, branch)
 * 返回新的 Uint8Array（不改原数组）；认不出的分支返回 null，由调用方回退。
 */

const MASK64 = 0xffffffffffffffffn;
const MULT = 0x2545f4914f6cdd1dn;

const u32 = (x) => x >>> 0;
const u64 = (x) => x & MASK64;

function rotr64(v, n) {
  n = ((n % 64) + 64) % 64;
  v = u64(v);
  if (n === 0) return v;
  const b = BigInt(n);
  return u64((v >> b) | (v << (64n - b)));
}

function rotl64(v, n) {
  n = ((n % 64) + 64) % 64;
  v = u64(v);
  if (n === 0) return v;
  const b = BigInt(n);
  return u64((v << b) | (v >> (64n - b)));
}

function rotr32(x, n) {
  n &= 31;
  x = u32(x);
  if (n === 0) return x;
  return u32((x >>> n) | (x << (32 - n)));
}

function rotl32(x, n) {
  n &= 31;
  x = u32(x);
  if (n === 0) return x;
  return u32((x << n) | (x >>> (32 - n)));
}

function rotl8(x, n) {
  n &= 7;
  x &= 0xff;
  if (n === 0) return x;
  return ((x << n) | (x >>> (8 - n))) & 0xff;
}

function rotr8(x, n) {
  n &= 7;
  x &= 0xff;
  if (n === 0) return x;
  return ((x >>> n) | (x << (8 - n))) & 0xff;
}

function swapAdjacent64(v) {
  v = u64(v);
  return u64(((v & 0x5555555555555555n) << 1n) | ((v >> 1n) & 0x5555555555555555n));
}

function swapAdjacent32(x) {
  x = u32(x);
  return u32(((x & 0x55555555) << 1) | ((x >>> 1) & 0x55555555));
}

function swapAdjacent8(x) {
  x &= 0xff;
  return (((x & 0x55) << 1) | ((x >>> 1) & 0x55)) & 0xff;
}

// 按位宽 width 交换相邻两块（C# 的 SwapWide）
function swapWide64(v, mask, width) {
  v = u64(v);
  const m = BigInt(mask);
  const w = BigInt(width);
  return u64((((v & m) << w) | ((v >> w) & m)));
}

function swapWide32(x, mask, width) {
  x = u32(x);
  return u32((((x & mask) << width) | ((x >>> width) & mask)));
}

function swapWide8(x, mask, width) {
  x &= 0xff;
  return ((((x & mask) << width) | ((x >>> width) & mask))) & 0xff;
}

function subst64(v, table) {
  let out = 0n;
  for (let i = 0; i < 8; i++) {
    const byte = Number((v >> BigInt(i * 8)) & 0xffn);
    out |= BigInt(table[byte]) << BigInt(i * 8);
  }
  return u64(out);
}

function subst32(x, table) {
  x = u32(x);
  return u32(
    table[x & 0xff] |
    (table[(x >>> 8) & 0xff] << 8) |
    (table[(x >>> 16) & 0xff] << 16) |
    (table[(x >>> 24) & 0xff] << 24)
  );
}

// 64 位按位反转，但省掉最后那次 16 位交换（13.09 专有，别当普通反转用）
function rev64No16Swap(v) {
  v = u64(v);
  v = u64(((v & 0x5555555555555555n) << 1n) | ((v >> 1n) & 0x5555555555555555n));
  v = u64(((v & 0x3333333333333333n) << 2n) | ((v >> 2n) & 0x3333333333333333n));
  v = u64(((v & 0x0f0f0f0f0f0f0f0fn) << 4n) | ((v >> 4n) & 0x0f0f0f0f0f0f0f0fn));
  v = u64(((v & 0x00ff00ff00ff00ffn) << 8n) | ((v >> 8n) & 0x00ff00ff00ff00ffn));
  return u64((v << 32n) | (v >> 32n));
}

function rev32(x) {
  x = u32(x);
  x = u32(((x & 0x55555555) << 1) | ((x >>> 1) & 0x55555555));
  x = u32(((x & 0x33333333) << 2) | ((x >>> 2) & 0x33333333));
  x = u32(((x & 0x0f0f0f0f) << 4) | ((x >>> 4) & 0x0f0f0f0f));
  x = u32(((x & 0x00ff00ff) << 8) | ((x >>> 8) & 0x00ff00ff));
  return u32((x << 16) | (x >>> 16));
}

function rev8(x) {
  x &= 0xff;
  x = ((x & 0x55) << 1) | ((x >>> 1) & 0x55);
  x = ((x & 0x33) << 2) | ((x >>> 2) & 0x33);
  return ((x & 0x0f) << 4) | ((x >>> 4) & 0x0f);
}

const byteOf = (state, k) => Math.imul(state, k) & 0xff;

// ---- PRNG 初始化（四版同形，只换常数）----
function initPrngA(seed, addend, offset) {
  const seedPlus = u32(seed + addend);
  const mixed = u32((((seedPlus >>> 15) ^ seedPlus) >>> 12) ^ u32((seed + offset) << 25) ^ seedPlus);
  return u64(BigInt(mixed) * MULT);
}

function initPrngB(seed) {
  const mixed = u32((((seed >>> 15) ^ seed) >>> 12) ^ u32(seed << 25) ^ seed);
  return u64(BigInt(mixed) * MULT);
}

/** 状态推进：返回 { state, streamByte }，同时更新 a/b */
function advance(s) {
  const sum = u64(s.a + s.b);
  s.b = s.b ^ s.a;
  s.a = u64(rotr64(s.a, 9) ^ u64(s.b << 14n) ^ s.b);
  s.b = rotl64(s.b, 36);
  s.state = u32(Number(sum >> 32n));
  s.streamByte = s.state & 0xff;
}

// ---- China 13.11 ----
function cn11Decode64(value, state, T64) {
  let v = u64(value);
  v = u64(v ^ (MASK64 ^ BigInt(rotr32(state, 8))));
  v = u64(v - BigInt(rotr32(state, 7)));
  v = rotl64(v, (rotr32(state, 6) % 63) + 1);
  v = u64(v + BigInt(rotr32(state, 5)));
  v = subst64(v, T64);
  v = u64(v - BigInt(rotr32(state, 3)));
  v = u64(v ^ (MASK64 ^ BigInt(rotr32(state, 2))));
  return swapAdjacent64(v);
}

function cn11Decode32(value, state, T32) {
  let v = u32(value);
  v = u32(v ^ rotl32(state, 8));
  v = u32(v - rotl32(state, 7));
  v = rotl32(v, (rotl32(state, 6) % 31) + 1);
  v = u32(v + rotl32(state, 5));
  v = subst32(v, T32);
  v = u32(v - rotl32(state, 3));
  v = u32(v ^ rotl32(state, 2));
  return swapAdjacent32(v);
}

function cn11Decode8(value, state, T8) {
  let v = value & 0xff;
  v = (v ^ byteOf(state, 214358881)) & 0xff;
  v = (v - byteOf(state, 19487171)) & 0xff;
  v = rotl8(v, (u32(Math.imul(state, 1771561)) % 7) + 1);
  v = (v + byteOf(state, 161051)) & 0xff;
  v = T8[v];
  v = (v - byteOf(state, 1331)) & 0xff;
  v = (v ^ byteOf(state, 121)) & 0xff;
  return swapAdjacent8(v);
}

// ---- China 13.09：按位反转 + 取反 + 查表 ----
function cn09Decode64(value, state, T64) {
  let v = u64(value + BigInt(rotr32(state, 6)));
  v = rev64No16Swap(v);
  v = u64(v - BigInt(rotr32(state, 4)));
  v = u64(~rev64No16Swap(v));
  return subst64(v, T64);
}

function cn09Decode32(value, state, T32) {
  let v = u32(value + rotl32(state, 6));
  v = rev32(v);
  v = u32(v - rotl32(state, 4));
  v = u32(~rev32(v));
  return subst32(v, T32);
}

function cn09Decode8(value, state, T8) {
  let v = (value + byteOf(state, 0x1b0829)) & 0xff;
  v = rev8(v);
  v = (v - byteOf(state, 0x3931)) & 0xff;
  v = (~rev8(v)) & 0xff;
  return T8[v];
}

// ---- China 13.10：相邻位交换 + 逐字节位反转，不查表 ----
function cn10Decode64(value, state) {
  let v = u64(value);
  v = rotr64(v, (rotr32(state, 7) % 63) + 1);
  v = u64(swapAdjacent64(v) - BigInt(rotr32(state, 5)));
  v = swapAdjacent64(v);
  v = swapWide64(v, 0x3333333333333333n, 2);
  v = swapWide64(v, 0x0f0f0f0f0f0f0f0fn, 4);
  v = swapWide64(v, 0x00ff00ff00ff00ffn, 8);
  return u64(rotl64(v, 32) - BigInt(rotr32(state, 3)));
}

function cn10Decode32(value, state) {
  let v = u32(value);
  v = rotr32(v, (rotl32(state, 7) % 31) + 1);
  v = u32(swapAdjacent32(v) - rotl32(state, 5));
  v = swapAdjacent32(v);
  v = swapWide32(v, 0x33333333, 2);
  v = swapWide32(v, 0x0f0f0f0f, 4);
  v = swapWide32(v, 0x00ff00ff, 8);
  return u32(rotl32(v, 16) - rotl32(state, 3));
}

function cn10Decode8(value, state) {
  let v = value & 0xff;
  v = rotr8(v, (u32(Math.imul(state, 19487171)) % 7) + 1);
  v = (swapAdjacent8(v) - byteOf(state, 161051)) & 0xff;
  v = swapAdjacent8(v);
  v = swapWide8(v, 0x33, 2);
  v = swapWide8(v, 0x0f, 4);
  return (v - byteOf(state, 1331)) & 0xff;
}

// ---- China 13.05：纯加减 + 循环移位，不查表 ----
function cn05Decode64(value, state) {
  const ror1 = rotr32(state, 1);
  const ror2 = rotr32(state, 2);
  const ror4 = rotr32(state, 4);
  const ror6 = rotr32(state, 6);
  const ror7 = rotr32(state, 7);
  const ror8 = rotr32(state, 8);
  let v = u64(value + BigInt(ror8));
  v = rotl64(v, (ror6 % 63) + 1);
  v = rotr64(v, (ror7 % 63) + 1);
  v = rotl64(v, (ror4 % 63) + 1);
  v = rotr64(v, (ror2 % 63) + 1);
  return u64(v - BigInt(ror1));
}

function cn05Decode32(value, state) {
  const rol1 = rotl32(state, 1);
  const rol2 = rotl32(state, 2);
  const rol4 = rotl32(state, 4);
  const rol6 = rotl32(state, 6);
  const rol7 = rotl32(state, 7);
  const rol8 = rotl32(state, 8);
  let v = u32(value + rol8);
  v = rotl32(v, (rol6 % 31) + 1);
  v = rotr32(v, (rol7 % 31) + 1);
  v = rotl32(v, (rol4 % 31) + 1);
  v = rotr32(v, (rol2 % 31) + 1);
  return u32(v - rol1);
}

function cn05Decode8(value, state) {
  let v = value & 0xff;
  v = (v + byteOf(state, 0x0cc6db61)) & 0xff;
  v = rotl8(v, (u32(Math.imul(state, 0x1b0829)) % 7) + 1);
  v = rotr8(v, (u32(Math.imul(state, 0x12959c3)) % 7) + 1);
  v = rotl8(v, (u32(Math.imul(state, 0x3931)) % 7) + 1);
  v = rotr8(v, (u32(Math.imul(state, 0x79)) % 7) + 1);
  return (v - byteOf(state, 0x0b)) & 0xff;
}

// ---- 国际版 13.06 / 13.08（先只作候选：国服同期分支是否复用它们，靠真实回放实测）----
function i06Decode64(value, state, T64) {
  let v = swapAdjacent64(value);
  v = u64(v ^ (MASK64 ^ BigInt(rotr32(state, 7))));
  v = rev64No16Swap(swapAdjacent64(v));
  v = subst64(v, T64);
  v = u64(BigInt(rotr32(state, 2)) + (MASK64 ^ v));
  return subst64(v, T64);
}

function i06Decode32(value, state, T32) {
  let v = u32(rotl32(state, 7) ^ swapAdjacent32(value));
  v = rev32(swapAdjacent32(v));
  v = subst32(v, T32);
  v = u32((~v) + rotl32(state, 2));
  return subst32(v, T32);
}

function i06Decode8(value, state, T8) {
  // 上游这里先转有符号字节再乘，照抄：无符号乘会差一个符号位
  const stateByte = (((state & 0xff) << 24) >> 24);
  const sb = (stateByte * 0x79) & 0xff;
  let v = (swapAdjacent8(value) ^ ((sb * 0x1b) & 0xff)) & 0xff;
  v = rev8(v);
  v = T8[swapAdjacent8(v)];
  return T8[(~v + sb) & 0xff];
}

function i08Decode64(value, state, T64) {
  let v = u64(value + BigInt(rotr32(state, 8)));
  v = rev64No16Swap(v);
  v = rotl64(v, (rotr32(state, 6) % 63) + 1);
  v = subst64(v, T64);
  v = rotr64(v, (rotr32(state, 4) % 63) + 1);
  v = subst64(v, T64);
  v = subst64(v, T64);
  return rev64No16Swap(v);
}

function i08Decode32(value, state, T32) {
  let v = u32(value + rotl32(state, 8));
  v = rev32(v);
  v = rotl32(v, (rotl32(state, 6) % 31) + 1);
  v = subst32(v, T32);
  v = rotr32(v, (rotl32(state, 4) % 31) + 1);
  v = subst32(v, T32);
  v = subst32(v, T32);
  return rev32(v);
}

function i08Decode8(value, state, T8) {
  const mix6 = u32(Math.imul(state, 0x1b0829));
  const mix4 = u32(Math.imul(state, 0x3931));
  let v = (value + ((mix6 * 0x79) & 0xff)) & 0xff;
  v = rev8(v);
  v = rotl8(v, (mix6 % 7) + 1);
  v = T8[v];
  v = rotr8(v, (mix4 % 7) + 1);
  v = T8[v];
  v = T8[v];
  return rev8(v);
}

// ---- 版本登记 ----
// seedAddend / seedOffset / tailXor 三件套逐版本不同；13.06 与 13.08 的上游没有单独
// 实现，先用同一套常数在真实回放上实测，能解出来才登记（见 scripts/probe-cn-versions.js）。
const CN05 = { seedAddend: 0xf67761c9, seedOffset: 0xc9, tailXor: 0xc9 };
const CN09 = { seedAddend: 0x350f7d3f, seedOffset: 0x3f, tailXor: 0x3f };
const CN10 = { seedAddend: 0x6ed99667, seedOffset: 103, tailXor: 103 };
const CN11 = { seedAddend: 0x801d636c, seedOffset: 0x6c, tailXor: 0x6c };

const SUPPORTED = {
  '13.05': { ...CN05, d64: cn05Decode64, d32: cn05Decode32, d8: cn05Decode8 },
  '13.09': { ...CN09, d64: cn09Decode64, d32: cn09Decode32, d8: cn09Decode8 },
  '13.10': { ...CN10, d64: cn10Decode64, d32: cn10Decode32, d8: cn10Decode8 },
  '13.11': { ...CN11, d64: cn11Decode64, d32: cn11Decode32, d8: cn11Decode8 },
};

// 诊断用：把「解码族」与「常数三件套」拆开，方便在真实回放上试
// 「某版用的是另一族的算法」这种组合（scripts/probe-cn-versions.js 在用）。
// 线上路径只走 SUPPORTED，不读这两个表。
const DECODER_FAMILIES = {
  '05': { d64: cn05Decode64, d32: cn05Decode32, d8: cn05Decode8 },
  '09': { d64: cn09Decode64, d32: cn09Decode32, d8: cn09Decode8 },
  '10': { d64: cn10Decode64, d32: cn10Decode32, d8: cn10Decode8 },
  '11': { d64: cn11Decode64, d32: cn11Decode32, d8: cn11Decode8 },
  i06: { d64: i06Decode64, d32: i06Decode32, d8: i06Decode8 },
  i08: { d64: i08Decode64, d32: i08Decode32, d8: i08Decode8 },
};
const CONSTANT_SETS = {
  '05': CN05,
  '09': CN09,
  '10': CN10,
  '11': CN11,
  // 国际版 13.06：SeedAddend 0xe974593c，InitASeedAddend 0x3c，TailXor 0x3c
  i06: { seedAddend: 0xe974593c, seedOffset: 0x3c, tailXor: 0x3c },
  // 国际版 13.08：SeedAddend 0x3c17a9fa，InitASeedAddend -6，TailXor 0xfa
  i08: { seedAddend: 0x3c17a9fa, seedOffset: 0xfffffffa, tailXor: 0xfa },
};

// ---- 通用驱动 ----
const TABLES = () => {
  if (typeof module !== 'undefined' && module.exports) return require('./vrf-cn-tables.js');
  if (typeof window !== 'undefined' && window.ValoCnTables) return window.ValoCnTables;
  return null;
};

function transformWith(profile, payload, bitCount, seed) {
  const T = TABLES();
  const output = payload.slice(0, Math.ceil(bitCount / 8));
  // 末字节未用到的位清零，和 C# CopyBitsTo 行为一致
  const remBits = bitCount & 7;
  if (remBits && output.length) output[output.length - 1] &= (0xff >>> (8 - remBits)) & 0xff;

  if (bitCount <= 0) return output;

  const s = {
    state: u32(seed),
    a: initPrngA(seed, profile.seedAddend, profile.seedOffset),
    b: initPrngB(seed),
    streamByte: u32(seed) & 0xff,
  };

  const view = new DataView(output.buffer, output.byteOffset, output.byteLength);
  let off = 0;
  let bits = bitCount;

  // 13.09 / 13.10 / 13.05 的循环边界是 >63 / >31 / >7，与 >=64 / >=32 / >=8 等价
  while (bits >= 64) {
    view.setBigUint64(off, profile.d64(view.getBigUint64(off, true), s.state, T.SubstituteTable64), true);
    advance(s);
    off += 8;
    bits -= 64;
  }
  if (bits >= 32) {
    view.setUint32(off, profile.d32(view.getUint32(off, true), s.state, T.SubstituteTable32), true);
    advance(s);
    off += 4;
    bits -= 32;
  }
  while (bits >= 8) {
    output[off] = profile.d8(output[off], s.state, T.SubstituteTable8);
    advance(s);
    off++;
    bits -= 8;
  }
  if (bits !== 0) {
    const mask = (1 << bits) - 1;
    output[off] = (output[off] ^ (mask & (s.streamByte ^ profile.tailXor))) & 0xff;
  }
  return output;
}

/** 归一化分支字符串，判断是不是国服、哪个版本（大小写严格，避免误接管别的分支） */
function chinaVersionOf(branch) {
  const m = /release-china-(\d+)\.(\d+)/.exec(String(branch || ''));
  if (!m) return null;
  // 次版本号补零到两位：13.05 / 13.09 不能塌成 13.5 / 13.9，
  // 否则 SUPPORTED 里按 '13.05' 登记的版本永远命中不了（踩过一次）
  return `${Number(m[1])}.${String(Number(m[2])).padStart(2, '0')}`;
}

/**
 * 对国服负载做反混淆。
 * @returns {Uint8Array|null} 认出分支则返回新数组，认不出返回 null（调用方回退上游实现）
 */
function applyChinaTransform(payload, bitCount, seed, branch) {
  const ver = chinaVersionOf(branch);
  if (!ver) return null;
  const spec = SUPPORTED[ver];
  if (!spec) return null;
  return transformWith(spec, payload, bitCount, seed >>> 0);
}

const api = {
  applyChinaTransform,
  chinaVersionOf,
  supportedChinaVersions: Object.keys(SUPPORTED),
  // 诊断口子：只给探针脚本用，正常解析不碰
  applyWithSpec(payload, bitCount, seed, familyKey, constantKey) {
    const decoders = DECODER_FAMILIES[familyKey];
    const constants = CONSTANT_SETS[constantKey];
    if (!decoders || !constants) return null;
    return transformWith({ ...constants, ...decoders }, payload, bitCount, seed >>> 0);
  },
  decoderFamilies: Object.keys(DECODER_FAMILIES),
  constantSets: Object.keys(CONSTANT_SETS),
};

if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') window.ValoCnTransform = api;
