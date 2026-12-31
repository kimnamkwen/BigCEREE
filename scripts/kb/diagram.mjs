// Draws a diagram block (`{ t: 'diagram', spec }`) as inline SVG at build time,
// so pictures rebuilt from slides share one look and their labels stay text.
// Spec types:
//   tree   decision tree: { root } where a node is
//          { kind: 'decision' | 'chance' | 'terminal' | 'end', label?, value?, children?: [{ edge?, p?, node }] }
//          ('end' is a plain line end; `valueHeader` titles the column of terminal values)
//   states state transition diagram: { nodes: [{ id, label, sub?, x, y, tone? }], edges: [{ from, to, label?, both?, dashed?, offset? }],
//          loops?: [id | { id, side?, label? }], notes?: [{ x, y, text, box? }] }
//   flow   flowchart on a grid: { nodes: [{ id, label, x, y, shape?: 'box' | 'pill' | 'diamond', w?, h?, tone? }],
//          edges: [{ from, to, label?, at?: [x, y], both?, down?, route? }], col?, row? }
//   timeline ticks on a line: { points: [label], above?: [label], gap? }
//   venn   three sets: { sets: [a, b, c], values: { a, b, c, ab, ac, bc, abc } }
// Labels may hold line breaks (\n). Coordinates in states and flow are grid cells.

import { createHash } from 'node:crypto';

const esc = text => String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Rough text width: Hangul and other wide characters count double.
const textWidth = (text, size = 13) => [...String(text ?? '')].reduce((sum, ch) => sum + (/[\u1100-\uffff]/.test(ch) ? size : size * 0.56), 0);
const lines = text => String(text ?? '').split('\n');

function textBlock(x, y, text, { anchor = 'middle', size = 13, cls = 'kb-dg-text', lineHeight = 1.25 } = {}) {
  const parts = lines(text);
  const top = y - ((parts.length - 1) * size * lineHeight) / 2;
  return `<text class="${cls}" x="${x}" y="${top}" text-anchor="${anchor}" dominant-baseline="middle" font-size="${size}">${parts.map((part, i) => `<tspan x="${x}" dy="${i ? size * lineHeight : 0}">${esc(part)}</tspan>`).join('')}</text>`;
}

const marker = id => `<defs><marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="kb-dg-head"/></marker></defs>`;

// Lines and arrowheads drawn right even when the page stylesheet is missing or
// an old copy is cached; kb.css adds the theme colours on top.
const BASE = '<style>:where(.kb-dg-line){fill:none;stroke:#334155;stroke-width:1.3}:where(.kb-dg-dashed){stroke-dasharray:4 3}:where(.kb-dg-head){fill:#334155}:where(.kb-dg-text,.kb-dg-label){fill:#334155}:where(.kb-dg-sub){fill:#556274}:where(.kb-dg-chance,.kb-dg-state,.kb-dg-box){fill:#fff;stroke:#0369a1;stroke-width:1.4}:where(.kb-dg-decision){fill:#0369a1}:where(.kb-dg-terminal){fill:#2f9e44}</style>';

function svg(width, height, body, title, x0 = 0, y0 = 0) {
  return `<svg class="kb-diagram-svg" viewBox="${Math.floor(x0)} ${Math.floor(y0)} ${Math.ceil(width)} ${Math.ceil(height)}" width="${Math.ceil(width)}" height="${Math.ceil(height)}" role="img" aria-label="${esc(title)}" xmlns="http://www.w3.org/2000/svg">${BASE}${body}</svg>`;
}

