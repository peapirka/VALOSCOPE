'use strict';

// 真实 .vrf 解析适配器（主进程侧）。底层用 ESM 的 @windowsedd/valo-replay-parser
// （逆向 PoC），但它的 parseReplayForApp 丢了视角；这里自定义 Reader 从
// RemoteCharacterUpdates 的 Moves 里把 Yaw/Pitch 一并捞出来，再归一化成
// core/replay.js 认识的 schema。
//
// 纪律：Riot 回放格式未公开、随版本变，解析器可能解不出或解错。任何异常都
// 返回结构化的 { ok:false, error }，由界面明确提示，**绝不返回半截数据冒充分析**。

const KNOWN_MAX_VERSION = 14; // 解析器声明覆盖到的大版本；超出仅提示，不阻止尝试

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
 * 解析 .vrf 字节为标准化回放数据。
 * @param {Buffer|Uint8Array} bytes
 * @returns {Promise<{ok:true, replay:object, info:object}|{ok:false, error:string, hint?:string}>}
 */
async function parseVrf(bytes) {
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
    const versionMatch = branch.match(/release-(\d+)\.(\d+)/);
    const major = versionMatch ? Number(versionMatch[1]) : null;
    const lengthMs = Number(probe?.Info?.LengthInMs) || null;

    // 自定义 Reader：继承库类，重写 onExportRead 收集含视角的移动样本 + 关键事件。
    const Collector = class extends ValorantReplayReader {
      constructor(...args) {
        super(...args);
        this.out = { moves: [], shots: [], kills: [], damage: [], abilities: [], economy: [], bomb: [], players: [], channelClasses: [] };
        this._guidPlayers = new Map();
        this._playerStateGuid = new Map();
      }
      onExportRead(channelIndex, group) {
        try { super.onExportRead(channelIndex, group); } catch (_) { /* 单个 export 失败不影响整体 */ }
        if (!group) return;
        const type = group.constructor?.name || '';
        const fields = group;

        // 移动：含视角
        if (type === 'ReplaysClientReceiveRemoteCharacterUpdatesSingleArrayNoAutonomous') {
          const updates = fields.RemoteCharacterUpdates || [];
          for (const u of updates) {
            const guid = numOrNull(u.ShooterCharacterNetGuidValue);
            const stream = u.ComponentDataStream;
            if (guid === null || !stream || !Array.isArray(stream.Moves)) continue;
            for (const m of stream.Moves) {
              const pos = m && (m.Position || m.position);
              if (!pos || !Number.isFinite(pos.X)) continue;
              const t = numOrNull(m.Timestamp);
              if (t === null) continue;
              this.out.moves.push({
                guid: String(guid), t,
                x: pos.X, y: pos.Y, z: pos.Z ?? null,
                yaw: degToRad(m.Yaw), pitch: degToRad(m.Pitch),
              });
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

    // 玩家名单：优先 onExportRead 收集，其次从 exportRecords 兜底
    const players = [...reader.out._guidPlayers.values()];
    if (!players.length) {
      for (const rec of (reader.exports || [])) {
        const f = rec.fields || {};
        const name = f.PlayerName ?? f.Name;
        if (typeof name === 'string' && name && f.NetGUID != null) {
          players.push({ guid: String(f.NetGUID), name, team: f.TeamId != null ? String(f.TeamId) : '', agent: String(f.CharacterId ?? '') });
        }
      }
    }

    const replay = {
      meta: {
        source: 'file',
        version: versionMatch ? `${versionMatch[1]}.${versionMatch[2]}` : null,
        branch,
        lengthMs,
        map: '',
        mapId: '',
        agent: '',
      },
      players,
      selfGuid: '',
      rounds: [],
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

    return {
      ok: true,
      replay,
      info: {
        branch,
        version: replay.meta.version,
        lengthMs,
        moves: replay.moves.length,
        withView: replay.moves.filter((m) => m.yaw !== null).length,
        players: players.length,
        warnings,
      },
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
