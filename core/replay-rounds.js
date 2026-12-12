'use strict';
/**
 * 回合边界还原（纯函数，不读盘不联网）。
 *
 * 依据：回放里的 `ClientGamePhaseEnded` 每报一条「某个相位在这个时刻结束了」。
 * 国服 13.09 / 13.10 / 13.11 三版实测，相位循环完全一致：
 *
 *   1 载入结束    2 回合间过渡（~0–1s）   3 买枪阶段（~30s）
 *   4 战斗阶段（30–90s）                  5 结算画面（~7s）   6 半场换边
 *
 * 所以一个回合的战斗窗口 = [相位3结束, 相位4结束]，
 * 整个回合 = [上一回合相位5结束, 本回合相位5结束]。
 *
 * 这套东西是绕开输入事件的：InputEventData 的位布局至今没解出来，
 * 但「哪段时间在打」不需要输入事件也能拿准。
 */

const PHASE = {
  LOADED: 1,
  TRANSITION: 2,
  BUY: 3,
  COMBAT: 4,
  SETTLE: 5,
  HALFTIME: 6,
};

/**
 * @param {Array<{t:number, phase:number}>} phases 相位结束事件（帧时间秒 + 相位号）
 * @returns {{rounds:Array, halftimeMs:number|null, buyCount:number, combatCount:number}}
 */
function deriveRounds(phases) {
  const list = (Array.isArray(phases) ? phases : [])
    .filter((e) => e && Number.isFinite(Number(e.t)) && Number.isFinite(Number(e.phase)))
    .map((e) => ({ t: Number(e.t), phase: Number(e.phase) }))
    .sort((a, b) => a.t - b.t);

  const rounds = [];
  let halftimeMs = null;
  let settleEnd = null; // 上一回合的结算结束时刻 = 下一回合的起点
  let buyEnd = null; // 本回合买枪结束 = 战斗开始

  for (const e of list) {
    switch (e.phase) {
      case PHASE.HALFTIME:
        if (halftimeMs === null) halftimeMs = e.t;
        break;
      case PHASE.BUY:
        buyEnd = e.t;
        break;
      case PHASE.COMBAT: {
        if (buyEnd === null) break; // 没有买枪记录就不猜战斗窗口
        const round = {
          index: rounds.length + 1,
          // 回合起点：上一回合结算结束；第一回合没有上家，退到买枪结束前 30s，
          // 但绝不早于 0（录制开始时可能已经买了一半）
          startSec: Math.max(0, settleEnd === null ? buyEnd - 30 : settleEnd),
          combatStartSec: buyEnd,
          combatEndSec: e.t,
          endSec: e.t,
        };
        round.buySec = round.combatStartSec - round.startSec;
        round.combatSec = round.combatEndSec - round.combatStartSec;
        // 战斗时长为负说明相位序乱了，这条不要
        if (round.combatSec > 0) rounds.push(round);
        buyEnd = null;
        break;
      }
      case PHASE.SETTLE:
        if (rounds.length) {
          rounds[rounds.length - 1].endSec = e.t;
          rounds[rounds.length - 1].settleSec = e.t - rounds[rounds.length - 1].combatEndSec;
        }
        settleEnd = e.t;
        break;
      default:
        break;
    }
  }

  return {
    rounds,
    halftimeMs,
    buyCount: list.filter((e) => e.phase === PHASE.BUY).length,
    combatCount: list.filter((e) => e.phase === PHASE.COMBAT).length,
  };
}

/** 把「帧时间秒」落进第几个回合的战斗窗口；不在任何战斗窗口里返回 0。
 *  窗口既可能是 deriveRounds 输出的秒字段，也可能是 vrf 层转成毫秒后的
 *  combatStartMs/combatEndMs。两种都认，免得调一次换一次单位就悄悄算成 0。 */
function roundAt(rounds, sec) {
  const s = Number(sec);
  if (!Number.isFinite(s) || !Array.isArray(rounds)) return 0;
  const startOf = (r) => {
    const v = r.combatStartSec !== undefined ? Number(r.combatStartSec) : Number(r.combatStartMs) / 1000;
    return Number.isFinite(v) ? v : null;
  };
  const endOf = (r) => {
    const v = r.combatEndSec !== undefined ? Number(r.combatEndSec) : Number(r.combatEndMs) / 1000;
    return Number.isFinite(v) ? v : null;
  };
  for (const r of rounds) {
    const a = startOf(r);
    const b = endOf(r);
    if (a === null || b === null) continue;
    if (s >= a && s <= b) return r.index;
  }
  return 0;
}

module.exports = { deriveRounds, roundAt, PHASE };