function tree(spec, id) {
  const LEAF = 42; const STEP = 30; const PAD = 16;
  const TOP = spec.valueHeader ? 24 : 0;
  // The root's label sits to its left.
  const lead = spec.root.label ? textWidth(spec.root.label, 13) + 14 : 0;
  let leaves = 0;
  // Column width per depth from the longest edge label at that depth.
  const widths = [];
  const measure = (node, depth) => {
    for (const child of node.children ?? []) {
      const need = Math.max(textWidth(child.edge, 13), textWidth(child.p, 12)) + 44;
      widths[depth] = Math.max(widths[depth] ?? 90, need);
      measure(child.node, depth + 1);
    }
  };
  measure(spec.root, 0);
  const xAt = depth => PAD + lead + widths.slice(0, depth).reduce((a, b) => a + b, 0);
  const place = (node, depth) => {
    node._x = xAt(depth);
    if (!node.children?.length) { node._y = PAD + 10 + TOP + leaves++ * LEAF; return; }
    node.children.forEach(child => place(child.node, depth + 1));
    node._y = (node.children[0].node._y + node.children.at(-1).node._y) / 2;
  };
  place(spec.root, 0);
  let body = ''; let right = 0;
  const draw = (node) => {
    for (const child of node.children ?? []) {
      const c = child.node;
      const bend = node._x + 12;
      body += `<path class="kb-dg-line" d="M${node._x + 7},${node._y} H${bend} V${c._y} H${c._x - 7}"/>`;
      if (child.edge) body += textBlock((bend + c._x) / 2, c._y - 9, child.edge, { size: 13 });
      if (child.p !== undefined) body += textBlock((bend + c._x) / 2, c._y + 10, child.p, { size: 12, cls: 'kb-dg-sub' });
      draw(c);
    }
    const { _x: x, _y: y } = node;
    if (node.kind === 'decision') body += `<rect class="kb-dg-decision" x="${x - 7}" y="${y - 7}" width="14" height="14"/>`;
    else if (node.kind === 'chance') body += `<circle class="kb-dg-chance" cx="${x}" cy="${y}" r="7"/>`;
    else if (node.kind === 'end') {
      if (node.label) { body += textBlock(x + 4, y, node.label, { anchor: 'start', size: 13, cls: 'kb-dg-sub' }); right = Math.max(right, x + 4 + textWidth(node.label)); }
    } else {
      body += `<path class="kb-dg-terminal" d="M${x - 7},${y} L${x + 5},${y - 7} L${x + 5},${y + 7} z"/>`;
      const label = [node.label, node.value].filter(v => v !== undefined && v !== '').join('   ');
      if (label) { body += textBlock(x + 12, y, label, { anchor: 'start', size: 13 }); right = Math.max(right, x + 12 + textWidth(label)); }
    }
    if (node.label && node.kind !== 'terminal' && node.kind !== 'end') {
      body += node === spec.root ? textBlock(x - 12, y, node.label, { anchor: 'end', size: 13 }) : textBlock(x, y - 16, node.label, { size: 12, cls: 'kb-dg-sub' });
    }
    right = Math.max(right, x + 10);
  };
  draw(spec.root);
  if (spec.valueHeader) body += textBlock(right - textWidth(spec.valueHeader, 13) / 2, PAD + 4, spec.valueHeader, { size: 13, cls: 'kb-dg-label' });
  return svg(right + PAD, PAD * 2 + 10 + TOP + (leaves - 1) * LEAF + STEP / 2, body, spec.title ?? '결정나무');
}

// Point on an ellipse border toward (tx, ty).
function border(cx, cy, rx, ry, tx, ty) {
  const dx = tx - cx; const dy = ty - cy;
  const t = 1 / Math.sqrt((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry));
  return [cx + dx * t, cy + dy * t];
}

