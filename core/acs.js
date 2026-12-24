// ACS 计算口径（纯函数，主进程/渲染层双环境复用）。
//
// 优先级（用户规格）：
//   1) 接口若直接返回该玩家该图的官方 ACS 原值 -> 直接展示，标 official。
//      当前 WeGame 接口从未返回该字段（battle/detail/round 只有 performanceScore、
//      statsScore、totalDamage），所以这条路径暂时走不到；留好识别口子，接口一给即生效。
//   2) 取不到官方值 -> legacy 社区模型复现，标估算。
//      legacy: 单回合战斗分 = 回合伤害(含盾) + 击杀基础分(按击杀瞬间存活敌人数分档)
//              + 多杀奖励(同回合除首杀外每多一杀 +50) + 助攻(每个 +25)
//              单图 ACS = Σ回合战斗分 ÷ 参与回合数，四舍五入。
//
// 数据源边界（已用真实接口探测确认，见 scripts/probe-assist-fields.js）：
//   - 助攻只有逐回合总数，没有"谁助攻哪次击杀/伤害型 vs 非伤害型"明细；
//     故助攻按总数 ×25 计入，无法剔除伤害型助攻——口径说明里如实标注。
//   - 击基础分需要"击杀瞬间存活敌人数"，只有带 killEvents 的场次能重放；
//     无逐回合事件的场次退化为 totals 近似（击杀统一 110）。
//   - 不含下包/拆包/交换击杀/技能价值；表现分(performanceScore)不套用本公式。

const KILL_BASE = { 5: 150, 4: 130, 3: 110, 2: 90, 1: 70 };
const ASSIST_POINTS = 25;
const MULTI_BONUS = 50;

function finiteNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function roundsOf(match) {
  const w = finiteNumber(match?.roundsWon);
  const l = finiteNumber(match?.roundsLost);
  const fromWl = (w !== null ? w : 0) + (l !== null ? l : 0);
  if (fromWl > 0) return fromWl;
  const rp = finiteNumber(match?.roundsPlayed) ?? finiteNumber(match?.statsRoundsPlayed);
  return rp && rp > 0 ? rp : 0;
}

// 官方 ACS 原值识别。刻意只认明确的 ACS 字段，绝不以 performanceScore/statsScore 冒充。
// 关键：只查接口原始返回（raw.raw=battle 对象、raw.detail），绝不读 match.acs / raw.acs
// ——那两个是本软件自己派生的旧值，读它们会把旧估算误判成"官方原值"。
// 当前 WeGame 不返回这些字段，返回 null 让位给 legacy 复现。
function officialAcs(match) {
  if (!match) return null;
  const raw = match.raw || {};
  for (const holder of [raw.raw, raw.detail, raw.playerGameView]) {
    if (!holder || typeof holder !== 'object') continue;
    // 带 acsEstimated 的是本软件自己派生的归一化对象（二次归一化时可能落到 raw.raw 位置），
    // 绝不能把这些估算值当成接口官方原值。
    if (holder.acsEstimated) continue;
    for (const key of ['acs', 'combatScore', 'combat_score', 'averageCombatScore', 'acsOfficial']) {
      const value = finiteNumber(holder[key]);
      if (value !== null && value > 0 && value < 1000) return Math.round(value);
    }
  }
  return null;
}

// 多杀奖励：同一回合内，除第一个击杀外每多一个 +50。
// killCount 为该玩家本回合击杀数。
function multiBonus(killCount) {
  return Math.max(0, (Number(killCount) || 0) - 1) * MULTI_BONUS;
}

// 击杀基础分：按击杀瞬间"存活敌方数量"分档。
// aliveEnemies 为该玩家击杀发生时仍存活的敌人数量（含被击杀者）。
function killBase(aliveEnemies) {
  const n = Number(aliveEnemies);
  if (KILL_BASE[n] !== undefined) return KILL_BASE[n];
  // 超出 5 人（异常数据）按最高档，低于 1 不给分。
  if (n > 5) return KILL_BASE[5];
  return 0;
}

// 从逐回合事件重放"击杀瞬间存活敌人数"。
// killEvents[].team 是受害者队伍（WeGame 实测：本人死亡记我方队色，敌方死亡记对方队色）。
// 算法：每回合开始双方各 5 人存活；按 gametime 排序每次击杀，击杀发生时敌方存活数
//       就是该击杀的基础分档位；随后从受害者队伍扣掉 1 人。
// 返回 Map<roundNum, Map<subject, 该玩家本回合击杀基础分合计>>。
function replayKillBase(events, subject, myTeam) {
  const byRound = new Map();
  for (const ev of events || []) {
    const rn = Number(ev?.roundNum);
    if (!Number.isFinite(rn)) continue;
    if (!byRound.has(rn)) byRound.set(rn, []);
    byRound.get(rn).push(ev);
  }
  const enemyTeam = myTeam ? (String(myTeam) === 'Blue' ? 'Red' : 'Blue') : null;
  const result = new Map();
  for (const [rn, rows] of byRound) {
    const alive = { Blue: 5, Red: 5 };
    const perSubject = new Map();
    rows.sort((a, b) => (Number(a.gametime) || 0) - (Number(b.gametime) || 0));
    for (const ev of rows) {
      const killer = String(ev.killer || '');
      const victimTeam = String(ev.team || '');
      if (killer === subject) {
        // 存活敌人数：优先用受害者队伍推（击杀对象所属队即敌方），否则用预先判定的敌方队。
        const victimSide = victimTeam || enemyTeam;
        const aliveEnemies = alive[victimSide] !== undefined ? alive[victimSide] : 5;
        perSubject.set(killer, (perSubject.get(killer) || 0) + killBase(aliveEnemies));
      }
      if (victimTeam && alive[victimTeam] !== undefined) {
        alive[victimTeam] = Math.max(0, alive[victimTeam] - 1);
      }
    }
    result.set(rn, perSubject);
  }
  return result;
}

