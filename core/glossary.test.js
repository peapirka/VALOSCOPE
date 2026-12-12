'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  COACH_GLOSSARY, COACH_GLOSSARY_GROUPS,
  glossaryTerm, glossarySearch, glossaryByGroup, glossaryByStage, glossaryStats,
} = require('./glossary.js');

// 用户给的完整术语表：中文词与英文原词都必须能检索到词条。
const REQUIRED_TERMS = [
  '预瞄', '爆头线', '架枪', '直架', '斜架', '非预瞄位', '架过点',
  '小拉', '晃身', '大拉', '摆射', 'Pop swing', '蹲拉', '跳拉', '急停',
  '反清', '背闪', '干拉', '提前枪', '补枪', '拉枪线', '近大远小',
  'Flick', '跟枪', '泼水', 'One tap', '墙穿', '空中击杀', '打残', '狙位',
  '单向烟', '小缝架', '默认', '爆弹', '提点', 'Rush', '假打', '转点', '回防',
  '清点', '单摸', '绕后', '夹击', '双拉', '交叉火力', '前压', '赌点',
  '静音接触', '拖时间', '下包', '安全包', '拆包', '假拆', '偷包', '强拆',
  '封烟', '丢闪', '道具逼位', '断后', '局部多打少', '手枪局', 'ECO',
  '半起', '全起', 'Anti-eco', '保枪', '起枪', 'Clutch', 'Ace', 'Team ace',
  'Flawless', 'Thrifty', 'Feed', '白给', 'KS', '能量球', 'Ult', 'Utility',
  'Timing', 'Spike',
];

test('用户术语表里的每一条都能查到', () => {
  const missing = REQUIRED_TERMS.filter((name) => !glossaryTerm(name));
  assert.deepEqual(missing, [], `缺词条: ${missing.join(', ')}`);
});

test('词条结构完整、分组合法、主文案全中文', () => {
  const groupIds = new Set(COACH_GLOSSARY_GROUPS.map((g) => g.id));
  const terms = new Set();
  for (const entry of COACH_GLOSSARY) {
    assert.ok(entry.term, '术语名不能空');
    assert.ok(!terms.has(entry.term), `重复术语: ${entry.term}`);
    terms.add(entry.term);
    assert.ok(groupIds.has(entry.group), `非法分组: ${entry.term}`);
    assert.ok(entry.stage && entry.plain && entry.key, `字段不全: ${entry.term}`);
    assert.ok(entry.plain.length >= 10, `解释太短: ${entry.term}`);
    assert.ok(!/[A-Za-z]{3,}/.test(entry.plain + entry.key), `主文案出现英文: ${entry.term}`);
    assert.ok(Array.isArray(entry.alias) && entry.alias.length > 0, `缺检索别名: ${entry.term}`);
  }
});

test('检索支持中文、英文与解释正文', () => {
  assert.ok(glossaryTerm('急停'));
  assert.ok(glossaryTerm('counter strafe'));
  assert.ok(glossaryTerm('clutch'));
  assert.ok(glossarySearch('假拆').length >= 1);
  assert.ok(glossarySearch('骗枪').some((e) => e.term === '骗枪大拉'));
  assert.equal(glossarySearch('不存在的术语xyz').length, 0);
});

test('按分组与决策阶段都能取到词', () => {
  assert.equal(glossaryByGroup('angle').length >= 8, true);
  assert.ok(glossaryByStage('残局处理').length >= 5);
  const stats = glossaryStats();
  assert.ok(stats.total >= 76, `词条太少: ${stats.total}`);
  assert.equal(stats.groups.length, COACH_GLOSSARY_GROUPS.length);
  assert.equal(stats.groups.reduce((a, g) => a + g.count, 0), stats.total);
});

test('网上核对后的修正口径写进了词典', () => {
  assert.ok(glossaryTerm('近大远小').plain.includes('远'));
  assert.ok(glossaryTerm('安全包').key.includes('下下策'));
  assert.ok(glossaryTerm('拆包').key.includes('7 秒'));
  assert.ok(glossaryTerm('骗枪大拉').key.includes('提前枪'));
  assert.ok(glossaryTerm('清点').key.includes('搜点'));
});
