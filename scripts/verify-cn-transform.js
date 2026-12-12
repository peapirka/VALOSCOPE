/**
 * 用国服解析器自带的回归向量校验移植是否正确（逐版本）
 * 向量来源：ValorantReplayParser-CN/tests/Replay.Encoding.Tests/PayloadEncryption/
 *   ValorantSeededTransformChina13_11Tests.cs
 *   ValorantSeededTransformChina13_10Tests.cs
 * 13.05 / 13.09 上游没有向量，只能靠真实回放实测（scripts/probe-cn-versions.js）。
 */
require('../core/vrf-cn-tables.js');
const { applyChinaTransform, supportedChinaVersions } = require('../core/vrf-transform-cn.js');

const SETS = [
  {
    version: '13.11',
    branch: '++Ares-Core+release-china-13.11',
    hex: '0123456789ABCDEFFEDCBA9876543210112233445566778899AABBCCDDEEFF0031415926',
    cases: [
      [0, 2, ''],
      [1, 3, '00'],
      [7, 5, '68'],
      [8, 10, 'BD'],
      [9, 11, '6D00'],
      [31, 29, '6956AF1C'],
      [32, 34, '6F30FDFE'],
      [33, 35, '6CE126C900'],
      [57, 47, '98756A332B010B01'],
      [63, 61, '9A0BDCCAD6920A72'],
      [64, 66, 'E0325F39BCD701F4'],
      [65, 67, '71C7B5715833D43301'],
      [95, 93, '3CFD41EC0DAC772CF7C77859'],
      [96, 98, 'FCF821E026EF3F3B4811DA28'],
      [127, 125, 'F15E7086A482A7B4BBC592F4001A8817'],
      [135, 133, '6EAC2E845AFD4C3D673275AE2863D33D16'],
      [271, 0, 'B4465EF1955682A7D24148F59AD49F9868952128A62F865877D54575815B1AD87B13'],
      [271, 2147483648, '15234300B79C73E21C1C387AAFB11268809D2416943156970EA92D42847CF7E8D016'],
      [271, 4294967295, '5AE35E9BF13F3BE0A884C6B5ACA89ECE0995786A862E0E96D885C7F19B0EED971E3C'],
      [280, 305419896, 'A7198D8C426C2FBECD2DF3842E006DAFF3815AE924603C766AE409C72020893926B08D'],
    ],
  },
  {
    version: '13.10',
    branch: '++Ares-Core+release-china-13.10',
    hex: 'BFDF6F9EA1F27BA00000C66EAFAF2E0000339C0DD34B0C45C48063038003562A43C0C949',
    cases: [
      [0, 2, ''],
      [1, 3, '01'],
      [7, 5, '5D'],
      [8, 10, 'F9'],
      [9, 11, '1A01'],
      [31, 29, '301F3417'],
      [32, 34, '6F3EF7BE'],
      [33, 35, 'E3F653DB00'],
      [63, 61, 'B37D0F6AC61A7C69'],
      [64, 66, 'D75BFDC1F6BECE3C'],
      [65, 67, '746FF7A7DBBB11F301'],
      [95, 93, '4B30C0577F3FD0BD8C8C2731'],
      [96, 98, 'E18FFECAF83742B6EE1F7E5F'],
      [127, 125, '9412425BBD5F73FEA9D66FB764C65023'],
      [128, 130, 'EBA3BF02FE9D9C6DDC3381AFAADC8EA7'],
      [135, 133, 'C07EEF0F9B5FB764A86AE785B4B44EA165'],
      [287, 285, '3330C0577F6FD0BD66AC7FFCF2DD07FFADA01C9EDA6E12CD0756FACCF23B3B127EB85A7D'],
      [288, 290, 'C98FFECAF86742B62D25E925E1C3FD605383DE8DA1B4EA7A4AC41F96A80683F2B012B31E'],
      [287, 0, '6F05077CFBF7F3DCDCD9F715378ED0204CAA3CD806F987822E81B1BCCE238E3CE53D6A41'],
      [287, 2147483648, '3F2A2BA4DFFBE9E6DCD9F715378ED020287AFE5978AE580BE34EB209F70C227BA8661434'],
      [287, 4294967295, 'FF28AFD07E1F649B276DA279921CB2D03535A350479E7466BFFF3CE02E629B1025F4B003'],
      [287, 305419896, '50E5A8DD89D8BF6846EF014D82EB5013885885955DB725A78910B26BF7576E26F0C8BE78'],
    ],
  },
];

let total = 0;
let pass = 0;
const fails = [];

for (const set of SETS) {
  const input = Buffer.from(set.hex, 'hex');
  let ok = 0;
  for (const [bits, seed, expected] of set.cases) {
    total += 1;
    const got = applyChinaTransform(new Uint8Array(input), bits, seed, set.branch);
    const gotHex = got ? Buffer.from(got).toString('hex').toUpperCase() : '<null>';
    if (gotHex === expected) { ok += 1; pass += 1; } else fails.push({ version: set.version, bits, seed, expected, gotHex });
  }
  console.log(`${set.version} 向量：${ok}/${set.cases.length} 通过`);
}

console.log(`合计 ${pass}/${total}`);
for (const f of fails) {
  console.log(`  ✗ ${f.version} bits=${f.bits} seed=${f.seed}`);
  console.log(`     期望 ${f.expected}`);
  console.log(`     实际 ${f.gotHex}`);
}

// 反向自检：认不出的分支必须返回 null，不许抢国际版的活
const probe = new Uint8Array(Buffer.from(SETS[0].hex, 'hex'));
for (const branch of ['++Ares-Core+release-13.11', '', null, '++Ares-Core+release-china-13.99']) {
  const r = applyChinaTransform(probe, 64, 66, branch);
  console.log(`分支 ${JSON.stringify(branch)} → ${r === null ? '不接管（正确）' : '被接管（错误）'}`);
}
console.log('已登记国服版本:', supportedChinaVersions.join(', '));

process.exitCode = fails.length ? 1 : 0;
