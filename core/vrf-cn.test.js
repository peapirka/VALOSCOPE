// 国服负载反混淆：用上游自带的回归向量锁住每一版移植。
// 向量来源：Monesy696/ValorantReplayParser-CN 的
//   ValorantSeededTransformChina13_11Tests.cs（20 组）
//   ValorantSeededTransformChina13_10Tests.cs（22 组）
// 13.05 / 13.09 上游没有向量，这两个版本靠真实回放实测（scripts/probe-cn-versions.js），
// 所以这里只锁「能认出版本、不抢别的分支」，不假造向量。
const test = require('node:test');
const assert = require('node:assert');

require('./vrf-cn-tables.js');
const { applyChinaTransform, chinaVersionOf, supportedChinaVersions } = require('./vrf-transform-cn.js');

const V11 = {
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
};

const V10 = {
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
};

for (const set of [V11, V10]) {
  test(`国服 ${chinaVersionOf(set.branch)} 反混淆与上游回归向量逐位一致`, () => {
    const input = new Uint8Array(Buffer.from(set.hex, 'hex'));
    const failed = [];
    for (const [bits, seed, expected] of set.cases) {
      const got = applyChinaTransform(new Uint8Array(input), bits, seed, set.branch);
      const hex = got ? Buffer.from(got).toString('hex').toUpperCase() : '<null>';
      if (hex !== expected) failed.push(`bits=${bits} seed=${seed} 期望 ${expected} 实际 ${hex}`);
    }
    assert.deepEqual(failed, []);
  });
}

test('国服版本号解析：认得出国服分支，也不把国际版抢过来', () => {
  assert.equal(chinaVersionOf('++Ares-Core+release-china-13.11'), '13.11');
  assert.equal(chinaVersionOf('++Ares-Core+release-china-13.06'), '13.06');
  assert.equal(chinaVersionOf('++Ares-Core+release-13.11'), null);
  assert.equal(chinaVersionOf('++Ares-Core+release-12.10'), null);
  assert.equal(chinaVersionOf(''), null);
  assert.equal(chinaVersionOf(null), null);
});

test('没登记过或不是国服的分支一律返回 null，交给上游实现', () => {
  const input = new Uint8Array(Buffer.from(V11.hex, 'hex'));
  for (const branch of ['++Ares-Core+release-13.11', '++Ares-Core+release-china-13.99', '', null]) {
    assert.equal(applyChinaTransform(new Uint8Array(input), 64, 66, branch), null, `分支 ${branch} 不该被接管`);
  }
});

test('已登记的国服版本覆盖 13.05 / 13.09 / 13.10 / 13.11', () => {
  // 13.10 与 13.11 有上游向量；13.05 与 13.09 只在真实回放上验证过。
  // 这四个是本地实测会遇到的版本，少一个就等于「文件能打开但解不出东西」。
  assert.deepEqual(supportedChinaVersions.slice().sort(), ['13.05', '13.09', '13.10', '13.11']);
});

test('反混淆不改原数组，避免同一份负载被解两次', () => {
  const input = new Uint8Array(Buffer.from(V10.hex, 'hex'));
  const before = Buffer.from(input).toString('hex');
  applyChinaTransform(input, 128, 130, V10.branch);
  assert.equal(Buffer.from(input).toString('hex'), before);
});