function states(spec, id) {
  const COL = spec.col ?? 170; const ROW = spec.row ?? 120; const PAD = 34;
  const size = node => ({ rx: Math.max(48, Math.max(...lines(node.label).map(part => textWidth(part, 15))) / 2 + 20, textWidth(node.sub, 12) / 2 + 16), ry: node.sub || lines(node.label).length > 1 ? 30 : 24 });
  const at = node => [PAD + 60 + node.x * COL, PAD + 34 + node.y * ROW];
  const byId = Object.fromEntries(spec.nodes.map(node => [node.id, node]));
  let body = marker(`${id}-a`);
  let maxX = 0; let maxY = 0; let minX = Infinity; let minY = Infinity;
  for (const edge of spec.edges ?? []) {
    const a = byId[edge.from]; const b = byId[edge.to];
    if (!a || !b) throw new Error(`없는 상태로 가는 화살표: ${edge.from} -> ${edge.to}`);
    const [ax, ay] = at(a); const [bx, by] = at(b);
    const sa = size(a); const sb = size(b);
    // Two arrows between the same pair are drawn side by side.
    const shift = edge.offset ?? (edge.both ? 0 : (spec.edges.some(other => other.from === edge.to && other.to === edge.from) ? 6 : 0));
    const len = Math.hypot(bx - ax, by - ay) || 1;
    const nx = (-(by - ay) / len) * shift; const ny = ((bx - ax) / len) * shift;
    const [x1, y1] = border(ax, ay, sa.rx, sa.ry, bx, by);
    const [x2, y2] = border(bx, by, sb.rx, sb.ry, ax, ay);
    body += `<line class="kb-dg-line${edge.dashed ? ' kb-dg-dashed' : ''}" x1="${x1 + nx}" y1="${y1 + ny}" x2="${x2 + nx}" y2="${y2 + ny}" marker-end="url(#${id}-a)"${edge.both ? ` marker-start="url(#${id}-a)"` : ''}/>`;
    if (edge.label) {
      const [ox, oy] = edge.labelAt ?? [0, 0];
      body += textBlock((x1 + x2) / 2 + nx * 3 + ox, (y1 + y2) / 2 + ny * 3 - 10 + oy, edge.label, { size: 12, cls: 'kb-dg-sub' });
    }
  }
  // A self-loop sits on one side of its state: { id, side?: 'top' | 'bottom' | 'left' | 'right', label? }.
  const loops = (spec.loops ?? []).map(loop => (typeof loop === 'string' ? { id: loop } : loop));
  for (const node of spec.nodes) {
    const [x, y] = at(node); const { rx, ry } = size(node);
    for (const loop of loops.filter(item => item.id === node.id)) {
      const side = loop.side ?? 'top';
      let d; let lx; let ly;
      if (side === 'top') { d = `M${x - 14},${y - ry + 2} C${x - 30},${y - ry - 34} ${x + 30},${y - ry - 34} ${x + 14},${y - ry + 2}`; lx = x; ly = y - ry - 34; }
      else if (side === 'bottom') { d = `M${x - 14},${y + ry - 2} C${x - 30},${y + ry + 34} ${x + 30},${y + ry + 34} ${x + 14},${y + ry - 2}`; lx = x; ly = y + ry + 36; }
      else if (side === 'left') { d = `M${x - rx + 4},${y - 10} C${x - rx - 34},${y - 30} ${x - rx - 34},${y + 30} ${x - rx + 4},${y + 10}`; lx = x - rx - 40; ly = y; }
      else { d = `M${x + rx - 4},${y - 10} C${x + rx + 34},${y - 30} ${x + rx + 34},${y + 30} ${x + rx - 4},${y + 10}`; lx = x + rx + 40; ly = y; }
      body += `<path class="kb-dg-line" d="${d}" marker-end="url(#${id}-a)"/>`;
      if (loop.label) body += textBlock(lx, ly, loop.label, { size: 12, cls: 'kb-dg-sub' });
      maxX = Math.max(maxX, side === 'right' ? x + rx + 30 + (loop.label ? textWidth(loop.label, 12) : 0) : 0); maxY = Math.max(maxY, side === 'bottom' ? y + ry + 44 : 0);
      minX = Math.min(minX, side === 'left' ? x - rx - 30 - (loop.label ? textWidth(loop.label, 12) : 0) : Infinity); minY = Math.min(minY, side === 'top' ? y - ry - (loop.label ? 44 : 34) : Infinity);
    }
    body += `<ellipse class="kb-dg-state${node.tone ? ` kb-dg-${node.tone}` : ''}" cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"/>`;
    body += textBlock(x, node.sub ? y - 8 : y, node.label, { size: 15, cls: 'kb-dg-label' });
    if (node.sub) body += textBlock(x, y + 11, node.sub, { size: 12, cls: 'kb-dg-sub' });
    maxX = Math.max(maxX, x + rx); maxY = Math.max(maxY, y + ry); minX = Math.min(minX, x - rx); minY = Math.min(minY, y - ry);
  }
  // Free text on the grid: { x, y, text, box? }.
  for (const note of spec.notes ?? []) {
    const x = PAD + 60 + note.x * COL; const y = PAD + 34 + note.y * ROW;
    if (note.box) {
      const w = Math.max(...lines(note.text).map(part => textWidth(part, 12))) + 16; const h = lines(note.text).length * 15 + 10;
      body += `<rect class="kb-dg-box" x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="3"/>`;
    }
    body += textBlock(x, y, note.text, { size: note.size ?? 13, cls: note.box ? 'kb-dg-sub' : 'kb-dg-label' });
    const half = Math.max(...lines(note.text).map(part => textWidth(part, 13))) / 2 + 8; const tall = 8 * lines(note.text).length + 6;
    maxX = Math.max(maxX, x + half); maxY = Math.max(maxY, y + tall); minX = Math.min(minX, x - half); minY = Math.min(minY, y - tall);
  }
  const x0 = Math.min(0, minX - 12); const y0 = Math.min(0, minY - 12);
  return svg(maxX + PAD - x0, maxY + PAD - y0, body, spec.title ?? '상태 전이도', x0, y0);
}

