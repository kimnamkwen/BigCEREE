// Lesson pages (classes/<course>/<slug>/present/index.html) as data.
// renderLesson(lesson) writes a page; parseLesson(html) reads one back.
// A part that does not follow the shared layout is kept as written in `raw`,
// so every existing page regenerates unchanged.
import { readText } from '../lib/files.mjs';
import { getRTemplate } from './r-template-store.mjs';
import { fillTemplate } from './r-templates.mjs';

const templateCache = new Map();

function pageTemplate(name) {
  if (!templateCache.has(name)) templateCache.set(name, readText(new URL(`./templates/${name}`, import.meta.url)));
  return templateCache.get(name);
}

function fill(text, values) {
  return text.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in values)) throw new Error(`Missing template value: ${key}`);
    return values[key];
  });
}

const escapeText = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unescapeText = text => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// Fixed text between the parts of a page.
const layout = {
  body: '<body class="lesson-body">\n',
  tocStart: '\n<div class="lesson-layout" id="lesson-layout">\n  <nav class="lesson-toc" aria-label="목차">\n    <h2>목차</h2>\n    <ol>\n',
  mainStart: '    </ol>\n  </nav>\n\n  <main class="lesson-main">\n',
  mainEnd: '  </main>\n</div>\n\n',
  end: '</body>\n</html>\n',
};
const pdfButton = '    <a class="tool-btn" id="btn-pdf" href="#" target="_blank" rel="noopener">원본 PDF</a>\n';
const slidesLine = /^    <details class="slides" data-from="(\d+)" data-to="(\d+)"><summary>원본 슬라이드 보기<\/summary><\/details>\n/;
const rCellPattern = /^    <div class="r-cell"(?: data-pkgs="([^"]+)")?>\n      <div class="r-head"><span class="r-label">(.*)<\/span>\n        <button class="tool-btn run-btn" type="button">실행<\/button>\n        <button class="tool-btn reset-btn" type="button">처음으로<\/button><\/div>\n      <textarea spellcheck="false">\n([\s\S]*?)<\/textarea>\n      <pre class="r-out"><\/pre>\n    <\/div>\n/;

// ---------- parts: each has render(value) and parse(text) ----------

const assetsPart = {
  render: assets => `<script>
  const LESSON = {
    assetDir: "../../../../lessons/${assets.dir}/",
    slidePdf: "${assets.pdf}",
    slidePattern: n => \`original-p\${String(n).padStart(2, "0")}.webp\`,
    totalSlides: ${assets.totalSlides}
  };
</script>
`,
  parse: text => {
    const match = /^<script>\n  const LESSON = \{\n    assetDir: "\.\.\/\.\.\/\.\.\/\.\.\/lessons\/([\w-]+)\/",\n    slidePdf: "([^"]+)",\n[\s\S]*?totalSlides: (\d+)\n/.exec(text);
    return match && { dir: match[1], pdf: match[2], totalSlides: Number(match[3]) };
  },
};

const tocPart = {
  render: function renderToc(items, depth = 0) {
    const pad = '  '.repeat(depth * 2 + 3);
    return items.map(({ id, label, children }) => {
      const link = `<a href="#${id}">${label}</a>`;
      if (!children) return `${pad}<li>${link}</li>\n`;
      return `${pad}<li>${link}\n${pad}  <ol>\n${renderToc(children, depth + 1)}${pad}  </ol>\n${pad}</li>\n`;
    }).join('');
  },
  parse: text => {
    const lines = text.split('\n').slice(0, -1);
    let index = 0;
    const list = depth => {
      const pad = '  '.repeat(depth * 2 + 3);
      const items = [];
      while (lines[index]?.startsWith(`${pad}<li>`)) {
        const line = lines[index++];
        const leaf = new RegExp(`^${pad}<li><a href="#([^"]+)">(.*)</a></li>$`).exec(line);
        if (leaf) { items.push({ id: leaf[1], label: leaf[2] }); continue; }
        const parent = new RegExp(`^${pad}<li><a href="#([^"]+)">(.*)</a>$`).exec(line);
        if (!parent || lines[index++] !== `${pad}  <ol>`) return undefined;
        const children = list(depth + 1);
        if (!children || lines[index++] !== `${pad}  </ol>` || lines[index++] !== `${pad}</li>`) return undefined;
        items.push({ id: parent[1], label: parent[2], children });
      }
      return items;
    };
    const items = list(0);
    return index === lines.length ? items : undefined;
  },
};

