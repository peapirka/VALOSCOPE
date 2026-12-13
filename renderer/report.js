/* VALOSCOPE 洞察型分析报告生成器
 * 用本地真实数据生成自包含 HTML（内联 CSS + SVG），交给主进程转 PDF / PNG。
 * 设计目标：先给结论，再看证据；以可视化为主，少罗列。仅竞技模式。
 * 口径：WeGame 真值优先，缺失留空不估算；图片用 ASSET:// 占位，导出时内联。 */
(function () {
  'use strict';
  const A = window.ValoAnalytics;

  const esc = (v) => String(v === null || v === undefined ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  const fmt = (v, digits = 0, fallback = '—') => num(v) ? v.toFixed(digits) : fallback;
  const pct = (v, digits = 1) => num(v) ? `${v.toFixed(digits)}%` : '—';
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  // 资产索引：名字 -> uuid（用于把地图/英雄图片嵌进报告）
  function buildAssetIndex(assets) {
    const idx = { maps: new Map(), agents: new Map() };
    const norm = (s) => String(s || '').toLowerCase().replace(/[\s·•\-_'’]/g, '');
    const add = (map, item) => {
      if (!item) return;
      const u = item.uuid;
      [item.displayName, item.name, item.e_name, item.developerName].filter(Boolean).forEach((n) => {
        map.set(norm(n), u);
      });
      if (!map.get(norm(item.displayName))) map.set(norm(item.displayName), u);
    };
    for (const m of (assets?.maps || [])) add(idx.maps, m);
    for (const a of (assets?.agents || [])) add(idx.agents, a);
    idx.weaponNames = assets?.weapons || {};
    idx.norm = norm;
    return idx;
  }
  // GetWeapon 返回的是武器 uuid，必须翻成中文名才可读。
  function weaponName(idx, value) {
    const key = String(value || '').trim();
    return idx.weaponNames?.[key] || idx.weaponNames?.[key.toLowerCase()] || key;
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
    acs: { label: 'ACS', color: '#ff4655', digits: 0, suffix: '', get: (s) => s.acs },
    adr: { label: 'ADR', color: '#ff8a5b', digits: 0, suffix: '', get: (s) => s.adr },
    kast: { label: 'KAST', color: '#2ec5b6', digits: 0, suffix: '%', get: (s) => s.kast },
    hs: { label: '爆头率', color: '#e9b949', digits: 1, suffix: '%', get: (s) => s.hs },
    kd: { label: 'KD', color: '#4aa8ff', digits: 2, suffix: '', get: (s) => s.kd },
  };

  // 跨赛幕曲线（浅底 PDF 配色）
  // 纵轴用「以首幕为 100 的相对成长」：ACS/ADR/KAST/爆头率量纲不同，
  // 各自 min-max 归一化会让等比增长的几条线完全重合、看不出差异；相对首幕则同起点发散。
  function trendChart(series) {
    const W = 1000, H = 240, L = 58, R = 34, T = 26, B = 48;
    const allPoints = series[0]?.points || [];
    if (!allPoints.length) return '<div class="empty">暂无可绘制的赛幕数据</div>';
    const xAt = (i) => allPoints.length > 1 ? L + i * (W - L - R) / (allPoints.length - 1) : L + (W - L - R) / 2;

    const normalized = series.map(({ metric, points }) => {
      const conf = TREND_METRICS[metric];
      const values = points.map((p) => p.value).filter((v) => num(v) && v > 0);
      const base = values.length ? values[0] : null;
      const rel = points.map((p) => (num(p.value) && p.value > 0 && base ? p.value / base * 100 : null));
      return { metric, conf, points, rel, base };
    });
    const allRel = normalized.flatMap((n) => n.rel).filter(num);
    let min = allRel.length ? Math.min(...allRel) : 90;
    let max = allRel.length ? Math.max(...allRel) : 110;
    min = Math.min(min, 100); max = Math.max(max, 100);
    if (max - min < 12) { const mid = (max + min) / 2; min = mid - 6; max = mid + 6; }
    const pad = (max - min) * 0.16;
    min -= pad; max += pad;
    const yAt = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
    const ticks = [min + (max - min) * 0.5, 100, max - (max - min) * 0.5]
      .filter((v, i, arr) => arr.findIndex((x) => Math.abs(x - v) < 1) === i);
    const grid = ticks.map((v) => `<line x1="${L}" y1="${yAt(v).toFixed(1)}" x2="${W - R}" y2="${yAt(v).toFixed(1)}" stroke="${Math.abs(v - 100) < 0.5 ? '#cfd6e2' : '#e6eaf0'}" stroke-dasharray="4 5"/>`
      + `<text x="${L - 8}" y="${(yAt(v) + 4).toFixed(1)}" text-anchor="end" fill="#a3acba" font-size="10">${v.toFixed(0)}</text>`).join('');
    const spacing = allPoints.length > 1 ? (W - L - R) / (allPoints.length - 1) : 999;
    const step = spacing < 62 ? Math.ceil(62 / spacing) : 1;
    const xLabels = allPoints.map((p, i) => (i % step === 0 || i === allPoints.length - 1)
      ? `<text x="${xAt(i).toFixed(1)}" y="${H - 18}" text-anchor="middle" fill="#6b7688" font-size="12">${esc(p.label)}</text><text x="${xAt(i).toFixed(1)}" y="${H - 4}" text-anchor="middle" fill="#a3acba" font-size="10">${p.count} 场</text>`
      : '').join('');

    const lines = normalized.map(({ conf, rel }) => {
      const pts = rel.map((v, i) => ({ v, i })).filter(({ v }) => num(v));
      if (!pts.length) return '';
      const coords = pts.map(({ v, i }) => [xAt(i), yAt(v)]);
      const path = coords.map((c, i) => `${i ? 'L' : 'M'}${c[0].toFixed(1)},${c[1].toFixed(1)}`).join(' ');
      const dots = coords.map((c) => `<circle cx="${c[0].toFixed(1)}" cy="${c[1].toFixed(1)}" r="3.6" fill="${conf.color}" stroke="#fff" stroke-width="1.6"/>`).join('');
      return `<path d="${path}" fill="none" stroke="${conf.color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>${dots}`;
    }).join('');

    const legend = normalized.filter((n) => n.points.some((p) => num(p.value))).map(({ conf, points }) => {
      const last = [...points].reverse().find((p) => num(p.value));
      return `<span class="lg"><i style="background:${conf.color}"></i>${conf.label}${last ? ` <b>${last.value.toFixed(conf.digits)}${conf.suffix}</b>` : ''}</span>`;
    }).join('');

    return `<div class="chart-legend">${legend}</div><svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block">${grid}${lines}${xLabels}</svg>`;
  }

  // 横向条形对比（英雄/地图/武器）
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

  function sideCompare(sides) {
    if (!sides || !sides.samples) return '<div class="empty">尚未同步到逐回合攻守数据。重新连接 WeGame 同步后即可生成。</div>';
    const atk = sides.attackWinRate, def = sides.defenseWinRate;
    const cell = (label, val, color, rounds) => `<div class="side-cell">
      <div class="side-label">${label}</div>
      <div class="side-ring" style="--pct:${num(val) ? val : 0};--c:${color}"><span>${pct(val, 0)}</span></div>
      <div class="side-sub">${num(val) ? `${Math.round(val * rounds / 100)} / ${rounds} 回合` : '暂无数据'}</div>
    </div>`;
    return `<div class="side-grid">${cell('进攻方胜率', atk, '#ff4655', sides.attackRounds || 0)}${cell('防守方胜率', def, '#2ec5b6', sides.defenseRounds || 0)}</div>
      <p class="mini-note">基于 ${sides.samples} 场竞技对局的 ${(sides.attackRounds || 0) + (sides.defenseRounds || 0)} 个真实回合计算，来源 WeGame 逐回合接口（isAttack / isRoundWon）。</p>`;
  }

  // 地图攻守合成图：一张图里同时看总胜率与攻/守分边，不再重复罗列表格。
  function mapSideCards(rows, idx) {
    const list = rows.filter((r) => num(r.winRate)).slice(0, 8);
    if (!list.length) return '<div class="empty">暂无地图数据</div>';
    return `<div class="map-cards">${list.map((m) => {
      const sides = m.sides || {};
      const bar = (label, value, cls) => `<div class="mc-side ${cls}"><span>${label}</span><div class="mc-track"><div class="mc-fill" style="width:${num(value) ? clamp(value, 0, 100).toFixed(1) : 0}%"></div></div><b>${pct(value, 0)}</b></div>`;
      const pic = assetImg('maps', m.name, m.latest?.mapId, idx);
      return `<div class="map-card-mini">
        <div class="mc-head">${pic ? `<img src="${pic}" alt="">` : ''}<div><strong>${esc(m.name)}</strong><span>${m.count} 场 · 总胜率 ${Math.round(m.winRate)}%</span></div></div>
        ${bar('进攻', sides.attackWinRate, 'atk')}
        ${bar('防守', sides.defenseWinRate, 'def')}
      </div>`;
    }).join('')}</div>`;
  }

  // 「近期表现模型」主体在 core/analytics.js 的 recentPositionModel：按主位置分别校准，
  // 报告层只负责取数与呈现。位置判定依赖英雄职责，所以这里把 role 解析器交给它。
  const positionLabel = (role) => (role ? `${role}位` : '位置未知');

  function buildReport(data, assets, options = {}) {
    if (typeof A.registerSeasonLabels === 'function') A.registerSeasonLabels(data.careerSeasons);
    const all = data.matches || [];
    const competitive = typeof A.competitiveOnly === 'function' ? A.competitiveOnly(all) : all.filter((m) => m.mode === 'competitive');
    // 报告只统计「筛选时间范围内的竞技模式」，绝不混入乱斗/极速/普通，也不偷偷用全生涯。
    const days = Number(options.days);
    const cutoff = Number.isFinite(days) && days > 0 ? Date.now() - days * 86400000 : null;
    const scoped = cutoff === null ? competitive : competitive.filter((m) => {
      const t = Date.parse(m.startedAt);
      return Number.isFinite(t) && t >= cutoff;
    });
    const s = A.summarize(scoped);
    const profile = data.profile || {};
    const idx = buildAssetIndex(assets);
    const generated = new Date();
    const dateText = `${generated.getFullYear()} 年 ${generated.getMonth() + 1} 月 ${generated.getDate()} 日`;

    const ranges = scoped.map((m) => m.startedAt).filter(Boolean).sort();
    const rangeText = ranges.length ? `${ranges[0].slice(0, 10)} — ${ranges.at(-1).slice(0, 10)}` : '—';
    const careerSeasons = Array.isArray(data.careerSeasons) ? data.careerSeasons : [];
    const currentSeason = careerSeasons.find((row) => row.current) || careerSeasons[0] || null;
    // KAST：单场 WeGame 不给真值，按用户许可退到当前赛幕官方 KAST，再退生涯 KAST。
    const kastFallback = currentSeason && num(Number(currentSeason.kast)) ? Number(currentSeason.kast)
      : data.careerTotal && num(Number(data.careerTotal.kast)) ? Number(data.careerTotal.kast) : null;
    const kastValue = num(s.kast) ? s.kast : kastFallback;
    const kastSeasonOnly = !num(s.kast) && num(kastFallback);

    const mapRows = A.breakdown(scoped, 'map');
    const agentRows = A.breakdown(scoped, 'agent');
    const roleMap = new Map();
    for (const a of (assets?.agents || [])) {
      const role = a.role?.displayName || a.role;
      if (role) roleMap.set(idx.norm(a.displayName), role);
    }
    const byRole = new Map();
    for (const m of scoped) {
      const role = roleMap.get(idx.norm(m.agent)) || (m.agentRole || null);
      if (!role) continue;
      if (!byRole.has(role)) byRole.set(role, []);
      byRole.get(role).push(m);
    }
    const roleRows = [...byRole.entries()].map(([name, rows]) => {
      const sm = A.summarize(rows);
      return { name, count: rows.length, winRate: sm.winRate, kd: sm.kd, acs: sm.acs };
    }).filter((r) => r.count >= 2).sort((a, b) => b.winRate - a.winRate);

    const agentRanked = agentRows.filter((a) => a.count >= 2);
    const mapRanked = mapRows.filter((m) => m.count >= 2);
    const bestAgent = agentRanked.slice().sort((a, b) => b.winRate - a.winRate || b.acs - a.acs)[0] || agentRows[0] || null;
    const bestMap = mapRanked.slice().sort((a, b) => b.winRate - a.winRate)[0] || mapRows[0] || null;
    const bestRole = roleRows[0] || null;

    const fk = s.firstKills || {};
    const fkRate = num(fk.rate) ? fk.rate : null;
    const fkWinRate = num(fk.winRate) ? fk.winRate : null;

    const weakByDefense = mapRows.filter((m) => m.sides?.defenseRounds >= 8 && num(m.sides.defenseWinRate) && m.sides.defenseWinRate < 45)
      .sort((a, b) => a.sides.defenseWinRate - b.sides.defenseWinRate).slice(0, 2);
    const weakMaps = weakByDefense.length ? weakByDefense
      : mapRanked.filter((m) => m.count >= 2).sort((a, b) => a.winRate - b.winRate).slice(0, 1);

    const overallWin = s.winRate;
    const lowWinAgents = agentRows.filter((a) => a.count >= 2 && num(a.winRate) && a.winRate < overallWin)
      .sort((a, b) => (b.count * (overallWin - b.winRate)) - (a.count * (overallWin - a.winRate))).slice(0, 2);

    // 需要提升的数据：爆头率 / ADR / KAST / 首杀率 里和健康基线差距最大的一项。
    const baselines = {
      hs: { label: '爆头率', target: 25, unit: '%', value: s.hs, hint: '优先练压枪与瞄头，别用扫射掩盖准星问题。' },
      adr: { label: 'ADR', target: 155, unit: '', value: s.adr, hint: 'ADR 偏低说明每回合伤害转化不足，注意站位与补枪效率。' },
      kast: { label: 'KAST', target: 74, unit: '%', value: kastValue, hint: 'KAST 偏低时先减少开局孤立死亡，报点后跟队友控区、补枪。' },
      fkr: { label: '首杀率', target: 20, unit: '%', value: fkRate, hint: '首杀率偏低时先从报点与控区做起，用道具和队友交叉信息拿人数优势。' },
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
      ? '还没有足够的竞技对局，先同步 WeGame 竞技比赛再生成报告。'
      : `近 ${total} 场竞技，胜率 ${winPct}%${bestAgent ? `；${bestAgent.name} 是你最稳的选择（${Math.round(bestAgent.winRate)}% 胜率）` : ''}${weakNames ? `。优先补强 ${weakNames} 的防守` : ''}${lowAgentNames ? `，并减少在低胜率英雄 ${lowAgentNames} 上的投入` : ''}。`;

    // ===== 核心数据：照搬总览现成的八项（含双值卡），有限空间塞最多信息 =====
    // ACS=每回合战斗分（几百）；绝不再用 statsScore（单场总分，几千）冒充 ACS。
    const tier = s.tier ?? null;
    const tierBase = tier ? s.sameTierBaseline?.[tier] : null;
    const tierNote = (key, digits = 0) => tierBase && num(tierBase[key]) ? ` · 同段位 ${tierBase[key].toFixed(digits)}` : '';
    const kastNote = kastSeasonOnly
      ? `单场不提供 · 当前赛幕官方 ${pct(kastFallback, 0)}`
      : `${s.samples.kast ? s.samples.kast + ' 场真值' : '暂无真值'}`;
    // 每项：[标签, 主值, 注释, 副值?, 副值单位?, 指标含义]；副值存在时按总览样式做双值卡。
    // 第一项表现评分（WeGame 真值）+ ACS（真值派生），第二项 KDA + KD，与总览前两项同构。
    const metrics = [
      ['表现评分 / ACS', fmt(s.rating, 0), `${s.samples.rating || 0} 场表现评分真值 · ${s.samples.acs || 0} 场 ACS 派生${tierNote('rating', 0)}`, fmt(s.acs, 0), 'ACS', '表现分为综合评价，ACS 更能代表对于击杀的贡献值'],
      ['KDA / KD', fmt(s.kda, 2), `${fmt(s.avgKills, 1)} 击杀 / ${fmt(s.avgDeaths, 1)} 死亡 / ${fmt(s.avgAssists, 1)} 助攻${tierNote('kda', 2)}`, fmt(s.kd, 2), 'KD', 'KDA =（击杀+助攻）÷死亡；KD = 击杀÷死亡'],
      ['KPR / DPR', fmt(s.rates?.kpr, 2), `击杀 / 死亡 ÷ 回合${tierNote('kpr', 2)}`, fmt(s.rates?.dpr, 2), 'DPR', '每回合击杀数 / 每回合死亡数，衡量输出频率与生存效率'],
      ['首杀率', pct(fkRate, 1), fk.samples ? `${fk.total} 次 / ${fk.rounds} 回合` : '暂无真值', undefined, undefined, '拿到首杀更容易赢下该回合，该数据对于一突尤为重要'],
      ['WIN RATE', pct(s.winRate, 0), `${s.count} 场竞技`, undefined, undefined, '获胜场次占总场次的比例'],
      ['ADR', fmt(s.adr, 0), `回合加权${tierNote('adr', 0)}`, undefined, undefined, 'Average Damage per Round，每回合对敌方造成的平均伤害'],
      ['KAST', pct(kastValue, 0), kastNote, undefined, undefined, '在回合内的参与率，局内白给次数多会导致该数据降低'],
      ['爆头率', pct(s.hs, 1), `${s.samples.hs || 0} 场真值${tierNote('hs', 1)}`, undefined, undefined, '爆头击杀占全部击杀的比例'],
    ];
    const metricCards = metrics.map(([label, value, note, secondary, unit, meaning]) => {
      const dual = secondary !== undefined
        ? `<span class="metric-split"></span><b class="metric-secondary">${esc(secondary)}${unit ? `<small>${esc(unit)}</small>` : ''}</b>` : '';
      return `<div class="metric"><div class="metric-label">${esc(label)}</div><div class="metric-value${secondary !== undefined ? ' dual' : ''}">${esc(value)}${dual}</div><div class="metric-note">${esc(note)}</div><div class="metric-def">${esc(meaning)}</div></div>`;
    }).join('');

    // ===== 关键结论：擅长 3 张 + 待提升 3 张，各占一行 =====
    const heroIcon = bestAgent ? assetImg('agents', bestAgent.name, bestAgent.latest?.agentId, idx) : null;
    const mapIcon = bestMap ? assetImg('maps', bestMap.name, bestMap.latest?.mapId, idx) : null;
    const weak = weakMaps[0] || null;
    const weakIcon = weak ? assetImg('maps', weak.name, weak.latest?.mapId, idx) : null;
    const lowAgent = lowWinAgents[0] || null;
    const lowAgentIcon = lowAgent ? assetImg('agents', lowAgent.name, lowAgent.latest?.agentId, idx) : null;

    const card = (cls, kicker, img, title, stat, desc) => `<div class="insight-card ${cls}">
      <div class="insight-kicker">${kicker}</div>
      <div class="insight-main">${img || ''}<div>
        <div class="insight-title">${esc(title)}</div>
        <div class="insight-stat">${esc(stat)}</div>
      </div></div>
      <div class="insight-desc">${esc(desc)}</div>
    </div>`;

    // 卡片文案刻意短：三张一行，stat 行必须单行不折字，否则会出现「场」单独一行。
    const strengthCards = [
      card('accent-red', '招牌特工 · SIGNATURE',
        heroIcon ? `<img class="insight-img" src="${heroIcon}" alt="">` : '',
        bestAgent?.name || '暂无数据',
        bestAgent ? `${Math.round(bestAgent.winRate)}% · KD ${fmt(bestAgent.kd, 2)}` : '需要更多场次',
        bestAgent ? `${bestAgent.count} 场里的稳定选择，ACS ${fmt(bestAgent.acs, 0)}。继续加深熟练度。` : '至少 2 场同英雄后给出结论。'),
      card('accent-teal', '擅长定位 · ROLE',
        `<div class="role-badge">${esc(bestRole?.name || '—')}</div>`,
        bestRole?.name || '暂无数据',
        bestRole ? `${Math.round(bestRole.winRate)}% · ${bestRole.count} 场` : '需补充英雄定位',
        bestRole ? `按官方定位聚合，你在「${bestRole.name}」类特工上胜率最高。` : '同步后即可按定位分析。'),
      card('accent-orange', '主场地图 · BEST MAP',
        mapIcon ? `<img class="insight-img mapimg" src="${mapIcon}" alt="">` : '',
        bestMap?.name || '暂无数据',
        bestMap ? `${Math.round(bestMap.winRate)}% · ${bestMap.count} 场` : '需要更多场次',
        bestMap ? `表现最稳的地图${bestMap.sides?.defenseRounds ? `，守方胜率 ${Math.round(bestMap.sides.defenseWinRate)}%。` : '。'}` : '至少 2 场同地图后给出结论。'),
    ].join('');

    const improveCards = [
      card('weak accent-orange', '需提升地图 · WEAK MAP',
        weakIcon ? `<img class="insight-img mapimg" src="${weakIcon}" alt="">` : '',
        weak?.name || '暂无数据',
        weak ? `胜 ${Math.round(weak.winRate)}%${num(weak.sides?.defenseWinRate) && weak.sides?.defenseRounds >= 8 ? ` · 守 ${Math.round(weak.sides.defenseWinRate)}%` : ''}` : '需要更多场次',
        weak ? `${num(weak.sides?.defenseWinRate) && weak.sides.defenseWinRate < 45 && weak.sides.defenseRounds >= 8 ? '守方胜率明显偏低，重点练站位、交叉火力与回防沟通。' : '整体胜率偏低，建议回看丢分回合。'}${weakMaps.length > 1 ? ` 另外 ${weakMaps.slice(1).map((m) => m.name).join('、')} 也要补强。` : ''}` : '至少 2 场同地图后给出结论。'),
      card('weak accent-red', '低效常选 · LOW WIN',
        lowAgentIcon ? `<img class="insight-img" src="${lowAgentIcon}" alt="">` : '',
        lowAgent?.name || '暂无数据',
        lowAgent ? `${Math.round(lowAgent.winRate)}% · KD ${fmt(lowAgent.kd, 2)}` : '暂无明显低效英雄',
        lowAgent ? `常用但胜率低于整体（${Math.round(overallWin)}%）${lowWinAgents.length > 1 ? `，${lowWinAgents.slice(1).map((a) => a.name).join('、')} 也偏弱` : ''}。可暂缓使用或先去深度复盘里看那几场。` : '目前常用英雄胜率都达标。'),
      card('weak accent-purple', '突破口 · FOCUS',
        '<div class="focus-arrow">↗</div>',
        improve?.label || '暂无数据',
        improve ? `${improve.value.toFixed(improve.unit ? 1 : 0)}${improve.unit} → ${improve.target}${improve.unit}` : '数据不足',
        improve ? improve.hint : '同步真值后会指出最值得练的一项。'),
    ].join('');

    // ===== 跨赛幕走势：优先用 WeGame 全赛幕真值，覆盖所有赛幕 =====
    const careerPoints = careerSeasons.slice().reverse();
    const fromCareer = (metric) => careerPoints.map((row) => {
      const keyMap = { acs: 'acs', adr: 'damageAvg', kast: 'kast', hs: 'headshotRate', kd: 'kd', kda: 'kda' };
      const raw = row[keyMap[metric]];
      const value = raw === null || raw === undefined || raw === '' ? null : Number(raw);
      return {
        id: row.sid, label: A.seasonLabel(row.sid), count: Number(row.games) || 0,
        value: Number.isFinite(value) ? value : null,
      };
    });
    const trendSeries = ['acs', 'adr', 'kast', 'hs'].map((metric) => ({
      metric,
      points: careerPoints.length ? fromCareer(metric) : seasonPoints(scoped, metric),
    })).filter((x) => x.points.some((p) => num(p.value)));
    const trendBlock = trendSeries.length
      ? trendChart(trendSeries)
      : '<div class="empty">暂无可绘制的赛幕真值。</div>';

    // ===== 地图攻守合成图 =====
    const mapChart = mapSideCards(mapRanked, idx);

    // ===== 武器：只统计筛选时间范围内的竞技击杀真值，按击杀数从高到低排 =====
    // s.weapons 来自 weaponSummary(scoped)，已把范围限制在筛选后的竞技对局；
    // careerWeapons 是 GetWeapon 的全生涯累计，一旦选了时间范围就绝不能混进来串味。
    const eventRows = (Array.isArray(s.weapons) ? s.weapons : [])
      .map((w) => ({ ...w, name: weaponName(idx, w.name) }));
    const careerRows = cutoff === null
      ? (Array.isArray(data.careerWeapons) ? data.careerWeapons : [])
        .filter((w) => w && w.name)
        .map((w) => ({ ...w, name: weaponName(idx, w.name) }))
      : [];
    const mergedWeapons = new Map();
    for (const row of [...careerRows, ...eventRows]) {
      const key = row.name;
      const prev = mergedWeapons.get(key);
      if (!prev) { mergedWeapons.set(key, { ...row }); continue; }
      if (!num(prev.kills) && num(row.kills)) prev.kills = row.kills;
      if (!num(prev.rounds) && num(row.rounds)) prev.rounds = row.rounds;
      if (!num(prev.kpr) && num(row.kpr)) prev.kpr = row.kpr;
    }
    const weaponSource = cutoff !== null
      ? `筛选时间范围内的竞技击杀事件（${scoped.length} 场）`
      : (careerRows.length && eventRows.length ? 'WeGame 生涯武器统计 + 逐回合击杀事件'
        : careerRows.length ? 'WeGame 生涯武器统计' : 'WeGame 逐回合击杀事件');
    const weapons = [...mergedWeapons.values()]
      .filter((w) => num(w.kills) && w.kills > 0)
      .map((w) => ({ ...w, kprValue: num(w.rounds) && w.rounds > 0 ? w.kills / w.rounds : null }))
      .sort((a, b) => b.kills - a.kills) // 击杀数从高到低，不再按 KPR 排
      .slice(0, 8);
    // 武器条按击杀数绝对标度（条长 = kills / 本组最大值之外的固定刻度），标签带 KPR；
    // 击杀数降序直接体现在条形顺序上。
    const maxKills = weapons.length ? Math.max(...weapons.map((w) => Number(w.kills) || 0)) : 0;
    const weaponBlock = weapons.length
      ? barChart(weapons.map((w) => ({
        ...w,
        label: `${w.name}${num(w.kprValue) ? ` · ${w.kprValue.toFixed(2)} KPR` : ''}`,
        killsValue: Number(w.kills) || 0,
      })),
        { valueKey: 'killsValue', labelKey: 'label', color: '#9b7bff', digits: 0, limit: 8, max: maxKills })
      : '<div class="empty">筛选时间范围内还没有武器击杀真值。放宽时间或重新同步 WeGame 后生成。</div>';

    const agentWinBars = barChart(agentRows.filter((a) => a.count >= 2).slice(0, 6).map((a) => ({ ...a, value: a.winRate })),
      { valueKey: 'value', color: '#ff4655', digits: 0, suffix: '%', max: 100, limit: 6,
        img: (a) => assetImg('agents', a.name, a.latest?.agentId, idx) });

    // ===== 近期表现模型（按主位置校准）=====
    const roleOf = (m) => roleMap.get(idx.norm(m.agent)) || m.agentRole || null;
    const model = A.recentPositionModel(scoped, { kastFallback, roleOf, baseline: tierBase });
    const modelDims = model.dims.map((d) => `<div class="rpi-dim"><span>${esc(d.label)}<i>${Math.round(d.weight * 100)}%</i></span><div class="rpi-track"><div class="rpi-fill" style="width:${d.score.toFixed(0)}%"></div></div><b>${d.score.toFixed(0)}</b></div>`).join('');
    const coreValueText = (() => {
      const v = model.core.value;
      if (!num(v)) return '—';
      if (model.core.key === 'dpr') return v.toFixed(2);
      if (model.core.key === 'trade') return pct(v * 100, 1);
      if (model.core.key === 'conversion') return pct(v * 100, 1);
      return pct(v, 1);
    })();
    const stabilityText = (() => {
      const st = model.stability;
      if (!num(st.score)) return '样本不足 4 场，稳定性暂不计入。';
      const clean = st.excluded ? `（已剔除 ${st.excluded} 场掉线/挂机/异常短局）` : '';
      const span = num(st.min) && num(st.max) ? `，${st.count} 场 ACS 区间 ${Math.round(st.min)}–${Math.round(st.max)}` : '';
      if (st.score >= 85) return `稳定性 ${st.score}：${clean}没有出现低于本人均值 1.5σ 的崩盘局${span}，下限很稳。`;
      if (st.score >= 70) return `稳定性 ${st.score}：${clean}偶有一场明显拉胯${span}，但整体下限还在。`;
      if (st.score >= 50) return `稳定性 ${st.score}：${clean}约三成对局低于自己的平均水准${span}，下限不稳。`;
      return `稳定性 ${st.score}：${clean}崩盘局偏多${span}，手感依赖明显。`;
    })();
    const modelText = (() => {
      if (!model.sample || model.score === null) return '同步更多竞技对局后，模型会给出近期表现读数。';
      const lines = [];
      const grade = {
        S: '该位置稳定顶尖，是可以在同级对局里持续压制的水准',
        A: '高于该位置中位水平，只差最后一两项就能进 S',
        B: '基本贴着该位置的中位水平，赢面和失误互相抵消',
        C: '低于该位置中位水平，先把下限稳住再谈上限',
        D: '明显低于该位置中位水平，需要先修基础项',
      }[model.tier] || '近期表现有待观察';
      const posText = model.position ? `${positionLabel(model.position)}（${model.sample} 场里占 ${model.positionSamples} 场）` : '位置未知（英雄职责未能解析，按四位置均值校准）';
      lines.push(`按主位置校准：你最近 ${model.sample} 场竞技的主位置是${posText}。位置表现分 ${model.positionScore}，稳定性 ${num(model.stability.score) ? model.stability.score : '—'}，总分 ${model.score} / ${model.tier} 档：${grade}。`);
      if (model.best) lines.push(`五项里你做得最好的是${model.best.label}（${model.best.score.toFixed(0)} 分，占 ${Math.round(model.best.weight * 100)}%），可以继续作为打法支点。`);
      if (model.worst && model.worst.key !== model.best?.key) lines.push(`最拖后腿的是${model.worst.label}（${model.worst.score.toFixed(0)} 分，占 ${Math.round(model.worst.weight * 100)}%），优先补这一项的收益最大。`);
      lines.push(`核心项是${model.core.label}（${coreValueText}，${model.core.note}），${model.core.pass ? '已经达到该位置水平，S 档的核心门槛满足' : '尚未达到该位置水平，这是上 S 档的硬门槛'}。`);
      lines.push(stabilityText);
      if (model.gateNote) lines.push(`当前总分已过 82，但${model.gateNote}。`);
      return lines.join('');
    })();

    // ===== 结语补充：英雄 / 地图 / 攻守 / 经济 =====
    // 规则在 core 的 performanceAdvice 里，这里把四段成句文本拼成一段自然的话，不分卡片。
    const economy = A.economyProfile(scoped);
    const adviceText = A.performanceSummary({
      agents: agentRows, maps: mapRows, sides: s.sides, economy, overallWinRate: s.winRate,
    });
    const adviceHtml = adviceText ? `<p class="advice-text">${esc(adviceText)}</p>` : '';

    const emptyNote = (!careerSeasons.length && scoped.length)
      ? '<div class="notice">跨赛幕曲线需要先同步一次 WeGame 全赛幕；当前只展示已同步对局覆盖的赛幕。</div>'
      : '';

    return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>VALOSCOPE 分析报告</title>
<style>
  @page { size: A4; margin: 13mm; }
  * { box-sizing: border-box; }
  html,body{overflow-x:hidden;}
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
  .metric{border:1px solid #e6e9ef;border-radius:10px;padding:13px 14px;background:#fafbfc;min-height:98px;display:flex;flex-direction:column;}
  .metric-label{font-size:10px;color:#7b8494;}
  .metric-value{font-size:26px;font-weight:800;color:#1b2230;letter-spacing:-1px;margin:5px 0 3px;white-space:nowrap;}
  .metric-value small{font-size:11px;font-weight:700;color:#7b8494;margin-left:2px;letter-spacing:0;}
  .metric-value.dual{display:flex;align-items:baseline;gap:8px;}
  .metric-value.dual .metric-split{width:1px;height:20px;background:#dfe3ea;align-self:center;}
  .metric-value.dual .metric-secondary{font-size:17px;color:#5c6675;}
  .metric-note{font-size:9px;color:#a0a9b8;margin-top:auto;line-height:1.5;}
  .metric-def{font-size:9px;color:#b2bac8;line-height:1.5;margin-top:3px;}
  .insights{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:10px 0 4px;}
  .insight-card{border:1px solid #e8ebf0;border-radius:12px;padding:14px 15px;background:linear-gradient(150deg,#fff,#fbfcfe);position:relative;overflow:hidden;min-height:150px;display:flex;flex-direction:column;}
  .insight-card:before{content:"";position:absolute;left:0;top:0;bottom:0;width:4px;}
  .accent-red:before{background:#ff4655}.accent-teal:before{background:#1fb89f}.accent-orange:before{background:#ff8a5b}.accent-purple:before{background:#9b7bff}
  .insight-kicker{font-size:9px;letter-spacing:1.2px;font-weight:800;color:#98a1b0;margin-bottom:9px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
  .insight-main{display:flex;align-items:center;gap:12px;}
  .insight-img{width:48px;height:48px;object-fit:contain;border-radius:8px;background:#f2f4f8;flex:0 0 auto;}
  .insight-img.mapimg{object-fit:cover;}
  .role-badge{width:48px;height:48px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#eafaf7;color:#0aa38f;font-weight:800;font-size:14px;flex:0 0 auto;}
  .focus-arrow{width:48px;height:48px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#f1ecff;color:#7b5cff;font-weight:800;font-size:24px;flex:0 0 auto;}
  .insight-title{font-size:17px;font-weight:800;color:#1b2230;letter-spacing:-.3px;}
  .insight-stat{font-size:10px;color:#ff4655;font-weight:700;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
  .insight-desc{font-size:10px;color:#7b8494;margin-top:auto;padding-top:9px;line-height:1.6;}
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
  .side-cell{text-align:center;border:1px solid #e8ebf0;border-radius:12px;padding:16px;background:#fafbfc;min-height:176px;display:flex;flex-direction:column;justify-content:center;}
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
  .foot-k{color:#5f6b7c;font-weight:800;}
  .page-break{page-break-inside:avoid;}
  .cover-art{position:absolute;right:-30px;bottom:-40px;height:330px;width:auto;opacity:.28;object-fit:contain;
    -webkit-mask-image:linear-gradient(to bottom,#000 40%,transparent 100%);mask-image:linear-gradient(to bottom,#000 40%,transparent 100%);pointer-events:none;}
  .cover>*:not(.cover-art){position:relative;z-index:1;}
  .insight-group-label{font-size:11px;font-weight:800;letter-spacing:1px;margin:14px 0 0;display:flex;align-items:center;gap:8px;}
  .insight-group-label:before{content:"";width:16px;height:3px;border-radius:2px;}
  .insight-group-label.good{color:#0aa38f;}.insight-group-label.good:before{background:#1fb89f;}
  .insight-group-label.bad{color:#ff6b4a;}.insight-group-label.bad:before{background:#ff4655;}
  .insight-card.weak{background:linear-gradient(150deg,#fffafa,#fff);}
  .opening-row{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:14px;}
  .opening-cell{border:1px solid #e8ebf0;border-radius:11px;padding:14px;text-align:center;background:linear-gradient(150deg,#fff,#fafbfc);min-height:104px;display:flex;flex-direction:column;justify-content:center;}
  .opening-cell span{display:block;font-size:10px;color:#7b8494;}
  .opening-cell strong{display:block;font-size:30px;font-weight:800;color:#1b2230;letter-spacing:-1px;margin:4px 0;}
  .opening-cell small{font-size:9px;color:#a0a9b8;}
  .section{margin-bottom:22px;}
  .content{padding:20px 40px 30px;}
  .verdict{margin-bottom:20px;padding:15px 18px;}
  .metrics{gap:8px;}
  .metric{padding:11px 12px;}
  .metric-value{font-size:24px;}
  .insights{gap:10px;}
  .insight-card{padding:12px 13px;}
  .insight-desc{padding-top:7px;}
  .side-ring{width:80px;height:80px;}
  .side-cell{padding:12px;}
  .map-cards{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px;}
  .map-card-mini{border:1px solid #e8ebf0;border-radius:10px;padding:10px 12px;background:#fafbfc;}
  .mc-head{display:flex;align-items:center;gap:9px;margin-bottom:8px;}
  .mc-head img{width:40px;height:26px;object-fit:cover;border-radius:5px;}
  .mc-head strong{display:block;font-size:12px;color:#1b2230;}
  .mc-head span{display:block;font-size:9px;color:#98a1b0;}
  .mc-side{display:flex;align-items:center;gap:7px;font-size:9px;color:#7b8494;margin-top:5px;}
  .mc-side>span{width:22px;flex:0 0 22px;}
  .mc-track{flex:1;height:7px;border-radius:4px;background:#eef1f5;overflow:hidden;}
  .mc-fill{height:100%;border-radius:4px;}
  .mc-side.atk .mc-fill{background:#ff4655;}
  .mc-side.def .mc-fill{background:#1fb89f;}
  .mc-side b{width:34px;text-align:right;font-size:10px;color:#1b2230;}
  .rpi{background:linear-gradient(135deg,#1b2230,#2b3342);color:#eef1f6;border-radius:14px;padding:22px 26px;position:relative;overflow:hidden;}
  .rpi:after{content:"";position:absolute;right:-30px;bottom:-60px;width:170px;height:170px;border:22px solid rgba(255,70,85,.12);border-radius:50%;}
  .rpi .kicker{color:#ff6b78;}
  .rpi-title{font-size:18px;font-weight:800;color:#fff;margin:2px 0 10px;display:flex;align-items:baseline;gap:10px;}
  .rpi-score{font-size:30px;color:#ff6b78;letter-spacing:-1px;}
  .rpi-grade{font-size:12px;padding:2px 9px;border-radius:20px;background:rgba(255,70,85,.16);color:#ff8a95;font-weight:800;}
  .rpi-pos{font-size:11px;padding:2px 9px;border-radius:20px;background:rgba(255,255,255,.1);color:#c7d0dc;font-weight:700;}
  .rpi-dims{display:grid;grid-template-columns:1fr 1fr;gap:7px 18px;margin:12px 0 14px;}
  .rpi-dim{display:flex;align-items:center;gap:8px;font-size:10px;color:#c7d0dc;}
  .rpi-dim>span{width:92px;flex:0 0 92px;color:#9aa6b6;display:flex;justify-content:space-between;align-items:baseline;gap:6px;}
  .rpi-dim>span i{font-style:normal;font-size:9px;color:#788496;}
  .rpi-dim:nth-child(5){grid-column:1 / -1;}
  .rpi-track{flex:1;height:6px;border-radius:4px;background:rgba(255,255,255,.1);overflow:hidden;}
  .rpi-fill{height:100%;border-radius:4px;background:linear-gradient(90deg,#ff4655,#ff8a95);}
  .rpi-dim b{width:24px;text-align:right;color:#fff;}
  .rpi p{margin:0;font-size:12px;line-height:1.9;color:#d7dde8;}
  .rpi p+p{margin-top:8px;}
  .rpi .advice-text{margin-top:10px;font-size:12px;line-height:1.9;color:#d7dde8;}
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
      <div><span>数据口径</span><strong>WeGame</strong></div>
      <div><span>生成日期</span><strong>${esc(dateText)}</strong></div>
    </div>
  </div>
  <div class="content">
    <div class="verdict"><span class="vlabel">一句话速览 · TL;DR</span><br>${esc(verdict)}</div>

    <section class="section">
      <div class="kicker">CORE METRICS · WEGAME</div><h2>核心数据</h2>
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
      ${sideCompare(s.sides)}
      <div class="opening-row">
        <div class="opening-cell"><span>首杀率</span><strong>${pct(fkRate, 1)}</strong><small>${fk.samples ? `${fk.total} 次首杀 / ${fk.rounds} 回合` : '暂无真值'}</small></div>
        <div class="opening-cell"><span>场均首杀</span><strong>${fmt(fk.perMatch, 1)}</strong><small>有首杀 ${fk.withFk} 场</small></div>
        <div class="opening-cell"><span>首杀后回合胜率</span><strong>${pct(fkWinRate, 0)}</strong><small>${fk.fkRounds ? `${fk.fkRoundWins} / ${fk.fkRounds} 个首杀回合` : '暂无逐回合首杀'}</small></div>
      </div>
      ${(() => {
        const a = s.sideSplit?.attack || {}, d = s.sideSplit?.defense || {};
        if (!num(a.rounds) || !num(d.rounds)) return '<p class="mini-note">逐回合数据尚未覆盖，攻守 ADR / KPR / DPR 暂不展示。</p>';
        return `<table class="slim"><thead><tr><th>阵营</th><th>回合</th><th>ADR</th><th>KPR</th><th>DPR</th><th>首杀率</th></tr></thead><tbody>
          <tr><td style="color:#ff4655;font-weight:700">进攻</td><td>${a.rounds}</td><td>${fmt(a.adr, 0)}</td><td>${fmt(a.kpr, 2)}</td><td>${fmt(a.dpr, 2)}</td><td>${pct(a.firstKillRate, 1)}</td></tr>
          <tr><td style="color:#0aa38f;font-weight:700">防守</td><td>${d.rounds}</td><td>${fmt(d.adr, 0)}</td><td>${fmt(d.kpr, 2)}</td><td>${fmt(d.dpr, 2)}</td><td>${pct(d.firstKillRate, 1)}</td></tr>
        </tbody></table>`;
      })()}
      <p class="mini-note">首杀率=首杀数÷回合数，首杀后胜率按「拿到首杀的那些回合」的回合胜负计算；攻守 ADR/KPR/DPR 由逐回合击杀、死亡、伤害直接派生，全部来自 WeGame 逐回合接口。</p>
    </section>

    <section class="section page-break">
      <div class="kicker">MAP SPLIT</div><h2>地图胜率与攻守</h2>
      <p class="mini-note" style="margin:0 0 4px">同一张图里看总胜率与攻守分边；按场次排序，取前 8 张。</p>
      ${mapChart}
    </section>

    <section class="section page-break">
      <div class="kicker">GROWTH · ALL ACTS</div><h2>跨赛幕成长曲线</h2>
      <p class="mini-note" style="margin:0 0 4px">纵轴 = 以最早赛幕为 100 的相对成长，四条线同起点，可直接比较提升幅度；赛幕从左到右按时间排列，覆盖 WeGame 全赛幕。</p>
      ${trendBlock}
      ${emptyNote}
    </section>

    <section class="section page-break">
      <div class="kicker">WEAPONS & PICKS</div><h2>武器击杀与常用英雄</h2>
      <div class="two-col">
        <div><div class="kicker">武器击杀数（从高到低）</div>${weaponBlock}<p class="mini-note">来源：${esc(weaponSource)}；条形为击杀数真值，标签里的 KPR = 击杀 ÷ 回合。只统计筛选时间范围内的竞技对局，不用 ADR 混淆。</p></div>
        <div><div class="kicker">常用英雄胜率</div>${agentWinBars}</div>
      </div>
    </section>

    <section class="rpi page-break">
      <div class="kicker">THE TAKEAWAY · 近期表现模型</div>
      <div class="rpi-title">VALOSCOPE RPI <span class="rpi-score">${model.score === null ? '—' : model.score}</span><span class="rpi-grade">${esc(model.tier)} 档</span><span class="rpi-pos">${esc(model.position ? `${model.position}位 · 主位置` : '位置未知')}</span></div>
      <div class="rpi-dims">${modelDims || '<div class="rpi-dim"><span>数据</span><div class="rpi-track"><div class="rpi-fill" style="width:0%"></div></div><b>—</b></div>'}</div>
      <p>${esc(modelText)}</p>
      ${adviceHtml}
    </section>

    <div class="foot">
      <b class="foot-k">数据口径</b>：仅竞技模式、仅统计${days > 0 ? `近 ${days} 天` : '全部时间'}范围内的对局，全部来自 WeGame 账号接口（对局列表、单场详情、逐回合与逐回合事件、全赛幕汇总、武器统计）。<br>
      <b class="foot-k">评分口径</b>：表现评分 = WeGame performanceScore 真值（13.06 起取代 ACS，几百量级）；ACS = 经典平均战斗分，按 WeGame 真值（伤害 + 击杀×110 + 助攻×25 + 多杀×50）÷回合派生，标「算」，不是单场总战斗分 statsScore。ADR、KPR、DPR、KAST、首杀率、爆头率均按回合或场次加权；单场 KAST 缺失时按用户许可退到当前赛幕官方 KAST 并注明。武器区按击杀数降序，选时间范围时只用范围内对局。<br>
      <b class="foot-k">评级模型口径（RPI）</b>：只读最近 15 场竞技，先按英雄职责判定主位置，再用该位置自己的基准表与权重算位置表现分（中位记 60 分、顶尖记 100 分），总分 = 位置表现分 × 88% + 稳定性 × 12%。维度权重（输出 / 首杀接触 / 参与 / 生存 / 回合转化）：决斗 35·25·15·15·10，先锋 25·20·30·15·10，控场 20·10·15·25·30，哨卫 15·10·20·25·30。首杀率只作决斗位核心项，其他位置看首死率、首杀差、首接触后胜率与 Trade%（本人阵亡后队友换掉凶手，由逐回合击杀事件派生），不对首杀率直接扣分。KAST 走分段映射（75%→60、85%→75、92%→88、97%→95、100%→100）。稳定性先剔除掉线、挂机与异常短局（回合 &lt; 8 或全程无击杀/死亡/助攻），再按低于本人均值 1.5σ 的崩盘局数量评分。S 档要求总分 ≥82、稳定性 ≥70，且该位置核心项不低于同段位水平。胜率是这些表现的结果，不是原因，因此不纳入权重；缺失指标不补值，权重在可用项间重新归一。<br>
      VALOSCOPE 无畏档案 · 数据仅存本地 · ${esc(dateText)}
    </div>
  </div>
</body></html>`;
  }

  function samplesNote(matches, key) {
    const count = (matches || []).filter((m) => Number.isFinite(Number(m[key])) && Number(m[key]) > 0).length;
    return count ? ` · ${count} 场真值` : '';
  }

  function seasonPoints(scoped, metric) {
    const conf = TREND_METRICS[metric] || TREND_METRICS.acs;
    const by = new Map();
    for (const m of scoped) {
      const key = m.season || 'unknown';
      if (!by.has(key)) by.set(key, []);
      by.get(key).push(m);
    }
    return [...by.entries()].map(([id, rows]) => {
      const s = A.summarize(rows);
      const start = rows.reduce((a, m) => (m.startedAt && (!a || m.startedAt < a) ? m.startedAt : a), null);
      return { id, label: A.seasonLabel(id), start, count: rows.length, value: conf.get(s) };
    }).sort((a, b) => String(a.start || '').localeCompare(String(b.start || '')));
  }

  window.ValoReport = { buildReport, TREND_METRICS };
})();
