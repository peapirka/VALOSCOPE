'use strict';

// 录像分析图表：纯 SVG，零依赖。
// 两种图：
//   1. 五维雷达 —— 只用总分已经算出来的 parts，不另造第六维，保证和图下方
//      总分构成是同一份数。
//   2. 预瞄偏差散点 —— 每一枪一个点，横轴水平偏差、纵轴垂直偏差（正=偏低），
//      中心十字是理想位，中间横带是头线判定带。
// 所有颜色读 CSS 变量，深/浅主题自动跟着变。

(function () {
  const NS = 'http://www.w3.org/2000/svg';

  function esc(v) {
    return String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function num(v) {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  /**
   * 五维雷达。
   * @param {Array} parts [{ label, score, weight, key }]，score 0–100，缺项可 null
   * @param {object} opts { coverage, size }
   */
  function radarSvg(parts, opts = {}) {
    const list = (Array.isArray(parts) ? parts : []).filter(Boolean);
    if (!list.length) return '';
    const size = opts.size || 320;
    const vbW = 460;
    const vbH = 340;
    const cx = vbW / 2;
    const cy = 172;
    const R = 112;
    const n = list.length;
    const angle = (i) => (-Math.PI / 2) + (i * 2 * Math.PI) / n;
    const pt = (i, ratio) => {
      const a = angle(i);
      return [cx + Math.cos(a) * R * ratio, cy + Math.sin(a) * R * ratio];
    };

    const rings = [0.25, 0.5, 0.75, 1].map((ratio) => {
      const pts = list.map((_, i) => pt(i, ratio).map((v) => v.toFixed(1)).join(',')).join(' ');
      return `<polygon points="${pts}" class="radar-ring${ratio === 1 ? ' outer' : ''}"/>`;
    }).join('');

    const spokes = list.map((_, i) => {
      const [x, y] = pt(i, 1);
      return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" class="radar-spoke"/>`;
    }).join('');

    const known = list.map((p) => num(p.score)).filter((v) => v !== null);
    const avg = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 0;

    const shape = list.map((p, i) => {
      const s = num(p.score);
      const ratio = s === null ? 0 : Math.max(0, Math.min(100, s)) / 100;
      return pt(i, ratio).map((v) => v.toFixed(1)).join(',');
    }).join(' ');

    const dots = list.map((p, i) => {
      const s = num(p.score);
      if (s === null) return '';
      const [x, y] = pt(i, Math.max(0, Math.min(100, s)) / 100);
      const cls = s >= 70 ? 'good' : (s >= 50 ? 'fair' : 'poor');
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.2" class="radar-dot ${cls}"/>`;
    }).join('');

    const labels = list.map((p, i) => {
      const a = angle(i);
      const lx = cx + Math.cos(a) * (R + 30);
      const ly = cy + Math.sin(a) * (R + 26);
      const anchor = Math.abs(Math.cos(a)) < 0.25 ? 'middle' : (Math.cos(a) > 0 ? 'start' : 'end');
      const s = num(p.score);
      return `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}" class="radar-label">
        <tspan x="${lx.toFixed(1)}" dy="0">${esc(p.label)}</tspan>
        <tspan x="${lx.toFixed(1)}" dy="13" class="radar-score">${s === null ? '未计算' : Math.round(s)}</tspan>
      </text>`;
    }).join('');

    const cov = num(opts.coverage);
    return `<svg viewBox="0 0 ${vbW} ${vbH}" width="100%" height="${size}" role="img" aria-label="五维能力雷达图">
      <defs>
        <linearGradient id="valoRadarFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" class="radar-stop-top"/>
          <stop offset="100%" class="radar-stop-bottom"/>
        </linearGradient>
      </defs>
      <g class="radar-grid">${rings}${spokes}</g>
      <polygon points="${shape}" class="radar-shape"/>
      ${dots}
      <text x="${cx}" y="${cy - R - 42}" text-anchor="middle" class="radar-caption">${avg ? `五维均值 ${Math.round(avg)}` : '五维未计算'}</text>
      ${cov !== null ? `<text x="${cx}" y="${cy + R + 62}" text-anchor="middle" class="radar-caption">覆盖 ${cov}%</text>` : ''}
      ${labels}
    </svg>`;
  }

  /**
   * 预瞄偏差散点。
   * @param {Array} entries aim.entries，每项 { errYaw, errPitch, headBand, overshot, t, round }
   * @param {object} opts { band: 4 }
   */
  function scatterSvg(entries, opts = {}) {
    const list = (Array.isArray(entries) ? entries : [])
      .map((e) => ({ x: num(e.errYaw), y: num(e.errPitch), head: e.headBand === true, over: e.overshot === true }))
      .filter((e) => e.x !== null && e.y !== null);
    const vbW = 460;
    const vbH = 320;
    const padL = 44;
    const padR = 18;
    const padT = 22;
    const padB = 40;
    const plotW = vbW - padL - padR;
    const plotH = vbH - padT - padB;
    const span = 10;              // 只画 ±10° 内的枪，再远是极端值，全画会把点挤成一坨
    const band = num(opts.band) || 4;
    const clipped = list.filter((e) => Math.abs(e.x) <= span && Math.abs(e.y) <= span);
    const outside = list.length - clipped.length;

    const sx = (x) => padL + ((x + span) / (2 * span)) * plotW;
    const sy = (y) => padT + ((y + span) / (2 * span)) * plotH;

    const tickX = [-10, -5, 0, 5, 10];
    const gridX = tickX.map((t) => `<line x1="${sx(t).toFixed(1)}" y1="${padT}" x2="${sx(t).toFixed(1)}" y2="${padT + plotH}" class="scatter-grid${t === 0 ? ' axis' : ''}"/>
      <text x="${sx(t).toFixed(1)}" y="${vbH - padB + 16}" text-anchor="middle" class="scatter-tick">${t}</text>`).join('');
    const gridY = tickX.map((t) => `<line x1="${padL}" y1="${sy(t).toFixed(1)}" x2="${padL + plotW}" y2="${sy(t).toFixed(1)}" class="scatter-grid${t === 0 ? ' axis' : ''}"/>
      <text x="${padL - 8}" y="${(sy(t) + 3).toFixed(1)}" text-anchor="end" class="scatter-tick">${t}</text>`).join('');

    const bandTop = sy(-band);
    const bandH = sy(band) - sy(-band);
    const bandRect = `<rect x="${padL}" y="${bandTop.toFixed(1)}" width="${plotW}" height="${bandH.toFixed(1)}" class="scatter-band"/>`;

    // 同一位置反复出现的枪叠在一起看不出量，按格心聚一下，半径随次数长。
    const cells = new Map();
    for (const p of clipped) {
      const key = `${Math.round(p.x)}:${Math.round(p.y)}`;
      const cell = cells.get(key) || { x: Math.round(p.x), y: Math.round(p.y), n: 0, head: 0, over: 0 };
      cell.n += 1;
      if (p.head) cell.head += 1;
      if (p.over) cell.over += 1;
      cells.set(key, cell);
    }
    const dots = [...cells.values()].map((c) => {
      const r = Math.min(9, 3.4 + Math.sqrt(c.n) * 1.5);
      const cls = c.head >= c.n / 2 ? 'head' : 'miss';
      return `<circle cx="${sx(c.x).toFixed(1)}" cy="${sy(c.y).toFixed(1)}" r="${r.toFixed(1)}" class="scatter-dot ${cls}"><title>水平 ${c.x}° · 垂直 ${c.y}° · ${c.n} 枪${c.head ? ` · 头线 ${c.head}` : ''}</title></circle>`;
    }).join('');

    const quad = (x, y, text, anchor) => `<text x="${x}" y="${y}" text-anchor="${anchor}" class="scatter-quad">${text}</text>`;
    return `<svg viewBox="0 0 ${vbW} ${vbH}" width="100%" role="img" aria-label="预瞄偏差分布散点图">
      ${bandRect}
      ${gridX}${gridY}
      ${dots}
      <text x="${padL + plotW}" y="${padT + 12}" text-anchor="end" class="scatter-axis-name">水平 →（右偏为正）</text>
      <text x="${padL + plotW}" y="${padT + 26}" text-anchor="end" class="scatter-axis-name">纵向：上偏高 / 下偏低</text>
      ${quad(padL + 8, padT + 14, '左偏·偏高', 'start')}
      ${quad(padL + plotW - 8, padT + 46, '右偏·偏高', 'end')}
      ${quad(padL + 8, padT + plotH - 8, '左偏·偏低', 'start')}
      ${quad(padL + plotW - 8, padT + plotH - 8, '右偏·偏低', 'end')}
      <text x="${padL}" y="${vbH - 6}" class="scatter-foot">${list.length} 枪 · ${clipped.length} 枪在 ±${span}° 内${outside ? ` · ${outside} 枪超出未画` : ''}</text>
    </svg>`;
  }

  function mount(el, html) {
    if (el) el.innerHTML = html;
  }

  const valoCharts = { radarSvg, scatterSvg, mount, NS };
  if (typeof window !== 'undefined') window.ValoCharts = valoCharts;
  if (typeof module !== 'undefined' && module.exports) module.exports = valoCharts;
})();
