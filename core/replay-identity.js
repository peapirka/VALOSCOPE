'use strict';

/**
 * 认「这十个人里哪个是我」。
 *
 * 回放本身不存「谁在录制」：VRF 是服务器侧录像，十个人一视同仁，
 * 里面的账号是 Obfuscated subject（对局内唯一、跨局不通用），
 * 跟 WeGame 的 puuid 对不上。所以身份只能从**外部数据**反推：
 *
 *   1. 回放 meta.timestamp 是对局开始时间，WeGame 战绩也有 startedAt —— 按时间锁场次；
 *   2. 一旦锁到正确场次，战绩记分板里有十个人的「队伍 + 英雄」；
 *   3. Valorant 同队不重复英雄，所以「队伍 + 英雄」在本场里唯一确定一个人。
 *
 * 全部逻辑是纯函数：不读盘、不联网，方便单测与离线回放。
 */

// 回放文件的写入时间与战绩 startedAt 可能差几十分钟（结算延迟、时区误差），
// 三小时窗口足够宽又不会误锁到别的场次。
const TIME_WINDOW_MS = 3 * 60 * 60 * 1000;

function normId(v) {
  const s = String(v === undefined || v === null ? '' : v).trim().toLowerCase();
  return s;
}

function toMs(v) {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

function selfFlag(row) {
  return Boolean(row && (row.isSelf || row.is_self === 1 || row.is_self === true));
}

function groupByTeam(rows, teamOf) {
  const map = new Map();
  for (const r of rows) {
    const t = normId(teamOf(r)) || '?';
    if (!map.has(t)) map.set(t, []);
    map.get(t).push(r);
  }
  return map;
}

// 英雄标识：WeGame 战绩只给中文名，回放只给 uuid，两边必须统一。
// 优先中文名（调用方会把回放的 uuid 翻成中文名再传进来），退回 uuid。
const UNKNOWN_AGENT = new Set(['未知英雄', 'unknown', 'none', '-', '']);
function agentOf(row) {
  const cn = normId(row && row.agent);
  if (cn && !UNKNOWN_AGENT.has(cn)) return cn;
  return normId(row && (row.agentId || row.characterId));
}

function agentSet(rows) {
  const s = new Set();
  for (const r of rows) {
    const a = agentOf(r);
    if (a) s.add(a);
  }
  return s;
}

function overlap(a, b) {
  let n = 0;
  for (const x of a) if (b.has(x)) n += 1;
  return n;
}

/**
 * @param {object} replay 需含 slots:[{slot,guid,subject,agentId,team}] 与 meta:{timestamp,map}
 * @param {Array} matches 归一化后的战绩（agentId / startedAt / scoreboard[]）
 * @param {{now?:number}} [options]
 * @returns {{ok:boolean, slot?:number, guid?:string, confidence?:string, reason:string, candidates?:Array}}
 */
function resolveSelfSlot(replay, matches, options = {}) {
  const slots = Array.isArray(replay && replay.slots) ? replay.slots : [];
  if (!slots.length) return { ok: false, reason: 'no-slots' };

  const list = (Array.isArray(matches) ? matches : []).filter((m) => m && typeof m === 'object');
  if (!list.length) return { ok: false, reason: 'no-matches' };

  const replayTs = toMs(replay && replay.meta && replay.meta.timestamp);
  const scored = list
    .map((m) => ({ m, ts: toMs(m.startedAt || m.gameStartTime || m.started_at) }))
    .filter((x) => x.ts !== null);

  // 没有时间戳就只能靠英雄匹配（置信度低），有时间戳则先按时间缩圈。
  let pool = scored;
  if (replayTs !== null && scored.length) {
    const near = scored
      .filter((x) => Math.abs(x.ts - replayTs) <= TIME_WINDOW_MS)
      .sort((a, b) => Math.abs(a.ts - replayTs) - Math.abs(b.ts - replayTs));
    if (near.length) pool = near;
    else return { ok: false, reason: 'time-mismatch' };
  }
  if (!pool.length) pool = list.map((m) => ({ m, ts: null }));

  // 回放队伍分组（A/B 由 subject 名单决定）
  const slotsByTeam = groupByTeam(slots, (s) => s.team);

  // 第一优先：找到带十人记分板的场次，用「队伍 + 英雄」精确配对
  for (const { m } of pool) {
    const sb = Array.isArray(m.scoreboard) ? m.scoreboard : [];
    if (sb.length < 10) continue;
    const selfRow = sb.find(selfFlag);
    if (!selfRow) continue;
    const selfAgent = agentOf(selfRow);
    if (!selfAgent) continue;

    const sbTeams = groupByTeam(sb, (r) => r.teamId || r.team);
    if (sbTeams.size !== 2) continue;

    // 只拿「我所在的战绩队」去对回放的两队 —— 不能全局取最佳：
    // 两队可能都有一模一样的英雄组合（镜像），全局最佳会把对面认成我。
    const selfTeamKey = normId(selfRow.teamId || selfRow.team);
    const myTeamRows = sbTeams.get(selfTeamKey);
    if (!myTeamRows || !myTeamRows.length) continue;
    const myAgents = agentSet(myTeamRows);

    let best = null;
    for (const [rpTeam, rpRows] of slotsByTeam) {
      const score = overlap(myAgents, agentSet(rpRows));
      if (!best || score > best.score) best = { score, rpTeam };
    }
    // 命中同队的英雄越多越可信；下限 3 个，低于此视为对不上
    if (!best || best.score < 3) continue;

    const selfTeamInReplay = best.rpTeam;
    const myRows = slots.filter((s) => normId(s.team) === normId(selfTeamInReplay)
      && agentOf(s) === selfAgent);
    if (myRows.length === 1) {
      return {
        ok: true,
        slot: Number(myRows[0].slot),
        guid: String(myRows[0].guid || ''),
        confidence: best.score >= 5 ? 'high' : 'medium',
        reason: `按对局时间锁定战绩，用「队伍 + 英雄」唯一匹配（同队英雄重叠 ${best.score}/5）`,
        matchId: String(m.id || ''),
      };
    }
    if (myRows.length > 1) {
      return {
        ok: false,
        reason: 'agent-duplicated',
        candidates: myRows.map((r) => Number(r.slot)),
      };
    }
  }

  // 第二优先：只有「我这场的英雄」，没有十人名单 —— 全局唯一才算数
  for (const { m } of pool) {
    const selfAgent = agentOf(m);
    if (!selfAgent) continue;
    const hit = slots.filter((s) => agentOf(s) === selfAgent);
    if (hit.length === 1) {
      return {
        ok: true,
        slot: Number(hit[0].slot),
        guid: String(hit[0].guid || ''),
        confidence: 'medium',
        reason: '按对局时间锁定战绩，本场该英雄在十人中唯一',
        matchId: String(m.id || ''),
      };
    }
    if (hit.length > 1) {
      return { ok: false, reason: 'agent-duplicated', candidates: hit.map((r) => Number(r.slot)) };
    }
  }

  return { ok: false, reason: 'not-found' };
}

module.exports = { resolveSelfSlot, TIME_WINDOW_MS };
