'use strict';

// 原创「战术教练」点评层 ——  VALOSCOPE 无畏档案
//
// 设计纪律（写在最前面，改这个文件前先读）：
// 1. 这不是打分表。竞品那种「身法/枪法/打法/思路/残局五维打分 + 观察/建议 +
//    AI 追问框」的结构一概不用。这里按「一局里真实的决策顺序」组织：
//    开局经济 → 控图架位 → 首次接触 → 交火枪法 → 交火之后 → 残局处理。
// 2. 每条点评必须挂在一个真值字段上（view 里 analyzeReplay 算出来的值）。
//    数字收进 evidence，主文案说人话。
// 3. 每条标 confidence：
//      'data'      —— 判据来自回放真值（位置/角度/时间/花销）
//      'inferred'  —— 真值 + 战术经验；回放无按键、无声音时只能推断
//      'unknown'   —— 信息不足，明确不下结论（区别于竞品的「每段都编一句」）
// 4. 战术原理来自公开的 VALORANT 共识（急停、头线、预瞄、交叉火力、补枪、
//    经济纪律、残局时间/人数/包状态），阈值是经验值、不是游戏真值，界面须标注。
// 5. 结果 ≠ 决策质量。只用「当时牌面」评判，不因回合输赢倒推对错。
// 6. 纯函数，双环境可用。导出名 coachApi，顶层不声明 api/RAD/TAU 等
//    与 app.js / replay.js 冲突的全局名。
// 7. 术语口径统一从 core/glossary.js 取（中文主文案，英文只做检索别名）。
//    每条点评带 terms，界面能展开「这条用到哪些术语、术语本身怎么讲」。
// 8. 英雄打法从 core/heroes.js 取：30 英雄各有不同的定位与技能时机。
//    回放不记录「具体哪一发是什么技能」，所以英雄层只讲该英雄的打法原则，
//    不冒充能判具体技能交得对不对。命名 coachHeroLib 避免顶层 const 重名。

// 术语库：Node 直接 require；渲染层按 index.html 的脚本顺序取 window.ValoGlossary。
const coachGlossaryLib = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
  ? require('./glossary.js')
  : (typeof window !== 'undefined' ? window.ValoGlossary : null);

// 英雄库：Node 直接 require；渲染层按 index.html 的脚本顺序取 window.ValoHeroes。
const coachHeroLib = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
  ? require('./heroes.js')
  : (typeof window !== 'undefined' ? window.ValoHeroes : null);

function coachTerm(name) {
  if (!coachGlossaryLib || typeof coachGlossaryLib.glossaryTerm !== 'function') return null;
  const t = coachGlossaryLib.glossaryTerm(name);
  return t ? { term: t.term, key: t.key } : null;
}

const COACH_STAGES = ['开局经济', '控图架位', '首次接触', '交火枪法', '交火之后', '残局处理', '英雄打法'];

