'use strict';

// 深度复盘：回合级时间线、局诊断、死因画像、首接触、攻守拆分、阵容聚合、
// 同段位分位与目标追踪。全部是纯函数——不读盘、不发请求、不依赖 Electron，
// 缺失字段一律降级为 null 交给渲染层显示「—」，绝不估算。
//
// 数据口径（对应 core/wegame.js 落盘的字段）：
// - roundLog：round_num(0 起) / is_attack / is_win / result / kills / deaths / damage
//             / firstKill(本人首杀) / teamFirstBlood(我方首杀)
// - killEvents：roundNum / killer / victim / weaponId / x,y(击杀者) / deathX,deathY(受害者)
//             / team(击杀者阵营) / gametime(回合内毫秒)
// - scoreboard：十人，agent 已是中文名，team 为「我方 / 对方」
// - raw.detail.players：subject / name / teamId / partyId / characterId / competitiveTier
//             / statsKills|Deaths|Assists / statsRoundsPlayed / totalDamage
//             / totalHeadshots / firstKillCount / statsPlaytimeMillis / economyScore
//
// 明确不做：买枪与经济状态（接口没有）、包点与出生点归属（接口没有）、
// 逐场 KAST 真值（单场 kast 恒为 0 是占位）。相关模块直接不渲染，不做假数据。

const ROUND_MS = 100000;          // 一回合 100 秒；接口给的 gametime 是「开局至今毫秒」，不是回合内时间
const CLOSE_RANGE = 1800;         // 地图单位，约等于近距离对枪
const LATE_CONTACT_MS = 50000;    // 相对首接触超过 50 秒，算这一回合已经进入收尾

// 阶段口径：接口没有回合开始时间（gametime 是整场累计毫秒），所以不能用「回合第几秒」，
// 改成「相对本回合首次击杀过了多久」。这是可计算且不会编造的最近似口径，
// 文案里必须写清是「首杀后」而不是「回合内」。
const PHASES = [
  { key: 'early', label: '首杀后 20 秒内', from: 0, to: 20000 },
  { key: 'mid', label: '首杀后 20–50 秒', from: 20000, to: 50000 },
  { key: 'late', label: '首杀后 50 秒以上', from: LATE_CONTACT_MS, to: Number.POSITIVE_INFINITY },
];

const DEATH_TYPES = [
  { key: 'traded', label: '死得值', hint: '被队友换掉', tone: 'good' },
  { key: 'duel', label: '对枪失败', hint: '首死对枪（含中远距）', tone: 'bad' },
  { key: 'refrag', label: '补位 / 被压进', hint: '非首死、没有被队友换掉', tone: 'warn' },
  { key: 'wasted', label: '无价值死亡', hint: '残局、时间耗尽或人数已定还去对枪', tone: 'bad' },
  { key: 'unknown', label: '无法判定', hint: '缺队伍或时间信息', tone: 'muted' },
];

// 同段位分位的八项指标。DPR 按需求排除，KAST 因单场无真值不给分位。
const PEER_METRICS = [
  { key: 'rating', label: '表现评分', unit: '', better: 'high' },
  { key: 'acs', label: 'ACS', unit: '', better: 'high' },
  { key: 'kda', label: 'KDA', unit: '', better: 'high' },
  { key: 'kd', label: 'KD', unit: '', better: 'high' },
  { key: 'kpr', label: '每回合击杀', unit: '', better: 'high' },
  { key: 'adr', label: 'ADR', unit: '', better: 'high' },
  { key: 'fkr', label: '首杀率', unit: '%', better: 'high' },
  { key: 'hsr', label: '爆头率', unit: '%', better: 'high' },
];

