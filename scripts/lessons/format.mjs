// Lesson pages (classes/<course>/<slug>/present/index.html) as data.
// renderLesson(lesson) writes a page; parseLesson(html) reads one back.
// A part that does not follow the shared layout is kept as written in `raw`,
// so every existing page regenerates unchanged.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fillTemplate, validateTemplate } from '../class-materials/r-templates.mjs';

const templateDir = new URL('./templates/', import.meta.url);
const rTemplateDir = new URL('../../content/r-templates/', import.meta.url);
const templates = new Map();
let rTemplates;

// R practice templates from content/r-templates/, checked once per run.
export function loadRTemplates() {
  if (!rTemplates) {
    rTemplates = new Map();
    const files = existsSync(rTemplateDir) ? readdirSync(rTemplateDir).filter(name => name.endsWith('.json') && name !== 'index.json').sort() : [];
    for (const name of files) {
      const template = JSON.parse(readFileSync(new URL(name, rTemplateDir), 'utf8'));
      const errors = validateTemplate(template, name);
      if (errors.length) throw new Error(errors.join('\n'));
      rTemplates.set(template.id, template);
    }
  }
  return rTemplates;
}

function rTemplate(id) {
  const template = loadRTemplates().get(id);
  if (!template) throw new Error(`Unknown R template: ${id}`);
  return template;
}

function template(name) {
  if (!templates.has(name)) {
    templates.set(name, readFileSync(new URL(name, templateDir), 'utf8').replace(/\r\n/g, '\n'));
  }
  return templates.get(name);
}

function fill(text, values) {
  return text.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in values)) throw new Error(`Missing template value: ${key}`);
    return values[key];
  });
}

function courseTemplate(kind, course) {
  return template(`${kind}-${course}.html`);
}

const pdfButton = '    <a class="tool-btn" id="btn-pdf" href="#" target="_blank" rel="noopener">원본 PDF</a>\n';
const slidesLine = /^    <details class="slides" data-from="(\d+)" data-to="(\d+)"><summary>원본 슬라이드 보기<\/summary><\/details>$/;

