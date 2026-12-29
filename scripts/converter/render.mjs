// Outline -> lesson data (toc, html and slides blocks) in the house style of
// content/lessons: "    <h2 id>" at four spaces, block HTML at the margin.
import { pageBlocks } from './stages/blocks.mjs';
import { escapeHtml } from './text.mjs';

const pageRange = pages => {
  const first = pages[0].n;
  const last = pages.at(-1).n;
  return first === last ? `p${first}` : `p${first}-${last}`;
};

function sectionId(title, index, used) {
  const words = title.toLowerCase().match(/[a-z][a-z0-9]*/g) ?? [];
  let id = words.join('-').slice(0, 40).replace(/-+$/, '');
  if (id.length < 3) id = `section-${index + 1}`;
  let unique = id;
  for (let n = 2; used.has(unique); n++) unique = `${id}-${n}`;
  used.add(unique);
  return unique;
}

function list(items) {
  // Nested <ul> from bullet levels.
  let html = '';
  let depth = -1;
  for (const item of items) {
    const level = Math.min(item.level, depth + 1);
    if (level > depth) html += '<ul>\n'.repeat(level - depth);
    else {
      html += '</li>\n';
      for (let d = depth; d > level; d--) html += '</ul>\n</li>\n';
    }
    html += `<li>${escapeHtml(item.text)}`;
    depth = level;
  }
  html += '</li>\n';
  for (let d = depth; d > 0; d--) html += '</ul>\n</li>\n';
  return `${html}</ul>\n`;
}

export function blocksHtml(blocks) {
  let html = '';
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (block.type === 'bullet') {
      const run = [block];
      while (blocks[i + 1]?.type === 'bullet') run.push(blocks[++i]);
      html += list(run);
    } else if (block.type === 'table') {
      const [head, ...rows] = block.rows;
      html += `<table>\n<tr>${head.map(cell => `<th>${escapeHtml(cell)}</th>`).join('')}</tr>\n`;
      for (const row of rows) html += `<tr>${row.map(cell => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>\n`;
      html += '</table>\n';
    } else if (block.type === 'code') {
      html += `<pre><code>${escapeHtml(block.lines.join('\n'))}</code></pre>\n`;
    } else if (block.type === 'formula') {
      html += `<div class="formula">${escapeHtml(block.text)}</div>\n`;
    } else if (block.type === 'heading') {
      html += `<p><strong>${escapeHtml(block.text)}</strong></p>\n`;
    } else if (block.type === 'source-note') {
      html += `<p class="textbook-ref">${escapeHtml(block.text)}</p>\n`;
    } else {
      html += `<p>${escapeHtml(block.text)}</p>\n`;
    }
  }
  return html;
}

// Returns { toc, blocks, sections } where sections carries the source pages of each h2.
export function render(result) {
  const used = new Set();
  const toc = [];
  const blocks = [];
  const sections = {};
  result.sections.forEach((section, index) => {
    const id = sectionId(section.title, index, used);
    toc.push({ id, label: section.title });
    let html = `    <h2 id="${id}">${index + 1}. ${escapeHtml(section.title)}</h2>\n`;
    for (const group of section.groups) {
      if (group.title) html += `    <h3 data-src="${pageRange(group.pages)}">${escapeHtml(group.title)}</h3>\n`;
      let previous = [];
      for (const page of group.pages) {
        // Headings and lines a page repeats from the page before it are written once.
        const blocks = pageBlocks(page);
        let skip = 0;
        while (skip < blocks.length && skip < previous.length && blocks[skip].type === previous[skip].type
          && ['heading', 'text'].includes(blocks[skip].type) && blocks[skip].text === previous[skip].text) skip++;
        html += blocksHtml(blocks.slice(skip));
        previous = blocks;
      }
    }
    blocks.push({ t: 'html', html });
    blocks.push({ t: 'slides', from: section.range[0], to: section.range[1] });
    sections[id] = { pages: section.pages.map(page => page.n), basis: section.basis };
  });
  return { toc, blocks, sections };
}
