const fs = require('node:fs');
const path = require('node:path');
const A = require('./analytics');

function createDemoData(now = Date.now()) {
  const assetDir = path.join(__dirname, '..', 'assets');
  const maps = JSON.parse(fs.readFileSync(path.join(assetDir, 'maps.json'), 'utf8')).data
    .filter((m) => m.splash && Number(m.xMultiplier) !== 0)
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
    // 造一份回合级攻守明细，供攻守胜率、攻守 ADR/KPR/DPR 与武器分析演示（示例数据是模拟值，界面会标注）。
    const totalRounds = roundsWon + roundsLost;
    const adr = Math.round(115 + random() * 65);
    const attackRounds = Math.round(totalRounds / 2);
    const roundLog = [];
    let atkWin = 0, defWin = 0;
    for (let r = 0; r < totalRounds; r += 1) {
      const isAttack = r < attackRounds ? 1 : 0;
      // 让进攻/防守胜率有差异，示例里进攻胜率略低。
      const isWin = isAttack === 1 ? (random() < 0.42 ? 1 : 0) : (random() < 0.58 ? 1 : 0);
      if (isWin) { if (isAttack === 1) atkWin += 1; else defWin += 1; }
      // 逐回合真值：击杀/死亡/伤害都要有数，否则报告里的攻守 ADR/KPR/DPR 会全是 0。
      const roundKills = Math.max(0, Math.round((kills / totalRounds) * (0.35 + random() * 1.3)));
      const roundDeaths = Math.max(0, Math.round((deaths / totalRounds) * (0.35 + random() * 1.3)));
      const roundDamage = Math.max(0, Math.round(adr * (0.45 + random() * 1.1)));
      // firstKill 标记本回合首杀是否由本人拿到，供「首杀后回合胜率」走回合口径演示。
      roundLog.push({
        round_num: r, is_attack: isAttack, is_win: isWin,
        kills: roundKills, deaths: roundDeaths, damage: roundDamage,
        firstKill: random() < 0.16 ? 1 : 0,
      });
    }
    // 示例热力图坐标：把 0..1 的小地图位置反算成游戏坐标，只为演示排版，
    // 与真实 WeGame 事件使用同一套字段，不会进入任何账号数据。
    // 反算是 A.mapPoint 的严格逆运算（bounds 归一化 → 反对角翻转 → 朝向旋转），
    // 否则示例点会落到地图边界外，热力图在演示数据下永远是空的。
    const bounds = A.mapBounds(map);
    const orientation = map.orientation || 'none';
    const toGame = (u, v) => {
      let aligned;
      switch (orientation) {
        case 'cw': aligned = { x: v, y: 1 - u }; break;
        case 'ccw': aligned = { x: 1 - v, y: u }; break;
        case 'r180': aligned = { x: 1 - u, y: 1 - v }; break;
        default: aligned = { x: u, y: v };
      }
      if (bounds) {
        const nx = 1 - aligned.y;
        const ny = 1 - aligned.x;
        return {
          x: bounds.xmin + nx * (bounds.xmax - bounds.xmin),
          y: bounds.ymin + (1 - ny) * (bounds.ymax - bounds.ymin),
        };
      }
      return {
        x: (u - Number(map.xScalarToAdd || 0)) / Number(map.xMultiplier || 1),
        y: (v - Number(map.yScalarToAdd || 0)) / Number(map.yMultiplier || -1),
      };
    };
    const killEvents = [];
    for (let e = 0; e < Math.min(kills, 14); e += 1) {
      const point = toGame(0.18 + random() * 0.64, 0.18 + random() * 0.64);
      killEvents.push({ roundNum: e % Math.max(1, totalRounds), killer: 'demo-subject', victim: `demo-rival-${e}`, x: point.x, y: point.y, deathX: point.x, deathY: point.y, deathApprox: false });
    }
    for (let e = 0; e < Math.min(deaths, 10); e += 1) {
      const point = toGame(0.18 + random() * 0.64, 0.18 + random() * 0.64);
      killEvents.push({ roundNum: e % Math.max(1, totalRounds), killer: `demo-rival-${e}`, victim: 'demo-subject', x: point.x, y: point.y, deathX: point.x, deathY: point.y, deathApprox: false });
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
      adr, kast: Math.round((65 + random() * 18) * 10) / 10,
      hs: Math.round((17 + random() * 16) * 10) / 10,
      rating: Math.round(240 + random() * 220),
      // 官方经济评分演示值：0-100 量级，胜局略高，仅回合制模式计入统计。
      economyScore: Math.min(100, Math.round(45 + random() * 40 + (win ? 8 : 0))),
      firstKills: Math.round(random() * 5), plants: Math.round(random() * 3), defuses: Math.round(random() * 2),
      score, roundsWon, roundsLost, duration: Math.round((24 + random() * 18) * 60000),
      sideStats: {
        attack: { is_attack: 1, kills: Math.round(kills * 0.45), deaths: Math.round(deaths * 0.5) },
        defense: { is_attack: 0, kills: Math.round(kills * 0.55), deaths: Math.round(deaths * 0.5) },
      },
      roundLog,
      weapons,
      killEvents,
      subject: 'demo-subject',
      startedAt, source: '示例数据',
    });
  }
  return {
    version: 1,
    profile: {
      gameName: '示例玩家', tagLine: 'DEMO', level: 286,
      // 示例头像用随包的一张官方玩家卡面，方便直接检查左下角头像的显示。
      card: '746af199-4127-119d-2fc2-1baa3ac144f0',
      avatar: '../assets/playercards/746af199-4127-119d-2fc2-1baa3ac144f0.png',
      rank: '钻石 II', rankTier: 21, region: '国服', source: '示例数据', linkedAt: now,
    },
    matches,
    lastSyncedAt: now,
    source: '示例数据',
    isDemo: true,
    // 示例赛幕汇总：仅为展示排版，不接入任何账号，也不代表真实战绩。
    careerSeasons: [
      { sid: 'demo-a6', name: '2026赛季 第六幕', current: true, games: 128, wins: 74, winrate: 57.8, kda: 1.36, killsTotal: 1920, deathsTotal: 1798, kd: 1.067, acs: 238, damageAvg: 152, killsAvg: 19.4, headshotRate: 28.6, kast: 76.2, firstKills: 312, rankTier: 21, rankTierMax: 24 },
      { sid: 'demo-a5', name: '2026赛季 第五幕', current: false, games: 96, wins: 51, winrate: 53.1, kda: 1.21, killsTotal: 1344, deathsTotal: 1310, kd: 1.026, acs: 222, damageAvg: 143, killsAvg: 17.8, headshotRate: 26.4, kast: 73.5, firstKills: 224, rankTier: 19, rankTierMax: 21 },
      { sid: 'demo-a4', name: '2026赛季 第四幕', current: false, games: 84, wins: 44, winrate: 52.4, kda: 1.14, killsTotal: 1126, deathsTotal: 1138, kd: 0.989, acs: 210, damageAvg: 138, killsAvg: 16.9, headshotRate: 25.1, kast: 71.8, firstKills: 190, rankTier: 17, rankTierMax: 19 },
    ],
    // 示例生涯总量由上方示例赛幕按场次加权汇总，仅用于演示排版，非真实战绩。
    careerTotal: {
      games: 308, wins: 169, winRate: 54.9, kda: 1.24, kd: 1.032, killsTotal: 4390, deathsTotal: 4246, acs: 223, damageAvg: 145,
      headshotRate: 26.7, kast: 73.8, firstKills: 726, seasons: 3, rankTierMax: 24,
    },
    careerSyncedAt: now,
  };
}

module.exports = { createDemoData };