function coachNum(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function coachPct(value) {
  const n = coachNum(value);
  return n === null ? null : Math.round(n * 10) / 10;
}

// ---------------------------------------------------------------------------
// 知识库：每条是一段可复用的战术常识 + 触发条件 + 教练口吻的输出
// test(view) 只判「这条讲不讲」，severity 决定排序，不决定对错。
// ---------------------------------------------------------------------------
const COACH_KB = [
  // ---- 开局经济 ----
  {
    id: 'eco-discipline', stage: '开局经济', severity: 2, confidence: 'data',
    terms: ['经济局', '全起', '半起', '手枪局'],
    test(v) {
      const e = v.economy || {};
      const eco = coachNum(e.eco);
      return eco !== null && eco >= 2 && coachNum(e.fullBuy) !== null;
    },
    claim(v) {
      const e = v.economy || {};
      const eco = coachNum(e.eco) || 0;
      const full = coachNum(e.fullBuy) || 0;
      return `这局有 ${eco} 个回合没攒够钱、${full} 个回合是全起。经济起伏本身没错，要看的是省钱的回合有没有真的省下来。`;
    },
    why: '经济是团队资源：全起是步枪 2900 加重甲 1000 再加技能，约 3900 起、实际要 4400 左右；经济局该几乎不花钱，目标是耗对方经济并为下一回合攒出全起。连败奖励按 1900→2400→2900 递增，攒出来的全装才是翻盘点。全队经济不统一（有人长枪有人手枪）等于主动送优势。',
    drill: '买枪前看一眼队友经济：能一起全起就一起，不能就一起省。经济局只带手枪、顶多留一个关键技能，别中途花掉 1200 买半把枪。',
    evidence(v) {
      const e = v.economy || {};
      return [
        { label: '全起回合', value: `${coachNum(e.fullBuy) ?? '—'} 局` },
        { label: '经济局', value: `${coachNum(e.eco) ?? '—'} 局` },
        { label: '全起胜率', value: e.fullBuyWin === null || e.fullBuyWin === undefined ? '—' : `${coachPct(e.fullBuyWin)}%` },
        { label: '经济局胜率', value: e.ecoWin === null || e.ecoWin === undefined ? '—' : `${coachPct(e.ecoWin)}%` },
      ];
    },
  },

  // ---- 控图架位 ----
  {
    id: 'preaim-first-duel', stage: '控图架位', severity: 3, confidence: 'data',
    terms: ['预瞄', '爆头线', '架过点'],
    test(v) {
      const p = coachNum((v.preAim || {}).firstDuelPreAimed);
      return p !== null && p < 50;
    },
    claim(v) {
      const p = coachPct(v.preAim.firstDuelPreAimed);
      return `多数回合的第一波交火，你的准星还没提前架到位置（只有 ${p}% 的回合是架好再打）。等于每一波都从「看到人 → 再找人」开始。`;
    },
    why: '人的反应有物理下限，提前把准星放在头线能把这段反应时间省掉；而清角、架位、架过点都是地图知识，不是手感。头线也不是死水平线，上下坡和过箱子都要重新判断。',
    drill: '进点前先用 1 秒把准星贴到头线高度，沿常见架位扫过去；别让准星跟着脚走。每个回合开局问一句「这个角如果有人，准星该在哪」。',
    evidence(v) {
      return [
        { label: '首波已架好', value: `${coachPct(v.preAim.firstDuelPreAimed)}%` },
        { label: '主架朝向', value: (v.preAim.angles || [])[0] ? `${(v.preAim.angles[0].angle % 360)}° 一带` : '—' },
        { label: '朝向样本', value: `${coachNum(v.preAim.samples) ?? '—'} 帧` },
      ];
    },
  },
  {
    id: 'angle-monotony', stage: '控图架位', severity: 1, confidence: 'inferred',
    terms: ['直架', '斜架', '非预瞄位', '近大远小'],
    test(v) {
      const a = ((v.preAim || {}).angles || [])[0];
      return Boolean(a) && coachNum(a.share) !== null && coachNum(a.share) >= 30;
    },
    claim(v) {
      const a = v.preAim.angles[0];
      return `你的架枪方向相当集中，约 ${coachPct(a.share)}% 的架点时间朝同一带。固定架位一旦被对手预瞄，就很难靠反应赢回来。`;
    },
    why: '同一枪线只该站一个人；交叉火力来自两个不同掩体、两条不同角度。长时间只朝一个方向，容易被针对性预瞄。还要注意近大远小：离掩体远的一方视野更广、先看到人，贴墙直架往往是劣势角；斜架、非预瞄位才是低成本的变招。',
    drill: '架点 20~30 秒没信息就换位，射击角度从直架改成斜架；和队友错开枪线，让两个人从两个掩体打同一个入口。',
    evidence(v) {
      return (v.preAim.angles || []).slice(0, 3).map((a) => ({ label: `${a.angle % 360}° 一带`, value: `占 ${coachPct(a.share)}% · ${a.holdMs}ms` }));
    },
  },

  // ---- 首次接触 ----
  {
    id: 'first-contact', stage: '首次接触', severity: 1, confidence: 'data',
    terms: ['默认', '静音接触', '提前枪'],
    test(v) {
      const fk = coachNum((v.contact || {}).firstKills);
      const fd = coachNum((v.contact || {}).firstDeaths);
      return fk !== null && fd !== null && fk >= fd && fk > 0;
    },
    claim(v) {
      const c = v.contact;
      return `这局你拿到 ${c.firstKills} 次首杀、${c.firstDeaths} 次首死。先手做得足，说明进点时机和架位选择是对路的。`;
    },
    why: '首杀能直接改变那一回合的人数账，也会逼对方改默认的防守布置。先手通常来自静音接触拿到信息、或提前枪卡住常规位。这里只看「先手是谁」，不把回合输赢算进来。',
    drill: '保持现在的进点节奏，但每次首杀后立刻想两件事：要不要换位、队友能不能补上第二条枪线；开枪暴露位置后别站着等第二个人。',
    evidence(v) {
      return [
        { label: '首杀', value: `${coachNum(v.contact.firstKills) ?? '—'} 次` },
        { label: '首死', value: `${coachNum(v.contact.firstDeaths) ?? '—'} 次` },
        { label: '统计回合', value: `${coachNum(v.contact.rounds) ?? '—'} 局` },
      ];
    },
  },

  // ---- 交火枪法 ----
  {
    id: 'headline-height', stage: '交火枪法', severity: 3, confidence: 'data',
    terms: ['爆头线', '预瞄', '急停', '一发爆头'],
    test(v) {
      const a = v.aim || {};
      const h = coachNum(a.headLineRate);
      return a.available === true && h !== null && h < 50;
    },
    claim(v) {
      const h = coachPct(v.aim.headLineRate);
      return `开火那一瞬间，你的准星只有 ${h}% 的时间落在头线附近——很多时候是在「找头」，不是在「等头」。`;
    },
    why: '站立时头部离地约 1.6 米，准星提前放在这个高度，敌人拉出来就是一发。狂徒全距离一发头部带走满甲，幻影在 20 米内也能。头线是相对高度，上下坡和箱子后要重新判断；低一截，击杀时间就从约 0.3 秒翻倍。',
    drill: '靶场只练一件事：移动 → 急停 → 准星贴头线两发点射。走图时盯着墙角的头线高度，别看地面。',
    evidence(v) {
      const a = v.aim || {};
      return [
        { label: '头线率', value: `${coachPct(a.headLineRate)}%` },
        { label: '垂直偏差', value: a.crosshairErrorPitch === null || a.crosshairErrorPitch === undefined ? '—' : `${coachPct(a.crosshairErrorPitch)}°` },
        { label: '有效样本', value: `${coachNum(a.samples) ?? '—'} 枪` },
      ];
    },
  },
  {
    id: 'overshoot', stage: '交火枪法', severity: 2, confidence: 'data',
    terms: ['甩枪', '跟枪', '急停'],
    test(v) {
      const a = v.aim || {};
      const o = coachNum(a.overshootRate);
      return a.available === true && o !== null && o > 35;
    },
    claim(v) {
      const o = coachPct(v.aim.overshootRate);
      return `你拉枪经常甩过头再往回修（约 ${o}% 的拉枪过冲）。高分段拼的不是甩得多快，是到位那一下停得住。`;
    },
    why: '过冲说明甩枪幅度超过目标角度，只能靠反向修正补回来，多花几十毫秒。定位靶的核心就是「到位即停」，把幅度练准比练快更划算。',
    drill: '定位靶练小幅度短甩：看清目标 → 一次到位 → 立刻停。刻意不追求大角度甩枪。',
    evidence(v) {
      const a = v.aim || {};
      return [
        { label: '过冲占比', value: `${coachPct(a.overshootRate)}%` },
        { label: '平均拉枪', value: a.flickSize === null || a.flickSize === undefined ? '—' : `${coachPct(a.flickSize)}°` },
        { label: '平均修正', value: a.correctionMs === null || a.correctionMs === undefined ? '—' : `${a.correctionMs}ms` },
      ];
    },
  },
  {
    id: 'movement-shot', stage: '交火枪法', severity: 1, confidence: 'inferred',
    terms: ['急停', '摆射', '泼水'],
    test(v) {
      const entries = ((v.aim || {}).entries || []).filter((e) => coachNum(e.heldMs) !== null);
      if (!entries.length) return false;
      const quick = entries.filter((e) => coachNum(e.heldMs) < 150).length;
      return quick / entries.length >= 0.35;
    },
    claim() {
      return '有相当一部分开火发生在准星刚到位的时候，像是「还在动就打了」。这条只是从位移和视角推断——回放里没有按键，不能当成你已经确认在跑动射击。';
    },
    why: '移动射击散布明显，基本功是「站住再开枪」。急停是松手或反向轻点一下刹住身体，把第一发精度稳住；摆射摆得再好，停不住也白搭。',
    drill: '练「移动 → 急停 → 一发」的节奏；中远距离两三发点射，别一直泼水。',
    evidence(v) {
      const entries = ((v.aim || {}).entries || []).filter((e) => coachNum(e.heldMs) !== null);
      const quick = entries.filter((e) => coachNum(e.heldMs) < 150);
      return [
        { label: '急停不足的开火', value: `${quick.length}/${entries.length} 枪` },
        { label: '最短稳定时长', value: entries.length ? `${Math.min(...entries.map((e) => coachNum(e.heldMs)))}ms` : '—' },
      ];
    },
  },

  // ---- 交火之后 ----
  {
    id: 'trade-rate', stage: '交火之后', severity: 3, confidence: 'data',
    terms: ['补枪', '双拉', '交叉火力', '打残'],
    test(v) {
      const t = coachNum((v.contact || {}).tradeRate);
      return t !== null && t < 55 && coachNum(v.contact.tradeChances) > 0;
    },
    claim(v) {
      const t = coachPct(v.contact.tradeRate);
      return `有人倒下之后，只有约 ${t}% 的情况被换掉。这是全队的补枪指标，但它直接决定「交换之后人数账是赚还是亏」。`;
    },
    why: '人数交换靠的是补枪：队友倒下后几秒内换掉凶手，把 5v5 打成 4v4 而不是 4v5。倒地前报点、卡住交叉火力，队友才有机会；追着第二个人打往往把自己也送掉。双拉要错开角度，排队进同一条枪线等于送两个人头。',
    drill: '听到队友交火先补枪再考虑追击；打残了立刻报点，两个人从两个掩体错开时间拉。',
    evidence(v) {
      const c = v.contact || {};
      return [
        { label: '补枪率', value: `${coachPct(c.tradeRate)}%` },
        { label: '补枪机会', value: `${coachNum(c.tradeChances) ?? '—'} 次` },
        { label: '成功补枪', value: `${coachNum(c.trades) ?? '—'} 次` },
      ];
    },
  },

  // ---- 残局处理 ----
  {
    id: 'clutch-low-expected', stage: '残局处理', severity: 3, confidence: 'data',
    terms: ['残局', '局部多打少', '干拉'],
    test(v) {
      return coachNum((v.clutch || {}).forcedDuels) > 0;
    },
    claim(v) {
      const n = coachNum(v.clutch.forcedDuels);
      return `有 ${n} 个残局是在「人数劣势、包还没下」的时候主动找人打。牌面上这类强开胜率很低，跟枪法好坏无关。`;
    },
    why: '残局拼的是信息、时间和道具，不是对枪。1v2 以上要先想法把对方拆成一个个单挑：静步收信息、用道具逼位置、打完一个立刻换位；包没下的时候时间站在防守方，裸身干拉等于把劣势坐实。',
    drill: '残局先停两秒：数人数、看时间、看包。人数劣势时先骗信息再接战，打完一个人马上换掩体。',
    evidence(v) {
      const c = v.clutch || {};
      return [
        { label: '低期望强开', value: `${coachNum(c.forcedDuels) ?? '—'} 局` },
        { label: '残局总数', value: `${coachNum(c.total) ?? '—'} 局` },
        { label: '残局胜率', value: c.winRate === null || c.winRate === undefined ? '—' : `${coachPct(c.winRate)}%` },
      ];
    },
  },
  {
    id: 'clutch-late', stage: '残局处理', severity: 2, confidence: 'data',
    terms: ['下包', '拖时间', '时机差'],
    test(v) {
      return coachNum((v.clutch || {}).lateAggression) > 0;
    },
    claim(v) {
      const n = coachNum(v.clutch.lateAggression);
      return `有 ${n} 个残局是到了最后十几秒才第一次交火。时间被耗掉，等于把选择权交给对手。`;
    },
    why: '下包后 45 秒引爆，进攻方可以靠时间逼防守方现身；拆包要 7 秒（可分两段各 3.5 秒），得留够余量。太晚动，对手已经架好所有角度；太早暴露，又白送信息。',
    drill: '残局开始先看剩余时间：30 秒以上先控信息、骗道具；15 秒以内必须决定是打是保，别拖到读秒。',
    evidence(v) {
      return [
        { label: '出手偏晚', value: `${coachNum(v.clutch.lateAggression) ?? '—'} 局` },
        { label: '残局总数', value: `${coachNum(v.clutch.total) ?? '—'} 局` },
      ];
    },
  },
  {
    id: 'clutch-unknown', stage: '残局处理', severity: 0, confidence: 'unknown',
    terms: ['残局', '静音接触'],
    test(v) {
      const found = (v.clutch || {}).found || [];
      return found.some((f) => f.verdict && f.verdict.tone === 'muted');
    },
    claim() {
      return '有几个残局只凭回放里的位置和时间，判断不出你当时掌握多少信息——没有声音、没有报点，这类局面我不下结论。';
    },
    why: '「他知不知道你在哪」「有没有听到脚步」决定了残局最优解，但这些不在回放数据里。拿猜测当结论，是复盘最容易骗自己的地方。',
    drill: '这类回合自己回忆一下：当时听到什么、队友报了什么。补上信息这一维，再看回放才准。',
    evidence(v) {
      const found = ((v.clutch || {}).found || []).filter((f) => f.verdict && f.verdict.tone === 'muted');
      return found.slice(0, 3).map((f) => ({ label: `第 ${f.round + 1} 回合`, value: `1v${f.enemies} · 剩 ${f.timeLeftSec}s · ${f.verdict.label}` }));
    },
  },
  {
    id: 'death-clusters', stage: '交火之后', severity: 1, confidence: 'inferred',
    terms: ['交叉火力', '非预瞄位', '反清'],
    test(v) {
      const d = ((v.position || {}).deaths || []);
      return d.length >= 3;
    },
    claim(v) {
      const d = (v.position || {}).deaths || [];
      return `这局阵亡 ${d.length} 次。点开证据看坐标——如果多次倒在相近位置，那不是运气，是那条枪线一直没人帮你交叉覆盖。`;
    },
    why: '反复死在同一区域，通常意味着站位太固定、或者队友没有从第二个角度形成交叉火力。换角度、改非预瞄位比「下次打准一点」有效；如果对方已经控住这片区域，就要借道具反清回来。',
    drill: '同一个位置死两次就换点；进点前先确认队友的角度能不能覆盖你的背后。',
    evidence(v) {
      return ((v.position || {}).deaths || []).slice(0, 4).map((d) => ({
        label: `第 ${Math.max(1, Math.round((coachNum(d.t) || 0) / 1000))}s`,
        value: `坐标 ${Math.round(coachNum(d.x) || 0)}, ${Math.round(coachNum(d.y) || 0)}${d.weapon ? ` · ${d.weapon}` : ''}`,
      }));
    },
  },

  // ---- 以下三条来自术语库补课：保枪 / 干拉 / 假拆窗口 ----
  {
    id: 'save-and-carry', stage: '开局经济', severity: 1, confidence: 'data',
    terms: ['保枪', '起枪', '低经济翻盘'],
    test(v) {
      const saves = coachNum((v.economy || {}).save);
      const alive = coachNum((v.clutch || {}).saved);
      return saves !== null && saves >= 1 && alive !== null && alive >= 1;
    },
    claim(v) {
      const saves = coachNum(v.economy.save) || 0;
      const alive = coachNum(v.clutch.saved) || 0;
      return `这局有 ${saves} 个回合没花钱，其中 ${alive} 次你活到了最后。保枪不是躲——把主武器带到下一回合，开局就领先一件装备。`;
    },
    why: '失败方每回合只拿 1000 信用点，但枪能留到下局；低经济翻盘往往就是靠一次成功的保枪攒出来的。反过来，1v3 还冲出去干拉，等于把装备和奖励一起送掉。',
    drill: '人数劣势、包又远就找掩体藏枪，别为了「拼一下」白给；保住枪之后和队友对齐经济，别在全起局里成为唯一没装备的人。',
    evidence(v) {
      return [
        { label: '未花钱包枪局', value: `${coachNum((v.economy || {}).save) ?? '—'} 局` },
        { label: '残局存活到最后', value: `${coachNum((v.clutch || {}).saved) ?? '—'} 局` },
        { label: '经济局', value: `${coachNum((v.economy || {}).eco) ?? '—'} 局` },
      ];
    },
  },
  {
    id: 'dry-entry', stage: '首次接触', severity: 2, confidence: 'inferred',
    terms: ['干拉', '骗枪大拉', '丢闪', '封烟'],
    test(v) {
      const used = coachNum((v.utility || {}).used);
      const fd = coachNum((v.contact || {}).firstDeaths);
      const shots = coachNum((v.aim || {}).shots);
      return used === 0 && fd !== null && fd >= 2 && shots !== null && shots >= 5;
    },
    claim(v) {
      const fd = coachNum(v.contact.firstDeaths) || 0;
      return `这份回放里没记录到你交出技能道具，而首死有 ${fd} 次。如果解析器没漏事件，说明第一波接触基本是裸身去的——无信息、无道具、无配合，就是干拉。`;
    },
    why: '无信息、无道具、无队友地裸身出去接战，等于把胜负交给对方架好的枪。真要破对方架枪，先晃身骗一枪再大拉（骗枪大拉），或者用烟切断视野、闪光逼退；裸身拉出去，赢了也是运气，输了就是白给。',
    drill: '进点前至少留一个技能：烟遮住对方枪线、闪逼他离位；近点被架时先小拉骗枪，趁对方枪没稳下来再大拉，别排队直着走出去。',
    evidence(v) {
      return [
        { label: '技能道具', value: `${coachNum((v.utility || {}).used) ?? '—'} 次` },
        { label: '首死', value: `${coachNum((v.contact || {}).firstDeaths) ?? '—'} 次` },
        { label: '开火', value: `${coachNum((v.aim || {}).shots) ?? '—'} 枪` },
      ];
    },
  },
  {
    id: 'defuse-window', stage: '残局处理', severity: 1, confidence: 'inferred',
    terms: ['假拆', '拆包', '安全包', '回防'],
    test(v) {
      const found = (v.clutch || {}).found || [];
      return found.some((f) => f && f.side === 'defense' && f.planted && coachNum(f.timeLeftSec) !== null && coachNum(f.timeLeftSec) <= 25);
    },
    claim(v) {
      const found = ((v.clutch || {}).found || []).filter((f) => f && f.side === 'defense' && f.planted && coachNum(f.timeLeftSec) !== null && coachNum(f.timeLeftSec) <= 25);
      return `有 ${found.length} 个防守残局是包已下、时间不到 25 秒。这种局面不用急着冲：假拆能骗出身位，拆包 7 秒还能分两段，不需要一次拆完。`;
    },
    why: '假拆是按一下拆包发出声音再松手，骗对方以为你要真拆而露身——前提是你已经把准星架在他会出现的位置。拆包完整 7 秒，可分两段各 3.5 秒，中途打断保留一半进度；另外安全包虽然装的人安全，拆的人也安全，别以为包位好拆。',
    drill: '回防先清点再拆；听到拆包声别立刻拉出去，先想对方架在哪。真拆前留够 7 秒，被打断了还有第二次机会。',
    evidence(v) {
      const found = ((v.clutch || {}).found || []).filter((f) => f && f.side === 'defense' && f.planted && coachNum(f.timeLeftSec) !== null && coachNum(f.timeLeftSec) <= 25);
      return found.slice(0, 3).map((f) => ({ label: `第 ${coachNum(f.round) + 1} 回合`, value: `防守 1v${f.enemies} · 剩 ${f.timeLeftSec}s · 包已下` }));
    },
  },
];

// ---------------------------------------------------------------------------
// 回合叙事：每个回合一句话，讲「发生了什么」而不是罗列数字
// ---------------------------------------------------------------------------
function roundStories(view) {
  const v = view || {};
  const rounds = Array.isArray(v.rounds) ? v.rounds : [];
  const econByRound = new Map(((v.economy || {}).byRound || []).map((r) => [r.round, r]));
  const clutchByRound = new Map(((v.clutch || {}).found || []).map((f) => [f.round, f]));
  const deaths = (v.position || {}).deaths || [];
  const shots = ((v.aim || {}).entries || []);
  const utilities = ((v.utility || {}).entries || []);

  return rounds.map((r) => {
    const idx = coachNum(r.index);
    const econ = econByRound.get(idx);
    const clutch = clutchByRound.get(idx);
    // 回合时间窗：只把落在这一局里的事件算进来，避免一句叙事串场。
    const start = coachNum(r.startMs);
    const end = coachNum(r.endMs);
    const inWindow = (t) => {
      const n = coachNum(t);
      if (n === null || start === null || end === null) return false;
      return n >= start && n <= end;
    };
    const myShots = shots.filter((s) => inWindow(s.t));
    const myUtility = utilities.filter((a) => inWindow(a.t));
    const parts = [];
    if (econ) {
      const tag = { fullBuy: '全起', halfBuy: '半起', eco: '经济局', save: '保枪局' }[econ.tag] || '未记录购买';
      parts.push(tag);
    }
    parts.push(r.side === 'attack' ? '进攻' : '防守');
    if (myUtility.length) parts.push(`交了 ${myUtility.length} 次技能道具`);
    if (myShots.length) parts.push(`开了 ${myShots.length} 枪`);
    if (coachNum(r.myKills) > 0) parts.push(`你拿下 ${r.myKills} 个人头`);
    if ((r.tags || []).some((t) => String(t).includes('下包'))) parts.push('下包');
    if (clutch) parts.push(`残局 1v${clutch.enemies}${clutch.verdict ? `（${clutch.verdict.label}）` : ''}`);
    const died = deaths.filter((d) => inWindow(d.t));
    if (died.length) parts.push('中途阵亡');

    return {
      round: coachNum(r.round) || (idx !== null ? idx + 1 : 0),
      index: idx,
      side: r.side,
      win: Boolean(r.win),
      story: `${parts.join('，')}；${r.win ? '这分拿下' : '这分丢了'}。`,
      detail: r.tags && r.tags.length ? r.tags.join(' · ') : '',
      confidence: 'data',
    };
  });
}

// ---------------------------------------------------------------------------
// 英雄层：从回放里认出本人英雄，给出这个英雄专属的打法判断
//
// 识别顺序（谁都不确定就返回 null，不猜英雄）：
//   1. view.meta.agent / view.meta.agentId —— 解析或演示数据自带的英雄
//   2. view.players 里 isSelf 那人的 agent —— 真实回放 ten-player 表
// 回放事件里的 abilities 只有粗类（flash/smoke/recon），不含具体技能名，
// 所以这一层只输出「该英雄该怎么打」的原则，绝不判「哪一发技能交错了」。
// ---------------------------------------------------------------------------
function coachSelfHero(view) {
  const v = view || {};
  if (!coachHeroLib || typeof coachHeroLib.heroResolve !== 'function') return null;
  const meta = v.meta || {};
  const candidates = [meta.agentId, meta.agent, meta.hero];
  const players = Array.isArray(v.players) ? v.players : [];
  const self = players.find((p) => p && p.isSelf) || null;
  if (self) candidates.push(self.agent, self.characterId);
  for (const value of candidates) {
    const hero = coachHeroLib.heroResolve(value);
    if (hero) return hero;
  }
  return null;
}

function heroNote(view) {
  const hero = coachSelfHero(view);
  if (!hero || typeof coachHeroLib.heroBrief !== 'function') return { hero: null, note: null };
  const brief = coachHeroLib.heroBrief(hero.uuid);
  const duty = brief.roleDuty || {};
  const first = coachNum(((view || {}).contact || {}).firstKills);
  const died = coachNum(((view || {}).contact || {}).firstDeaths);
  const util = (view || {}).utility || {};
  const utilUsed = coachNum(util.used);

  // 证据只放回放真值；没有就留空，由界面显示「证据不足」。
  const evidence = [];
  if (first !== null) evidence.push({ label: '首杀', value: `${first} 次` });
  if (died !== null) evidence.push({ label: '首死', value: `${died} 次` });
  if (utilUsed !== null) evidence.push({ label: '交技能', value: `${utilUsed} 次` });
  evidence.push({ label: '本场英雄', value: `${brief.name} · ${brief.role}` });

  // 定位不同，对照本场的落点也不同——这是「每个英雄打法不一样」的关键。
  let roleCheck = '';
  if (brief.role === '决斗') {
    roleCheck = (died !== null && first !== null && died > first)
      ? '首死多于首杀，先别怪枪法——决斗的问题是进场时机和有没有人补枪。'
      : '进点和补枪继续保持，打完一波立刻换位。';
  } else if (brief.role === '控场') {
    roleCheck = (utilUsed !== null && utilUsed < 3)
      ? '这场交的技能偏少，控场的价值在于分层封烟和留后手，不是省道具。'
      : '按远点遮眼→进点掩护→下包断回防分层交，留一颗给残局。';
  } else if (brief.role === '先锋') {
    roleCheck = '先侦查拿信息，再闪光开路，最后跟进；拿到信息要报点。';
  } else {
    roleCheck = '看后路、守侧翼、拖时间；陷阱要放在真会有人走的路。';
  }

  const claim = `这局你玩的是${brief.name}（${brief.role}）。${brief.core}`;
  const why = `${brief.role}位的核心职责：${duty.attack || ''}${duty.defend || ''} 常见错误：${duty.mistake || ''}`;
  const drill = `${brief.focus || ''} 对照本场：${roleCheck}`;

  const players = Array.isArray((view || {}).players) ? view.players : [];
  const selfPlayer = players.find((p) => p && p.isSelf) || null;
  return {
    hero: { ...brief, matchedFrom: (view && view.meta && view.meta.agent) || (selfPlayer && selfPlayer.agent) || '' },
    note: {
      id: `hero-${hero.uuid}`,
      stage: '英雄打法',
      severity: 2,
      confidence: 'inferred',
      claim,
      why,
      drill,
      evidence,
      terms: ['默认', '补枪', '爆弹'].map((name) => coachTerm(name)).filter(Boolean),
      skills: brief.skills,
    },
  };
}

// ---------------------------------------------------------------------------
// 教练点评入口
// ---------------------------------------------------------------------------
function coachNotes(view) {
  const v = view || {};
  const notes = [];
  for (const rule of COACH_KB) {
    let hit = false;
    try { hit = Boolean(rule.test(v)); } catch (_) { hit = false; }
    if (!hit) continue;
    let claim = '';
    let evidence = [];
    try { claim = rule.claim(v); } catch (_) { continue; }
    try { evidence = rule.evidence(v); } catch (_) { evidence = []; }
    notes.push({
      id: rule.id,
      stage: rule.stage,
      severity: coachNum(rule.severity) || 0,
      confidence: rule.confidence,
      claim,
      why: rule.why,
      drill: rule.drill,
      evidence,
      terms: (rule.terms || []).map((name) => coachTerm(name)).filter(Boolean),
    });
  }
  // 英雄层：不挤掉通用点评，作为独立一条加入，severity=2 会参与焦点竞争。
  const { hero, note: heroEntry } = heroNote(v);
  if (heroEntry) notes.push(heroEntry);
  notes.sort((a, b) => b.severity - a.severity || COACH_STAGES.indexOf(a.stage) - COACH_STAGES.indexOf(b.stage));

  const focus = notes.find((n) => n.severity >= 2) || notes[0] || null;
  const confirmed = notes.filter((n) => n.confidence === 'data').length;
  const inferred = notes.filter((n) => n.confidence === 'inferred').length;
  const unknown = notes.filter((n) => n.confidence === 'unknown').length;

  return {
    source: (v.meta || {}).source || 'replay',
    stages: COACH_STAGES,
    notes,
    focus,
    hero,
    stories: roundStories(v),
    coverage: { confirmed, inferred, unknown, total: notes.length },
    disclaimer: '战术阈值来自公开的 VALORANT 共识与经验值，不是游戏提供的真值；判据中的数值来自回放本身。英雄打法同样来自公开共识，回放只记录技能粗类（烟/闪/侦查），不记录具体是哪一发技能，因此不对单次技能交放下结论。判选择不判结果。没有声音和报点，涉及「当时知不知道」的结论一律标注为推断或不下结论。',
  };
}

const coachApi = {
  COACH_STAGES, COACH_KB,
  coachNotes, roundStories, coachNum, coachPct, coachTerm,
  coachSelfHero, heroNote,
};

if (typeof module !== 'undefined' && module.exports) module.exports = coachApi;
if (typeof window !== 'undefined') window.ValoCoach = coachApi;