export function escapeText(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function unescapeText(text) {
  return text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

// ---------- render ----------

function renderAssets(assets) {
  return `<script>
  const LESSON = {
    assetDir: "../../../../lessons/${assets.dir}/",
    slidePdf: "${assets.pdf}",
    slidePattern: n => \`original-p\${String(n).padStart(2, "0")}.webp\`,
    totalSlides: ${assets.totalSlides}
  };
</script>
`;
}

function renderToc(items, depth = 0) {
  const pad = '  '.repeat(depth * 2 + 3);
  return items.map(({ id, label, children }) => {
    const link = `<a href="#${id}">${label}</a>`;
    if (!children) return `${pad}<li>${link}</li>\n`;
    return `${pad}<li>${link}\n${pad}  <ol>\n${renderToc(children, depth + 1)}${pad}  </ol>\n${pad}</li>\n`;
  }).join('');
}

export function renderRCell({ label, pkgs, code }) {
  const attrs = pkgs ? ` data-pkgs="${pkgs.join(',')}"` : '';
  return `    <div class="r-cell"${attrs}>
      <div class="r-head"><span class="r-label">${label}</span>
        <button class="tool-btn run-btn" type="button">실행</button>
        <button class="tool-btn reset-btn" type="button">처음으로</button></div>
      <textarea spellcheck="false">
${escapeText(code)}</textarea>
      <pre class="r-out"></pre>
    </div>
`;
}

function renderBlock(block) {
  switch (block.t) {
    case 'html': return block.html;
    case 'slides': return `    <details class="slides" data-from="${block.from}" data-to="${block.to}"><summary>원본 슬라이드 보기</summary></details>\n`;
    case 'r': return renderRCell(block.template ? { ...block, code: fillTemplate(rTemplate(block.template), block.values) } : block);
    default: throw new Error(`Unknown block type: ${block.t}`);
  }
}

function renderHeading({ courseName, weekLabel, title, meta }) {
  return `    <div class="breadcrumb">
      <a href="../../../index.html">수업</a><span class="sep">›</span>
      <a href="../../index.html">${courseName}</a><span class="sep">›</span>${weekLabel}
    </div>
    <h1>${title}</h1>
    <div class="lesson-meta">${meta}</div>
`;
}

function part(lesson, key, render) {
  const value = lesson.raw?.[key];
  return value !== undefined ? value : render();
}

export function renderLesson(lesson) {
  return [
    fill(template('head.html'), { pageTitle: lesson.pageTitle }),
    '<body class="lesson-body">\n',
    lesson.comment === undefined ? '' : `<!--${lesson.comment}-->\n`,
    part(lesson, 'assets', () => renderAssets(lesson.assets)),
    '\n',
    part(lesson, 'topbar', () => fill(template('topbar.html'), { pdfButton: lesson.pdfButton === false ? '' : pdfButton })),
    '\n<div class="lesson-layout" id="lesson-layout">\n  <nav class="lesson-toc" aria-label="목차">\n    <h2>목차</h2>\n    <ol>\n',
    part(lesson, 'toc', () => renderToc(lesson.toc)),
    '    </ol>\n  </nav>\n\n  <main class="lesson-main">\n',
    part(lesson, 'heading', () => renderHeading(lesson.heading)),
    lesson.blocks.map(renderBlock).join(''),
    '  </main>\n</div>\n\n',
    part(lesson, 'slidesScript', () => courseTemplate('slides-script', lesson.course)),
    lesson.pageScripts ?? '',
    part(lesson, 'runtime', () => fill(courseTemplate('runtime', lesson.course), { setupR: lesson.setupR ?? '' })),
    lesson.ending ?? '',
    '</body>\n</html>\n',
  ].join('');
}

// Checks a lesson written from data (a new or converted lesson).
export function validateLesson(lesson) {
  const errors = [];
  const where = `${lesson?.course}/${lesson?.slug}`;
  if (!/^\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(lesson?.slug ?? '')) errors.push(`${where}: slug must look like 14-reporting`);
  if (!lesson?.pageTitle) errors.push(`${where}: pageTitle is missing`);
  const { assets, heading } = lesson ?? {};
  if (!lesson?.raw?.assets && (!assets?.dir || !assets?.pdf || !Number.isInteger(assets?.totalSlides))) errors.push(`${where}: assets need dir, pdf and totalSlides`);
  if (!lesson?.raw?.heading && ['courseName', 'weekLabel', 'title', 'meta'].some(key => !heading?.[key])) errors.push(`${where}: heading is incomplete`);
  if (!Array.isArray(lesson?.blocks) || !lesson.blocks.length) return [...errors, `${where}: blocks are empty`];
  const html = lesson.blocks.filter(block => block.t === 'html').map(block => block.html).join('');
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]));
  const tocIds = (items = []) => items.flatMap(item => [item.id, ...tocIds(item.children)]);
  for (const id of lesson.raw?.toc ? [] : tocIds(lesson.toc)) {
    if (!ids.has(id)) errors.push(`${where}: table of contents links to #${id}, which is not in the body`);
  }
  for (const block of lesson.blocks) {
    if (block.t === 'slides' && !(block.from >= 1 && block.to >= block.from && block.to <= (assets?.totalSlides ?? Infinity))) {
      errors.push(`${where}: slides ${block.from}-${block.to} are out of range`);
    }
    if (block.t === 'r') {
      if (!block.label) errors.push(`${where}: an R practice has no label`);
      if (block.template) {
        if (!loadRTemplates().has(block.template)) errors.push(`${where}: unknown R template ${block.template}`);
      } else if (typeof block.code !== 'string' || !block.code.trim()) {
        errors.push(`${where}: an R practice has no code`);
      }
    }
    if (!['html', 'slides', 'r'].includes(block.t)) errors.push(`${where}: unknown block ${block.t}`);
  }
  return errors;
}

// ---------- parse ----------

function cut(text, start, end) {
  const from = text.indexOf(start);
  if (from < 0) throw new Error(`Not found: ${start.slice(0, 40)}`);
  const to = text.indexOf(end, from + start.length);
  if (to < 0) throw new Error(`Not found: ${end.slice(0, 40)}`);
  return [text.slice(0, from), text.slice(from + start.length, to), text.slice(to + end.length)];
}