function flow(spec, id) {
  const COL = spec.col ?? 210; const ROW = spec.row ?? 64; const PAD = 16;
  const W = node => node.w ?? (spec.w ?? 180);
  const H = node => node.h ?? Math.max(34, lines(node.label).length * 16 + 14);
  const at = node => [PAD + W(node) / 2 + node.x * COL, PAD + 20 + node.y * ROW];
  const byId = Object.fromEntries(spec.nodes.map(node => [node.id, node]));
  let body = marker(`${id}-a`);
  let maxX = 0; let maxY = 0; let minY = 0;
  for (const edge of spec.edges ?? []) {
    const a = byId[edge.from]; const b = byId[edge.to];
    if (!a || !b) throw new Error(`없는 상자로 가는 화살표: ${edge.from} -> ${edge.to}`);
    const [ax, ay] = at(a); const [bx, by] = at(b);
    let d;
    if (edge.route) d = edge.route; // a path written out for an unusual line
    else if (Math.abs(ax - bx) < 1) d = `M${ax},${ay + (by > ay ? H(a) / 2 : -H(a) / 2)} V${by + (by > ay ? -H(b) / 2 : H(b) / 2)}`;
    else if (Math.abs(ay - by) < 1) d = `M${ax + (bx > ax ? W(a) / 2 : -W(a) / 2)},${ay} H${bx + (bx > ax ? -W(b) / 2 : W(b) / 2)}`;
    else if (edge.down) d = `M${ax},${ay + H(a) / 2} V${(ay + H(a) / 2 + by - H(b) / 2) / 2} H${bx} V${by - H(b) / 2}`;
    else d = `M${ax + (bx > ax ? W(a) / 2 : -W(a) / 2)},${ay} H${bx} V${by + (by > ay ? -H(b) / 2 : H(b) / 2)}`;
    body += `<path class="kb-dg-line" d="${d}" marker-end="url(#${id}-a)"${edge.both ? ` marker-start="url(#${id}-a)"` : ''}/>`;
    if (edge.label) {
      // `at` places a label by hand, in pixels, where the default spot would sit on a box or line.
      const lx = edge.at ? edge.at[0] : Math.abs(ax - bx) < 1 ? ax + 8 : (ax + bx) / 2; const ly = edge.at ? edge.at[1] : Math.abs(ax - bx) < 1 ? (ay + by) / 2 : ay - 9;
      body += textBlock(lx, ly, edge.label, { size: 12, cls: 'kb-dg-sub', anchor: edge.at || Math.abs(ax - bx) >= 1 ? 'middle' : 'start' });
    }
  }
  for (const node of spec.nodes) {
    const [x, y] = at(node); const w = W(node); const h = H(node);
    const tone = node.tone ? ` kb-dg-${node.tone}` : '';
    if (node.shape === 'diamond') body += `<path class="kb-dg-box${tone}" d="M${x},${y - h / 2 - 8} L${x + w / 2},${y} L${x},${y + h / 2 + 8} L${x - w / 2},${y} z"/>`;
    else body += `<rect class="kb-dg-box${tone}" x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="${node.shape === 'pill' ? h / 2 : 4}"/>`;
    body += textBlock(x, y, node.label, { size: 13, cls: 'kb-dg-label' });
    maxX = Math.max(maxX, x + w / 2); maxY = Math.max(maxY, y + h / 2 + 8); minY = Math.min(minY, y - h / 2 - 8);
  }
  // A tall box in the first row reaches above the top margin; the picture grows to hold it.
  const y0 = Math.min(0, minY - PAD);
  return svg(maxX + PAD, maxY + PAD - y0, body, spec.title ?? '흐름도', 0, y0);
}