const headingPart = {
  render: ({ courseName, weekLabel, title, meta }) => `    <div class="breadcrumb">
      <a href="../../../index.html">수업</a><span class="sep">›</span>
      <a href="../../index.html">${courseName}</a><span class="sep">›</span>${weekLabel}
    </div>
    <h1>${title}</h1>
    <div class="lesson-meta">${meta}</div>
`,
  parse: text => {
    const match = /^    <div class="breadcrumb">\n      <a href="\.\.\/\.\.\/\.\.\/index\.html">수업<\/a><span class="sep">›<\/span>\n      <a href="\.\.\/\.\.\/index\.html">(.*)<\/a><span class="sep">›<\/span>(.*)\n    <\/div>\n    <h1>(.*)<\/h1>\n    <div class="lesson-meta">(.*)<\/div>\n$/.exec(text);
    return match && { courseName: match[1], weekLabel: match[2], title: match[3], meta: match[4] };
  },
};

const topbarPart = {
  render: hasPdf => fill(pageTemplate('topbar.html'), { pdfButton: hasPdf ? pdfButton : '' }),
  parse: text => text.includes(pdfButton),
};

// ---------- render ----------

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

// A practice that uses a template takes its code and packages from the template.
function templateCell(block) {
  const template = getRTemplate(block.template);
  return { ...block, code: fillTemplate(template, block.values), pkgs: block.pkgs ?? template.pkgs };
}

function renderBlock(block) {
  switch (block.t) {
    case 'html': return block.html;
    case 'slides': return `    <details class="slides" data-from="${block.from}" data-to="${block.to}"><summary>원본 슬라이드 보기</summary></details>\n`;
    case 'r': return renderRCell(block.template ? templateCell(block) : block);
    default: throw new Error(`Unknown block type: ${block.t}`);
  }
}

const runtime = (lesson) => fill(pageTemplate(`runtime-${lesson.course}.html`), { setupR: lesson.setupR ?? '' });

export function renderLesson(lesson) {
  const raw = lesson.raw ?? {};
  const part = (key, render) => raw[key] ?? render();
  return [
    fill(pageTemplate('head.html'), { pageTitle: lesson.pageTitle }),
    layout.body,
    lesson.comment === undefined ? '' : `<!--${lesson.comment}-->\n`,
    part('assets', () => assetsPart.render(lesson.assets)),
    '\n',
    part('topbar', () => topbarPart.render(lesson.pdfButton !== false)),
    layout.tocStart,
    part('toc', () => tocPart.render(lesson.toc)),
    layout.mainStart,
    part('heading', () => headingPart.render(lesson.heading)),
    lesson.blocks.map(renderBlock).join(''),
    layout.mainEnd,
    part('slidesScript', () => pageTemplate('slides-script.html')),
    lesson.pageScripts ?? '',
    part('runtime', () => runtime(lesson)),
    lesson.ending ?? '',
    layout.end,
  ].join('');
}

// ---------- parse ----------

// Reads a page from the front, one part at a time.
class Reader {
  constructor(text) { this.rest = text; }

  // Text up to `end`; `end` itself is consumed but not returned unless `keepEnd`.
  until(end, { keepEnd = false } = {}) {
    const at = this.rest.indexOf(end);
    if (at < 0) throw new Error(`Not found: ${end.slice(0, 40)}`);
    const text = this.rest.slice(0, at + (keepEnd ? end.length : 0));
    this.rest = this.rest.slice(at + end.length);
    return text;
  }

  skip(prefix) {
    if (!this.rest.startsWith(prefix)) return false;
    this.rest = this.rest.slice(prefix.length);
    return true;
  }
}