// Keep a structured value only when it renders back to the same text.
function keep(raw, key, text, parse, render) {
  try {
    const value = parse(text);
    if (value !== undefined && render(value) === text) return value;
  } catch {
    // fall through to raw text
  }
  raw[key] = text;
  return undefined;
}

function parseAssets(text) {
  const match = /^<script>\n  const LESSON = \{\n    assetDir: "\.\.\/\.\.\/\.\.\/\.\.\/lessons\/([\w-]+)\/",\n    slidePdf: "([^"]+)",\n[\s\S]*?totalSlides: (\d+)\n/.exec(text);
  return match && { dir: match[1], pdf: match[2], totalSlides: Number(match[3]) };
}

function parseToc(text) {
  const lines = text.split('\n').slice(0, -1);
  let index = 0;
  function list(depth) {
    const pad = '  '.repeat(depth * 2 + 3);
    const items = [];
    while (index < lines.length && lines[index].startsWith(pad + '<li>')) {
      const line = lines[index++];
      const leaf = new RegExp(`^${pad}<li><a href="#([^"]+)">(.*)</a></li>$`).exec(line);
      if (leaf) { items.push({ id: leaf[1], label: leaf[2] }); continue; }
      const parent = new RegExp(`^${pad}<li><a href="#([^"]+)">(.*)</a>$`).exec(line);
      if (!parent || lines[index++] !== `${pad}  <ol>`) throw new Error('toc');
      const children = list(depth + 1);
      if (lines[index++] !== `${pad}  </ol>` || lines[index++] !== `${pad}</li>`) throw new Error('toc');
      items.push({ id: parent[1], label: parent[2], children });
    }
    return items;
  }
  const items = list(0);
  if (index !== lines.length) throw new Error('toc');
  return items;
}

function parseHeading(text) {
  const match = /^    <div class="breadcrumb">\n      <a href="\.\.\/\.\.\/\.\.\/index\.html">수업<\/a><span class="sep">›<\/span>\n      <a href="\.\.\/\.\.\/index\.html">(.*)<\/a><span class="sep">›<\/span>(.*)\n    <\/div>\n    <h1>(.*)<\/h1>\n    <div class="lesson-meta">(.*)<\/div>\n$/.exec(text);
  return match && { courseName: match[1], weekLabel: match[2], title: match[3], meta: match[4] };
}

const rCellPattern = /^    <div class="r-cell"(?: data-pkgs="([^"]+)")?>\n      <div class="r-head"><span class="r-label">(.*)<\/span>\n        <button class="tool-btn run-btn" type="button">실행<\/button>\n        <button class="tool-btn reset-btn" type="button">처음으로<\/button><\/div>\n      <textarea spellcheck="false">\n([\s\S]*?)<\/textarea>\n      <pre class="r-out"><\/pre>\n    <\/div>\n/;

export function parseBlocks(text) {
  const blocks = [];
  let html = '';
  const flush = () => { if (html) blocks.push({ t: 'html', html }); html = ''; };
  let rest = text;
  while (rest) {
    const cell = rCellPattern.exec(rest);
    if (cell) {
      const block = { t: 'r', label: cell[2], ...(cell[1] && { pkgs: cell[1].split(',') }), code: unescapeText(cell[3]) };
      if (renderRCell(block) === cell[0]) {
        flush();
        blocks.push(block);
        rest = rest.slice(cell[0].length);
        continue;
      }
    }
    const end = rest.indexOf('\n') + 1 || rest.length;
    const line = rest.slice(0, end);
    const slides = slidesLine.exec(line.replace(/\n$/, ''));
    if (slides && line.endsWith('\n')) {
      flush();
      blocks.push({ t: 'slides', from: Number(slides[1]), to: Number(slides[2]) });
    } else {
      html += line;
    }
    rest = rest.slice(end);
  }
  flush();
  return blocks;
}