// 注意：Number(null) === 0、Number('') === 0、Number(undefined) === NaN。
// 如果只判断 isFinite，null 会被当成 0，所有 `num(x) !== null` 的空值保护都会失效
// （曾经因此让「首死率未知」走进 toFixed 分支直接崩掉整页）。缺失值必须先显式排除。
function num(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function round1(value) {
  const n = num(value);
  return n === null ? null : Math.round(n * 10) / 10;
}

function avg(list) {
  const nums = list.map(num).filter((n) => n !== null);
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function share(part, total) {
  if (!total) return null;
  return (part / total) * 100;
}

function playersOf(match) {
  const list = match?.raw?.detail?.players;
  return Array.isArray(list) ? list.filter((p) => p && typeof p === 'object') : [];
}

function subjectOf(match) {
  return String(match?.subject || '');
}

function getScoreboard(match) {
  return Array.isArray(match?.scoreboard) ? match.scoreboard.filter((p) => p && typeof p === 'object') : [];
}

// 我方阵营：优先取本人玩家行，其次用「本人击杀事件属于哪个阵营」倒推。
// 都拿不到就返回空串，调用方据此关闭存活曲线与 Trading 判定。
function ourTeam(match) {
  const subject = subjectOf(match);
  const me = playersOf(match).find((p) => String(p.subject) === subject);
  if (me?.teamId) return String(me.teamId);
  const hit = (match?.killEvents || []).find((ev) => String(ev.killer) === subject && ev.team);
  return hit ? String(hit.team) : '';
}

function eventsByRound(match) {
  const map = new Map();
  for (const ev of match?.killEvents || []) {
    const round = num(ev?.roundNum);
    if (round === null) continue;
    if (!map.has(round)) map.set(round, []);
    map.get(round).push(ev);
  }
  for (const list of map.values()) {
    list.sort((a, b) => (num(a.gametime) || 0) - (num(b.gametime) || 0));
  }
  return map;
}

function sortedRounds(match) {
  return (Array.isArray(match?.roundLog) ? match.roundLog : [])
    .filter((r) => r && num(r.round_num) !== null)
    .slice()
    .sort((a, b) => num(a.round_num) - num(b.round_num));
}

/** 阶段：入参是「相对本回合首次击杀已经过了多久」的毫秒数，不是回合内绝对时间。 */
function phaseOf(rel) {
  const t = num(rel);
  if (t === null) return null;
  const hit = PHASES.find((p) => t >= p.from && t < p.to);
  return hit ? hit.key : 'late';
}

function phaseLabel(key) {
  return (PHASES.find((p) => p.key === key) || {}).label || '—';
}

function deathTypeLabel(key) {
  return (DEATH_TYPES.find((t) => t.key === key) || {}).label || '—';
}

// 击杀者与受害者的直线距离（地图单位）。缺坐标或受害者坐标是近似值时返回 null，
// 避免把击杀者位置当受害者位置算出一个假距离。
function distanceOf(ev) {
  if (!ev || ev.deathApprox) return null;
  const values = [ev.x, ev.y, ev.deathX, ev.deathY].map(num);
  if (values.some((v) => v === null)) return null;
  const [kx, ky, dx, dy] = values;
  if (kx === 0 && ky === 0) return null;
  return Math.hypot(kx - dx, ky - dy);
}

function rangeLabel(distance) {
  if (distance === null) return '—';
  if (distance <= CLOSE_RANGE) return '近距';
  if (distance <= CLOSE_RANGE * 2.5) return '中距';
  return '远距';
}

// 十人索引：subject → { name, agentId, tier, teamId }，渲染层拿它把 uuid 换成中文名。
function rosterOf(match, opts = {}) {
  const map = new Map();
  for (const p of playersOf(match)) {
    const subject = String(p.subject || '');
    if (!subject) continue;
    map.set(subject, {
      name: String(p.name || ''),
      agentId: String(p.characterId || ''),
      agent: opts.agentOf ? opts.agentOf(String(p.characterId || '')) : null,
      tier: num(p.competitiveTier),
      teamId: String(p.teamId || ''),
    });
  }
  return map;
}

/**
 * 回合时间线：每回合的攻守、胜负、结果类型、双方存活曲线、关键标签。
 * 存活曲线需要阵营信息；拿不到阵营就把 alive 相关字段留 null，只保留击杀明细。
 */
function buildTimeline(match, opts = {}) {
  const rounds = sortedRounds(match);
  const team = ourTeam(match);
  const subject = subjectOf(match);
  const roster = rosterOf(match, opts);
  const byRound = eventsByRound(match);
  const nameOf = (id) => {
    const hit = roster.get(String(id || ''));
    if (!hit) return '';
    return hit.agent ? `${hit.name}（${hit.agent}）` : hit.name;
  };

  const rows = rounds.map((row) => {
    const round = num(row.round_num);
    const events = byRound.get(round) || [];
    const trackable = Boolean(team);
    let ours = 5;
    let theirs = 5;
    let maxLead = 0;
    let maxGap = 0;
    let reachedOne = false;
    let enemyDownToOne = false;
    const kills = [];
    const seenVictims = new Set();
    const firstAt = events.length ? num(events[0].gametime) : null;

    for (const ev of events) {
      const killerOurs = trackable ? String(ev.team) === team : String(ev.killer) === subject;
      const victimKey = String(ev.victim || '');
      // 接口偶尔会把同一个受害者记两次（不同凶手），存活曲线必须按「每回合每人只死一次」去重，
      // 否则会出现敌方存活 -1 这种不可能的数字。
      const firstDeathOfVictim = victimKey && !seenVictims.has(victimKey);
      if (victimKey) seenVictims.add(victimKey);
      if (trackable && firstDeathOfVictim) {
        // 用受害者自己的阵营判减员：队友误杀时 killerOurs 为真但死的是我方，
        // 按杀手阵营硬减会让敌方存活变成负数。
        const victimTeam = roster.get(victimKey)?.teamId || '';
        const victimOurs = victimTeam ? victimTeam === team : !killerOurs;
        if (victimOurs) ours -= 1; else theirs -= 1;
        const gap = ours - theirs;
        if (gap > maxLead) maxLead = gap;
        if (gap < maxGap) maxGap = gap;
        if (ours <= 1 && theirs >= 1) reachedOne = true;
        if (theirs <= 1 && ours >= 1) enemyDownToOne = true;
      }
      kills.push({
        round,
        at: num(ev.gametime),
        rel: firstAt === null || num(ev.gametime) === null ? null : num(ev.gametime) - firstAt,
        killerOurs,
        killer: nameOf(ev.killer),
        victim: nameOf(ev.victim),
        weaponId: String(ev.weaponId || ''),
        weapon: opts.weaponOf ? opts.weaponOf(String(ev.weaponId || '')) : null,
      });
    }

    const win = num(row.is_win) === 1;
    const tags = [];
    if (round === 0 || round === 12) tags.push('pistol');
    if (num(row.teamFirstBlood) === 1) tags.push('teamFirstKill');
    if (num(row.firstKill) === 1) tags.push('firstKillSelf');
    if (events.length && String(events[0].victim) === subject) tags.push('firstDeathSelf');
    if (trackable) {
      if (!win && maxLead >= 1) tags.push('advantageLost');
      if (win && maxGap <= -2) tags.push('comeback');
      if (win && reachedOne) tags.push('clutch');
      if (!win && enemyDownToOne) tags.push('thrown');
    }

    return {
      round: round + 1,
      index: round,
      side: num(row.is_attack) === 1 ? 'attack' : 'defense',
      win,
      result: row.result || null,
      ourKills: num(row.kills),
      ourDeaths: num(row.deaths),
      damage: num(row.damage),
      endedOurs: trackable ? ours : null,
      endedTheirs: trackable ? theirs : null,
      maxLead: trackable ? maxLead : null,
      maxGap: trackable ? maxGap : null,
      tags,
      kills,
    };
  });

  const played = rows.length;
  const wins = rows.filter((r) => r.win).length;
  return {
    trackable: Boolean(team),
    rounds: rows,
    summary: {
      played,
      wins,
      losses: played - wins,
      winRate: share(wins, played),
      pistol: rows.filter((r) => r.tags.includes('pistol')),
      advantageLost: rows.filter((r) => r.tags.includes('advantageLost')),
      comeback: rows.filter((r) => r.tags.includes('comeback')),
      clutch: rows.filter((r) => r.tags.includes('clutch')),
      thrown: rows.filter((r) => r.tags.includes('thrown')),
    },
  };
}

/**
 * 局诊断：把「这局怎么输的」拆成可点回回合的结论。
 * 规则固定、优先级固定，没有命中任何一条就直说没有单点崩盘。
 */
function diagnose(match, timeline) {
  const t = timeline || buildTimeline(match);
  const rows = t.rounds;
  const findings = [];
  if (!rows.length) {
    return { headline: '这场没有逐回合数据', findings: [{ key: 'no-data', tone: 'muted', title: '缺少逐回合记录', text: 'WeGame 只对竞技对局回传逐回合数据，且需要同步时成功拉到 GetRoundList。重新同步一次可以补上。', rounds: [] }] };
  }
  const won = rows.filter((r) => r.win).length > rows.length / 2;

  const pistol = t.summary.pistol;
  if (pistol.length) {
    const pw = pistol.filter((r) => r.win).length;
    findings.push({
      key: 'pistol',
      tone: pw === 0 ? 'bad' : pw === pistol.length ? 'good' : 'warn',
      title: `手枪局 ${pw}/${pistol.length}`,
      text: pw === 0
        ? '两把手枪局都没拿下，等于每半场开局就欠经济，后面只能靠强起追。'
        : pw === pistol.length
          ? '手枪局全拿，半场开局的经济主动权在你这边。'
          : '手枪局拿下一把，另一半场开局需要用强起或半起追分。',
      rounds: pistol.map((r) => r.round),
    });
  }

  if (t.summary.advantageLost.length) {
    const list = t.summary.advantageLost;
    findings.push({
      key: 'advantageLost',
      tone: 'bad',
      title: `人数领先被翻 ${list.length} 回合`,
      text: `这几回合我方一度人数占优却输掉，说明优势局的处理（等人、守点、别单点追）比枪法更值得修。`,
      rounds: list.map((r) => r.round),
    });
  }

  if (t.summary.thrown.length) {
    const list = t.summary.thrown;
    findings.push({
      key: 'thrown',
      tone: 'bad',
      title: `对面只剩 1 人被翻 ${list.length} 回合`,
      text: '把对手打到 1 人还被翻，通常是残局站位太散、没人卡时间或强开团。',
      rounds: list.map((r) => r.round),
    });
  }

  // 进攻/防守连续失败：找最长连败段，≥3 才值得单独说。
  for (const side of ['attack', 'defense']) {
    const sideRows = rows.filter((r) => r.side === side);
    if (sideRows.length < 3) continue;
    let streak = [];
    let best = [];
    for (const r of sideRows) {
      streak = r.win ? [] : [...streak, r];
      if (streak.length > best.length) best = streak.slice();
    }
    if (best.length >= 3) {
      findings.push({
        key: `streak-${side}`,
        tone: 'bad',
        title: `${side === 'attack' ? '进攻' : '防守'}连续丢 ${best.length} 回合`,
        text: side === 'attack'
          ? '进攻连丢说明默认拉扯没换来信息，或者第一波被打退后没有二次组织。'
          : '防守连丢说明前压与守点的节奏被读穿，或者补位慢一步。',
        rounds: best.map((r) => r.round),
      });
    }
  }

  const sideStat = sideSplit(match);
  for (const side of ['attack', 'defense']) {
    const s = sideStat[side];
    if (s.rounds >= 5 && num(s.winRate) !== null && s.winRate < 30) {
      findings.push({
        key: `crash-${side}`,
        tone: 'bad',
        title: `${side === 'attack' ? '进攻' : '防守'}端只拿到 ${Math.round(s.winRate)}%`,
        text: `${s.rounds} 个${side === 'attack' ? '进攻' : '防守'}回合只赢 ${s.wins} 个，这一侧是这局的主要失分来源。`,
        rounds: sideStat[side].lostRounds,
      });
    }
  }

  const fc = firstContact(match);
  if (fc.rounds >= 5 && num(fc.fdRate) !== null && num(fc.fkRate) !== null && fc.fdRate - fc.fkRate >= 4) {
    findings.push({
      key: 'firstContact',
      tone: 'warn',
      title: `首死 ${fc.fdRate.toFixed(1)}% 高于首杀 ${fc.fkRate.toFixed(1)}%`,
      text: '首接触净亏，说明进点/前压时先倒的多是自己，位置与时机需要更保守。',
      rounds: fc.firstDeathRounds,
    });
  }

  if (t.summary.clutch.length) {
    findings.push({
      key: 'clutch',
      tone: 'good',
      title: `残局拿下 ${t.summary.clutch.length} 回合`,
      text: '打到 1 人还能拿下，这是正向能力，别在复盘时只盯失分。',
      rounds: t.summary.clutch.map((r) => r.round),
    });
  }
  if (t.summary.comeback.length) {
    findings.push({
      key: 'comeback',
      tone: 'good',
      title: `落后两人还能翻 ${t.summary.comeback.length} 回合`,
      text: '落后时的反打是这局的亮点。',
      rounds: t.summary.comeback.map((r) => r.round),
    });
  }

  if (!findings.some((f) => f.tone === 'bad')) {
    findings.push({
      key: 'no-crash',
      tone: 'muted',
      title: '没有单点崩盘',
      text: won ? '这场没有明显的连败段，赢在整体稳定。' : '这场没有明显的连败段，分差是逐回合被磨掉的，重点看死因与首接触。',
      rounds: [],
    });
  }

  return { headline: won ? '这局怎么赢的' : '这局怎么输的', findings };
}

/**
 * 死因画像：本人每一次阵亡的武器、阶段、距离、是否被换，以及四类死亡归类。
 * 归类是启发式规则（顺序：被换 → 无价值 → 对枪失败 → 补位），界面必须标注「推断」。
 * 对枪失败只看「首死 + 有距离数据」，不设距离上限（中远距被点掉也算主动接战）；
 * 坐标近似（distance 为 null）无法判定距离时不归这一类，仍算补位。
 */
function deathProfile(match, opts = {}) {
  const subject = subjectOf(match);
  const team = ourTeam(match);
  const byRound = eventsByRound(match);
  const sides = new Map(sortedRounds(match).map((r) => [num(r.round_num), num(r.is_attack) === 1 ? 'attack' : 'defense']));
  const roster = rosterOf(match, opts);
  const deaths = [];

  for (const [round, list] of byRound) {
    let ours = 5;
    let theirs = 5;
    const seenVictims = new Set();
    const firstAt = list.length ? num(list[0].gametime) : null;
    list.forEach((ev, index) => {
      const killerOurs = team ? String(ev.team) === team : String(ev.killer) === subject;
      const aliveBefore = { ours, theirs };
      const victimKey = String(ev.victim || '');
      const firstDeathOfVictim = victimKey && !seenVictims.has(victimKey);
      if (victimKey) seenVictims.add(victimKey);
      if (team && firstDeathOfVictim) {
        const victimTeam = roster.get(victimKey)?.teamId || '';
        const victimOurs = victimTeam ? victimTeam === team : !killerOurs;
        if (victimOurs) ours -= 1; else theirs -= 1;
      }
      if (String(ev.victim) !== subject) return;

      const at = num(ev.gametime);
      const rel = at === null || firstAt === null ? null : at - firstAt;
      const killer = String(ev.killer || '');
      // Trade 口径与 core/analytics.js 的 contactFromEvents 完全一致：
      // 同一回合内、本人阵亡之后队友击杀凶手，不设时间窗口，保证两处 Trade% 对得上。
      // 另外单独记一个延迟秒数用于展示「换得多快」，不参与判定。
      let traded = null;
      let tradeDelay = null;
      if (team) {
        traded = false;
        for (let i = index + 1; i < list.length; i += 1) {
          const next = list[i];
          if (String(next.victim) !== killer) continue;
          if (String(next.team) !== team) continue;
          traded = true;
          if (at !== null && num(next.gametime) !== null) tradeDelay = Math.round(((num(next.gametime) - at) / 1000) * 10) / 10;
          break;
        }
      }
      const distance = distanceOf(ev);
      const isFirstDeath = index === 0;
      let type = 'unknown';
      if (traded === true) type = 'traded';
      else if (traded === false) {
        // 无价值死亡只看「已经没有打回来的结构」：自己是最后一人，
        // 或者人数落后两人以上且已经打到首杀后 50 秒还在换血。
        if (aliveBefore.ours <= 1 || (aliveBefore.theirs - aliveBefore.ours >= 2 && rel !== null && rel >= LATE_CONTACT_MS)) {
          type = 'wasted';
        } else if (isFirstDeath && distance !== null) {
          type = 'duel';
        } else {
          type = 'refrag';
        }
      }
      const killerInfo = roster.get(killer);
      deaths.push({
        round: round + 1,
        index: round,
        side: sides.get(round) || null,
        at,
        rel,
        phase: phaseOf(rel),
        weaponId: String(ev.weaponId || ''),
        weapon: opts.weaponOf ? opts.weaponOf(String(ev.weaponId || '')) : null,
        killer: killerInfo?.name || '',
        killerAgent: killerInfo?.agent || null,
        killerTier: killerInfo?.tier ?? null,
        distance,
        range: rangeLabel(distance),
        traded,
        tradeDelay,
        type,
        firstDeath: isFirstDeath,
        aliveBefore,
      });
    });
  }

  const byType = {};
  for (const d of deaths) byType[d.type] = (byType[d.type] || 0) + 1;
  const weapons = new Map();
  for (const d of deaths) {
    const key = d.weapon || d.weaponId || '未知武器';
    weapons.set(key, (weapons.get(key) || 0) + 1);
  }
  const opponents = new Map();
  for (const d of deaths) {
    if (!d.killerAgent) continue;
    opponents.set(d.killerAgent, (opponents.get(d.killerAgent) || 0) + 1);
  }
  const phases = {};
  for (const d of deaths) phases[d.phase || 'unknown'] = (phases[d.phase || 'unknown'] || 0) + 1;

  return {
    total: deaths.length,
    deaths,
    byType,
    byPhase: phases,
    byWeapon: [...weapons.entries()].map(([name, count]) => ({ name, count, share: share(count, deaths.length) })).sort((a, b) => b.count - a.count),
    byOpponent: [...opponents.entries()].map(([agent, count]) => ({ agent, count, share: share(count, deaths.length) })).sort((a, b) => b.count - a.count),
    tradeRate: deaths.length ? share(deaths.filter((d) => d.traded === true).length, deaths.length) : null,
    classified: deaths.filter((d) => d.type !== 'unknown').length,
  };
}

/** 首接触：首杀、首死、首杀差、首杀后回合胜率、我方首血回合胜率。 */
function firstContact(match) {
  const rounds = sortedRounds(match);
  const subject = subjectOf(match);
  const byRound = eventsByRound(match);
  const fkRounds = rounds.filter((r) => num(r.firstKill) === 1).map((r) => num(r.round_num));
  const firstDeathRounds = [];
  const fkWin = [];
  const teamFkWin = [];
  for (const r of rounds) {
    const round = num(r.round_num);
    const list = byRound.get(round) || [];
    if (list.length && String(list[0].victim) === subject) firstDeathRounds.push(round);
    if (num(r.firstKill) === 1) fkWin.push({ round, win: num(r.is_win) === 1 });
    if (num(r.teamFirstBlood) === 1) teamFkWin.push({ round, win: num(r.is_win) === 1 });
  }
  const played = rounds.length;
  const wins = rounds.filter((r) => num(r.is_win) === 1).length;
  return {
    rounds: played,
    wins,
    winRate: share(wins, played),
    fk: fkRounds.length,
    fd: firstDeathRounds.length,
    diff: fkRounds.length - firstDeathRounds.length,
    fkRate: share(fkRounds.length, played),
    fdRate: share(firstDeathRounds.length, played),
    winAfterFk: share(fkWin.filter((x) => x.win).length, fkWin.length),
    winAfterTeamFk: share(teamFkWin.filter((x) => x.win).length, teamFkWin.length),
    // 保留原始计数：聚合层要做多场累加，用百分比重算会引入四舍五入误差。
    fkWinCount: fkWin.filter((x) => x.win).length,
    fkWinSamples: fkWin.length,
    teamFkWinCount: teamFkWin.filter((x) => x.win).length,
    teamFkWinSamples: teamFkWin.length,
    fkRounds,
    firstDeathRounds,
    samples: { fk: fkWin.length, teamFk: teamFkWin.length },
  };
}

/** 攻守拆分：两侧各自的回合数、胜率、KPR、ADR、首杀/首死率与手枪局。 */
function sideSplit(match) {
  const rounds = sortedRounds(match);
  const subject = subjectOf(match);
  const byRound = eventsByRound(match);
  const out = {};
  for (const side of ['attack', 'defense']) {
    const rows = rounds.filter((r) => (num(r.is_attack) === 1 ? 'attack' : 'defense') === side);
    const wins = rows.filter((r) => num(r.is_win) === 1).length;
    const kills = rows.map((r) => num(r.kills)).filter((v) => v !== null);
    const damage = rows.map((r) => num(r.damage)).filter((v) => v !== null);
    const fk = rows.filter((r) => num(r.firstKill) === 1).length;
    let fd = 0;
    for (const r of rows) {
      const list = byRound.get(num(r.round_num)) || [];
      if (list.length && String(list[0].victim) === subject) fd += 1;
    }
    const pistols = rows.filter((r) => num(r.round_num) === 0 || num(r.round_num) === 12);
    out[side] = {
      rounds: rows.length,
      wins,
      winRate: share(wins, rows.length),
      kills: kills.reduce((a, b) => a + b, 0),
      // KPR 是「每回合击杀数」，量级在 0.5–1.2，不能乘 100 当百分比。
      kpr: rows.length ? kills.reduce((a, b) => a + b, 0) / rows.length : null,
      adr: avg(damage),
      fk,
      fd,
      fkRate: share(fk, rows.length),
      fdRate: share(fd, rows.length),
      pistolWins: pistols.filter((r) => num(r.is_win) === 1).length,
      pistolRounds: pistols.length,
      lostRounds: rows.filter((r) => num(r.is_win) !== 1).map((r) => num(r.round_num) + 1),
    };
  }
  return out;
}

/** 阵容：优先用十人明细（有 teamId 与 characterId），没有再退到记分板。 */
function lineupOf(match, opts = {}) {
  const roleOf = opts.roleOf || (() => null);
  const agentOf = opts.agentOf || (() => null);
  const team = ourTeam(match);
  const players = playersOf(match);
  let ours = [];
  let theirs = [];

  if (players.length && team) {
    const map = (p) => ({
      name: String(p.name || ''),
      agent: String(agentOf(String(p.characterId || '')) || ''),
      role: roleOf(String(agentOf(String(p.characterId || '')) || '')),
      tier: num(p.competitiveTier),
      isSelf: String(p.subject) === subjectOf(match),
    });
    ours = players.filter((p) => String(p.teamId) === team).map(map);
    theirs = players.filter((p) => String(p.teamId) !== team).map(map);
  } else {
    const rows = getScoreboard(match);
    const map = (r) => ({
      name: String(r.name || ''),
      agent: String(r.agent || ''),
      role: roleOf(String(r.agent || '')),
      tier: num(r.tier),
      isSelf: Boolean(r.isSelf),
    });
    // 记分板来自掌瓦时写「我方 / 对方」，来自 WeGame 时写「我方 / 敌方」，两种都要认；
    // 队伍列不是这两个值（旧数据里是队伍 uuid）就两边都不取，不瞎推阵营。
    const oursRow = (r) => String(r.team || '').includes('我方');
    const theirsRow = (r) => /敌方|对方/.test(String(r.team || ''));
    ours = rows.filter(oursRow).map(map);
    theirs = rows.filter(theirsRow).map(map);
  }

  return {
    ours,
    theirs,
    ourRoles: ours.map((p) => p.role).filter(Boolean),
    theirRoles: theirs.map((p) => p.role).filter(Boolean),
    ourTier: avg(ours.map((p) => p.tier)),
    theirTier: avg(theirs.map((p) => p.tier)),
  };
}

/** 从一场对局里提一笔对手样本（每个玩家一行），用于同段位分位。 */
function sampleRows(match) {
  const rows = [];
  for (const p of playersOf(match)) {
    const rounds = num(p.statsRoundsPlayed) || 0;
    if (rounds <= 0) continue;
    const kills = num(p.statsKills) || 0;
    const deaths = num(p.statsDeaths) || 0;
    const assists = num(p.statsAssists) || 0;
    const damage = num(p.totalDamage);
    const hs = num(p.totalHeadshots);
    const fk = num(p.firstKillCount);
    rows.push({
      subject: String(p.subject || ''),
      name: String(p.name || ''),
      tier: num(p.competitiveTier),
      rounds,
      rating: num(p.performanceScore),
      // ACS 用与 core/analytics.js 相同的派生公式，保证分位口径与报告一致；
      // statsScore / rounds 其实就是表现评分（performanceScore），不能拿来当 ACS。
      acs: damage === null ? null : (damage + kills * 110 + assists * 25
        + (num(p.tripleKillCount) || 0) * 50 + 2 * (num(p.quadraKillCount) || 0) * 50
        + 3 * (num(p.pentaKillCount) || 0) * 50 + 4 * (num(p.sixKillCount) || 0) * 50) / rounds,
      kda: deaths > 0 ? (kills + assists) / deaths : null,
      kd: deaths > 0 ? kills / deaths : null,
      kpr: kills / rounds,
      adr: damage === null ? null : damage / rounds,
      fkr: fk === null ? null : (fk / rounds) * 100,
      hsr: hs === null || kills <= 0 ? null : (hs / kills) * 100,
    });
  }
  return rows;
}

// 段位分组：国服 3 = 黑铁一，每三档一个小段位；6–8 就是青铜一至三。
function tierGroup(tier) {
  const t = num(tier);
  if (t === null || t <= 0) return null;
  return Math.floor((t - 3) / 3);
}

const TIER_GROUPS = ['黑铁', '青铜', '白银', '黄金', '铂金', '钻石', '超凡', '神话', '辐能'];

function tierGroupLabel(tier) {
  const g = tierGroup(tier);
  if (g === null) return '段位未知';
  return TIER_GROUPS[g] ? `${TIER_GROUPS[g]}段` : `第 ${g + 1} 段位组`;
}

/**
 * 同段位分位：池子来自「你自己打过的对局里所有十人玩家」，按段位分组过滤。
 * 这是本地样本分位，不是官方全服百分位——样本量会一起返回，界面必须显示。
 */
function peerPercentiles(matches, opts = {}) {
  const subject = opts.subject || '';
  const tier = num(opts.tier);
  const rows = (Array.isArray(matches) ? matches : []).flatMap(sampleRows);
  const group = tierGroup(tier);
  const pool = group === null ? rows : rows.filter((r) => tierGroup(r.tier) === group);
  const mine = rows.filter((r) => subject && r.subject === subject);
  const items = PEER_METRICS.map((metric) => {
    const values = pool.map((r) => num(r[metric.key])).filter((v) => v !== null);
    const own = avg(mine.map((r) => r[metric.key]));
    let percentile = null;
    if (own !== null && values.length >= 5) {
      const below = values.filter((v) => v < own).length;
      percentile = (below / values.length) * 100;
    }
    return {
      key: metric.key,
      label: metric.label,
      unit: metric.unit,
      value: own,
      percentile,
      samples: values.length,
      poolMedian: values.length ? values.slice().sort((a, b) => a - b)[Math.floor(values.length / 2)] : null,
    };
  });
  return {
    tier,
    tierLabel: tierGroupLabel(tier),
    poolRows: pool.length,
    ownRows: mine.length,
    items,
  };
}

/** 汇总多个对局：首接触、攻守、死因、阵容、经济评分，全部按「有真值的样本」加权。 */
function aggregate(matches, opts = {}) {
  const list = Array.isArray(matches) ? matches : [];
  const fc = { rounds: 0, wins: 0, fk: 0, fd: 0, fkWin: 0, fkSamples: 0, teamFkWin: 0, teamFkSamples: 0 };
  const sides = {
    attack: { rounds: 0, wins: 0, kills: 0, damage: [], fd: 0, fk: 0 },
    defense: { rounds: 0, wins: 0, kills: 0, damage: [], fd: 0, fk: 0 },
  };
  const deathTotals = { total: 0, traded: 0, byType: {}, byWeapon: new Map(), byOpponent: new Map(), byPhase: {} };
  const roleStat = new Map();
  const compStat = new Map();
  const enemyStat = new Map();
  const economy = [];
  let rounds = 0;
  let withRounds = 0;
  let withEvents = 0;

  for (const match of list) {
    const timeline = buildTimeline(match, opts);
    if (timeline.rounds.length) withRounds += 1;
    if ((match.killEvents || []).length) withEvents += 1;
    rounds += timeline.rounds.length;

    const one = firstContact(match);
    fc.rounds += one.rounds;
    fc.wins += one.wins;
    fc.fk += one.fk;
    fc.fd += one.fd;
    fc.fkWin += one.fkWinCount;
    fc.fkSamples += one.fkWinSamples;

    const split = sideSplit(match);
    for (const side of ['attack', 'defense']) {
      const s = split[side];
      sides[side].rounds += s.rounds;
      sides[side].wins += s.wins;
      sides[side].kills += s.kills;
      sides[side].fk += s.fk;
      sides[side].fd += s.fd;
      if (s.adr !== null) sides[side].damage.push(s.adr);
    }

    const deaths = deathProfile(match, opts);
    deathTotals.total += deaths.total;
    deathTotals.traded += deaths.deaths.filter((d) => d.traded === true).length;
    for (const d of deaths.deaths) {
      deathTotals.byType[d.type] = (deathTotals.byType[d.type] || 0) + 1;
      const weapon = d.weapon || d.weaponId || '未知武器';
      deathTotals.byWeapon.set(weapon, (deathTotals.byWeapon.get(weapon) || 0) + 1);
      if (d.killerAgent) deathTotals.byOpponent.set(d.killerAgent, (deathTotals.byOpponent.get(d.killerAgent) || 0) + 1);
      const phase = d.phase || 'unknown';
      deathTotals.byPhase[phase] = (deathTotals.byPhase[phase] || 0) + 1;
    }

    const lineup = lineupOf(match, opts);
    const win = String(match.outcome || '').toLowerCase() === 'win'
      || (num(match.roundsWon) !== null && num(match.roundsLost) !== null && match.roundsWon > match.roundsLost);
    // 只统计「我自己这一场玩的职责」。早前按全队职责聚合，结果每个职责都是 N 场、
    // 胜率也完全一样（因为每支队都五个位置各一个），等于没信息。
    const selfRole = (lineup.ours.find((p) => p.isSelf) || {}).role || null;
    if (selfRole) {
      const cur = roleStat.get(selfRole) || { role: selfRole, count: 0, wins: 0 };
      cur.count += 1;
      if (win) cur.wins += 1;
      roleStat.set(selfRole, cur);
    }
    const compKey = lineup.ours.map((p) => p.agent).filter(Boolean).sort().join(' / ');
    if (compKey) {
      const cur = compStat.get(compKey) || { key: compKey, count: 0, wins: 0, agents: lineup.ours.map((p) => p.agent).filter(Boolean) };
      cur.count += 1;
      if (win) cur.wins += 1;
      compStat.set(compKey, cur);
    }
    for (const agent of new Set(lineup.theirs.map((p) => p.agent).filter(Boolean))) {
      const cur = enemyStat.get(agent) || { agent, count: 0, wins: 0 };
      cur.count += 1;
      if (win) cur.wins += 1;
      enemyStat.set(agent, cur);
    }
    const eco = num(match.economyScore);
    if (eco !== null && eco > 0) economy.push(eco);
  }

  return {
    samples: { matches: list.length, rounds, withRounds, withEvents },
    firstContact: {
      rounds: fc.rounds,
      wins: fc.wins,
      winRate: share(fc.wins, fc.rounds),
      fk: fc.fk,
      fd: fc.fd,
      diff: fc.fk - fc.fd,
      fkRate: share(fc.fk, fc.rounds),
      fdRate: share(fc.fd, fc.rounds),
      winAfterFk: share(fc.fkWin, fc.fkSamples),
      fkSamples: fc.fkSamples,
    },
    sides: {
      attack: {
        rounds: sides.attack.rounds,
        winRate: share(sides.attack.wins, sides.attack.rounds),
        kpr: sides.attack.rounds ? sides.attack.kills / sides.attack.rounds : null,
        adr: avg(sides.attack.damage),
        fkRate: share(sides.attack.fk, sides.attack.rounds),
        fdRate: share(sides.attack.fd, sides.attack.rounds),
      },
      defense: {
        rounds: sides.defense.rounds,
        winRate: share(sides.defense.wins, sides.defense.rounds),
        kpr: sides.defense.rounds ? sides.defense.kills / sides.defense.rounds : null,
        adr: avg(sides.defense.damage),
        fkRate: share(sides.defense.fk, sides.defense.rounds),
        fdRate: share(sides.defense.fd, sides.defense.rounds),
      },
    },
    deaths: {
      total: deathTotals.total,
      tradeRate: share(deathTotals.traded, deathTotals.total),
      byType: DEATH_TYPES.map((t) => ({
        key: t.key,
        label: t.label,
        hint: t.hint,
        tone: t.tone,
        count: deathTotals.byType[t.key] || 0,
        share: share(deathTotals.byType[t.key] || 0, deathTotals.total),
      })),
      byPhase: PHASES.map((p) => ({ key: p.key, label: p.label, count: deathTotals.byPhase[p.key] || 0, share: share(deathTotals.byPhase[p.key] || 0, deathTotals.total) })),
      byWeapon: [...deathTotals.byWeapon.entries()].map(([name, count]) => ({ name, count, share: share(count, deathTotals.total) })).sort((a, b) => b.count - a.count).slice(0, 8),
      byOpponent: [...deathTotals.byOpponent.entries()].map(([agent, count]) => ({ agent, count, share: share(count, deathTotals.total) })).sort((a, b) => b.count - a.count).slice(0, 8),
    },
    lineup: {
      roles: [...roleStat.values()].map((r) => ({ ...r, winRate: share(r.wins, r.count) })).sort((a, b) => b.count - a.count),
      comps: [...compStat.values()].filter((c) => c.count >= 2).map((c) => ({ ...c, winRate: share(c.wins, c.count) })).sort((a, b) => b.count - a.count).slice(0, 6),
      enemies: [...enemyStat.values()].map((e) => ({ ...e, winRate: share(e.wins, e.count) })).sort((a, b) => b.count - a.count).slice(0, 8),
    },
    economy: economy.length ? {
      samples: economy.length,
      mean: avg(economy),
      min: Math.min(...economy),
      max: Math.max(...economy),
    } : { samples: 0, mean: null, min: null, max: null },
  };
}

/**
 * 目标建议：把结语里的建议转成下一场可量化的目标。
 * 只有样本足够才给，最多三条，阈值写死在规则里，避免「拍脑袋数字」。
 */
function suggestTargets(profile) {
  const out = [];
  if (!profile) return out;
  const fc = profile.firstContact || {};
  const sides = profile.sides || {};
  const deaths = profile.deaths || {};

  if (num(fc.fdRate) !== null && num(fc.fkRate) !== null && fc.fdRate - fc.fkRate >= 2) {
    out.push({
      key: 'cut-first-death',
      label: '降低首死率',
      unit: '%',
      current: round1(fc.fdRate),
      goal: Math.max(0, round1(fc.fdRate - 4)),
      direction: 'down',
      why: `当前首死 ${fc.fdRate.toFixed(1)}%，首杀 ${fc.fkRate.toFixed(1)}%，首接触净亏；目标压到 ${Math.max(0, round1(fc.fdRate - 4))}% 以内。`,
    });
  }
  const atk = sides.attack || {};
  const def = sides.defense || {};
  if (num(atk.fdRate) !== null && num(def.fdRate) !== null && atk.fdRate - def.fdRate >= 4) {
    out.push({
      key: 'cut-attack-first-death',
      label: '降低进攻首死率',
      unit: '%',
      current: round1(atk.fdRate),
      goal: Math.max(0, round1(atk.fdRate - 5)),
      direction: 'down',
      why: `进攻首死 ${atk.fdRate.toFixed(1)}%，防守只有 ${def.fdRate.toFixed(1)}%，进点时先倒的多是自己。`,
    });
  }
  if (num(deaths.tradeRate) !== null && deaths.tradeRate < 55) {
    out.push({
      key: 'raise-trade',
      label: '提高 Trade 率',
      unit: '%',
      current: round1(deaths.tradeRate),
      goal: round1(Math.min(75, deaths.tradeRate + 8)),
      direction: 'up',
      why: `阵亡后被队友换掉的比例是 ${deaths.tradeRate.toFixed(1)}%，低于 55% 说明单人被打掉后没人接。`,
    });
  }
  const wasted = (deaths.byType || []).find((t) => t.key === 'wasted');
  if (wasted && num(wasted.share) !== null && wasted.share >= 20) {
    out.push({
      key: 'cut-wasted',
      label: '减少无价值死亡占比',
      unit: '%',
      current: round1(wasted.share),
      goal: Math.max(0, round1(wasted.share - 6)),
      direction: 'down',
      why: `无价值死亡占 ${wasted.share.toFixed(1)}%（残局、时间耗尽或人数已定还去对枪），这些回合本就赢不回来。`,
    });
  }
  if (num(fc.fkRate) !== null && fc.fkRate < 14 && num(fc.rounds) !== null && fc.rounds >= 40) {
    out.push({
      key: 'raise-fk',
      label: '提高首杀率',
      unit: '%',
      current: round1(fc.fkRate),
      goal: round1(Math.min(25, fc.fkRate + 3)),
      direction: 'up',
      why: `首杀率 ${fc.fkRate.toFixed(1)}%，低于 14%；首杀后回合胜率 ${num(fc.winAfterFk) !== null ? fc.winAfterFk.toFixed(1) : '—'}%，先把第一接触打出来。`,
    });
  }
  return out.slice(0, 3);
}

/**
 * 目标追踪：把目标当时的基线存下来，用最近 N 场重算当前值，判断是改善还是退步。
 * 只对「有真值」的目标出结论，样本不足返回 pending。
 */
function evaluateTargets(targets, matches, opts = {}) {
  const list = Array.isArray(targets) ? targets.filter((t) => t && t.key) : [];
  if (!list.length) return [];
  const window = Math.max(1, num(opts.window) || 5);
  const recent = (Array.isArray(matches) ? matches : []).slice(0, window);
  const profile = aggregate(recent, opts);
  const reader = {
    'cut-first-death': () => profile.firstContact.fdRate,
    'cut-attack-first-death': () => profile.sides.attack.fdRate,
    'raise-trade': () => profile.deaths.tradeRate,
    'cut-wasted': () => ((profile.deaths.byType || []).find((t) => t.key === 'wasted') || {}).share ?? null,
    'raise-fk': () => profile.firstContact.fkRate,
  };
  return list.map((target) => {
    const read = reader[target.key];
    const current = read ? read() : null;
    const goal = num(target.goal);
    const base = num(target.base);
    let status = 'pending';
    if (num(current) !== null && goal !== null) {
      const dir = target.direction === 'down' ? -1 : 1;
      const reached = dir > 0 ? current >= goal : current <= goal;
      const delta = base === null ? null : current - base;
      status = reached ? 'reached' : (delta !== null && Math.sign(delta) === dir && delta !== 0 ? 'improving' : (delta === null ? 'pending' : 'behind'));
    }
    return {
      ...target,
      current: round1(current),
      goal,
      base,
      status,
      samples: profile.samples.matches,
      window,
    };
  });
}

/** 页面入口：一次算完整个深度复盘视图。 */
function analyze(matches, opts = {}) {
  const list = Array.isArray(matches) ? matches : [];
  const profile = aggregate(list, opts);
  const subject = opts.subject || list.map(subjectOf).find(Boolean) || '';
  const tier = num(opts.tier) ?? null;
  return {
    ...profile,
    tier,
    tierLabel: tierGroupLabel(tier),
    peer: peerPercentiles(list, { ...opts, subject, tier }),
    targets: suggestTargets(profile),
  };
}

// 双环境导出：Electron 主进程 / node 单测用 module.exports，渲染层用 window.ValoDeep。
const deep = {
  ROUND_MS,
  DEATH_TYPES,
  PEER_METRICS,
  PHASES,
  buildTimeline,
  diagnose,
  deathProfile,
  firstContact,
  sideSplit,
  lineupOf,
  sampleRows,
  peerPercentiles,
  aggregate,
  suggestTargets,
  evaluateTargets,
  analyze,
  tierGroup,
  tierGroupLabel,
  deathTypeLabel,
  phaseLabel,
  rangeLabel,
  phaseOf,
  distanceOf,
  ourTeam,
  subjectOf,
  playersOf,
  sortedRounds,
};

if (typeof module !== 'undefined' && module.exports) module.exports = deep;
if (typeof window !== 'undefined') window.ValoDeep = deep;