// 推断本人队伍：优先取本人被击杀事件里受害者队伍（team 字段），其次从 scoreboard 的 isSelf。
function inferMyTeam(match) {
  const subject = String(match?.subject || '');
  for (const ev of match?.killEvents || []) {
    if (String(ev?.victim || '') === subject && ev?.team) return String(ev.team);
  }
  const self = (match?.scoreboard || []).find((p) => p?.isSelf === 1 || p?.isSelf === true);
  if (self?.team && self.team !== '我方') return self.team === '敌方' ? null : String(self.team);
  return null;
}

// legacy 逐回合复现：需要 roundLog（逐回合伤害/助攻）+ killEvents（击杀分档）。
// 返回 { acs, source:'legacy-rounds', rounds } 或 null（数据不足）。
function legacyAcsFromRounds(match) {
  const log = match?.roundLog;
  const events = match?.killEvents;
  if (!Array.isArray(log) || log.length === 0 || !Array.isArray(events) || events.length === 0) return null;
  const subject = String(match?.subject || '');
  if (!subject) return null;
  const myTeam = inferMyTeam(match);
  const baseByRound = replayKillBase(events, subject, myTeam);
  let total = 0;
  let roundsSeen = 0;
  for (const row of log) {
    const rn = Number(row?.round_num);
    if (!Number.isFinite(rn)) continue;
    // 只统计参与者有记录的回合（damage/kill/assist 任一有值即视为参与）。
    const damage = finiteNumber(row.damage);
    const kills = finiteNumber(row.kills);
    const assists = finiteNumber(row.assists);
    if (damage === null && kills === null && assists === null) continue;
    roundsSeen += 1;
    const killScore = baseByRound.get(rn)?.get(subject) || 0;
    total += (damage || 0) + killScore + multiBonus(kills) + (assists || 0) * ASSIST_POINTS;
  }
  const rounds = roundsOf(match) || roundsSeen;
  if (rounds <= 0 || roundsSeen === 0) return null;
  return { acs: Math.round(total / rounds), source: 'legacy-rounds', rounds };
}

// legacy 总量近似：无逐回合事件时，用 totals 按社区口径估算。
// 击杀统一按 110（无法重放存活敌人数），多杀按整场多杀次数累加。
// 数据不可靠时宁可返回 null（留空），绝不瞎算：
//   - 总伤害只认 detail 里的 totalDamage 真值；老掌瓦数据里 adr 字段实为"总伤害"或 0，不可用。
//   - 回合数必须是竞技合理值（>=5）；老数据 roundsWon=1/roundsLost=0 是占位，不能拿来除。
function legacyAcsFromTotals(match) {
  const rounds = roundsOf(match);
  if (rounds < 5) return null;
  const raw = match?.raw || {};
  const detail = raw.detail || {};
  const me = (detail.players || []).find((p) => String(p.subject) === String(match.subject)) || {};
  const damage = finiteNumber(me.totalDamage);
  if (damage === null || damage <= 0) return null;
  // totalDamage 是整场总伤害，必须落在合理区间；异常大（如掌瓦时间戳/总分混入）直接放弃。
  if (damage > rounds * 600) return null;
  const kills = finiteNumber(match?.kills);
  const assists = finiteNumber(match?.assists);
  if (kills === null || assists === null) return null;
  const multi = (finiteNumber(me.tripleKillCount) || 0)
    + 2 * (finiteNumber(me.quadraKillCount) || 0)
    + 3 * (finiteNumber(me.pentaKillCount) || 0)
    + 4 * (finiteNumber(me.sixKillCount) || 0);
  const total = damage + kills * KILL_BASE[3] + assists * ASSIST_POINTS + multi * MULTI_BONUS;
  return { acs: Math.round(total / rounds), source: 'legacy-totals', rounds };
}

// 统一入口：官方原值 > 逐回合复现 > 总量近似。
// 返回 { acs, source, official, rounds }；source: official | legacy-rounds | legacy-totals | null。
function resolveAcs(match) {
  const official = officialAcs(match);
  if (official !== null) return { acs: official, source: 'official', official: true, rounds: roundsOf(match) };
  const fromRounds = legacyAcsFromRounds(match);
  if (fromRounds) return { ...fromRounds, official: false };
  const fromTotals = legacyAcsFromTotals(match);
  if (fromTotals) return { ...fromTotals, official: false };
  return { acs: null, source: null, official: false, rounds: roundsOf(match) };
}

// 多图/多场 ACS 聚合：各图 ACS 算术平均（用户明确要求，不是把战斗分求和再除总回合）。
function averageAcs(matches) {
  const values = (matches || [])
    .map((m) => finiteNumber(m?.acs))
    .filter((v) => v !== null && v > 0);
  if (!values.length) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

module.exports = {
  KILL_BASE, ASSIST_POINTS, MULTI_BONUS,
  roundsOf, officialAcs, multiBonus, killBase,
  replayKillBase, inferMyTeam, legacyAcsFromRounds, legacyAcsFromTotals,
  resolveAcs, averageAcs,
};