export function parseLesson(source, { course, slug }) {
  const text = source.replace(/\r\n/g, '\n');
  const lesson = { course, slug };
  const raw = {};

  const title = /<title>(.*)<\/title>/.exec(text)[1];
  const [, head, afterBody] = cut(text, '', '<body class="lesson-body">\n');
  if (fill(template('head.html'), { pageTitle: title }) !== head) throw new Error(`${slug}: unexpected <head>`);
  lesson.pageTitle = title;

  let rest = afterBody;
  if (rest.startsWith('<!--')) {
    const [, comment, after] = cut(rest, '<!--', '-->\n');
    lesson.comment = comment;
    rest = after;
  }

  const [, assetsBody, afterAssets] = cut(rest, '', '</script>\n');
  lesson.assets = keep(raw, 'assets', assetsBody + '</script>\n', parseAssets, renderAssets);
  rest = afterAssets.replace(/^\n/, '');

  const [, topbar, afterTopbar] = cut(rest, '', '\n<div class="lesson-layout" id="lesson-layout">\n');
  const hasPdf = topbar.includes(pdfButton);
  if (keep(raw, 'topbar', topbar, t => t, t => fill(template('topbar.html'), { pdfButton: hasPdf ? pdfButton : '' })) !== undefined && !hasPdf) {
    lesson.pdfButton = false;
  }

  const [, toc, afterToc] = cut(afterTopbar, '  <nav class="lesson-toc" aria-label="목차">\n    <h2>목차</h2>\n    <ol>\n', '    </ol>\n  </nav>\n\n  <main class="lesson-main">\n');
  lesson.toc = keep(raw, 'toc', toc, parseToc, renderToc);

  const [, main, afterMain] = cut(afterToc, '', '  </main>\n</div>\n\n');
  const headingEnd = main.indexOf('<div class="lesson-meta">');
  const splitAt = main.indexOf('\n', headingEnd) + 1;
  lesson.heading = keep(raw, 'heading', main.slice(0, splitAt), parseHeading, renderHeading);
  lesson.blocks = parseBlocks(main.slice(splitAt));

  const slidesScript = courseTemplate('slides-script', course);
  let tail = afterMain;
  if (tail.startsWith(slidesScript)) {
    tail = tail.slice(slidesScript.length);
  } else {
    const [, script, after] = cut(tail, '<script>', '</script>\n');
    raw.slidesScript = '<script>' + script + '</script>\n';
    tail = after;
  }

  const [, scriptsAndRuntime, trailing] = cut(tail, '', '</body>\n</html>\n');
  if (trailing) throw new Error(`${slug}: content after </html>`);
  const runtimeTemplate = courseTemplate('runtime', course);
  const [templateStart, templateEnd] = runtimeTemplate.split('{{setupR}}');
  const runtimeStart = scriptsAndRuntime.lastIndexOf(templateStart);
  let runtimeEnd = -1;
  if (runtimeStart >= 0) {
    const endAt = scriptsAndRuntime.indexOf(templateEnd ?? '', runtimeStart + templateStart.length);
    if (endAt >= 0) runtimeEnd = endAt + (templateEnd ?? '').length;
  }
  if (runtimeStart >= 0 && runtimeEnd >= 0) {
    if (templateEnd !== undefined) {
      const setupR = scriptsAndRuntime.slice(runtimeStart + templateStart.length, runtimeEnd - templateEnd.length);
      if (setupR) lesson.setupR = setupR;
    }
    if (runtimeStart) lesson.pageScripts = scriptsAndRuntime.slice(0, runtimeStart);
    if (runtimeEnd < scriptsAndRuntime.length) lesson.ending = scriptsAndRuntime.slice(runtimeEnd);
  } else {
    const lastModule = scriptsAndRuntime.lastIndexOf('<script type="module">');
    const moduleEnd = scriptsAndRuntime.indexOf('</script>\n', lastModule) + '</script>\n'.length;
    if (lastModule > 0) lesson.pageScripts = scriptsAndRuntime.slice(0, lastModule);
    raw.runtime = scriptsAndRuntime.slice(lastModule, moduleEnd);
    if (moduleEnd < scriptsAndRuntime.length) lesson.ending = scriptsAndRuntime.slice(moduleEnd);
  }

  if (Object.keys(raw).length) lesson.raw = raw;
  return lesson;
}