export function parseBlocks(text) {
  const blocks = [];
  let html = '';
  const flush = () => { if (html) blocks.push({ t: 'html', html }); html = ''; };
  let rest = text;
  while (rest) {
    const cell = rCellPattern.exec(rest);
    const block = cell && { t: 'r', label: cell[2], ...(cell[1] && { pkgs: cell[1].split(',') }), code: unescapeText(cell[3]) };
    const slides = slidesLine.exec(rest);
    if (block && renderRCell(block) === cell[0]) {
      flush();
      blocks.push(block);
      rest = rest.slice(cell[0].length);
    } else if (slides) {
      flush();
      blocks.push({ t: 'slides', from: Number(slides[1]), to: Number(slides[2]) });
      rest = rest.slice(slides[0].length);
    } else {
      const end = rest.indexOf('\n') + 1 || rest.length;
      html += rest.slice(0, end);
      rest = rest.slice(end);
    }
  }
  flush();
  return blocks;
}

// The runtime script is the course template with an optional R setup filled in.
function splitRuntime(text, lesson) {
  const [before, after = ''] = pageTemplate(`runtime-${lesson.course}.html`).split('{{setupR}}');
  const start = text.lastIndexOf(before);
  const end = start < 0 ? -1 : text.indexOf(after, start + before.length);
  if (end < 0) return undefined;
  const setupR = text.slice(start + before.length, end);
  return { start, end: end + after.length, setupR };
}

export function parseLesson(source, { course, slug }) {
  const page = new Reader(source.replace(/\r\n/g, '\n'));
  const lesson = { course, slug };
  const raw = {};
  // Structured value when it renders back to the same text, otherwise the text itself.
  const keep = (key, text, { parse, render }) => {
    const value = parse(text);
    if (value !== undefined && value !== null && render(value) === text) return value;
    raw[key] = text;
    return undefined;
  };

  const head = page.until(layout.body);
  lesson.pageTitle = /<title>(.*)<\/title>/.exec(head)?.[1];
  if (fill(pageTemplate('head.html'), { pageTitle: lesson.pageTitle }) !== head) throw new Error(`${slug}: unexpected <head>`);
  if (page.skip('<!--')) lesson.comment = page.until('-->\n');

  lesson.assets = keep('assets', page.until('</script>\n', { keepEnd: true }), assetsPart);
  page.skip('\n');
  if (keep('topbar', page.until(layout.tocStart), topbarPart) === false) lesson.pdfButton = false;
  lesson.toc = keep('toc', page.until(layout.mainStart), tocPart);

  const main = page.until(layout.mainEnd);
  const headingEnd = main.indexOf('\n', main.indexOf('<div class="lesson-meta">')) + 1;
  lesson.heading = keep('heading', main.slice(0, headingEnd), headingPart);
  lesson.blocks = parseBlocks(main.slice(headingEnd));

  if (!page.skip(pageTemplate('slides-script.html'))) raw.slidesScript = page.until('</script>\n', { keepEnd: true });

  const scripts = page.until(layout.end);
  if (page.rest) throw new Error(`${slug}: content after </html>`);
  let runtimeStart;
  let runtimeEnd;
  const runtimePart = splitRuntime(scripts, lesson);
  if (runtimePart) {
    ({ start: runtimeStart, end: runtimeEnd } = runtimePart);
    if (runtimePart.setupR) lesson.setupR = runtimePart.setupR;
  } else {
    runtimeStart = scripts.lastIndexOf('<script type="module">');
    runtimeEnd = scripts.indexOf('</script>\n', runtimeStart) + '</script>\n'.length;
    raw.runtime = scripts.slice(runtimeStart, runtimeEnd);
  }
  if (runtimeStart > 0) lesson.pageScripts = scripts.slice(0, runtimeStart);
  if (runtimeEnd < scripts.length) lesson.ending = scripts.slice(runtimeEnd);

  if (Object.keys(raw).length) lesson.raw = raw;
  return lesson;
}
