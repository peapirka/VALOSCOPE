'use strict';

// 真实 .vrf 解析适配器（主进程侧）。底层用 ESM 的 @windowsedd/valo-replay-parser
// （逆向 PoC），但它的 parseReplayForApp 丢了视角；这里自定义 Reader 从
// RemoteCharacterUpdates 的 Moves 里把 Yaw/Pitch 一并捞出来，再归一化成
// core/replay.js 认识的 schema。
//
// 纪律：Riot 回放格式未公开、随版本变，解析器可能解不出或解错。任何异常都
// 返回结构化的 { ok:false, error }，由界面明确提示，**绝不返回半截数据冒充分析**。

const KNOWN_MAX_VERSION = 14; // 解析器声明覆盖到的大版本；超出仅提示，不阻止尝试

// 国服负载变换（从 ValorantReplayParser-CN 移植，MIT）。上游库只带国际版
// 12.10/12.11 两套还原算法，国服 release-china-* 每版都换过常数与运算顺序，
// 不认就会把每个字段都读成乱码 —— 这正是「哪个版本都解析不了」的真因。
let CN_TRANSFORM = null;
try { CN_TRANSFORM = require('./vrf-transform-cn.js'); } catch (_) { CN_TRANSFORM = null; }

// 回合边界还原（纯函数）。输入事件的位布局没解出来，但「哪段时间在打」
// 不用输入事件也能拿准 —— 相位结束事件本身就带帧时间。
const { deriveRounds } = require('./replay-rounds.js');


let parserPromise = null;
function loadParser() {
  if (!parserPromise) {
    parserPromise = import('@windowsedd/valo-replay-parser').catch((error) => {
      parserPromise = null;
      throw error;
    });
  }
  return parserPromise;
}

function degToRad(deg) {
  const n = Number(deg);
  return Number.isFinite(n) ? n * Math.PI / 180 : null;
}

/**
 * 俯仰角归一化。回放里 Pitch 用 0..360 编码，>180 表示低头，
 * 不归一化的话「抬头看天」会被算成往上 350°，头线与预瞄全乱。
 */
function normPitchDeg(deg) {
  const n = Number(deg);
  if (!Number.isFinite(n)) return null;
  let d = ((n % 360) + 360) % 360;
  if (d > 180) d -= 360;
  return d;
}

/**
 * 把解析库的对象转成纯数据，供诊断脚本打印。
 * 库对象带原型与循环引用，直接 JSON.stringify 会炸；这里限深、去环、丢函数。
 */
function plainCopy(value, depth = 4, seen = new Set()) {
  if (value === null || value === undefined) return value;
  const t = typeof value;
  if (t === 'number' || t === 'boolean' || t === 'string') return value;
  if (t === 'function') return undefined;
  if (t === 'bigint') return String(value);
  if (typeof value !== 'object') return String(value);
  if (seen.has(value)) return '[circular]';
  if (depth <= 0) return '[deep]';
  seen.add(value);
  if (Array.isArray(value)) {
    return value.slice(0, 64).map((x) => {
      const p = plainCopy(x, depth - 1, seen);
      return p === undefined ? null : p;
    });
  }
  const out = {};
  for (const k of Object.keys(value)) {
    if (k.startsWith('_')) continue;
    const p = plainCopy(value[k], depth - 1, seen);
    if (p !== undefined) out[k] = p;
  }
  return out;
}

/**
 * 从头部 GameSpecificData 里挖出十人的 subject / 英雄。
 * 那段是一坨 JSON 字符串，形如 { playerLoadouts: [{ subject, characterId, loadout }] }。
 */
function readPlayerLoadouts(header) {
  const out = [];
  const data = header && header.GameSpecificData;
  const nodes = Array.isArray(data) ? data : (data ? [data] : []);
  const seen = new Set();
  const walk = (v, depth) => {
    if (depth > 3 || v === null || v === undefined) return;
    if (typeof v === 'string') {
      const s = v.trim();
      if (s.length < 64 || s[0] !== '{') return;
      if (seen.has(s)) return;
      seen.add(s);
      let j = null;
      try { j = JSON.parse(s); } catch (_) { return; }
      if (Array.isArray(j && j.playerLoadouts)) {
        for (const l of j.playerLoadouts) {
          const subject = String((l && l.subject) || '').trim();
          const agentId = String((l && (l.characterId || l.character)) || '').trim().toLowerCase();
          if (subject) out.push({ subject, agentId });
        }
      }
      return;
    }
    if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return; }
    if (typeof v === 'object') { for (const k of Object.keys(v)) walk(v[k], depth + 1); }
  };
  walk(data, 0);
  return out;
}

