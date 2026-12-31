// Draws a chart block (`{ t: 'chart', spec }`) as inline SVG at build time, for
// slide charts whose values are known (from a table on the slides) or whose curve
// is a known formula. Follows the dataviz rules: one y axis, thin marks (bars at
// most 24px with 4px rounded tops, 2px lines), a recessive grid, categorical
// colours in fixed order, text in text colours, and a hover title on every mark.
// Spec types:
//   bar     { categories, values, name?, xLabel?, yLabel?, format? }
//   line    { series: [{ name, points: [[x, y, lo?, hi?]], step?, dashed?, markers?, hollow? }], x: [min, max], y: [min, max], xLabel?, yLabel?, format?, xTicks?, yTicks? }
//           a point with lo and hi gets an error bar, `line: false` draws the markers only; `segments` draw guide lines
//           ({ from: [x, y], to: [x, y], dashed?, arrow?: 'end' | 'both' }) in the axis colour.
//   fn      like line, but each series is { name, fn, params, from?, to? } sampled at build time;
//           fn is one of normal, f, logistic, weibullHazard; `bands` shade [from, to] under the first series,
//           `marks` draw labelled vertical lines.
//   dots    { groups: [{ name, values }], y: [min, max], yLabel? } with each group's mean
//   forest  { rows: [{ label, est, lo, hi, note? }], ref: 1, log?: true, x: [min, max], xLabel? }
//   box     { groups: [{ name, min, q1, median, q3, max }], y: [min, max], yLabel? }
// line and fn also take `polygons` ({ points, color?, opacity? }), shaded areas
// drawn under the lines, and `bands` may name the series they shade under.
// No Node-only imports: the build copies this file to kb/assets/viz/ so the
// page can redraw a chart the same way when a reader changes its values.
// A short FNV-1a hash of the spec keeps clip-path ids apart on one page.
const hash = (text) => { let h = 0x811c9dc5; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); };

const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600'];
const esc = text => String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const text = (x, y, value, { anchor = 'middle', size = 12, cls = 'kb-ch-text', baseline = 'middle', rotate } = {}) =>
  `<text class="${cls}" x="${x}" y="${y}" text-anchor="${anchor}" dominant-baseline="${baseline}" font-size="${size}"${rotate ? ` transform="rotate(${rotate} ${x} ${y})"` : ''}>${esc(value)}</text>`;
const fmt = (value, format) => {
  if (format === '%') return `${(value * 100).toFixed(value < 0.1 ? 1 : 0)}%`;
  if (format === '%2') return `${(value * 100).toFixed(2)}%`;
  if (typeof format === 'number') return value.toFixed(format);
  return String(Math.round(value * 1000) / 1000);
};
function ticks(min, max, count = 5) {
  const step0 = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= step0) ?? step0;
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Math.round(v / step) * step);
  return out;
}

// Densities and curves the slides draw.
const lgamma = (z) => {
  const g = 7; const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lgamma(1 - z);
  z -= 1; let x = c[0]; for (let i = 1; i < g + 2; i++) x += c[i] / (z + i);
  const t = z + g + 0.5; return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
};
export const FN = {
  normal: ({ mu = 0, sigma = 1 }) => x => Math.exp(-((x - mu) ** 2) / (2 * sigma * sigma)) / (sigma * Math.sqrt(2 * Math.PI)),
  f: ({ d1, d2 }) => x => (x <= 0 ? 0 : Math.exp(0.5 * d1 * Math.log(d1 * x) + 0.5 * d2 * Math.log(d2) - 0.5 * (d1 + d2) * Math.log(d1 * x + d2) - Math.log(x) - (lgamma(d1 / 2) + lgamma(d2 / 2) - lgamma((d1 + d2) / 2)))),
  fCdf: ({ d1, d2 }) => { const pdf = FN.f({ d1, d2 }); return x => { let sum = 0; const n = 400; const h = x / n; for (let i = 1; i <= n; i++) sum += (pdf(h * (i - 0.5))) * h; return sum; }; },
  logistic: ({ mu = 0, s = 1 }) => x => 1 / (1 + Math.exp(-(x - mu) / s)),
  weibullHazard: ({ lambda = 1, gamma }) => t => lambda * gamma * t ** (gamma - 1),
};

