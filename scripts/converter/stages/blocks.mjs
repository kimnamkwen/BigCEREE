// Turns the lines of a page (title excluded) into typed blocks:
//   bullet (with level), text (paragraph), code, formula, table, source-note
import { bulletMark, joinWrapped, numbered } from '../text.mjs';
import { isCodeLine } from './classify.mjs';

const SOURCE = /^(?:출처|자료|source|reprinted|adapted|from)\s*[:：]/i;
const MATH = /[=±×÷√∑∫∏≤≥≠≈∞∂αβγδεθλμπσφχψωΔΣΩ^_]/gu;

const isFormula = text => {
  const count = (text.match(MATH) ?? []).length;
  return text.includes('=') && count >= 2 && count / text.replace(/\s/g, '').length > 0.12;
};

// A line with two or more spans separated by a wide gap may be a table row.
const columns = (item) => {
  const cells = [];
  for (const span of item.spans) {
    const last = cells.at(-1);
    if (last && span.left - last.right < item.size * 1.5) {
      last.text += ` ${span.text}`;
      last.right = span.right;
    } else {
      cells.push({ ...span });
    }
  }
  return cells;
};

// Rows whose cells start at the same places (within a small tolerance).
function alignedRun(rows) {
  if (rows.length < 3) return false;
  const width = rows[0].cells.length;
  if (width < 2 || rows.some(row => row.cells.length !== width)) return false;
  return rows[0].cells.every((cell, i) => rows.every(row => Math.abs(row.cells[i].left - cell.left) < 0.03));
}

function indentLevels(items) {
  const lefts = [...new Set(items.map(item => Math.round(item.box[0] * 50) / 50))].sort((a, b) => a - b);
  return item => Math.min(2, lefts.indexOf(Math.round(item.box[0] * 50) / 50));
}

const bodySize = items => {
  const sizes = items.map(item => item.size).sort((a, b) => a - b);
  return sizes[Math.floor(sizes.length / 2)] ?? 0;
};

export function pageBlocks(page) {
  const items = page.items.filter(item => !page.titleItems.includes(item.id));
  const body = bodySize(items);
  const level = indentLevels(items.filter(item => bulletMark.test(item.text)));
  const blocks = [];
  let i = 0;
  while (i < items.length) {
    const item = items[i];
    // Table: three or more aligned multi-column lines.
    const run = [];
    for (let j = i; j < items.length; j++) {
      const cells = columns(items[j]);
      if (cells.length < 2) break;
      run.push({ item: items[j], cells });
    }
    let tableEnd = run.length;
    while (tableEnd >= 3 && !alignedRun(run.slice(0, tableEnd))) tableEnd--;
    if (tableEnd >= 3) {
      blocks.push({ type: 'table', rows: run.slice(0, tableEnd).map(row => row.cells.map(cell => cell.text.trim())), ids: run.slice(0, tableEnd).map(row => row.item.id) });
      i += tableEnd;
      continue;
    }
    const last = blocks.at(-1);
    // A fixed-width line right after code, without Hangul, continues it ("mean(x)").
    if (isCodeLine(item) || (last?.type === 'code' && item.mono && !/[가-힣]/u.test(item.text))) {
      if (last?.type === 'code') { last.lines.push(item.text); last.ids.push(item.id); }
      else blocks.push({ type: 'code', lines: [item.text], ids: [item.id] });
    } else if (item.size >= body * 1.12 && items.length > 1 && (/^[■□▶►◆◇]/u.test(item.text) || numbered(item.text))) {
      blocks.push({ type: 'heading', text: item.text.replace(/^[■□▶►◆◇]\s*/u, '').trim(), ids: [item.id] });
    } else if (SOURCE.test(item.text)) {
      blocks.push({ type: 'source-note', text: item.text, ids: [item.id] });
    } else if (isFormula(item.text)) {
      blocks.push({ type: 'formula', text: item.text, ids: [item.id] });
    } else if (bulletMark.test(item.text)) {
      blocks.push({ type: 'bullet', level: Math.max(0, level(item)), text: item.text.replace(bulletMark, '').trim(), ids: [item.id], left: item.box[0] });
    } else {
      const previous = items[i - 1];
      const continues = last && previous && ['text', 'bullet'].includes(last.type) && last.ids.at(-1) === previous.id
        && item.box[1] - (previous.box[1] + previous.size) < previous.size * 0.9
        && (last.type === 'text' ? Math.abs(item.box[0] - previous.box[0]) < 0.02 : item.box[0] > last.left);
      if (continues) { last.text = joinWrapped(last.text, item.text); last.ids.push(item.id); }
      else blocks.push({ type: 'text', text: item.text, ids: [item.id] });
    }
    i++;
  }
  return blocks;
}