// A time line with labelled ticks: { points: [label], above?: [label between two ticks] }.
function timeline(spec) {
  const GAP = spec.gap ?? 170; const PAD = Math.max(30, textWidth(spec.points[0]) / 2 + 10);
  const xs = spec.points.map((_, i) => PAD + i * GAP);
  const top = spec.above ? 30 : 0;
  let body = `<line class="kb-dg-line" x1="${xs[0]}" y1="${top + 30}" x2="${xs.at(-1)}" y2="${top + 30}"/>`;
  spec.points.forEach((label, i) => { body += `<line class="kb-dg-line" x1="${xs[i]}" y1="${top + 22}" x2="${xs[i]}" y2="${top + 38}"/>` + (label ? textBlock(xs[i], top + 56, label, { size: 13 }) : ''); });
  (spec.above ?? []).forEach((label, i) => { body += textBlock((xs[i] + xs[i + 1]) / 2, 24, label, { size: 14, cls: 'kb-dg-label' }); });
  return svg(xs.at(-1) + PAD + 30, top + 76, body, spec.title ?? '시간 축');
}

function venn(spec) {
  const r = 80; const c = [[130, 110], [230, 110], [180, 195]];
  let body = c.map(([x, y], i) => `<circle class="kb-dg-venn kb-dg-venn-${i + 1}" cx="${x}" cy="${y}" r="${r}"/>`).join('');
  const v = spec.values;
  const spots = { a: [95, 95], b: [265, 95], c: [180, 245], ab: [180, 75], ac: [130, 170], bc: [230, 170], abc: [180, 135] };
  for (const [key, [x, y]] of Object.entries(spots)) if (v[key] !== undefined) body += textBlock(x, y, v[key], { size: 15, cls: 'kb-dg-label' });
  body += textBlock(60, 30, spec.sets[0], { size: 13, cls: 'kb-dg-sub' }) + textBlock(300, 30, spec.sets[1], { size: 13, cls: 'kb-dg-sub' }) + textBlock(300, 270, spec.sets[2], { size: 13, cls: 'kb-dg-sub' });
  return svg(360, 290, body, spec.title ?? '벤 다이어그램');
}

// Marker ids come from the spec, so a page builds the same every time.
export function diagramSvg(spec) {
  const id = `kb-dg-${createHash('sha1').update(JSON.stringify(spec)).digest('hex').slice(0, 8)}`;
  switch (spec.type) {
    case 'tree': return tree(structuredClone(spec), id);
    case 'states': return states(spec, id);
    case 'flow': return flow(spec, id);
    case 'venn': return venn(spec);
    case 'timeline': return timeline(spec);
    default: throw new Error(`알 수 없는 도식 종류입니다: ${spec.type}`);
  }
}

export const DIAGRAM_TYPES = new Set(['tree', 'states', 'flow', 'venn', 'timeline']);