// Data to picture coordinates and back, for a line chart of this size and range
// (the page uses the inverse to move a dragged point).
export function chartScale({ width = 520, height = 300, x, y, xLabel, yLabel }) {
  const m = { top: 16, right: 18, bottom: xLabel ? 46 : 30, left: yLabel ? 62 : 46 };
  const sx = v => m.left + ((v - x[0]) / (x[1] - x[0])) * (width - m.left - m.right);
  const sy = v => height - m.bottom - ((v - y[0]) / (y[1] - y[0])) * (height - m.top - m.bottom);
  const ix = px => x[0] + ((px - m.left) / (width - m.left - m.right)) * (x[1] - x[0]);
  const iy = py => y[0] + ((height - m.bottom - py) / (height - m.top - m.bottom)) * (y[1] - y[0]);
  return { m, sx, sy, ix, iy };
}

function frame({ width = 520, height = 300, x, y, xLabel, yLabel, format, xTicks, yTicks, xFormat }) {
  const { m, sx, sy } = chartScale({ width, height, x, y, xLabel, yLabel });
  let body = '';
  for (const t of yTicks ?? ticks(y[0], y[1])) {
    body += `<line class="kb-ch-grid" x1="${m.left}" x2="${width - m.right}" y1="${sy(t)}" y2="${sy(t)}"/>` + text(m.left - 6, sy(t), fmt(t, format), { anchor: 'end', size: 11, cls: 'kb-ch-axis' });
  }
  for (const t of xTicks ?? ticks(x[0], x[1], 6)) body += text(sx(t), height - m.bottom + 14, fmt(t, xFormat), { size: 11, cls: 'kb-ch-axis' });
  body += `<line class="kb-ch-base" x1="${m.left}" x2="${width - m.right}" y1="${sy(y[0])}" y2="${sy(y[0])}"/>`;
  if (xLabel) body += text((m.left + width - m.right) / 2, height - 10, xLabel, { size: 12, cls: 'kb-ch-axis' });
  if (yLabel) body += text(14, (m.top + height - m.bottom) / 2, yLabel, { size: 12, cls: 'kb-ch-axis', rotate: -90 });
  return { body, sx, sy, m, width, height };
}

