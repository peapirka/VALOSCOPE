'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const heroes = require('./heroes.js');

const {
  HERO_ROLES, ROLE_DUTY, HEROES,
  heroNorm, heroByUuid, heroByName, heroResolve, heroesByRole,
  heroesStats, heroSkillsByClass, heroBrief,
} = heroes;

const agents = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'assets', 'agents.json'), 'utf8')).data;

test('覆盖官方全部 30 英雄，uuid 一一对应', () => {
  assert.equal(HEROES.length, agents.length);
  assert.equal(HEROES.length, 30);
  for (const a of agents) {
    assert.ok(heroByUuid(a.uuid), `缺英雄 ${a.displayName}`);
  }
  assert.equal(heroesStats().total, 30);
  assert.equal(heroesStats().roles, 4);
});

test('每个英雄有定位、核心打法、职责与至少 3 个技能', () => {
  for (const h of HEROES) {
    assert.ok(HERO_ROLES.includes(h.role), `${h.name} 定位非法: ${h.role}`);
    assert.ok(h.core && h.core.length >= 10, `${h.name} 核心打法过短`);
    assert.ok(h.focus && h.focus.length >= 10, `${h.name} 重点过短`);
    assert.ok(ROLE_DUTY[h.role], `${h.role} 缺职责说明`);
    assert.ok(h.skills.length >= 3, `${h.name} 技能太少`);
    for (const s of h.skills) {
      assert.ok(s.name && s.slot, `${h.name} 技能缺字段`);
      assert.ok(s.how && s.how.length >= 8, `${h.name}/${s.name} 怎么用过短`);
      assert.ok(s.when && s.when.length >= 8, `${h.name}/${s.name} 时机过短`);
      assert.ok(s.mistake && s.mistake.length >= 6, `${h.name}/${s.name} 易错过短`);
    }
  }
});

test('技能名与官方中文资源完全一致（类别匹配依赖它）', () => {
  for (const h of HEROES) {
    const official = new Set(agents.find((a) => a.uuid === h.uuid).abilities.map((ab) => ab.displayName));
    for (const s of h.skills) assert.ok(official.has(s.name), `${h.name}/${s.name} 与官方不一致`);
  }
});

test('三种查法：uuid / 中文名 / 英文别名', () => {
  assert.equal(heroByUuid('add6443a-41bd-e414-f6ad-e58d267f4e95').name, '捷风');
  assert.equal(heroByName('捷风').name, '捷风');
  assert.equal(heroResolve('Jett').name, '捷风');
  assert.equal(heroResolve('sova').name, '猎枭');
  assert.equal(heroResolve('不存在的英雄'), null);
  assert.equal(heroResolve(''), null);
  assert.equal(heroNorm(' KAY/O '), 'kayo');
});

test('按定位分组数量正确', () => {
  const counts = { 决斗: 9, 先锋: 7, 控场: 7, 哨卫: 7 };
  for (const [role, n] of Object.entries(counts)) {
    assert.equal(heroesByRole(role).length, n, `${role} 数量错`);
  }
  assert.equal(heroesByRole('不存在').length, 0);
});

test('英雄速查带定位职责与技能时机', () => {
  const brief = heroBrief('幽影');
  assert.equal(brief.name, '幽影');
  assert.equal(brief.role, '控场');
  assert.ok(brief.roleDuty.attack.includes('分层封烟'));
  assert.equal(brief.skills.length, 4);
  assert.ok(brief.skills.every((s) => s.when && s.mistake));
  assert.equal(heroBrief('不存在'), null);
});

test('技能类别匹配：闪光/烟幕/侦查', () => {
  const phoenix = heroByName('不死鸟');
  assert.ok(heroSkillsByClass(phoenix, 'flash').some((s) => s.name === '闪光曲球'));
  const omen = heroByName('幽影');
  assert.ok(heroSkillsByClass(omen, 'smoke').some((s) => s.name === '黑瘴'));
  const sova = heroByName('猎枭');
  assert.ok(heroSkillsByClass(sova, 'recon').some((s) => s.name === '寻敌箭'));
  assert.equal(heroSkillsByClass(phoenix, '不存在').length, 0);
  assert.equal(heroSkillsByClass(null, 'flash').length, 0);
});

test('主文案全中文，英文只作检索别名', () => {
  for (const h of HEROES) {
    const text = [h.core, h.focus, ...h.skills.flatMap((s) => [s.how, s.when, s.mistake])].join('');
    const latin = text.match(/[A-Za-z]{3,}/g) || [];
    assert.deepEqual(latin, [], `${h.name} 正文混入英文: ${latin.join(',')}`);
  }
});