/**
 * 解析 .vrf 字节为标准化回放数据。
 * @param {Buffer|Uint8Array} bytes
 * @param {{debug?:boolean}} [options] debug=true 时即使拒绝出分析也把原始数据带回来（诊断用）
 * @returns {Promise<{ok:true, replay:object, info:object}|{ok:false, error:string, hint?:string}>}
 */
async function parseVrf(bytes, options = {}) {
  const debug = Boolean(options && options.debug);
  // 诊断用：指定几个导出类型，把它们每一条都按时间顺序留下来。
  // 查「回合边界/伤害/购买有没有独立来源」时必须看全量事件，只看首条样本看不出来。
  const keepTypes = Array.isArray(options && options.keepTypes) ? options.keepTypes.map(String) : null;
  if (!bytes || bytes.length < 64) return { ok: false, error: '回放文件为空或过小，不是有效的 .vrf。' };
  let mod;
  try {
    mod = await loadParser();
  } catch (error) {
    return { ok: false, error: '回放解析器未能加载。', hint: String(error?.message || error) };
  }

  try {
    const { ValorantReplayReader, ParseMode } = mod;
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);

    // 先只读头部拿版本/时长/分支，判断是否在已知范围
    let probe;
    try {
      probe = new ValorantReplayReader(null, ParseMode.EventsOnly).readReplay(u8);
    } catch (error) {
      return {
        ok: false,
        error: '这个回放无法解析，可能来自解析器尚未适配的游戏版本。',
        hint: String(error?.message || error).slice(0, 200),
      };
    }
    const branch = String(probe?.Header?.Branch || probe?.Info?.Branch || '');
    // 分支形如 ++Ares-Core+release-13.11，国服是 ++Ares-Core+release-china-13.11 —— 中间的 -china- 不能漏
    const versionMatch = branch.match(/release-(?:china-)?(\d+)\.(\d+)/);
    const major = versionMatch ? Number(versionMatch[1]) : null;
    const lengthMs = Number(probe?.Info?.LengthInMs) || null;

    // 自定义 Reader：继承库类，重写 onExportRead 收集含视角的移动样本 + 关键事件。
    // 国服分支还要在复制负载后换用我们自己的反混淆实现，所以得拿到祖父类。
    const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);
    const Collector = class extends ValorantReplayReader {
      constructor(...args) {
        super(...args);
        this.out = { moves: [], shots: [], kills: [], damage: [], abilities: [], economy: [], bomb: [], players: [], channelClasses: [] };
        // 诊断用：每种 export 类型出现多少次、字段名长什么样。
        // 版本一变，判断「哪个字段没解出来」全靠这张表，不然只能盲猜。
        this.out.typeCounts = Object.create(null);
        this.out.typeSamples = Object.create(null);
        // keepTypes 指定的类型会逐条留在这里
        this.out.typeEvents = [];
        // 回合边界：ClientGamePhaseEnded 每报一次「某个相位结束」，整场比赛就是一个
        // 稳定的 2→3→4→5→2 循环。回合数、买枪/战斗/结算窗口全靠它，不依赖输入事件。
        this.out.phases = [];
        this._guidPlayers = new Map();
        this._playerStateGuid = new Map();
        // 角色的「槽位顺序」：RemoteCharacterUpdates 数组里的出现次序是稳定的，
        // 正好等于 PlayerArray 的槽位序（0..9 是十个真人）。它是唯一能把
        // 「账号 subject」和「角色 guid」连起来的桥。
        this._slotOrder = [];
        // 本队 / 对方队两份账号名单（每个玩家的 PlayerInfo 里都带本队五人）
        this._teamLists = [];
      }
      onExportRead(channelIndex, group) {
        try { super.onExportRead(channelIndex, group); } catch (_) { /* 单个 export 失败不影响整体 */ }
        if (!group) return;
        const type = group.constructor?.name || '';
        const fields = group;

        // 类型分布：只记录不加工，debug 时随 info 回传。
        this.out.typeCounts[type] = (this.out.typeCounts[type] || 0) + 1;
        if (debug && this.out.typeCounts[type] === 1) {
          try {
            this.out.typeSamples[type] = {
              ch: channelIndex,
              keys: Object.keys(group).filter((k) => !k.startsWith('_')).slice(0, 24),
            };
          } catch (_) { /* 取样失败不影响解析 */ }
        }
        // 指定的类型逐条留存（带帧时间），供诊断脚本还原事件序列
        if (keepTypes && keepTypes.indexOf(type) >= 0) {
          try {
            this.out.typeEvents.push({
              type,
              ch: channelIndex,
              t: Number(this.currentFrameTimeSeconds) || 0,
              data: plainCopy(fields, 4),
            });
          } catch (_) { /* 单条留存失败不影响解析 */ }
        }

        // 回合边界
        if (type === 'ClientGamePhaseEnded') {
          const phase = numOrNull(fields.OldPhase);
          if (phase !== null) {
            this.out.phases.push({ t: Number(this.currentFrameTimeSeconds) || 0, phase });
          }
        }

        // 移动：含视角
        if (type === 'ReplaysClientReceiveRemoteCharacterUpdatesSingleArrayNoAutonomous') {
          const updates = fields.RemoteCharacterUpdates || [];
          for (const u of updates) {
            const guid = numOrNull(u.ShooterCharacterNetGuidValue);
            if (guid === null) continue;
            const guidStr = String(guid);
            // 记录槽位顺序（含可操控物，取用时只认前十个真人）
            if (this._slotOrder.indexOf(guidStr) === -1) this._slotOrder.push(guidStr);
            const stream = u.ComponentDataStream;
            if (!stream || !Array.isArray(stream.Moves)) continue;
            for (const m of stream.Moves) {
              const pos = m && (m.Position || m.position);
              if (!pos || !Number.isFinite(pos.X)) continue;
              const t = numOrNull(m.Timestamp);
              if (t === null) continue;
              this.out.moves.push({
                guid: guidStr, t,
                // 绝对帧时间（秒）。m.Timestamp 是每个角色各自自增的序号，不是毫秒，
                // 拿它没法跟回合边界对齐；这一层帧时间才是全场统一的时钟。
                ft: Number(this.currentFrameTimeSeconds) || 0,
                x: pos.X, y: pos.Y, z: pos.Z ?? null,
                yaw: degToRad(m.Yaw),
                // Pitch 是 0..360 编码，必须归一化到 -180..180，否则「低头」会被当成「抬头 350°」
                pitch: degToRad(normPitchDeg(m.Pitch)),
              });
            }
          }
        }

        // 账号名单：每个玩家的 PlayerInfo 都带着本队五人的 subject
        if (type === 'OwnerExclusivePlayerInfo') {
          const arr = fields.AllPlayersObfuscatedPlayerInformation;
          if (Array.isArray(arr) && arr.length) {
            const subs = arr.map((x) => String((x && x.SubjectUniqueId) || '')).filter(Boolean);
            if (subs.length) {
              const key = subs.slice().sort().join('|');
              if (!this._teamLists.some((t) => t.key === key)) this._teamLists.push({ key, subs });
            }
          }
        }

        // 玩家状态：名字/队伍/英雄（字段名随版本不同，尽量兼容）
        if (/PlayerState/i.test(type)) {
          const guid = numOrNull(fields.NetGUID ?? fields.OwnerGuid);
          const name = fields.PlayerName ?? fields.Name;
          if (guid !== null && typeof name === 'string' && name) {
            this._guidPlayers.set(String(guid), {
              guid: String(guid), name,
              team: fields.TeamId != null ? String(fields.TeamId) : (fields.AllianceFilter != null ? String(fields.AllianceFilter) : ''),
              agent: String(fields.CharacterId ?? fields.AgentId ?? ''),
            });
          }
        }
      }
      /**
       * 负载反混淆。国服 13.x 用移植来的变换；其余走上游实现。
       * 上游只认 release-<数字>.<数字>，国服分支中间有 -china-，正则匹配不上会
       * 悄悄退回 12.10 算法 —— 结果是解出一堆字段但全是乱码。
       */
      receivedReplicatorBunch(bunch, archive, repObject, bHasRepLayout) {
        const branch = String(this.replay?.Header?.Branch || '');
        const ver = CN_TRANSFORM && CN_TRANSFORM.chinaVersionOf(branch);
        const supported = ver && CN_TRANSFORM.supportedChinaVersions.indexOf(ver) >= 0;
        if (!supported) {
          return super.receivedReplicatorBunch(bunch, archive, repObject, bHasRepLayout);
        }
        const payloadBits = archive.getBitsLeft();
        if (payloadBits <= 0) {
          return super.receivedReplicatorBunch(bunch, archive, repObject, bHasRepLayout);
        }
        try {
          const raw = this.copyPayload(archive, payloadBits);
          let seed = payloadBits >>> 0;
          const channel = this.channels[bunch.ChIndex];
          if (channel && channel.ActorId !== undefined && channel.ActorId !== null) {
            seed = (seed ^ Number(channel.ActorId)) >>> 0;
          }
          const transformed = CN_TRANSFORM.applyChinaTransform(raw, payloadBits, seed, branch);
          if (!transformed) {
            return super.receivedReplicatorBunch(bunch, archive, repObject, bHasRepLayout);
          }
          const transformedReader = this.createReader(transformed, payloadBits, archive);
          const transformedBunch = Object.create(Object.getPrototypeOf(bunch));
          Object.assign(transformedBunch, bunch);
          transformedBunch.Archive = transformedReader;
          return ValoBase.receivedReplicatorBunch.call(this, transformedBunch, transformedReader, repObject, bHasRepLayout);
        } catch (_) {
          // 变换失败就退回上游路径，绝不因为一处异常把整份文件判死
          return super.receivedReplicatorBunch(bunch, archive, repObject, bHasRepLayout);
        }
      }
      onChannelOpened(channelIndex, actor) {
        try {
          const channel = this.channels[channelIndex];
          const a = channel && channel.Actor ? channel.Actor : actor;
          let path = '';
          if (channel && channel.ArchetypeId !== undefined && this.netGuidCache?.tryGetPathName) {
            path = this.netGuidCache.tryGetPathName(channel.ArchetypeId) || '';
          }
          if (a?.Location) {
            this.out.channelClasses.push({ t: this.currentFrameTimeSeconds || 0, x: a.Location.X, y: a.Location.Y, cls: String(path) });
          }
        } catch (_) { /* ignore */ }
      }
    };

    const reader = new Collector(null, ParseMode.Full);
    reader.readReplay(u8);

    // 玩家名单：优先 onExportRead 收集（Map 挂在 reader 上，不在 out 里——这里曾有取值 bug，任何文件都会在此崩）
    const players = [...(reader._guidPlayers || new Map()).values()];
    if (!players.length) {
      for (const rec of (reader.exports || [])) {
        const f = rec.fields || {};
        const name = f.PlayerName ?? f.Name;
        if (typeof name === 'string' && name && f.NetGUID != null) {
          players.push({ guid: String(f.NetGUID), name, team: f.TeamId != null ? String(f.TeamId) : '', agent: String(f.CharacterId ?? '') });
        }
      }
    }

    // 十人槽位：数组顺序 ↔ playerLoadouts 顺序（同一份 PlayerArray 序）。
    // 有了它，「角色 guid」才有账号与英雄，才谈得上认人。
    const loadouts = readPlayerLoadouts(probe && probe.Header);
    const slotOrder = (reader._slotOrder || []).slice(0, 10);
    const teamLists = reader._teamLists || [];
    const slots = slotOrder.map((guid, slot) => {
      const lo = loadouts[slot] || {};
      const subject = String(lo.subject || '');
      const agentId = String(lo.agentId || '').toLowerCase();
      let team = '';
      if (subject && teamLists.length) {
        const idx = teamLists.findIndex((t) => t.subs.indexOf(subject) !== -1);
        if (idx >= 0) team = String.fromCharCode(65 + idx);
      }
      return { slot, guid: String(guid), subject, agentId, team };
    });

    const levelPath = (() => {
      const l = probe && probe.Header && probe.Header.LevelNamesAndTimes;
      if (Array.isArray(l) && Array.isArray(l[0]) && typeof l[0][0] === 'string') return l[0][0];
      return '';
    })();
    const mapId = levelPath ? String(levelPath).split('/').filter(Boolean).pop() || '' : '';
    // Info.Timestamp 解析器给的是 Date 对象，统一转成 ISO 字符串再往下走（界面和比对都认这个）
    const tsRaw = probe && probe.Info && probe.Info.Timestamp;
    const timestamp = tsRaw instanceof Date && Number.isFinite(tsRaw.getTime())
      ? tsRaw.toISOString()
      : String(tsRaw || '');

    const derived = deriveRounds(reader.out.phases);
    const roundWindows = derived.rounds.map((r) => ({
      index: r.index,
      startMs: Math.round(r.startSec * 1000),
      combatStartMs: Math.round(r.combatStartSec * 1000),
      combatEndMs: Math.round(r.combatEndSec * 1000),
      endMs: Math.round(r.endSec * 1000),
    }));

    const replay = {
      meta: {
        source: 'file',
        version: versionMatch ? `${versionMatch[1]}.${versionMatch[2]}` : null,
        branch,
        lengthMs,
        map: '',
        mapId,
        agent: '',
        timestamp,
      },
      slots,
      players,
      selfGuid: '',
      // rounds 是「逐回合击杀复盘」用的，需要击杀事件，目前仍为空。
      // roundWindows 是纯边界（买枪/战斗/结算窗口），不需要击杀，单独放。
      rounds: [],
      roundWindows,
      moves: reader.out.moves,
      shots: reader.out.shots,
      kills: reader.out.kills,
      damage: reader.out.damage,
      abilities: reader.out.abilities,
      economy: reader.out.economy,
      bomb: reader.out.bomb,
    };

    const warnings = [];
    if (major !== null && major > KNOWN_MAX_VERSION) {
      warnings.push(`回放来自 v${major} 大版本，解析器可能尚未适配，部分指标会缺失。`);
    }
    if (!replay.moves.length) warnings.push('没有解出任何位置/视角样本，无法做枪法与站位分析。');
    if (replay.moves.length && !replay.moves.some((m) => m.yaw !== null)) {
      warnings.push('位置解出了，但没有视角（yaw/pitch），准星、头线、拉枪三项将无法计算。');
    }
    if (!players.length) warnings.push('没有解出玩家名单，击杀/阵营归属可能显示不完整。');

    // 能打开文件、却一个角色位置和一个槽位都解不出来：这是「版本没适配」，不是「文件损坏」。
    // 纪律：不许拿这种空数据往下走冒充分析，直接说清原因。
    if (!replay.moves.length && !slots.length) {
      const vLabel = versionMatch ? `${versionMatch[1]}.${versionMatch[2]}` : '未知版本';
      const china = /china/i.test(branch);
      const seen = Object.entries(reader.out.typeCounts || {})
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([k, v]) => `${k}×${v}`);
      // 把已经适配的国服版本摆出来：用户才知道是「这个版本还没做」而不是文件坏了
      const have = CN_TRANSFORM && CN_TRANSFORM.supportedChinaVersions
        ? CN_TRANSFORM.supportedChinaVersions.join(' / ')
        : '';
      const tail = china && have
        ? `目前适配的国服版本：${have}。`
        : '';
      return {
        ok: false,
        error: '这份回放能打开，但解不出角色位置与视角数据。',
        hint: `分支 ${branch || '未知'}（${vLabel}）${china ? ' 是国服分支，字段布局与解析器适配的版本不同' : '，解析器还跟不上这个版本'}。${tail}文件本身没有损坏：同目录下换几个版本结果一样，就是版本适配问题，不是文件问题。`,
        // 诊断用：把「到底解出了哪些导出类型」带回去。
        // 分不清「变换算错了（解出来是乱码）」和「这个版本压根没有位置那条导出」时，看这张表。
        seen,
        debug: debug ? { typeCounts: reader.out.typeCounts, typeSamples: reader.out.typeSamples } : undefined,
      };
    }

    // 位置和槽位都有了，但「哪个槽位是本人」要靠外部账号数据反推（回放本身不存）。
    // 这里不拒绝——把十人槽位交出去，由主进程用战绩认人；认不出就让用户点一下。
    return {
      ok: true,
      replay,
      needSelf: !replay.selfGuid,
      info: {
        branch,
        version: replay.meta.version,
        lengthMs,
        moves: replay.moves.length,
        withView: replay.moves.filter((m) => m.yaw !== null).length,
        players: players.length,
        slots: slots.length,
        teams: teamLists.length,
        rounds: roundWindows.length,
        halftimeMs: derived.halftimeMs === null ? null : Math.round(derived.halftimeMs * 1000),
        mapId,
        timestamp,
        warnings,
      },
      // 诊断用：成功时也给一份导出统计。位置解出来了不代表别的层解出来了，
      // 查「回合/击杀/经济有没有独立来源」时就得看这张表。
      debug: debug ? { typeCounts: reader.out.typeCounts, typeSamples: reader.out.typeSamples, typeEvents: reader.out.typeEvents } : undefined,
    };
  } catch (error) {
    return {
      ok: false,
      error: '解析回放时出错，这个文件可能损坏或来自不兼容的版本。',
      hint: String(error?.message || error).slice(0, 200),
    };
  }
}

function numOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

const api = { parseVrf };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