const svg = (width, height, body, title) => `<svg class="kb-chart-svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(title)}" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;

function legend(series, x, y) {
  // Only for two or more series: a short swatch and the name in text colour.
  if (series.length < 2) return '';
  return series.map((s, i) => `<line x1="${x}" x2="${x + 18}" y1="${y + i * 18}" y2="${y + i * 18}" stroke="${COLORS[i]}" stroke-width="2"${s.dashed ? ' stroke-dasharray="5 3"' : ''}/>` + text(x + 24, y + i * 18, s.name, { anchor: 'start', size: 12 })).join('');
}

function bar(spec) {
  const width = spec.width ?? Math.max(320, spec.categories.length * 44 + 80);
  const max = spec.yMax ?? Math.max(...spec.values) * 1.15;
  const f = frame({ width, height: 260, x: [0, spec.categories.length], y: [0, max], xLabel: spec.xLabel, yLabel: spec.yLabel, format: spec.format, xTicks: [] });
  const band = (f.width - f.m.left - f.m.right) / spec.categories.length;
  const w = Math.min(24, band * 0.6);
  let body = f.body;
  spec.categories.forEach((cat, i) => {
    const v = spec.values[i]; const cx = f.sx(i + 0.5); const top = f.sy(v); const base = f.sy(0);
    const h = base - top; const r = Math.min(4, h);
    if (h > 0) body += `<path class="kb-ch-bar" fill="${COLORS[0]}" d="M${cx - w / 2},${base} V${top + r} Q${cx - w / 2},${top} ${cx - w / 2 + r},${top} H${cx + w / 2 - r} Q${cx + w / 2},${top} ${cx + w / 2},${top + r} V${base} Z"><title>${esc(`${cat}: ${fmt(v, spec.format)}`)}</title></path>`;
    body += text(cx, base + 14, cat, { size: 11, cls: 'kb-ch-axis' });
    if (spec.labels !== false) body += text(cx, top - 8, fmt(v, spec.format), { size: 11 });
  });
  return svg(f.width, f.height, body, spec.title ?? '막대그래프');
}

function line(spec, id) {
  const width = spec.width ?? 520; const height = spec.height ?? 300;
  const series = spec.type === 'fn' ? spec.series.map((s) => {
    const fn = FN[s.fn](s.params ?? {}); const from = s.from ?? spec.x[0]; const to = s.to ?? spec.x[1];
    const n = 160; return { ...s, points: Array.from({ length: n + 1 }, (_, i) => { const x = from + ((to - from) * i) / n; return [x, fn(x)]; }) };
  }) : spec.series;
  const f = frame({ width, height, x: spec.x, y: spec.y, xLabel: spec.xLabel, yLabel: spec.yLabel, format: spec.format, xTicks: spec.xTicks, yTicks: spec.yTicks, xFormat: spec.xFormat });
  let body = `<defs><clipPath id="${id}-c"><rect x="${f.m.left}" y="${f.m.top}" width="${f.width - f.m.left - f.m.right}" height="${f.height - f.m.top - f.m.bottom}"/></clipPath></defs>` + f.body;
  for (const poly of spec.polygons ?? []) body += `<path class="kb-ch-band" clip-path="url(#${id}-c)" fill="${COLORS[poly.color ?? 0]}" fill-opacity="${poly.opacity ?? 0.16}" d="M${poly.points.map(([x, y]) => `${f.sx(x)},${f.sy(y)}`).join(' L')} Z"/>`;
  // Shaded areas under a series (the first unless named), e.g. 95% of a normal curve.
  for (const band of spec.bands ?? []) {
    const pts = series[band.series ?? 0].points.filter(([x]) => x >= band.from && x <= band.to);
    if (pts.length) body += `<path class="kb-ch-band" clip-path="url(#${id}-c)" fill="${COLORS[band.color ?? 0]}" fill-opacity="${band.opacity ?? 0.16}" d="M${f.sx(pts[0][0])},${f.sy(0)} ${pts.map(([x, y]) => `L${f.sx(x)},${f.sy(y)}`).join(' ')} L${f.sx(pts.at(-1)[0])},${f.sy(0)} Z"/>`;
    if (band.label) body += text(f.sx((band.from + band.to) / 2), f.sy(band.labelY ?? (spec.y[1] * 0.12)), band.label, { size: 12 });
  }
  series.forEach((s, i) => {
    const color = COLORS[s.color ?? i];
    let d = '';
    s.points.forEach(([x, y], k) => {
      if (k === 0) d += `M${f.sx(x)},${f.sy(y)}`;
      else if (s.step) d += ` H${f.sx(x)} V${f.sy(y)}`;
      else d += ` L${f.sx(x)},${f.sy(y)}`;
    });
    if (s.line !== false) body += `<path class="kb-ch-line" clip-path="url(#${id}-c)" stroke="${color}"${s.dashed ? ' stroke-dasharray="5 3"' : ''} d="${d}"/>`;
    for (const [x, , lo, hi] of s.points) if (hi !== undefined) body += `<path class="kb-ch-err" stroke="${color}" d="M${f.sx(x) - 4},${f.sy(lo)} H${f.sx(x) + 4} M${f.sx(x)},${f.sy(lo)} V${f.sy(hi)} M${f.sx(x) - 4},${f.sy(hi)} H${f.sx(x) + 4}"/>`;
    if (s.markers) for (const [x, y, lo, hi] of s.points) body += `<circle class="kb-ch-dot" cx="${f.sx(x)}" cy="${f.sy(y)}" r="4" fill="${color}"${s.hollow ? ` style="fill: var(--card); stroke: ${color}"` : ''}><title>${esc(`${s.name ? `${s.name}, ` : ''}${fmt(x, spec.xFormat)}: ${fmt(y, spec.format)}${hi !== undefined ? ` (${fmt(lo, spec.format)}~${fmt(hi, spec.format)})` : ''}`)}</title></circle>`;
    else body += `<path class="kb-ch-hit" d="${d}"><title>${esc(s.name ?? '')}</title></path>`;
    if (s.label) { const [lx, ly] = s.label.at ?? s.points.at(-1); body += text(f.sx(lx) + (s.label.dx ?? 6), f.sy(ly) + (s.label.dy ?? 0), s.label.text ?? s.name, { anchor: s.label.anchor ?? 'start', size: 12 }); }
  });
  for (const seg of spec.segments ?? []) {
    const [x1, y1] = seg.from; const [x2, y2] = seg.to;
    const head = (ax, ay, bx, by) => { const a = Math.atan2(by - ay, bx - ax); const p = (d) => `${bx - 7 * Math.cos(a + d)},${by - 7 * Math.sin(a + d)}`; return `<path class="kb-ch-head" d="M${p(0.45)} L${bx},${by} L${p(-0.45)}"/>`; };
    const [X1, Y1, X2, Y2] = [f.sx(x1), f.sy(y1), f.sx(x2), f.sy(y2)];
    body += `<line class="kb-ch-mark" x1="${X1}" y1="${Y1}" x2="${X2}" y2="${Y2}"${seg.dashed ? '' : ' style="stroke-dasharray: none"'}/>`;
    if (seg.arrow) body += head(X1, Y1, X2, Y2);
    if (seg.arrow === 'both') body += head(X2, Y2, X1, Y1);
  }
  for (const mark of spec.marks ?? []) {
    body += `<line class="kb-ch-mark" x1="${f.sx(mark.x)}" x2="${f.sx(mark.x)}" y1="${f.m.top}" y2="${f.sy(spec.y[0])}"/>`;
    if (mark.label) body += text(f.sx(mark.x), f.m.top + 6, mark.label, { size: 11 });
  }
  for (const note of spec.notes ?? []) body += text(f.sx(note.x), f.sy(note.y), note.text, { size: 12, anchor: note.anchor ?? 'middle' });
  if (spec.legend !== false) body += legend(series.filter(s => !s.label), f.width - f.m.right - 120, f.m.top + 8);
  return svg(f.width, f.height, body, spec.title ?? '그래프');
}

function forest(spec) {
  const rowH = 44; const width = spec.width ?? 560; const height = 40 + spec.rows.length * rowH + 40;
  const left = 150; const right = width - 150;
  const tx = v => (spec.log ? Math.log(v) : v);
  const sx = v => left + ((tx(v) - tx(spec.x[0])) / (tx(spec.x[1]) - tx(spec.x[0]))) * (right - left);
  let body = `<line class="kb-ch-mark" x1="${sx(spec.ref)}" x2="${sx(spec.ref)}" y1="24" y2="${height - 40}"/>`;
  spec.rows.forEach((row, i) => {
    const y = 40 + i * rowH + rowH / 2;
    body += text(12, y, row.label, { anchor: 'start', size: 13 });
    body += `<line class="kb-ch-ci" x1="${sx(row.lo)}" x2="${sx(row.hi)}" y1="${y}" y2="${y}" stroke="${COLORS[0]}"/>`;
    body += `<rect x="${sx(row.est) - 5}" y="${y - 5}" width="10" height="10" fill="${COLORS[0]}" class="kb-ch-dot"><title>${esc(`${row.label}: ${row.est} (${row.lo}–${row.hi})`)}</title></rect>`;
    body += text(right + 12, y, `${row.est} (${row.lo}–${row.hi})`, { anchor: 'start', size: 12 });
    if (row.note) body += text(width - 12, y, row.note, { anchor: 'end', size: 12, cls: 'kb-ch-axis' });
  });
  for (const t of spec.xTicks ?? [spec.x[0], spec.ref, spec.x[1]]) body += text(sx(t), height - 26, t, { size: 11, cls: 'kb-ch-axis' });
  body += `<line class="kb-ch-base" x1="${left}" x2="${right}" y1="${height - 40}" y2="${height - 40}"/>`;
  if (spec.xLabel) body += text((left + right) / 2, height - 8, spec.xLabel, { size: 12, cls: 'kb-ch-axis' });
  return svg(width, height, body, spec.title ?? '위험비');
}

// Box plots: { groups: [{ name, min, q1, median, q3, max }], y: [min, max], yLabel? }.
function box(spec) {
  const width = spec.width ?? Math.max(320, spec.groups.length * 110 + 80);
  const f = frame({ width, height: spec.height ?? 280, x: [0, spec.groups.length], y: spec.y, yLabel: spec.yLabel, xLabel: spec.xLabel, xTicks: [], yTicks: spec.yTicks });
  let body = f.body;
  spec.groups.forEach((g, i) => {
    const cx = f.sx(i + 0.5); const w = 24;
    const tip = `${g.name}: 최솟값 ${g.min}, Q1 ${g.q1}, 중앙값 ${g.median}, Q3 ${g.q3}, 최댓값 ${g.max}`;
    body += `<path class="kb-ch-err" stroke="${COLORS[0]}" d="M${cx},${f.sy(g.max)} V${f.sy(g.q3)} M${cx},${f.sy(g.q1)} V${f.sy(g.min)} M${cx - 8},${f.sy(g.max)} H${cx + 8} M${cx - 8},${f.sy(g.min)} H${cx + 8}"/>`;
    body += `<rect class="kb-ch-box" x="${cx - w}" y="${f.sy(g.q3)}" width="${w * 2}" height="${f.sy(g.q1) - f.sy(g.q3)}" rx="2" fill="${COLORS[0]}" fill-opacity="0.18" stroke="${COLORS[0]}"><title>${esc(tip)}</title></rect>`;
    body += `<line x1="${cx - w}" x2="${cx + w}" y1="${f.sy(g.median)}" y2="${f.sy(g.median)}" stroke="${COLORS[0]}" stroke-width="2"/>`;
    body += text(cx, f.height - f.m.bottom + 14, g.name, { size: 11, cls: 'kb-ch-axis' });
  });
  return svg(f.width, f.height, body, spec.title ?? '상자그림');
}

// Points per group with the group mean: { groups: [{ name, values }], yLabel?, y: [min, max] }.
function dots(spec) {
  const width = spec.width ?? Math.max(320, spec.groups.length * 90 + 80);
  const f = frame({ width, height: 280, x: [0, spec.groups.length], y: spec.y, yLabel: spec.yLabel, xLabel: spec.xLabel, xTicks: [] });
  let body = f.body;
  spec.groups.forEach((group, i) => {
    const cx = f.sx(i + 0.5);
    const mean = group.values.reduce((a, b) => a + b, 0) / group.values.length;
    body += `<line x1="${cx - 22}" x2="${cx + 22}" y1="${f.sy(mean)}" y2="${f.sy(mean)}" stroke="${COLORS[1]}" stroke-width="2"><title>${esc(`${group.name} 평균: ${fmt(mean, 2)}`)}</title></line>`;
    group.values.forEach((v, k) => { body += `<circle class="kb-ch-dot" cx="${cx + ((k % 3) - 1) * 7}" cy="${f.sy(v)}" r="5" fill="${COLORS[0]}"><title>${esc(`${group.name}: ${v}`)}</title></circle>`; });
    body += text(cx, f.height - f.m.bottom + 14, group.name, { size: 11, cls: 'kb-ch-axis' });
    body += text(cx + 26, f.sy(mean), fmt(mean, 1), { anchor: 'start', size: 11 });
  });
  body += `<line x1="${f.width - 150}" x2="${f.width - 132}" y1="${f.m.top + 6}" y2="${f.m.top + 6}" stroke="${COLORS[1]}" stroke-width="2"/>` + text(f.width - 126, f.m.top + 6, '그룹 평균', { anchor: 'start', size: 12 });
  return svg(f.width, f.height, body, spec.title ?? '점그래프');
}

export function chartSvg(spec) {
  const id = `kb-ch-${hash(JSON.stringify(spec))}`;
  switch (spec.type) {
    case 'bar': return bar(spec);
    case 'line': case 'fn': return line(spec, id);
    case 'forest': return forest(spec);
    case 'dots': return dots(spec);
    case 'box': return box(spec);
    default: throw new Error(`알 수 없는 그래프 종류입니다: ${spec.type}`);
  }
}
export const CHART_TYPES = new Set(['bar', 'line', 'fn', 'forest', 'dots', 'box']);

// Phones get the same chart drawn narrower (340px wide, the same text size), so
// it fits instead of scrolling sideways. Forest plots keep their label columns,
// and bar charts with many or long labels would crowd them: those stay wide.
const NARROW = 340;
export function narrowSpec(spec) {
  if (spec.type === 'forest') return null;
  const count = spec.categories?.length ?? spec.groups?.length ?? 0;
  // Short bar labels fit up to 12 bars; past 8 the value over each bar is left to its hover title.
  const shortLabels = (spec.categories ?? []).every(c => String(c).length <= 4);
  if ((spec.type === 'bar' && (count > 12 || (count > 7 && !shortLabels))) || ((spec.type === 'box' || spec.type === 'dots') && count > 3)) return null;
  const width = spec.width ?? (spec.type === 'bar' ? Math.max(320, count * 44 + 80) : spec.type === 'box' ? Math.max(320, count * 110 + 80) : spec.type === 'dots' ? Math.max(320, count * 90 + 80) : 520);
  if (width <= NARROW) return null;
  return { ...spec, width: NARROW, ...(spec.type === 'bar' && count > 8 ? { labels: false } : {}) };
}
// The chart as the page shows it: one picture, or a wide and a narrow one.
export function chartHtml(spec) {
  const narrow = narrowSpec(spec);
  if (!narrow) return chartSvg(spec);
  return chartSvg(spec).replace('class="kb-chart-svg"', 'class="kb-chart-svg kb-wide"') + chartSvg(narrow).replace('class="kb-chart-svg"', 'class="kb-chart-svg kb-narrow"');
}

