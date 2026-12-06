const fs = require('node:fs');
const path = require('node:path');

function createDemoData(now = Date.now()) {
  const assetDir = path.join(__dirname, '..', 'assets');
  const maps = JSON.parse(fs.readFileSync(path.join(assetDir, 'maps.json'), 'utf8')).data
    .filter((m) => m.splash)
    .filter((m) => !['商街', '古城', '渔市', '乱次元', '小镇', '天枢云阙', '隐世修所'].includes(m.displayName));
  const agents = JSON.parse(fs.readFileSync(path.join(assetDir, 'agents.json'), 'utf8')).data
    .filter((a) => a.displayIcon);
  let seed = 20261206;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pick = (arr) => arr[Math.floor(random() * arr.length)];
  const weightedAgent = ['捷风', '雷兹', '猎枭', '蝰蛇', '贤者', '奇乐', '夜露', '铁臂', '霓虹', 'K/O', '芮娜', '零']
    .map((name) => agents.find((a) => a.displayName === name))
    .filter(Boolean);
  const matches = [];
  for (let i = 0; i < 42; i += 1) {
    const map = pick(maps);
    const agent = pick(weightedAgent);
    const mode = i % 13 === 0 ? 'teamdeathmatch' : i % 7 === 0 ? 'unrated' : i % 11 === 0 ? 'swiftplay' : 'competitive';
    const win = random() < 0.64;
    const kills = Math.round(13 + random() * 15);
    const deaths = Math.round(8 + random() * 10);
    const assists = Math.round(2 + random() * 8);
    const acs = Math.round(175 + random() * 125 + (win ? 8 : 0));
    const score = Math.round(kills * 190 + assists * 80 + random() * 900);
    const roundsWon = win ? 13 : Math.round(6 + random() * 6);
    const roundsLost = win ? Math.round(5 + random() * 7) : 13;
    // 拉开到约 5 个月，让示例数据跨多个赛幕，跨赛幕成长曲线才有多个点。
    const startedAt = new Date(now - (i * 3.1 + 3) * 86400000).toISOString();
    // 造一份回合级攻守明细，供攻守胜率与武器分析演示（示例数据是模拟值，界面会标注）。
    const totalRounds = roundsWon + roundsLost;
    const attackRounds = Math.round(totalRounds / 2);
    const roundLog = [];
    let atkWin = 0, defWin = 0;
    for (let r = 0; r < totalRounds; r += 1) {
      const isAttack = r < attackRounds ? 1 : 0;
      // 让进攻/防守胜率有差异，示例里进攻胜率略低。
      const isWin = isAttack === 1 ? (random() < 0.42 ? 1 : 0) : (random() < 0.58 ? 1 : 0);
      if (isWin) { if (isAttack === 1) atkWin += 1; else defWin += 1; }
      roundLog.push({ round_num: r, is_attack: isAttack, is_win: isWin, kills: 0, deaths: 0, damage: 0 });
    }
    const weaponNames = ['幻影', '暴徒', '鬼魅', '骇灵'];
    const weapons = weaponNames.slice(0, 2 + Math.floor(random() * 3)).map((name) => ({
      name, icon: null, kills: Math.round(random() * 10),
      headshotRate: Math.round((15 + random() * 18) * 10) / 10,
      damage: Math.round(200 + random() * 900),
    }));
    matches.push({
      id: `demo-${i + 1}`, mode, map: map.displayName, mapId: map.uuid,
      agent: agent.displayName, agentId: agent.uuid, outcome: win ? 'win' : 'loss',
      kills, deaths, assists, acs,
      adr: Math.round(115 + random() * 65), kast: Math.round((65 + random() * 18) * 10) / 10,
      hs: Math.round((17 + random() * 16) * 10) / 10,
      rating: Math.round(240 + random() * 220),
      firstKills: Math.round(random() * 5), plants: Math.round(random() * 3), defuses: Math.round(random() * 2),
      score, roundsWon, roundsLost, duration: Math.round((24 + random() * 18) * 60000),
      sideStats: {
        attack: { is_attack: 1, kills: Math.round(kills * 0.45), deaths: Math.round(deaths * 0.5) },
        defense: { is_attack: 0, kills: Math.round(kills * 0.55), deaths: Math.round(deaths * 0.5) },
      },
      roundLog,
      weapons,
      startedAt, source: '示例数据',
    });
  }
  return {
    version: 1,
    profile: {
      gameName: '示例玩家', tagLine: 'DEMO', level: 286,
      rank: '钻石 II', rankTier: 21, region: '国服', source: '示例数据', linkedAt: now,
    },
    matches,
    lastSyncedAt: now,
    source: '示例数据',
    isDemo: true,
  };
}

module.exports = { createDemoData };
