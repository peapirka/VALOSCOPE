'use strict';

// 演示回放生成器：合成一份「标准化回放数据」，带完整的视角/位置/开火/
// 击杀/技能/经济/残局事件，让录像分析在没有真实 .vrf 时也能完整演示。
// 这是明确的演示数据（meta.source='demo'），界面必须标注，绝不冒充真值。

function makeMoves(guid, t0, t1, step, fn) {
  const out = [];
  for (let t = t0; t <= t1; t += step) out.push({ guid, t, ...fn(t) });
  return out;
}

/**
 * 生成一份演示回放。默认 8 回合（含手枪局、1v2 残局、eco、下包守点）。
 * 视角 yaw 随目标平滑转动，pitch 大部分贴近头线，制造可分析的准星误差。
 */
function buildDemoReplay(options = {}) {
  const self = 'self-guid';
  const mate1 = 'mate-1', mate2 = 'mate-2', mate3 = 'mate-3', mate4 = 'mate-4';
  const e1 = 'enemy-1', e2 = 'enemy-2', e3 = 'enemy-3', e4 = 'enemy-4', e5 = 'enemy-5';
  const players = [
    { guid: self, subject: 'self', name: '你', agent: 'Jett', team: 'A', isSelf: true },
    { guid: mate1, name: '队友·Sova', agent: 'Sova', team: 'A' },
    { guid: mate2, name: '队友·Smoke', agent: 'Omen', team: 'A' },
    { guid: mate3, name: '队友·Killjoy', agent: 'Killjoy', team: 'A' },
    { guid: mate4, name: '队友·Neon', agent: 'Neon', team: 'A' },
    { guid: e1, name: '对手·1', agent: 'Reyna', team: 'B' },
    { guid: e2, name: '对手·2', agent: 'Cypher', team: 'B' },
    { guid: e3, name: '对手·3', agent: 'Sova', team: 'B' },
    { guid: e4, name: '对手·4', agent: 'Brimstone', team: 'B' },
    { guid: e5, name: '对手·5', agent: 'Raze', team: 'B' },
  ];

  const ROUND_MS = 95000;
  const moves = [];
  const shots = [];
  const kills = [];
  const damage = [];
  const abilities = [];
  const economy = [];
  const bomb = [];
  const rounds = [];

  // 场景配置：每回合的攻守、胜负、对手数量、是否下包、准星高度偏移
  const scenarios = [
    { side: 'attack', win: true,  enemies: 2, plant: true,  headBias: 0.5,  duel: 3,  clutch: false },
    { side: 'attack', win: false, enemies: 3, plant: false, headBias: 9.0,  duel: 4,  clutch: false },
    { side: 'defense',win: true,  enemies: 2, plant: false, headBias: 1.0,  duel: 3,  clutch: false },
    { side: 'defense',win: true,  enemies: 5, plant: false, headBias: -2.0, duel: 2,  clutch: false }, // 1v2 残局翻盘
    { side: 'attack', win: false, enemies: 4, plant: false, headBias: 12.0, duel: 5,  clutch: false }, // eco 强起失败
    { side: 'attack', win: true,  enemies: 3, plant: true,  headBias: 2.0,  duel: 3,  clutch: false },
    { side: 'defense',win: false, enemies: 2, plant: true,  headBias: 6.0,  duel: 3,  clutch: false },
    { side: 'defense',win: true,  enemies: 3, plant: false, headBias: 0.0,  duel: 4,  clutch: false },
  ];
  const total = Math.min(options.rounds || scenarios.length, scenarios.length);

  for (let ri = 0; ri < total; ri += 1) {
    const s = scenarios[ri];
    const start = ri * ROUND_MS;
    const end = start + (28000 + ri * 1500);
    const isPistol = ri === 0;
    rounds.push({ index: ri, side: s.side, win: s.win, startMs: start, endMs: end,
      result: s.win ? 'elimination' : 'defuse' });

    // 经济：手枪局低消费，第 5 回合 eco（强起），其余全起
    const spend = isPistol ? 800 : (ri === 4 ? 1200 : 4700);
    economy.push({ t: start + 500, guid: self, spend, weapon: isPistol ? 'Ghost' : (ri === 4 ? 'Sheriff' : 'Vandal') });

    // 本人移动轨迹：沿一条弧线推进，视角扫过若干个交战角
    const baseX = 300 + ri * 20;
    const baseY = 800 - ri * 15;
    // 每枪前迈一步再停住：帧间隔 120ms，一次 48cm 位移 ≈ 4m/s 的瞬时速度，
    // 下一帧不再动 → 开火瞬间停稳。第 2、4 枪故意让这一步跨过开火点，
    // 用来演示「没停住就开枪」。位移总量很小，不影响热力图与站位。
    const shotRels = Array.from({ length: s.duel }, (_, d) => 6000 + d * 5000 + (ri % 3) * 800);
    const steps = [];
    shotRels.forEach((a, i) => {
      steps.push({ from: a - 380, to: a - 260, dx: 48 });
      if (i === 1 || i === 3) steps.push({ from: a - 60, to: a + 60, dx: 48 });
    });
    const stepAt = (rel) => steps.reduce((sum, st) => {
      if (rel <= st.from) return sum;
      return sum + st.dx * Math.min(1, (rel - st.from) / (st.to - st.from));
    }, 0);

    moves.push(...makeMoves(self, start, end, 120, (t) => {
      const p = (t - start) / (end - start);
      const rel = t - start;
      const x = baseX + Math.sin(p * Math.PI) * 220 + stepAt(rel);
      const y = baseY - p * 500;
      // 视角从扫点（快速转）到架点（稳定）循环
      const sweep = Math.sin(t / 900) * 0.9 + Math.floor(t / 4000) * 0.35;
      const yaw = (s.side === 'attack' ? -Math.PI / 2 : Math.PI / 2) + sweep * 0.5;
      // pitch：头线附近 + 本回合偏差；用弧度表示，正值朝下
      const jitter = Math.sin(t / 700) * 1.2;
      const pitch = (s.headBias + jitter) * Math.PI / 180;
      return { x, y, z: 0, yaw, pitch };
    }));

    // 队友轨迹（只给位置，视角给个常量，够 contact/position 用）
    [mate1, mate2, mate3, mate4].forEach((g, gi) => {
      moves.push(...makeMoves(g, start, end, 400, (t) => {
        const p = (t - start) / (end - start);
        return { x: baseX - 200 + gi * 90 + p * 60, y: baseY + 100 - gi * 40 - p * 120, z: 0,
          yaw: 0, pitch: 0 };
      }));
    });

    // 对手轨迹
    const aliveEnemies = [e1, e2, e3, e4, e5].slice(0, Math.max(2, s.enemies));
    aliveEnemies.forEach((g, gi) => {
      moves.push(...makeMoves(g, start, end, 400, (t) => {
        const p = (t - start) / (end - start);
        return { x: 1800 + gi * 120 - p * 300, y: 200 + gi * 150 + p * 80, z: 0,
          yaw: Math.PI, pitch: 0 };
      }));
    });

    // 技能：进攻方开局闪 + 烟，防守方中途侦察
    abilities.push({ t: start + 3000, guid: self, kind: 'flash', x: baseX, y: baseY - 100 });
    abilities.push({ t: start + 3600, guid: mate2, kind: 'smoke', x: baseX + 50, y: baseY - 200 });
    if (s.side === 'defense') abilities.push({ t: start + 12000, guid: mate1, kind: 'recon', x: baseX - 150, y: baseY });

    // 交火：本人 duel 次开火，部分命中、部分爆头
    let meKills = 0;
    for (let d = 0; d < s.duel; d += 1) {
      const ft = start + 6000 + d * 5000 + (ri % 3) * 800;
      const victim = aliveEnemies[d % aliveEnemies.length];
      const vmAt = { x: 1800 + (d % 3) * 120, y: 200 + (d % 3) * 150 };
      const shooterAt = { x: baseX + Math.sin(((ft - start) / (end - start)) * Math.PI) * 220 + stepAt(ft - start), y: baseY - ((ft - start) / (end - start)) * 500 };
      const dist = Math.hypot(shooterAt.x - vmAt.x, shooterAt.y - vmAt.y) / 100;
      // 准星朝向目标 + 本回合偏差（制造可分析误差）
      const desiredYaw = Math.atan2(vmAt.y - shooterAt.y, vmAt.x - shooterAt.x);
      const yawErr = (s.headBias * 0.4) * Math.PI / 180;
      const pitch = (s.headBias + Math.sin(d * 2) * 2) * Math.PI / 180;
      const yaw = desiredYaw + yawErr;
      const hit = d !== 1; // 每次第 2 枪空枪
      const headshot = hit && d % 2 === 0;
      shots.push({ guid: self, t: ft, x: shooterAt.x, y: shooterAt.y, yaw, pitch,
        weapon: isPistol ? 'Ghost' : (ri === 4 ? 'Sheriff' : 'Vandal'),
        hit, headshot, damage: hit ? (headshot ? 160 : 26) : 0, victim: hit ? victim : '', wallbang: false });
      if (hit) {
        damage.push({ t: ft, attacker: self, victim, amount: headshot ? 160 : 26, headshot, wallbang: false });
      }
      if (hit && (headshot || d % 3 === 0)) {
        kills.push({ t: ft + 90, killer: self, victim, weapon: isPistol ? 'Ghost' : 'Vandal',
          x: shooterAt.x, y: shooterAt.y, deathX: vmAt.x, deathY: vmAt.y, headshot });
        meKills += 1;
      }
      // 每次开枪给受害者补一点移动帧，便于 aimProfile 取到目标位置
      moves.push({ guid: victim, t: ft, x: vmAt.x, y: vmAt.y, z: 0, yaw: Math.PI, pitch: 0 });
    }

    // 本人阵亡（非全胜回合）：留死亡点
    if (!s.win && d4(ri) !== 'survive') {
      const dt = start + 20000;
      kills.push({ t: dt, killer: e1, victim: self, weapon: 'Vandal',
        x: 1750, y: 320, deathX: baseX + 60, deathY: baseY - 260, headshot: false });
    }

    // 残局回合：第 4 回合，队友全灭后本人 1v2，下包后架点翻盘
    if (ri === 3) {
      [mate1, mate2, mate3, mate4].forEach((g, gi) => {
        kills.push({ t: start + 16000 + gi * 900, killer: e1, victim: g, weapon: 'Vandal',
          x: 1700, y: 400, deathX: baseX - 100 + gi * 40, deathY: baseY, headshot: false });
      });
      kills.push({ t: start + 21000, killer: e2, victim: e1, weapon: 'Ghost', x: 900, y: 600, deathX: 1700, deathY: 400, headshot: false });
      // 对手下包
      bomb.push({ t: start + 24000, action: 'plant', guid: e2 });
      // 本人清掉两个残局对手
      kills.push({ t: start + 27000, killer: self, victim: e2, weapon: 'Vandal', x: baseX, y: baseY - 300, deathX: 1500, deathY: 350, headshot: true });
      kills.push({ t: start + 30500, killer: self, victim: e3, weapon: 'Vandal', x: baseX, y: baseY - 310, deathX: 1650, deathY: 300, headshot: false });
    }

    // 下包/拆包事件
    if (s.plant && ri !== 3) bomb.push({ t: start + 22000, action: 'plant', guid: self });
    if (!s.win && s.plant) bomb.push({ t: start + 40000, action: 'defuse', guid: e1 });
  }

  function d4(ri) {
    // 让部分回合本人存活（保枪），制造 save 场景
    return ri === 2 ? 'survive' : 'dead';
  }

  return {
    meta: {
      source: 'demo',
      version: '1.0',
      branch: 'demo-synthetic',
      lengthMs: total * ROUND_MS,
      map: 'Ascent',
      mapId: '',
      agent: 'Jett',
      note: '合成演示数据，非真实对局；用于展示录像分析的完整能力。',
    },
    players,
    rounds, moves, shots, kills, damage, abilities, economy, bomb,
  };
}

// 名字不能叫 api —— app.js 在全局顶层也声明了 const api，两个 <script> 会冲突。
const replayDemoApi = { buildDemoReplay };
if (typeof module !== 'undefined' && module.exports) module.exports = replayDemoApi;
if (typeof window !== 'undefined') window.ValoReplayDemo = replayDemoApi;
