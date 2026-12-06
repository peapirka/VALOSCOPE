/* VALOSCOPE 洞察型分析报告生成器
 * 用本地真实数据生成自包含 HTML（内联 CSS + SVG），交给主进程转 PDF / PNG。
 * 设计目标：先给结论，再看证据；以可视化为主，少罗列。仅竞技模式。
 * 口径：真值缺失留空不估算；图片用 ASSET:// 占位，主进程导出时内联 base64。 */
(function () {
  'use strict';
  const A = window.ValoAnalytics;

  const esc = (v) => String(v === null || v === undefined ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  const fmt = (v, digits = 0, fallback = '—') => num(v) ? v.toFixed(digits) : fallback;
  const pct = (v, digits = 1) => num(v) ? `${v.toFixed(digits)}%` : '—';
  const signed = (v, digits = 0) => num(v) ? `${v > 0 ? '+' : ''}${v.toFixed(digits)}` : '—';

  // 资产索引：名字 -> uuid（用于把地图/英雄图片嵌进报告）
  function buildAssetIndex(assets) {
    const idx = { maps: new Map(), agents: new Map() };
    const norm = (s) => String(s || '').toLowerCase().replace(/[\s·•\-_'’]/g, '');
    const add = (map, item) => {
      if (!item) return;
      const u = item.uuid;
      [item.displayName, item.name, item.e_name, item.developerName].filter(Boolean).forEach((n) => {
        map.set(norm(n), u);
        if (map.has(norm(n)) && !map.get(norm(n))) map.set(norm(n), u);
      });
      if (!map.get(norm(item.displayName))) map.set(norm(item.displayName), u);
    };
    for (const m of (assets?.maps || [])) add(idx.maps, m);
    for (const a of (assets?.agents || [])) add(idx.agents, a);
    idx.norm = norm;
    return idx;
  }
  const MAP_ALIAS = { '隐世修所': '隐世修所', '莲华古城': '莲华古城', '天枢云阙': '天枢云阙', '盐海矿镇': '盐海矿镇', '源工重镇': '源工重镇' };
  function assetImg(kind, name, id, idx) {
    const n = idx.norm(name);
    let uuid = (kind === 'maps' ? idx.maps : idx.agents).get(n)
      || (id && (kind === 'maps' ? idx.maps : idx.agents).get(idx.norm(id)))
      || (kind === 'maps' && MAP_ALIAS[name] ? idx.maps.get(idx.norm(MAP_ALIAS[name])) : null);
    if (!uuid) {
      for (const [key, val] of (kind === 'maps' ? idx.maps : idx.agents)) {
        if (key.length >= 2 && (key.includes(n) || n.includes(key))) { uuid = val; break; }
      }
    }
    return uuid ? `ASSET://${kind}/${uuid}.png` : null;
  }

  const TREND_METRICS = {
    acs: { label: 'ACS', color: '#ff4655', digits: 0, suffix: '', get: (s) => s.acs, hi: true },
    adr: { label: 'ADR', color: '#ff8a5b', digits: 0, suffix: '', get: (s) => s.adr, hi: true },
    rating: { label: '表现评分', color: '#9b7bff', digits: 0, suffix: '', get: (s) => s.rating, hi: true },
    hs: { label: '爆头率', color: '#e9b949', digits: 1, suffix: '%', get: (s) => s.hs, hi: true },
    kast: { label: 'KAST', color: '#2ec5b6', digits: 0, suffix: '%', get: (s) => s.kast, hi: true },
    fkr: { label: '首杀率', color: '#ff6b4a', digits: 1, suffix: '%', get: (s) => s.firstKills?.rate, hi: true },
    kd: { label: 'KD', color: '#4aa8ff', digits: 2, suffix: '', get: (s) => s.kd, hi: true },
    winRate: { label: '胜率', color: '#e9b949', digits: 0, suffix: '%', get: (s) => s.winRate, hi: true },
  };

  function seasonPoints(competitive, metric) {
    const conf = TREND_METRICS[metric] || TREND_METRICS.acs;
    const by = new Map();
    for (const m of competitive) {
      const key = m.season || 'unknown';
      if (!by.has(key)) by.set(key, []);
      by.get(key).push(m);
    }
    return [...by.entries()].map(([id, rows]) => {
      const s = A.summarize(rows);
      const start = rows.reduce((a, m) => (m.startedAt && (!a || m.startedAt < a) ? m.startedAt : a), null);
      return { id, label: A.seasonLabel(id), start, count: rows.length, value: conf.get(s), samples: s.samples || {} };
    }).sort((a, b) => String(a.start || '').localeCompare(String(b.start || '')));
  }

  // 跨赛幕曲线（浅底 PDF 配色）
  function trendChart(series, options = {}) {
    // series: [{ metric, points }]
    const W = 1000, H = 250, L = 58, R = 30, T = 30, B = 46;
    const allPoints = series[0]?.points || [];
    const validCount = allPoints.length;
    if (validCount < 1) return '<div class="empty">暂无可绘制的赛幕数据</div>';
    const xAt = (i) => validCount > 1 ? L + i * (W - L - R) / (validCount - 1) : L + (W - L - R) / 2;

    // 每条线用各自量纲归一化到 0-100 的绘图高度，避免 ACS 与 KD 混轴。
    const normalized = series.map(({ metric, points }) => {
      const conf = TREND_METRICS[metric];
      const values = points.map((p) => p.value).filter(num);
      let min = values.length ? Math.min(...values) : 0, max = values.length ? Math.max(...values) : 1;
      if (max === min) { min -= 1; max += 1; }
      const pad = (max - min) * 0.25;
      min = Math.max(0, min - pad); max += pad;
      return { metric, conf, points, min, max };
    });
    const yAt = (ratio) => T + (1 - ratio) * (H - T - B);

    const grid = [0, 0.5, 1].map((r) => `<line x1="${L}" y1="${yAt(r)}" x2="${W - R}" y2="${yAt(r)}" stroke="#e6eaf0" stroke-dasharray="4 5"/>`).join('');
    const xLabels = allPoints.map((p, i) => `<text x="${xAt(i).toFixed(1)}" y="${H - 16}" text-anchor="middle" fill="#6b7688" font-size="12">${esc(p.label)}</text><text x="${xAt(i).toFixed(1)}" y="${H - 2}" text-anchor="middle" fill="#a3acba" font-size="10">${p.count} 场</text>`).join('');

    const lines = normalized.map(({ metric, conf, points, min, max }) => {
      const pts = points.map((p, i) => ({ p, i })).filter(({ p }) => num(p.value));
      if (!pts.length) return '';
      const coords = pts.map(({ p, i }) => [xAt(i), yAt((p.value - min) / (max - min))]);
      const path = coords.map((c, i) => `${i ? 'L' : 'M'}${c[0].toFixed(1)},${c[1].toFixed(1)}`).join(' ');
      const area = coords.length > 1 ? `${path} L${coords.at(-1)[0].toFixed(1)},${H - B} L${coords[0][0].toFixed(1)},${H - B} Z` : '';
      const dots = coords.map((c, i) => `<circle cx="${c[0].toFixed(1)}" cy="${c[1].toFixed(1)}" r="4" fill="${conf.color}" stroke="#fff" stroke-width="1.6"/>`).join('');
      return `${area ? `<path d="${area}" fill="${conf.color}" opacity=".07"/>` : ''}<path d="${path}" fill="none" stroke="${conf.color}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>${dots}`;
    }).join('');

    // 图例
    const legend = normalized.filter((n) => n.points.some((p) => num(p.value))).map(({ conf, points, min, max }) => {
      const last = [...points].reverse().find((p) => num(p.value));
      return `<span class="lg"><i style="background:${conf.color}"></i>${conf.label}${last ? ` <b>${last.value.toFixed(conf.digits)}${conf.suffix}</b>` : ''}</span>`;
    }).join('');

    return `<div class="chart-legend">${legend}</div><svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block">${grid}${lines}${xLabels}</svg>`;
  }

  // 横向条形对比（英雄/地图/武器），彩色，视觉友好
  function barChart(rows, { valueKey, labelKey = 'name', color = '#ff4655', digits = 0, suffix = '', max: fixedMax, limit = 8, img } = {}) {
    const list = rows.filter((r) => num(r[valueKey])).slice(0, limit);
    if (!list.length) return '<div class="empty">暂无足够数据</div>';
    const max = fixedMax || Math.max(...list.map((r) => r[valueKey])) || 1;
    return `<div class="bars">${list.map((r) => {
      const w = Math.max(3, Math.min(100, r[valueKey] / max * 100));
      const pic = img ? img(r) : null;
      return `<div class="bar-row">
        <div class="bar-label">${pic ? `<img class="bar-thumb" src="${pic}" alt="">` : ''}<span>${esc(r[labelKey])}</span></div>
        <div class="bar-track"><div class="bar-fill" style="width:${w.toFixed(1)}%;background:${color}"></div></div>
        <div class="bar-value">${Number(r[valueKey]).toFixed(digits)}${suffix}</div>
      </div>`;
    }).join('')}</div>`;
  }

  // 攻守胜率对比条
  function sideCompare(sides) {
    if (!sides || !sides.samples) return '<div class="empty">尚未补全攻守回合数据。连接账号并同步后，在「数据管理」补全攻守数据即可生成。</div>';
    const atk = sides.attackWinRate, def = sides.defenseWinRate;
    const cell = (label, val, color, rounds) => `<div class="side-cell">
      <div class="side-label">${label}</div>
      <div class="side-ring" style="--pct:${num(val) ? val : 0};--c:${color}"><span>${pct(val, 0)}</span></div>
      <div class="side-sub">${num(val) ? `${Math.round(val * rounds / 100)} / ${rounds} 回合` : '暂无数据'}</div>
    </div>`;
    return `<div class="side-grid">${cell('进攻方胜率', atk, '#ff4655', sides.attackRounds || 0)}${cell('防守方胜率', def, '#2ec5b6', sides.defenseRounds || 0)}</div>
      <p class="mini-note">基于 ${sides.samples} 场竞技对局的 ${(sides.attackRounds || 0) + (sides.defenseRounds || 0)} 个真实回合计算，与掌瓦「选手 → 回合」口径一致。</p>`;
  }

  function buildReport(data, assets) {
    const all = data.matches || [];
    const competitive = typeof A.competitiveOnly === 'function' ? A.competitiveOnly(all) : all.filter((m) => m.mode === 'competitive');
    const s = A.summarize(competitive);
    const samples = s.samples || {};
    const profile = data.profile || {};
    const idx = buildAssetIndex(assets);
    const generated = new Date();
    const dateText = `${generated.getFullYear()} 年 ${generated.getMonth() + 1} 月 ${generated.getDate()} 日`;

    const ranges = competitive.map((m) => m.startedAt).filter(Boolean).sort();
    const rangeText = ranges.length ? `${ranges[0].slice(0, 10)} — ${ranges.at(-1).slice(0, 10)}` : '—';

    // ===== 洞察计算 =====
    const mapRows = A.breakdown(competitive, 'map');
    const agentRows = A.breakdown(competitive, 'agent');
    const roleMap = new Map();
    for (const a of (assets?.agents || [])) {
      const role = a.role?.displayName || a.role;
      if (role) roleMap.set(idx.norm(a.displayName), role);
    }
    const byRole = new Map();
    for (const m of competitive) {
      const role = roleMap.get(idx.norm(m.agent)) || (m.agentRole || null);
      if (!role) continue;
      if (!byRole.has(role)) byRole.set(role, []);
      byRole.get(role).push(m);
    }
    const roleRows = [...byRole.entries()].map(([name, rows]) => {
      const sm = A.summarize(rows);
      return { name, count: rows.length, winRate: sm.winRate, kd: sm.kd, acs: sm.acs };
    }).filter((r) => r.count >= 2).sort((a, b) => b.winRate - a.winRate);

    const minSamples = 2;
    const agentRanked = agentRows.filter((a) => a.count >= minSamples);
    const mapRanked = mapRows.filter((m) => m.count >= minSamples);
    const bestAgent = agentRanked.slice().sort((a, b) => b.winRate - a.winRate || b.acs - a.acs)[0] || agentRows[0] || null;
    const bestMap = mapRanked.slice().sort((a, b) => b.winRate - a.winRate)[0] || mapRows[0] || null;
    const bestRole = roleRows[0] || null;

    // 首杀分析（真值派生）：首杀率 / 场均首杀 / 有首杀时的胜率。个人「首死」掌瓦无字段，不估算。
    const fk = s.firstKills || {};
    const fkRate = num(fk.rate) ? fk.rate : null;
    const fkWinRate = num(fk.winRate) ? fk.winRate : null;

    // 短板地图：优先用「守方胜率」判定——守方胜率偏低说明这张图的防守站位/回防需要提升。
    // 需要足够的守方回合样本（>=8）才算，避免 1-2 个回合的偶然值误导。
    const weakByDefense = mapRows.filter((m) => m.sides?.defenseRounds >= 8 && num(m.sides.defenseWinRate) && m.sides.defenseWinRate < 45)
      .sort((a, b) => a.sides.defenseWinRate - b.sides.defenseWinRate).slice(0, 2);
    // 兜底：没有明显守方短板时，取总胜率最低且有样本的图。
    const weakMaps = weakByDefense.length ? weakByDefense
      : mapRanked.filter((m) => m.count >= 2).sort((a, b) => a.winRate - b.winRate).slice(0, 1);

    // 常用但胜率偏低的英雄：场次 >=2 且胜率低于整体，按「场次 × 落差」排序，优先改良用得多的。
    const overallWin = s.winRate;
    const lowWinAgents = agentRows.filter((a) => a.count >= 2 && num(a.winRate) && a.winRate < overallWin)
      .sort((a, b) => (b.count * (overallWin - b.winRate)) - (a.count * (overallWin - a.winRate))).slice(0, 2);

    // 需要提升的数据：爆头率 / ADR / KAST / 首杀率 里，和"健康基线"差距最大的一项
    const baselines = {
      hs: { label: '爆头率', target: 25, unit: '%', value: s.hs, hint: '钻石以上选手普遍在 25% 以上，先从压枪与瞄头练起。' },
      adr: { label: 'ADR', target: 160, unit: '', value: s.adr, hint: 'ADR 偏低说明每回合伤害转化不足，注意站位与补枪效率。' },
      kast: { label: 'KAST', target: 75, unit: '%', value: s.kast, hint: 'KAST 反映每回合的参与感：偏低时先减少开局孤立死亡，报点后跟队友一起控区、补枪。' },
      fkr: { label: '首杀率', target: 22, unit: '%', value: fkRate, hint: '首杀率偏低时，先从报点和控区做起，用道具与队友交叉信息拿人数优势；拿到首杀立刻转点/控图，不要单人深追。' },
    };
    let improve = null;
    for (const key of ['hs', 'adr', 'kast', 'fkr']) {
      const b = baselines[key];
      if (!num(b.value)) continue;
      const gap = (b.target - b.value) / b.target;
      if (!improve || gap > improve.gap) improve = { ...b, gap, key };
    }

    const total = s.wins + s.losses;
    const winPct = total ? Math.round(s.winRate) : null;
    const weakNames = weakMaps.map((m) => m.name).join('、');
    const lowAgentNames = lowWinAgents.map((a) => a.name).join('、');
    const verdict = !total
      ? '还没有足够的竞技对局，先同步几场竞技比赛再生成报告吧。'
      : `近 ${total} 场竞技，胜率 ${winPct}%${bestAgent ? `；${bestAgent.name} 是你最稳的选择（${Math.round(bestAgent.winRate)}% 胜率）` : ''}${weakNames ? `。优先补强 ${weakNames} 的防守` : ''}${lowAgentNames ? `，并减少在低胜率英雄 ${lowAgentNames} 上的投入` : ''}。`;

    // ===== 分析结语：把上面的结论串成一段有判断的收尾，而不是简单罗列 =====
    // ===== 核心指标卡（精简到 6 项，各代表不同维度） =====
    const tier = s.tier ?? null;
    const tierBase = tier ? s.sameTierBaseline?.[tier] : null;
    const tierNote = (key, digits = 0) => tierBase && num(tierBase[key]) ? ` · 同段位 ${tierBase[key].toFixed(digits)}` : '';
    const kastReading = !num(s.kast) ? '暂无真值' : s.kast >= 75 ? '强项 · 回合参与充分' : s.kast >= 65 ? '参与稳定' : '需补枪与控区';
    const metricCards = [
      ['胜率', winPct === null ? '—' : winPct + '%', `${total} 场 · ${s.wins} 胜 ${s.losses} 负`],
      ['战斗评分 / 表现评分', `${fmt(s.acs, 0)} / ${fmt(s.rating, 0)}`, `ACS · 表现评分${samples.acs ? ' · ' + samples.acs + ' 场真值' : ' · 暂无真值'}${tierNote('acs', 0)}`],
      ['ADR', fmt(s.adr, 0), `${samples.adr ? '回合加权' : '暂无真值'}${tierNote('adr', 0)}`],
      ['KPR / DPR', `${fmt(s.rates?.kpr, 2)} / ${fmt(s.rates?.dpr, 2)}`, `击杀÷回合 / 死亡÷回合${tierNote('kpr', 2)}`],
      ['首杀率', pct(fkRate, 1), fk.samples ? `${fk.total} 次 / ${fk.rounds} 回合` : '暂无真值'],
      ['爆头率', pct(s.hs, 1), `${samples.hs ? samples.hs + ' 场真值' : '暂无真值'}${tierNote('hs', 1)}`],
      ['KAST', pct(s.kast, 0), `${kastReading}${samples.kast ? ' · ' + samples.kast + ' 场真值' : ''}`],
    ].map(([label, value, note]) => `<div class="metric"><div class="metric-label">${esc(label)}</div><div class="metric-value${label.includes(' / ') ? ' compact' : ''}">${esc(value)}</div><div class="metric-note">${esc(note)}</div></div>`).join('');

    // ===== 洞察卡：擅长 3 张 + 待提升 3 张，尽量配图 =====
    const heroIcon = bestAgent ? assetImg('agents', bestAgent.name, bestAgent.latest?.agentId, idx) : null;
    const mapIcon = bestMap ? assetImg('maps', bestMap.name, bestMap.latest?.mapId, idx) : null;
    const weak = weakMaps[0] || null;
    const weakIcon = weak ? assetImg('maps', weak.name, weak.latest?.mapId, idx) : null;
    const lowAgent = lowWinAgents[0] || null;
    const lowAgentIcon = lowAgent ? assetImg('agents', lowAgent.name, lowAgent.latest?.agentId, idx) : null;

    const strengthCards = [
      `<div class="insight-card accent-red">
        <div class="insight-kicker">招牌特工 · SIGNATURE</div>
        <div class="insight-main">${heroIcon ? `<img class="insight-img" src="${heroIcon}" alt="">` : ''}<div>
          <div class="insight-title">${esc(bestAgent?.name || '暂无数据')}</div>
          <div class="insight-stat">${bestAgent ? `${Math.round(bestAgent.winRate)}% 胜率 · KD ${fmt(bestAgent.kd, 2)}` : '需要更多场次'}</div>
        </div></div>
        <div class="insight-desc">${bestAgent ? `${bestAgent.count} 场里的稳定选择，ACS ${fmt(bestAgent.acs, 0)}。继续加深熟练度，把优势稳定转化成胜场。` : '至少 2 场同英雄后给出结论。'}</div>
      </div>`,
      `<div class="insight-card accent-teal">
        <div class="insight-kicker">擅长定位 · BEST ROLE</div>
        <div class="insight-main"><div class="role-badge">${esc(bestRole?.name || '—')}</div><div>
          <div class="insight-title">${esc(bestRole?.name || '暂无数据')}</div>
          <div class="insight-stat">${bestRole ? `${Math.round(bestRole.winRate)}% 胜率 · ${bestRole.count} 场` : '需补充英雄定位'}</div>
        </div></div>
        <div class="insight-desc">${bestRole ? `按官方定位聚合，你在「${esc(bestRole.name)}」类特工上胜率最高，排位可优先拿这个位置。` : '同步后即可按英雄定位分析。'}</div>
      </div>`,
      `<div class="insight-card accent-orange">
        <div class="insight-kicker">主场地图 · BEST MAP</div>
        <div class="insight-main">${mapIcon ? `<img class="insight-img mapimg" src="${mapIcon}" alt="">` : ''}<div>
          <div class="insight-title">${esc(bestMap?.name || '暂无数据')}</div>
          <div class="insight-stat">${bestMap ? `${Math.round(bestMap.winRate)}% 胜率 · ${bestMap.count} 场` : '需要更多场次'}</div>
        </div></div>
        <div class="insight-desc">${bestMap ? `表现最稳的地图；${bestMap.sides?.defenseRounds ? `这里你的守方胜率 ${Math.round(bestMap.sides.defenseWinRate)}%。` : '可结合下方攻守数据制定策略。'}` : '至少 2 场同地图后给出结论。'}</div>
      </div>`,
    ].join('');

    const improveCards = [
      `<div class="insight-card weak accent-orange">
        <div class="insight-kicker">需提升地图 · WEAK MAP</div>
        <div class="insight-main">${weakIcon ? `<img class="insight-img mapimg" src="${weakIcon}" alt="">` : ''}<div>
          <div class="insight-title">${esc(weak?.name || '暂无数据')}</div>
          <div class="insight-stat">${weak ? `总胜率 ${Math.round(weak.winRate)}%${num(weak.sides?.defenseWinRate) && weak.sides?.defenseRounds >= 8 ? ` · 守方 ${Math.round(weak.sides.defenseWinRate)}%` : ''}` : '需要更多场次'}</div>
        </div></div>
        <div class="insight-desc">${weak ? `${num(weak.sides?.defenseWinRate) && weak.sides.defenseWinRate < 45 && weak.sides.defenseRounds >= 8 ? '守方胜率明显偏低——重点练这张图的防守站位、交叉火力与回防沟通。' : '这张图整体胜率偏低，建议回看回合录像，找出常丢的环节。'}${weakMaps.length > 1 ? ` 其余 ${esc(weakMaps.slice(1).map((m) => m.name).join('、'))} 同样要补强。` : ''}` : '至少 2 场同地图后给出结论。'}</div>
      </div>`,
      `<div class="insight-card weak accent-red">
        <div class="insight-kicker">低效常用英雄 · LOW WIN PICK</div>
        <div class="insight-main">${lowAgentIcon ? `<img class="insight-img" src="${lowAgentIcon}" alt="">` : ''}<div>
          <div class="insight-title">${esc(lowAgent?.name || '暂无数据')}</div>
          <div class="insight-stat">${lowAgent ? `${Math.round(lowAgent.winRate)}% 胜率 · ${lowAgent.count} 场 · KD ${fmt(lowAgent.kd, 2)}` : '暂无明显低效英雄'}</div>
        </div></div>
        <div class="insight-desc">${lowAgent ? `常用但胜率低于整体（${Math.round(overallWin)}%）的英雄${lowWinAgents.length > 1 ? `，${esc(lowWinAgents.slice(1).map((a) => a.name).join('、'))} 也偏弱` : ''}。排位可暂缓使用，或先看录像确认打法问题。` : '目前常用英雄胜率都达标，保持即可。'}</div>
      </div>`,
      `<div class="insight-card weak accent-purple">
        <div class="insight-kicker">突破口 · FOCUS METRIC</div>
        <div class="insight-main"><div class="focus-arrow">↗</div><div>
          <div class="insight-title">${esc(improve?.label || '暂无数据')}</div>
          <div class="insight-stat">${improve ? `当前 ${improve.value.toFixed(improve.unit ? 1 : 0)}${improve.unit} · 建议 ${improve.target}${improve.unit}` : '数据不足'}</div>
        </div></div>
        <div class="insight-desc">${esc(improve?.hint || '同步真值后这里会指出最值得练的一项。')}${fkWinRate !== null ? ` 有首杀的场次胜率 ${Math.round(fkWinRate)}%，${fkWinRate >= 60 ? '说明报点与控区拿到的优势能转化成胜势，继续保持。' : '拿到首杀后先报点、和队友一起控区推进，不要单人深追。'}` : ''}</div>
      </div>`,
    ].join('');

    // ===== 跨赛幕走势（可视化，集中于一张多线图 + 胜负条） =====
    const trendSeries = ['acs', 'adr', 'hs', 'fkr'].map((metric) => ({ metric, points: seasonPoints(competitive, metric) })).filter((x) => x.points.some((p) => num(p.value)));
    const trendBlock = trendSeries.length
      ? trendChart(trendSeries)
      : '<div class="empty">当前同步范围只有 1 个赛幕，跨赛幕曲线需要随时间积累更多赛幕。</div>';
    const seasonWinBars = (s.seasons || []).map((row) => ({
      name: row.label, winRate: row.summary.winRate, count: row.count,
    })).filter((r) => num(r.winRate));
    const seasonBar = barChart(seasonWinBars, { valueKey: 'winRate', color: '#ff4655', digits: 0, suffix: '%', max: 100, limit: 8 });

    // ===== 分析结语：把上面的结论串成一段有判断的收尾，而不是罗列 =====
    // 放在 trendSeries / weak / lowAgent / improve 都定义好之后，避免暂时性死区。
    const conclusionText = (() => {
      if (!total) return '这份档案还在等你的第一批竞技对局。连接掌上无畏契约、同步战绩后，这里会替你把强项和短板读出来。';
      const lines = [];
      // 1) 定位：用胜率给一个不夸张的判断。
      const level = winPct >= 60 ? '正处于赢多输少的上升区间' : winPct >= 45 ? '胜负接近、处在一个可以靠细节撬动的平台期' : '眼下胜率偏低，但样本和资源都还在积累';
      lines.push(`你把 ${total} 场竞技交给了这份档案，胜率 ${winPct}%，${level}。`);
      // 2) 优势：招牌特工 + 定位 + 主场图，给一句"该坚持什么"。
      const strengths = [];
      if (bestAgent) strengths.push(`${esc(bestAgent.name)}（${Math.round(bestAgent.winRate)}% 胜率）`);
      if (bestRole && bestRole.name !== '—') strengths.push(`「${esc(bestRole.name)}」定位`);
      if (bestMap) strengths.push(`${esc(bestMap.name)}`);
      if (num(s.kast) && s.kast >= 75) strengths.push(`KAST ${Math.round(s.kast)}% 的回合参与`);
      if (strengths.length) lines.push(`真正稳住你下限的是 ${strengths.join('、')}——排位里先把这些确定性的东西拿到手，再去碰不熟的选择。`);
      // 3) 短板：守方偏低的地图 + 低效常用英雄，给一句"该改什么"。
      const fixes = [];
      const weakDef = weakMaps.find((m) => num(m.sides?.defenseWinRate) && m.sides.defenseWinRate < 45 && m.sides.defenseRounds >= 8);
      if (weakDef) fixes.push(`${esc(weakDef.name)} 的守方胜率只有 ${Math.round(weakDef.sides.defenseWinRate)}%，更像站位与回防沟通的问题，而不是枪法问题`);
      else if (weak) fixes.push(`${esc(weak.name)} 的整体胜率偏低，值得回看几个丢分回合`);
      if (lowAgent) fixes.push(`${esc(lowAgent.name)} 用了 ${lowAgent.count} 场却只有 ${Math.round(lowAgent.winRate)}% 胜率，先冷静几场`);
      if (fixes.length) lines.push(`需要动手的是另一面：${fixes.join('；')}。`);
      // 4) 突破口：点名最该练的一项数据，并给可执行的下一步。
      if (improve) {
        const now = improve.value.toFixed(improve.unit ? 1 : 0) + improve.unit;
        lines.push(`所有指标里，${esc(improve.label)}（当前 ${now}，参考 ${improve.target}${improve.unit}）离健康线最远，是这阶段性价比最高的练习方向。${esc(improve.hint)}`);
      }
      // 5) 走势收尾：给一句面向未来的话。
      let hasTrendLine = false;
      const acs = trendSeries.find((t) => t.metric === 'acs');
      if (acs && acs.points.length >= 2) {
        const first = acs.points[0].value, last = acs.points[acs.points.length - 1].value;
        if (num(first) && num(last)) {
          const dir = last >= first * 1.05 ? '在往上走' : last <= first * 0.95 ? '有所回落' : '基本持平';
          lines.push(`跨赛幕看，你的 ACS ${dir}——把上面的两三点落实到接下来几场，趋势会比单场胜负更早给出反馈。`);
          hasTrendLine = true;
        }
      }
      if (!hasTrendLine) lines.push('随着后续赛幕累积，跨赛幕曲线会越来越能说明你真实的成长方向。');
      return lines.join('');
    })();

    // ===== 攻守分析 =====
    const sides = s.sides;
    const mapSideRows = mapRanked.filter((m) => m.sides?.samples).map((m) => ({
      name: m.name, attack: m.sides.attackWinRate, defense: m.sides.defenseWinRate,
    }));
    const mapSideTable = mapSideRows.length
      ? `<table class="slim"><thead><tr><th>地图</th><th>进攻胜率</th><th>防守胜率</th><th>差值</th></tr></thead><tbody>${mapSideRows.map((m) => {
        const diff = num(m.attack) && num(m.defense) ? m.attack - m.defense : null;
        return `<tr><td>${esc(m.name)}</td><td style="color:#ff4655;font-weight:700">${pct(m.attack, 0)}</td><td style="color:#0aa38f;font-weight:700">${pct(m.defense, 0)}</td><td>${signed(diff, 0)}${num(diff) ? '%' : ''}</td></tr>`;
      }).join('')}</tbody></table>`
      : '<div class="empty">逐场攻守数据补全后，这里会按地图展示攻守胜率。</div>';

    // ===== 武器分析 =====
    const weapons = (s.weapons || []).slice(0, 6);
    const weaponBlock = weapons.length
      ? barChart(weapons.map((w) => ({ ...w, value: w.kills })), { valueKey: 'value', color: '#9b7bff', digits: 0, limit: 6 })
        + `<div class="weapon-grid">${weapons.map((w) => `<div class="weapon-chip"><span>${esc(w.name)}</span><b>${w.kills} 杀</b><em>ADR ${fmt(w.adr, 0)} · 爆头 ${pct(w.headshotRate, 0)}</em></div>`).join('')}</div>`
      : '<div class="empty">尚未补全武器数据。连接账号同步后，在「数据管理」补全攻守数据即可生成。</div>';

    // ===== 精简证据：地图/英雄改成带缩略图的胜率条形图，不再逐条罗列数字 =====
    const seasonRows = (s.seasons || []).map((row) => {
      const st = row.summary;
      return `<tr><td><strong>${esc(row.label)}</strong></td><td>${row.count}</td><td>${st.wins} / ${st.losses}</td><td>${st.wins + st.losses ? st.winRate.toFixed(0) + '%' : '—'}</td><td>${fmt(st.acs, 0)}</td><td>${fmt(st.adr, 0)}</td><td>${pct(st.firstKills?.rate, 1)}</td></tr>`;
    }).join('');
    const agentWinBars = barChart(agentRows.filter((a) => a.count >= 2).slice(0, 6).map((a) => ({ ...a, value: a.winRate })),
      { valueKey: 'value', color: '#ff4655', digits: 0, suffix: '%', max: 100, limit: 6,
        img: (a) => assetImg('agents', a.name, a.latest?.agentId, idx) });
    const mapWinBars = barChart(mapRanked.slice(0, 6).map((m) => ({ ...m, value: m.winRate })),
      { valueKey: 'value', color: '#ff8a5b', digits: 0, suffix: '%', max: 100, limit: 6,
        img: (m) => assetImg('maps', m.name, m.latest?.mapId, idx) });

    const emptyNote = (!s.seasons || s.seasons.length < 2)
      ? '<div class="notice">掌瓦战绩接口只保留近 2 个月明细；跨赛幕曲线会随时间同步逐步变完整。本报告不估算缺失数据。</div>'
      : '';

    return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>VALOSCOPE 分析报告</title>
<style>
  @page { size: A4; margin: 13mm; }
  * { box-sizing: border-box; }
  /* 字体分工：标题与大数字用思源黑体（Noto Sans SC，硬朗锐利）；正文说明用苹方优先、回退思源黑体（柔和易读）。 */
  :root{--font-display:"Noto Sans SC","PingFang SC","Microsoft YaHei",sans-serif;--font-text:"PingFang SC","Noto Sans SC","Microsoft YaHei",sans-serif;}
  body { margin: 0; font-family: var(--font-text); color: #202634; background: #fff; font-size: 12px; line-height: 1.55; }
  h1,h2,.cover h1,.metric-value,.insight-title,.opening-cell strong,.side-ring span,.bar-value,.focus-arrow,.role-badge,.conclusion-title{font-family:var(--font-display);}
  .cover { background: linear-gradient(125deg,#ff4655 0%,#d63342 48%,#6f1c28 100%); color:#fff; padding:56px 52px 46px; min-height:330px; position:relative; overflow:hidden; }
  .cover:after{content:"";position:absolute;right:-90px;top:-90px;width:360px;height:360px;border:44px solid rgba(255,255,255,.06);border-radius:50%;}
  .brand{display:flex;align-items:center;gap:10px;font-size:12px;letter-spacing:6px;font-weight:700;opacity:.95;}
  .brand-mark{width:30px;height:30px;border-radius:8px;background:rgba(255,255,255,.92);display:grid;place-items:center;overflow:hidden;flex:0 0 auto;box-shadow:0 4px 14px rgba(0,0,0,.12)}
  .brand-mark img{width:29px;height:29px;object-fit:contain;display:block}
  .cover h1{font-size:42px;margin:24px 0 6px;letter-spacing:-1px;}
  .cover .sub{font-size:16px;opacity:.92;}
  .cover .meta{margin-top:32px;display:flex;gap:40px;flex-wrap:wrap;font-size:12px;}
  .cover .meta div span{display:block;opacity:.7;margin-bottom:5px;font-size:10px;letter-spacing:1px;}
  .cover .meta div strong{font-size:15px;}
  .content{padding:24px 40px 40px;}
  .verdict{background:linear-gradient(135deg,#fff5f5,#fff);border:1px solid #ffe0e2;border-left:5px solid #ff4655;border-radius:10px;padding:18px 20px;margin:0 0 26px;font-size:14px;line-height:1.7;color:#2b3342;}
  .verdict .vlabel{display:inline-block;font-size:10px;letter-spacing:2px;color:#ff4655;font-weight:800;margin-bottom:6px;}
  .kicker{font-size:9px;letter-spacing:2.5px;color:#ff4655;font-weight:800;margin-bottom:4px;}
  h2{font-size:20px;margin:0 0 4px;color:#1b2230;letter-spacing:-.3px;}
  h2:before{content:"";display:inline-block;width:4px;height:17px;background:#ff4655;border-radius:2px;margin-right:9px;vertical-align:-2px;}
  .section{margin-bottom:30px;page-break-inside:avoid;}
  .metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:14px;}
  .metric{border:1px solid #e6e9ef;border-radius:10px;padding:13px 14px;background:#fafbfc;}
  .metric-label{font-size:10px;color:#7b8494;}
  .metric-value{font-size:26px;font-weight:800;color:#1b2230;letter-spacing:-1px;margin:5px 0 3px;}
  .metric-note{font-size:9px;color:#a0a9b8;}
  .insights{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:14px;}
  .insight-card{border:1px solid #e8ebf0;border-radius:12px;padding:15px 16px;background:linear-gradient(150deg,#fff,#fbfcfe);position:relative;overflow:hidden;}
  .insight-card:before{content:"";position:absolute;left:0;top:0;bottom:0;width:4px;}
  .accent-red:before{background:#ff4655}.accent-teal:before{background:#1fb89f}.accent-orange:before{background:#ff8a5b}.accent-purple:before{background:#9b7bff}
  .insight-kicker{font-size:9px;letter-spacing:1.6px;font-weight:800;color:#98a1b0;margin-bottom:9px;}
  .insight-main{display:flex;align-items:center;gap:12px;}
  .insight-img{width:52px;height:52px;object-fit:contain;border-radius:8px;background:#f2f4f8;}
  .insight-img.mapimg{object-fit:cover;}
  .role-badge{width:52px;height:52px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#eafaf7;color:#0aa38f;font-weight:800;font-size:15px;}
  .focus-arrow{width:52px;height:52px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#f1ecff;color:#7b5cff;font-weight:800;font-size:26px;}
  .insight-title{font-size:19px;font-weight:800;color:#1b2230;letter-spacing:-.3px;}
  .insight-stat{font-size:11px;color:#ff4655;font-weight:700;margin-top:2px;}
  .insight-desc{font-size:11px;color:#7b8494;margin-top:10px;line-height:1.6;}
  .chart-legend{display:flex;gap:18px;flex-wrap:wrap;margin:10px 0 4px;font-size:11px;color:#5e6878;}
  .chart-legend .lg{display:inline-flex;align-items:center;gap:6px;}
  .chart-legend i{width:10px;height:10px;border-radius:50%;display:inline-block;}
  .chart-legend b{color:#1b2230;}
  .bars{display:flex;flex-direction:column;gap:8px;margin-top:12px;}
  .bar-row{display:flex;align-items:center;gap:10px;}
  .bar-label{width:140px;display:flex;align-items:center;gap:7px;font-size:11px;color:#3b4351;flex-shrink:0;}
  .bar-thumb{width:22px;height:22px;object-fit:cover;border-radius:4px;}
  .bar-track{flex:1;height:14px;background:#f0f2f6;border-radius:7px;overflow:hidden;}
  .bar-fill{height:100%;border-radius:7px;opacity:.9;}
  .bar-value{width:56px;text-align:right;font-weight:700;color:#1b2230;font-size:11px;}
  .side-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:14px;}
  .side-cell{text-align:center;border:1px solid #e8ebf0;border-radius:12px;padding:16px;background:#fafbfc;}
  .side-label{font-size:12px;color:#5e6878;font-weight:700;}
  .side-ring{width:96px;height:96px;border-radius:50%;margin:12px auto 8px;display:flex;align-items:center;justify-content:center;
    background:conic-gradient(var(--c) calc(var(--pct)*1%),#e9edf3 0);position:relative;}
  .side-ring:after{content:"";position:absolute;inset:10px;background:#fff;border-radius:50%;}
  .side-ring span{position:relative;z-index:1;font-size:22px;font-weight:800;color:#1b2230;}
  .side-sub{font-size:10px;color:#98a1b0;}
  .mini-note{font-size:10px;color:#98a1b0;margin:10px 0 0;}
  .weapon-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:12px;}
  .weapon-chip{border:1px solid #e8ebf0;border-radius:8px;padding:8px 10px;background:#fafbfc;display:flex;flex-direction:column;gap:2px;}
  .weapon-chip span{font-weight:700;color:#2b3342;}
  .weapon-chip b{font-size:12px;color:#9b7bff;}
  .weapon-chip em{font-style:normal;font-size:10px;color:#98a1b0;}
  table{width:100%;border-collapse:collapse;font-size:11px;margin-top:12px;}
  thead th{background:#f3f5f8;color:#5e6878;font-weight:700;text-align:left;padding:8px 9px;border-bottom:2px solid #e2e6ec;}
  tbody td{padding:7px 9px;border-bottom:1px solid #eef1f5;}
  tbody tr:nth-child(even){background:#fafbfc;}
  table.slim{margin-top:10px;}
  .two-col{display:grid;grid-template-columns:1fr 1fr;gap:20px;}
  .empty{color:#98a1b0;background:#fafbfc;border:1px dashed #dfe3ea;border-radius:8px;padding:16px;text-align:center;font-size:11px;margin-top:12px;}
  .notice{background:#fff8e8;border-left:3px solid #e9b949;padding:10px 13px;font-size:11px;color:#7a6631;border-radius:0 6px 6px 0;margin:12px 0;}
  .foot{margin-top:24px;padding-top:12px;border-top:1px solid #e2e6ec;font-size:9px;color:#98a1b0;line-height:1.8;}
  .page-break{page-break-inside:avoid;}
  /* 封面主视觉：常用英雄大图 */
  .cover-art{position:absolute;right:-30px;bottom:-40px;height:330px;width:auto;opacity:.28;object-fit:contain;
    -webkit-mask-image:linear-gradient(to bottom,#000 40%,transparent 100%);mask-image:linear-gradient(to bottom,#000 40%,transparent 100%);pointer-events:none;}
  .cover>*:not(.cover-art){position:relative;z-index:1;}
  /* 洞察分组标签 */
  .insight-group-label{font-size:11px;font-weight:800;letter-spacing:1px;margin:14px 0 0;display:flex;align-items:center;gap:8px;}
  .insight-group-label:before{content:"";width:16px;height:3px;border-radius:2px;}
  .insight-group-label.good{color:#0aa38f;}.insight-group-label.good:before{background:#1fb89f;}
  .insight-group-label.bad{color:#ff6b4a;}.insight-group-label.bad:before{background:#ff4655;}
  .insight-card.weak{background:linear-gradient(150deg,#fffafa,#fff);}
  /* 开局势三条 */
  .opening-row{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:14px;}
  .opening-cell{border:1px solid #e8ebf0;border-radius:11px;padding:14px;text-align:center;background:linear-gradient(150deg,#fff,#fafbfc);}
  .opening-cell span{display:block;font-size:10px;color:#7b8494;}
  .opening-cell strong{display:block;font-size:30px;font-weight:800;color:#1b2230;letter-spacing:-1px;margin:4px 0;}
  .opening-cell small{font-size:9px;color:#a0a9b8;}
  /* 压缩版面：缩小区块间距与内边距 */
  .section{margin-bottom:22px;}
  .content{padding:20px 40px 30px;}
  .verdict{margin-bottom:20px;padding:15px 18px;}
  .metrics{gap:8px;}
  .metric{padding:11px 12px;}
  .metric-value{font-size:24px;}
  .metric-value.compact{font-size:18px;letter-spacing:-.5px;}
  .insights{gap:10px;}
  .insight-card{padding:13px 14px;}
  .insight-desc{margin-top:8px;}
  .side-ring{width:80px;height:80px;}
  .side-cell{padding:12px;}
  /* 分析结语 */
  .conclusion{background:linear-gradient(135deg,#1b2230,#2b3342);color:#eef1f6;border-radius:14px;padding:22px 26px;position:relative;overflow:hidden;}
  .conclusion:after{content:"";position:absolute;right:-30px;bottom:-60px;width:170px;height:170px;border:22px solid rgba(255,70,85,.12);border-radius:50%;}
  .conclusion .kicker{color:#ff6b78;}
  .conclusion-title{font-size:18px;font-weight:800;color:#fff;margin:2px 0 10px;}
  .conclusion p{margin:0;font-size:12px;line-height:1.95;color:#d7dde8;}
  .conclusion p+p{margin-top:8px;}
</style></head><body>
  <div class="cover">
    ${heroIcon ? `<img class="cover-art" src="${heroIcon}" alt="">` : ''}
    <div class="brand"><div class="brand-mark"><img src="ASSET://brand/avatar.png" alt=""></div><span>VALOSCOPE · 无畏档案</span></div>
    <h1>竞技表现分析报告</h1>
    <div class="sub">你的强项、短板与成长轨迹，一页看懂</div>
    <div class="meta">
      <div><span>账号</span><strong>${esc(profile.gameName || '本地档案')}</strong></div>
      <div><span>当前段位</span><strong>${esc(profile.rank || '未同步')}</strong></div>
      <div><span>竞技场次</span><strong>${total} 场</strong></div>
      <div><span>数据范围</span><strong>${esc(rangeText)}</strong></div>
      <div><span>生成日期</span><strong>${esc(dateText)}</strong></div>
    </div>
  </div>
  <div class="content">
    <div class="verdict"><span class="vlabel">一句话速览 · TL;DR</span><br>${esc(verdict)}</div>

    <section class="section">
      <div class="kicker">CORE METRICS</div><h2>核心数据</h2>
      <div class="metrics">${metricCards}</div>
    </section>

    <section class="section">
      <div class="kicker">KEY INSIGHTS</div><h2>关键结论</h2>
      <div class="insight-group-label good">你擅长的</div>
      <div class="insights">${strengthCards}</div>
      <div class="insight-group-label bad">该提升的</div>
      <div class="insights">${improveCards}</div>
    </section>

    <section class="section page-break">
      <div class="kicker">ATTACK / DEFENSE · OPENING</div><h2>攻守与首杀</h2>
      ${sideCompare(sides)}
      <div class="opening-row">
        <div class="opening-cell"><span>首杀率</span><strong>${pct(fkRate, 1)}</strong><small>${fk.samples ? `${fk.total} 次首杀 / ${fk.rounds} 回合` : '暂无真值'}</small></div>
        <div class="opening-cell"><span>场均首杀</span><strong>${fmt(fk.perMatch, 1)}</strong><small>有首杀 ${fk.withFk} 场</small></div>
        <div class="opening-cell"><span>首杀后胜率</span><strong>${pct(fkWinRate, 0)}</strong><small>${fk.withFk ? `${fk.withFkWins} / ${fk.withFk} 场` : '暂无样本'}</small></div>
      </div>
      ${(() => {
        const a = s.sideSplit?.attack || {}, d = s.sideSplit?.defense || {};
        if (!num(a.rounds) || !num(d.rounds)) return '<p class="mini-note">逐回合数据未补全，攻守 ADR / KPR / DPR 暂不展示。</p>';
        return `<table class="slim"><thead><tr><th>阵营</th><th>回合</th><th>ADR</th><th>KPR</th><th>DPR</th><th>首杀率</th></tr></thead><tbody>
          <tr><td style="color:#ff4655;font-weight:700">进攻</td><td>${a.rounds}</td><td>${fmt(a.adr, 0)}</td><td>${fmt(a.kpr, 2)}</td><td>${fmt(a.dpr, 2)}</td><td>—</td></tr>
          <tr><td style="color:#0aa38f;font-weight:700">防守</td><td>${d.rounds}</td><td>${fmt(d.adr, 0)}</td><td>${fmt(d.kpr, 2)}</td><td>${fmt(d.dpr, 2)}</td><td>—</td></tr>
        </tbody></table>`;
      })()}
      <p class="mini-note">首杀次数来自掌瓦记分板真值，首杀率=首杀数÷回合数；个人「首死」掌瓦接口未提供，不做估算。攻守 ADR/KPR/DPR 由逐回合 damage/kills/deaths 直接派生；掌瓦没有逐回合首杀，不能按攻守拆首杀率。</p>
      ${mapSideTable}
    </section>

    <section class="section page-break">
      <div class="kicker">GROWTH</div><h2>跨赛幕成长曲线</h2>
      <p class="mini-note" style="margin:0 0 4px">每条线按各自量纲归一化，看的是「趋势方向」而非同轴数值；赛幕从左到右按时间排列。</p>
      ${trendBlock}
      <div style="margin-top:14px"><div class="kicker">各赛幕胜率</div>${seasonBar}</div>
      ${emptyNote}
    </section>

    <section class="section page-break">
      <div class="kicker">WEAPONS & PICKS</div><h2>常用武器与英雄 / 地图</h2>
      <div class="two-col">
        <div><div class="kicker">常用武器（按击杀）</div>${weaponBlock}</div>
        <div><div class="kicker">常用英雄胜率</div>${agentWinBars}</div>
      </div>
      <div class="kicker" style="margin-top:16px">常用地图胜率</div>
      ${mapWinBars}
    </section>

    <section class="section page-break">
      <div class="kicker">THE EVIDENCE</div><h2>分赛幕明细</h2>
      <table><thead><tr><th>赛幕</th><th>场次</th><th>胜/负</th><th>胜率</th><th>ACS</th><th>ADR</th><th>首杀率</th></tr></thead><tbody>${seasonRows || '<tr><td colspan="7" style="text-align:center;color:#98a1b0">暂无竞技赛幕数据</td></tr>'}</tbody></table>
    </section>

    <section class="conclusion page-break">
      <div class="kicker">THE TAKEAWAY · 分析结语</div>
      <div class="conclusion-title">接下来，把力气花在刀刃上</div>
      <p>${esc(conclusionText)}</p>
    </section>

    <div class="foot">
      数据口径：仅竞技模式；ACS / ADR 按回合加权汇总；爆头率、ADR、KAST、表现评分、首杀次数及攻守回合均来自掌瓦记分板与「选手」接口真值，缺失留空、不估算。<br>
      首杀率=首杀数÷回合数；KDR=击杀÷死亡，KPR=击杀÷回合，DPR=死亡÷回合；攻守 ADR 按逐回合 damage÷回合数。攻守胜率按 is_attack / is_win 真值统计。<br>
      同段位参考线只取本人历史中记分板返回的真实段位分组（≥3 场），不是全服平均。掌瓦未提供个人首死、FK/FD 比值、逐回合首杀、经济花费明细、残局机会数（1v1/1v2/1v≥3）与换人头数据，因此这些指标不做估算；残局只展示掌瓦给出的胜场数。<br>
      VALOSCOPE 无畏档案 · 数据仅存本地 · ${esc(dateText)}
    </div>
  </div>
</body></html>`;
  }

  window.ValoReport = { buildReport, TREND_METRICS };
})();
