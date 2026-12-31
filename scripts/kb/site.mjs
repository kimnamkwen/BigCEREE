// Lesson book pages, practice pages and the static API, from content/kb,
// content/practices and content/courses.json.
//   kb/index.html                         books
//   kb/<course>/index.html                a book: its chapters and sections
//   kb/<course>/<slug>/index.html         a chapter, with its practices at the end
//   practice/index.html                   every practice
//   practice/<id>/index.html              one practice on its own (class screen, new window)
//   api/v1/...                            the same data as JSON (docs/specs/api/openapi.yaml)
// buildSite returns every file with `same` telling whether it is unchanged.
import { chartHtml } from './chart.mjs';
import { diagramSvg } from './diagram.mjs';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import katex from 'katex';
import { readJson, readText, writeText } from '../lib/files.mjs';
import { loadRTemplates } from '../lessons/r-template-store.mjs';
import { fillTemplate } from '../lessons/r-templates.mjs';

const esc = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// ---------- math ----------
// LaTeX is set into HTML when the pages are built (KaTeX); the page only loads the
// stylesheet and fonts. MathML goes along for screen readers.
// Fractions inside a line are set at full size (\displaystyle), not KaTeX's small text style.
export const texHtml = (tex, displayMode = false) => katex.renderToString(!displayMode && tex.includes('\\frac') ? `\\displaystyle ${tex}` : tex, { displayMode, throwOnError: true, output: 'htmlAndMathml', strict: 'ignore' });

// Text with inline formulas: each `math` entry names a piece of the text and its LaTeX.
// Pieces are found in the original text (a repeated piece takes the next unused place),
// so a later search never lands inside formula markup already inserted.
function withMath(text, math = []) {
  // Text that is nothing but one formula is shown as a display formula, so a
  // wide one scrolls in its own box instead of widening the page.
  if (math.length === 1 && text.trim() === math[0].text.trim()) return `<span class="kb-math kb-math-inline">${texHtml(math[0].tex, true)}</span>`;
  const ranges = [];
  for (const { text: piece, tex } of math) {
    let at = text.indexOf(piece);
    while (at >= 0 && ranges.some(range => at < range.end && at + piece.length > range.start)) at = text.indexOf(piece, at + 1);
    if (at < 0) throw new Error(`수식 자리를 찾지 못했습니다: ${piece}`);
    ranges.push({ start: at, end: at + piece.length, tex });
  }
  ranges.sort((a, b) => a.start - b.start);
  let html = '';
  let cursor = 0;
  for (const range of ranges) {
    html += esc(text.slice(cursor, range.start)) + texHtml(range.tex);
    cursor = range.end;
  }
  return html + esc(text.slice(cursor));
}
const hasMath = chapter => chapter.sections.some(section => section.body.some(node => node.tex || node.math?.length || node.items?.some(item => item.math)));

// Practice notes may hold <sup> and <sub>; everything else is escaped.
const noteHtml = text => esc(text).replace(/&lt;(\/?)(sup|sub)&gt;/g, '<$1$2>');
const noTags = text => String(text ?? '').replace(/<\/?(?:sup|sub)>/g, '');
// Two statements set side by side with \qquad go on two lines, left aligned, so a
// display formula fits a phone instead of scrolling (braces must be balanced at the split).
export function stackQquad(tex) {
  if (/\\begin\{/.test(tex) || !tex.includes('\\qquad')) return tex;
  const parts = []; let depth = 0; let start = 0;
  for (let i = 0; i < tex.length; i++) {
    if (tex[i] === '{') depth++;
    else if (tex[i] === '}') depth--;
    else if (depth === 0 && tex.startsWith('\\qquad', i)) { parts.push(tex.slice(start, i)); start = i + 6; }
  }
  parts.push(tex.slice(start));
  return parts.length > 1 ? `\\begin{array}{l} ${parts.map(p => p.trim()).join(' \\\\ ')} \\end{array}` : tex;
}
const byNumber = (a, b) => a.localeCompare(b, 'en', { numeric: true });
const pad = n => String(n).padStart(2, '0');
// Source links (to the PDF page a part came from) are for review: a chapter
// shows them while it is a draft and drops them once it is reviewed.
const inReview = chapter => chapter.status === 'draft';
// "1. CUA vs. CEA" under section "1. 개요": the slide's own number is shown lighter
// than the text so the two numbering levels are not read as one. Below a
// subsection the number changes shape, 1) for an item (h4) and (1) under it (h5),
// so "1." does not repeat on three levels.
const NUMBER_SHAPE = { h4: n => `${n})`, h5: n => `(${n})` };
const headingText = (text, level) => {
  const match = /^((?:\d{1,2}|\(\d{1,2}\)|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ])[.)]?)\s+(.+)$/u.exec(text);
  if (!match) return esc(text);
  const plain = /^(\d{1,2})\.$/.exec(match[1]);
  const number = plain && NUMBER_SHAPE[level] ? NUMBER_SHAPE[level](plain[1]) : match[1];
  return `<span class="kb-num">${esc(number)}</span> ${esc(match[2])}`;
};
const pageSpan = pages => (pages.length ? (pages[0] === pages.at(-1) ? `${pages[0]}쪽` : `${pages[0]}–${pages.at(-1)}쪽`) : '');

// ---------- data ----------

export function loadContent(root) {
  const courses = readJson(join(root, 'content/courses.json'));
  const books = courses.map((course) => {
    const folder = join(root, 'content/kb', course.id);
    const chapters = existsSync(folder)
      ? readdirSync(folder).filter(name => name.endsWith('.json')).sort(byNumber).map(name => readJson(join(folder, name)))
      : [];
    const practiceFolder = join(root, 'content/practices', course.id);
    const practices = existsSync(practiceFolder)
      ? readdirSync(practiceFolder).filter(name => name.endsWith('.json')).sort(byNumber).map(name => readJson(join(practiceFolder, name)))
      : [];
    const envs = {};
    for (const practice of practices) {
      envs[practice.env] ??= readJson(join(practiceFolder, '_env', `${practice.env}.json`));
    }
    return { course, chapters, practices, envs };
  });
  return { books };
}

const chapterPractices = (book, chapter) => book.practices.filter(practice => practice.chapters.includes(chapter.slug));

// ---------- chapter body ----------

function listHtml(items) {
  let html = '';
  let depth = -1;
  for (const item of items) {
    const level = Math.min(item.level ?? 0, depth + 1);
    if (level > depth) html += '<ul>'.repeat(level - depth);
    else {
      html += '</li>';
      for (let d = depth; d > level; d--) html += '</ul></li>';
    }
    html += `<li>${withMath(item.text, item.math)}`;
    depth = level;
  }
  html += '</li>';
  for (let d = depth; d > 0; d--) html += '</ul></li>';
  return `${html}</ul>\n`;
}

function nodeHtml(node, chapter, rootPath, ids) {
  const src = node.page ? ` data-page="${node.page}"` : '';
  switch (node.t) {
    case 'h3': case 'h4': case 'h5': {
      const id = ids.next(node.t);
      ids.heading = node.text;
      return `<${node.t} id="${id}"${src}>${node.math ? withMath(node.text, node.math) : headingText(node.text, node.t)}</${node.t}>\n`;
    }
    case 'list': return listHtml(node.items).replace(/^<ul>/, `<ul${src}>`);
    case 'table': {
      const [head, ...rows] = node.rows;
      // A table's `math` entries apply to the cells that hold their piece of text.
      const cellHtml = cell => withMath(cell, (node.math ?? []).filter(entry => cell.includes(entry.text)));
      return `<div class="kb-table"${src}><table>\n<thead><tr>${head.map(cell => `<th>${cellHtml(cell)}</th>`).join('')}</tr></thead>\n<tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${cellHtml(cell)}</td>`).join('')}</tr>`).join('\n')}</tbody>\n</table></div>\n`;
    }
    case 'code': return `<pre class="kb-code"${src}><code>${esc(node.text)}</code></pre>\n`;
    // A short R exercise next to an example: runs in the page (webR, loaded on the
    // first click), and the answer stays folded until the reader opens it.
    case 'try': return `<section class="kb-practice kb-try" id="try-${node.id}" data-practice="try-${node.id}"${src}>
<h4 class="kb-try-title">R로 해보기${node.title ? `: ${esc(node.title)}` : ''}</h4>
${node.intro ? `<p>${esc(node.intro)}</p>\n` : ''}<div class="kb-practice-tools"><button class="kb-btn kb-btn-run" type="button" data-action="run">실행</button><button class="kb-btn" type="button" data-action="check">정답과 비교</button><button class="kb-btn" type="button" data-action="reset">처음으로</button></div>
<textarea class="kb-practice-code" spellcheck="false" aria-label="R로 해보기 코드">${esc(node.code)}</textarea>
<p class="kb-practice-status" aria-live="polite"></p>
<pre class="kb-practice-out" hidden></pre>
<details class="kb-example"><summary>정답 결과</summary><pre>${esc(node.answer)}</pre></details>
</section>\n`;
    case 'formula': return node.tex
      ? `<div class="kb-math"${src}${node.text ? ` data-text="${esc(node.text)}"` : ''}>${texHtml(stackQquad(node.tex), true)}</div>\n`
      : `<p class="kb-formula"${src}>${esc(node.text)}</p>\n`;
    case 'note': return `<p class="kb-note"${src}>${esc(node.text)}</p>\n`;
    // A chart with a model (scripts/kb/models.mjs) gets a button that loads the
    // controls; without script, or in print, the static chart stays.
    case 'chart': return node.interactive
      ? `<figure class="kb-diagram kb-chart kb-viz"${src} data-viz="${esc(JSON.stringify(node.interactive))}">${(node.before ?? []).map(chartHtml).join('')}${chartHtml(node.spec)}${node.caption ? `<figcaption>${esc(node.caption)}</figcaption>` : ''}<button class="kb-btn kb-viz-open" type="button" hidden>직접 조절하기</button></figure>\n`
      : `<figure class="kb-diagram kb-chart"${src}>${chartHtml(node.spec)}${node.caption ? `<figcaption>${esc(node.caption)}</figcaption>` : ''}</figure>\n`;
    case 'diagram': return `<figure class="kb-diagram"${src}>${diagramSvg(node.spec)}${node.caption ? `<figcaption>${esc(node.caption)}</figcaption>` : ''}</figure>\n`;
    case 'figure': {
      // The nearest heading tells a screen reader what the picture is about.
      const about = ids.heading ?? chapter.title;
      const caption = inReview(chapter) ? `<figcaption>원본 ${node.page}쪽</figcaption>` : '';
      const figure = `<figure class="kb-figure${node.replaced ? ' kb-replaced' : ''}${node.original ? ' kb-original' : ''}"${src}><img src="${rootPath}${node.src}" alt="${esc(about)} 그림" loading="lazy" width="${node.width}" height="${node.height}">${caption}</figure>`;
      // A picture rebuilt as LaTeX, text, a table or a drawing is shown by what
      // replaced it; the cropped original stays for review.
      if (node.rebuilt) return inReview(chapter) ? `<details class="kb-source-figure"><summary>원본 그림 (${node.page}쪽)</summary>${figure}</details>\n` : '';
      return `${figure}\n`;
    }
    default: return node.strong ? `<p${src}><strong>${withMath(node.text, node.math)}</strong></p>\n` : `<p${src}>${withMath(node.text, node.math)}</p>\n`;
  }
}

// Guide boxes: a heading that names an example or a caution opens a box holding
// it and what follows, up to the next heading of the same or a higher level.
// Definitions stay in the running text (they are the text, and boxing them all
// made too many boxes). No new text and no label: the heading says what the box
// is. Boxes do not nest.
const BOX_KINDS = [
  // \b does not work next to Hangul, so the endings are spelled out.
  ['example', /^(예제|보기|사례)(\s*\d+|\s*\(.*\))?$|예제$|^\d?,?\s*보기$/],
  ['caution', /(단점|한계점?|제한점|주의)$/],
];
export function boxKind(text) {
  const bare = String(text).replace(/^\s*(\(?\d{1,2}[.),]|[ⅠⅡⅢⅣⅤ][.)]?)\s*/u, '').trim();
  return BOX_KINDS.find(([, pattern]) => pattern.test(bare))?.[0];
}
const LEVEL = { h3: 3, h4: 4, h5: 5 };

function sectionsHtml(chapter, rootPath) {
  const toc = [];
  const body = chapter.sections.map((section, index) => {
    let count = 0;
    const subs = [];
    const ids = { next: () => `${section.id}-${++count}`, heading: section.title };
    // While in review, the source pages sit small at the right of the section heading.
    const source = inReview(chapter) ? `<a class="kb-source" href="${rootPath}lessons/${chapter.source.dir}/${chapter.source.pdf}#page=${section.pages[0]}" target="_blank" rel="noopener">원본 ${pageSpan(section.pages)}</a>` : '';
    let html = `<section class="kb-section" aria-labelledby="${section.id}">\n<div class="kb-section-head"><h2 id="${section.id}"><span class="kb-num">${index + 1}.</span> ${esc(section.title)}</h2>${source}</div>\n`;
    let box = null;
    // Charts that follow one another (a pair to compare) sit side by side on a wide screen.
    let row = [];
    const flushRow = () => {
      if (row.length > 1) html += `<div class="kb-chart-row">\n${row.join('')}</div>\n`;
      else html += row.join('');
      row = [];
    };
    for (const node of section.body) {
      if (node.t === 'chart' && !node.interactive) { row.push(nodeHtml(node, chapter, rootPath, ids)); continue; }
      flushRow();
      if (LEVEL[node.t]) {
        if (box && LEVEL[node.t] <= box) { html += '</div>\n'; box = null; }
        const kind = !box && !node.math ? boxKind(node.text) : undefined;
        if (kind) { html += `<div class="kb-box kb-box-${kind}">\n`; box = LEVEL[node.t]; }
      }
      const part = nodeHtml(node, chapter, rootPath, ids);
      if (node.t === 'h3') subs.push({ id: `${section.id}-${count}`, label: node.text });
      html += part;
    }
    flushRow();
    if (box) html += '</div>\n';
    toc.push({ id: section.id, label: `${index + 1}. ${section.title}`, children: subs });
    return `${html}</section>\n`;
  }).join('');
  return { body, toc };
}

// ---------- practice card ----------

function practiceCard(practice, number, rootPath, { standalone = false } = {}) {
  const tools = [
    `<button class="kb-btn kb-btn-primary" type="button" data-action="run">실행</button>`,
    practice.checks.length ? `<button class="kb-btn" type="button" data-action="check">예시 결과와 비교</button>` : '',
    `<button class="kb-btn" type="button" data-action="reset">처음으로</button>`,
    `<button class="kb-btn" type="button" data-action="download">.R 내려받기</button>`,
    standalone ? '' : `<a class="kb-btn" href="${rootPath}practice/${practice.id}/index.html" target="_blank" rel="noopener">새 창</a>`,
    practice.widget ? `<a class="kb-btn" href="${rootPath}${practice.widget.href}">계산기</a>` : '',
  ].filter(Boolean).join('');
  const packages = practice.packages.length ? `<p class="kb-practice-meta">패키지: ${practice.packages.map(esc).join(', ')}</p>` : '';
  const requires = practice.requires?.length ? `<p class="kb-practice-meta">${practice.requires.map(id => `실습 ${id.split('-').at(-1)}`).join(', ')}에 이어서</p>` : '';
  const example = practice.example?.output
    ? `<details class="kb-example"><summary>예시 결과${practice.example.varies ? ' (실행마다 다름)' : ''}</summary><pre>${esc(practice.example.output)}</pre></details>`
    : '';
  return `<section class="kb-practice" id="practice-${practice.id}" data-practice="${practice.id}">
<h3>실습 ${number}. ${esc(practice.title)}</h3>
${practice.intro ? `<p>${noteHtml(practice.intro)}</p>\n` : ''}${packages}${requires}<div class="kb-practice-tools">${tools}</div>
<textarea class="kb-practice-code" spellcheck="false" aria-label="실습 ${number} R 코드">${esc(practice.starter.code)}</textarea>
<p class="kb-practice-status" aria-live="polite"></p>
<pre class="kb-practice-out" hidden></pre>
${example}
</section>
`;
}

// Data practice.js needs: the lesson setup and, per practice, checks and order.
function practiceData(book, practices, rootPath, tries = []) {
  const envs = {};
  for (const practice of practices) {
    const env = book.envs[practice.env];
    envs[practice.env] = {
      setup: env.setup,
      bind: Object.fromEntries(Object.entries(env.bind).map(([name, file]) => [name, rootPath + file])),
      files: env.files.map(file => ({ path: file.path, url: rootPath + file.src })),
    };
  }
  const all = book.practices;
  const items = {};
  for (const practice of practices) {
    items[practice.id] = { env: practice.env, packages: practice.packages, checks: practice.checks, requires: practice.requires ?? [] };
    for (const id of practice.requires ?? []) {
      const needed = all.find(other => other.id === id);
      if (needed && !items[id]) items[id] = { env: needed.env, packages: needed.packages, code: needed.starter.code, checks: [], requires: [], hidden: true };
    }
  }
  // R exercises in the text need no lesson setup.
  for (const node of tries) items[`try-${node.id}`] = { env: 'none', packages: [], checks: node.checks.map(value => ({ type: 'output-includes', value })), requires: [] };
  if (tries.length) envs.none = { setup: '', bind: {}, files: [] };
  return JSON.stringify({ envs, practices: items }).replace(/</g, '\\u003c');
}

// ---------- page frame ----------

// The main site's menu, so a reader can leave the book for the rest of the site.
const SITE_MENU = [
  ['센터 소개', 'index.html#center'], ['임상 연구', 'index.html#clinical'], ['빅데이터 분석', 'index.html#bigdata'],
  ['경제성평가', 'index.html#economic'], ['강의', 'index.html#lecture'], ['수업', 'classes/index.html'], ['프로젝트', 'index.html#project'],
];

function frame({ rootPath, title, book, bodyClass, gate, toc, main, aside, scripts = [], practice, math = false }) {
  const practiceLink = practice ?? { href: `${rootPath}practice/index.html`, label: '실습' };
  const practiceAttrs = `href="${practiceLink.href}"${practiceLink.week ? ` data-week="${practiceLink.week}"` : ''}`;
  const bookLink = book ? `<a class="kb-book-link" href="${rootPath}kb/${book.course.id}/index.html">${esc(book.course.name)}</a>` : '';
  // On phones the book, practice and class links move from the top bar into the contents sheet.
  // The same names as the top bar: 수업, 수업 자료집, then this book and its practices.
  const sheetLinks = `<ul class="kb-toc-extra"><li><a href="${rootPath}classes/index.html">수업</a></li><li><a href="${rootPath}kb/index.html">수업 자료집</a></li>${book ? `<li><a href="${rootPath}kb/${book.course.id}/index.html">${esc(book.course.name)} 표지</a></li>` : ''}<li><a ${practiceAttrs}>${esc(practiceLink.label)}</a></li></ul>`;
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(title)} | 수업 자료집</title>
<link rel="stylesheet" href="${rootPath}kb/assets/kb.css">${math ? `\n<link rel="stylesheet" href="${rootPath}kb/assets/katex/katex.min.css">` : ''}
<script src="${rootPath}kb/assets/kb.js" defer></script>
${scripts.map(src => `<script src="${src}" type="module"></script>`).join('\n')}
</head>
<body class="kb ${bodyClass}${toc ? ' kb-with-toc' : ''}"${gate ? ` data-gate="${gate}"` : ''}>
<a class="kb-skip" href="#kb-main">본문 바로가기</a>
<header class="kb-top">
<div class="kb-top-inner">
<a class="kb-home" href="${rootPath}index.html">BigCEREE</a>
<a class="kb-shelf" href="${rootPath}classes/index.html">수업</a>
<a class="kb-shelf" href="${rootPath}kb/index.html">수업 자료집</a>
${bookLink}
<span class="kb-top-space"></span>
<div class="kb-search" role="search">
<label class="kb-visually-hidden" for="kb-search-input">자료집 검색</label>
<input id="kb-search-input" type="search" placeholder="자료집 검색" autocomplete="off" data-root="${rootPath}" aria-controls="kb-search-results" aria-expanded="false">
<div class="kb-search-results" id="kb-search-results" role="listbox" aria-label="검색 결과" hidden></div>
</div>
<button class="kb-search-open" type="button" aria-label="자료집 검색 열기">검색</button>
<a class="kb-top-link" ${practiceAttrs}>${esc(practiceLink.label)}</a>
${toc ? '<button class="kb-toc-toggle" type="button" aria-controls="kb-toc" aria-expanded="false">목차</button>' : ''}
</div>
</header>
<div class="kb-layout${toc ? '' : ' kb-layout-wide'}${aside ? ' kb-has-aside' : ''}">
${toc ? `<nav class="kb-toc" id="kb-toc" aria-label="책 목차">${sheetLinks}\n${toc}</nav>\n<div class="kb-backdrop" hidden></div>` : ''}
<main class="kb-main" id="kb-main" tabindex="-1">
${main}
</main>
${aside ? `<aside class="kb-aside" aria-label="이 페이지">${aside}</aside>` : ''}
</div>
<footer class="kb-site-foot">
<nav aria-label="사이트 메뉴"><ul>${SITE_MENU.map(([label, href]) => `<li><a href="${rootPath}${href}">${label}</a></li>`).join('')}</ul></nav>
<p>보건의료 빅데이터 및 비교효과연구 경제성평가 센터</p>
</footer>
</body>
</html>
`;
}

function bookToc(book, rootPath, current, sections) {
  const items = book.chapters.map((chapter) => {
    const here = chapter === current;
    const link = `<a href="${rootPath}kb/${book.course.id}/${chapter.slug}/index.html" data-week="${pad(chapter.week)}"${here ? ' aria-current="page"' : ''}>${chapter.week}. ${esc(chapter.title)}</a>`;
    const inner = here && sections.length
      ? `<ol>${sections.map(section => `<li><a href="#${section.id}">${esc(section.label)}</a></li>`).join('')}</ol>`
      : '';
    return `<li${here ? ' class="is-current"' : ''}>${link}${inner}</li>`;
  }).join('\n');
  return `<p class="kb-toc-title"><a href="${rootPath}kb/${book.course.id}/index.html">${esc(book.course.name)}</a></p>\n<ol class="kb-toc-list" data-course="${book.course.id}">\n${items}\n</ol>`;
}

function pageToc(toc) {
  return `<p class="kb-aside-title">이 페이지</p>\n<ol>${toc.map(item => `<li><a href="#${item.id}">${esc(item.label)}</a>${item.children.length ? `<ol>${item.children.map(child => `<li><a href="#${child.id}">${esc(child.label)}</a></li>`).join('')}</ol>` : ''}</li>`).join('')}</ol>`;
}

// ---------- pages ----------

function shelfPage(content) {
  const rootPath = '../';
  const books = content.books.map(book => `<li class="kb-book" data-course="${book.course.id}">
<h2><a href="${book.course.id}/index.html">${esc(book.course.name)}</a></h2>
<p>${book.chapters.length}개 장, 실습 ${book.practices.length}개</p>
<ol class="kb-book-chapters">${book.chapters.map(chapter => `<li><a href="${book.course.id}/${chapter.slug}/index.html" data-week="${pad(chapter.week)}">${chapter.week}. ${esc(chapter.title)}</a></li>`).join('')}</ol>
</li>`).join('\n');
  const main = `<h1>수업 자료집</h1>
<ul class="kb-books">\n${books}\n</ul>`;
  return frame({ rootPath, title: '수업 자료집', bodyClass: 'kb-shelf-page', main });
}

function bookPage(book) {
  const rootPath = '../../';
  const chapters = book.chapters.map((chapter) => {
    const practices = chapterPractices(book, chapter);
    return `<li class="kb-chapter-item" data-week="${pad(chapter.week)}">
<h2><a href="${chapter.slug}/index.html" data-week="${pad(chapter.week)}">${chapter.week}. ${esc(chapter.title)}</a></h2>
<ol class="kb-chapter-sections">${chapter.sections.map(section => `<li><a href="${chapter.slug}/index.html#${section.id}" data-week="${pad(chapter.week)}">${esc(section.title)}</a></li>`).join('')}${practices.length ? `<li><a href="${chapter.slug}/index.html#practice" data-week="${pad(chapter.week)}">실습 ${practices.length}개</a></li>` : ''}</ol>
</li>`;
  }).join('\n');
  const main = `<nav class="kb-crumb" aria-label="위치"><a href="${rootPath}kb/index.html">수업 자료집</a> › ${esc(book.course.name)}</nav>
<h1>${esc(book.course.name)}</h1>
<p class="kb-lead">${book.chapters.length}개 장, 실습 ${book.practices.length}개</p>
<ol class="kb-chapters" data-course="${book.course.id}">\n${chapters}\n</ol>`;
  return frame({ rootPath, title: book.course.name, book, bodyClass: 'kb-book-page', toc: bookToc(book, rootPath, null, []), main });
}

function chapterPage(book, chapter, index) {
  const rootPath = '../../../';
  const { body, toc } = sectionsHtml(chapter, rootPath);
  // Cover and contents slides before the first section, closing slides after the last.
  const pageFigures = pages => (pages ?? []).map(page => nodeHtml({ t: 'figure', page }, chapter, rootPath, { heading: chapter.title })).join('');
  const front = chapter.front?.length ? `<div class="kb-front">\n${pageFigures(chapter.front)}</div>\n` : '';
  const back = chapter.back?.length ? `<div class="kb-back">\n${pageFigures(chapter.back)}</div>\n` : '';
  const practices = chapterPractices(book, chapter);
  const tries = chapter.sections.flatMap(section => section.body.filter(node => node.t === 'try'));
  if (practices.length) toc.push({ id: 'practice', label: '실습', children: practices.map((practice, i) => ({ id: `practice-${practice.id}`, label: `실습 ${i + 1}. ${practice.title}` })) });
  const practiceHtml = practices.length
    ? `<section class="kb-section kb-practices" aria-labelledby="practice">\n<h2 id="practice">실습</h2>\n${practiceFiles(book, practices, rootPath)}${practices.map((practice, i) => practiceCard(practice, i + 1, rootPath)).join('')}</section>\n`
    : '';
  const previous = book.chapters[index - 1];
  const next = book.chapters[index + 1];
  const pager = `<nav class="kb-pager" aria-label="이전 장, 다음 장">${previous ? `<a class="kb-prev" href="../${previous.slug}/index.html" data-week="${pad(previous.week)}"><small>이전 장</small>${previous.week}. ${esc(previous.title)}</a>` : '<span></span>'}${next ? `<a class="kb-next" href="../${next.slug}/index.html" data-week="${pad(next.week)}"><small>다음 장</small>${next.week}. ${esc(next.title)}</a>` : '<span></span>'}</nav>`;
  const status = chapter.status === 'draft'
    ? '<p class="kb-status">검토 전 초안</p>'
    : '';
  const main = `<div class="kb-gated">
<nav class="kb-crumb" aria-label="위치"><a href="${rootPath}kb/index.html">수업 자료집</a> › <a href="../index.html">${esc(book.course.name)}</a> › ${chapter.week}장</nav>
<h1>${chapter.week}. ${esc(chapter.title)}</h1>
${status}
${body}${practiceHtml}<footer class="kb-chapter-foot">
<p class="kb-foot-links">${inReview(chapter) ? `<a href="${rootPath}lessons/${chapter.source.dir}/${chapter.source.pdf}" target="_blank" rel="noopener">출처 PDF</a>` : ''}<a href="${rootPath}classes/${book.course.id}/${chapter.slug}/present/index.html">${chapter.week}주차 수업 화면</a></p>
${pager}
</footer>
</div>
${practices.length || tries.length ? `<script type="application/json" id="kb-practice-data">${practiceData(book, practices, rootPath, tries)}</script>` : ''}`;
  return frame({
    rootPath,
    title: `${chapter.week}. ${chapter.title}`,
    book,
    bodyClass: 'kb-chapter-page',
    math: hasMath(chapter),
    gate: `${book.course.id}/${pad(chapter.week)}`,
    toc: bookToc(book, rootPath, chapter, toc),
    main,
    aside: pageToc(toc),
    scripts: practices.length || tries.length ? [`${rootPath}kb/assets/practice.js`] : [],
    // This lecture's practices, not the list of all of them.
    practice: practices.length ? { href: '#practice', label: `이 장의 실습 ${practices.length}개` } : undefined,
  });
}

// One line above a chapter's practices: the data file it reads and the RStudio script.
function practiceFiles(book, practices, rootPath) {
  // Only files a practice's code actually reads.
  const files = (book.envs[practices[0].env]?.files ?? []).filter(file => practices.some(practice => practice.starter.code.includes(file.path)));
  const script = practices.find(practice => practice.script)?.script;
  const parts = [
    ...files.map(file => `자료 <a href="${rootPath}${file.src}" download>${esc(file.path)}</a>(수업용 합성 자료)`),
    ...(script ? [`RStudio 스크립트 <a href="${rootPath}${script}" download>${esc(script.split('/').at(-1))}</a>`] : []),
  ];
  return parts.length ? `<p class="kb-practice-help">${parts.join(', ')}</p>\n` : '';
}

function practiceListPage(content) {
  const rootPath = '../';
  const groups = content.books.map((book) => {
    const rows = book.chapters.map((chapter) => {
      const practices = chapterPractices(book, chapter);
      if (!practices.length) return '';
      return `<li class="kb-practice-group" data-week="${pad(chapter.week)}" data-course="${book.course.id}">
<h3><a href="${rootPath}kb/${book.course.id}/${chapter.slug}/index.html#practice" data-week="${pad(chapter.week)}">${chapter.week}. ${esc(chapter.title)}</a></h3>
<ol>${practices.map((practice, i) => `<li data-search="${esc(`${practice.title} ${practice.packages.join(' ')} ${noTags(practice.intro)}`.toLowerCase())}"><a href="${practice.id}/index.html" data-week="${pad(chapter.week)}">실습 ${i + 1}. ${esc(practice.title)}</a>${practice.packages.length ? ` <small>${practice.packages.map(esc).join(', ')}</small>` : ''}</li>`).join('')}</ol>
</li>`;
    }).join('\n');
    return `<section class="kb-practice-book"><h2>${esc(book.course.name)}</h2>\n<ol class="kb-practice-groups" data-course="${book.course.id}">\n${rows}\n</ol></section>`;
  }).join('\n');
  const total = content.books.reduce((sum, book) => sum + book.practices.length, 0);
  const main = `<nav class="kb-crumb" aria-label="위치"><a href="${rootPath}kb/index.html">수업 자료집</a> › 실습</nav>
<h1>실습</h1>
<p class="kb-lead">실습 ${total}개</p>
<p><label class="kb-visually-hidden" for="kb-practice-filter">실습 거르기</label><input id="kb-practice-filter" class="kb-filter" type="search" placeholder="제목, 패키지로 거르기 (예: t 검정, ggplot2)"></p>
${groups}`;
  return frame({ rootPath, title: '실습', bodyClass: 'kb-practice-list', main });
}

function practicePage(book, practice) {
  const rootPath = '../../';
  const chapter = book.chapters.find(item => practice.chapters.includes(item.slug));
  const number = Number(practice.id.split('-').at(-1));
  const week = chapter ? chapter.week : Number(practice.id.split('-')[1]);
  const main = `<div class="kb-gated">
<nav class="kb-crumb" aria-label="위치"><a href="${rootPath}practice/index.html">실습</a> › ${esc(book.course.name)} › ${chapter ? `<a href="${rootPath}kb/${book.course.id}/${chapter.slug}/index.html#practice-${practice.id}">${chapter.week}. ${esc(chapter.title)}</a>` : `${week}주차`}</nav>
${practiceCard(practice, number, rootPath, { standalone: true }).replace('<h3>', '<h1>').replace('</h3>', '</h1>')}
</div>
<script type="application/json" id="kb-practice-data">${practiceData(book, [practice], rootPath)}</script>`;
  return frame({
    rootPath,
    title: `실습 ${number}. ${practice.title}`,
    book,
    bodyClass: 'kb-practice-page',
    gate: `${book.course.id}/${pad(week)}`,
    main,
    scripts: [`${rootPath}kb/assets/practice.js`],
    practice: chapter ? { href: `${rootPath}kb/${book.course.id}/${chapter.slug}/index.html#practice`, label: `${week}장 실습`, week: pad(week) } : undefined,
  });
}

// ---------- static API ----------

const plainNodes = nodes => nodes.map(node => (node.t === 'list' ? node.items.map(item => item.text).join(' ') : node.t === 'table' ? node.rows.flat().join(' ') : node.text ?? '')).join(' ').replace(/\s+/g, ' ').trim();

function apiFiles(content, root) {
  const files = [];
  const add = (path, value) => files.push({ path: `api/v1/${path}`, text: `${JSON.stringify(value, null, 2)}\n` });
  const updated = content.books.flatMap(book => book.chapters.map(chapter => chapter.updated)).sort().at(-1) ?? '';
  add('index.json', {
    version: 1,
    updated,
    links: { courses: 'courses.json', practices: 'practices.json', rTemplates: 'r-templates.json', search: 'search-index.json' },
  });
  add('courses.json', content.books.map(book => ({ id: book.course.id, name: book.course.name, chapters: book.chapters.length, practices: book.practices.length, href: `courses/${book.course.id}.json` })));
  for (const book of content.books) {
    add(`courses/${book.course.id}.json`, {
      id: book.course.id,
      name: book.course.name,
      chapters: book.chapters.map(chapter => ({
        slug: chapter.slug, week: chapter.week, title: chapter.title, status: chapter.status,
        sections: chapter.sections.map(section => ({ id: section.id, title: section.title, pages: section.pages })),
        practices: chapterPractices(book, chapter).map(practice => practice.id),
        href: `${book.course.id}/chapters/${chapter.slug}.json`,
      })),
    });
    for (const chapter of book.chapters) {
      add(`courses/${book.course.id}/chapters/${chapter.slug}.json`, { ...chapter, practices: chapterPractices(book, chapter).map(practice => practice.id) });
    }
  }
  const practices = content.books.flatMap(book => book.practices);
  add('practices.json', practices.map(practice => ({ id: practice.id, course: practice.course, chapters: practice.chapters, title: practice.title, packages: practice.packages, href: `practices/${practice.id}.json` })));
  for (const book of content.books) {
    for (const practice of book.practices) add(`practices/${practice.id}.json`, { ...practice, env: book.envs[practice.env] });
  }
  const templates = [...loadRTemplates().values()];
  add('r-templates.json', templates.map(template => ({ id: template.id, title: template.title, courses: template.courses, href: `r-templates/${template.id}.json` })));
  for (const template of templates) add(`r-templates/${template.id}.json`, { ...template, code: fillTemplate(template) });
  // Search: one entry per section and per practice. The page matches pairs of letters.
  const entries = [];
  for (const book of content.books) {
    for (const chapter of book.chapters) {
      for (const section of chapter.sections) {
        entries.push({ c: book.course.id, w: pad(chapter.week), u: `kb/${book.course.id}/${chapter.slug}/index.html#${section.id}`, t: section.title, p: `${book.course.name} › ${chapter.week}. ${chapter.title}`, x: plainNodes(section.body) });
      }
    }
    for (const practice of book.practices) {
      const chapter = book.chapters.find(item => practice.chapters.includes(item.slug));
      entries.push({ c: book.course.id, w: practice.id.split('-')[1], u: `practice/${practice.id}/index.html`, t: `실습: ${practice.title}`, p: `${book.course.name} › ${chapter ? `${chapter.week}. ${chapter.title}` : practice.chapters[0]}`, x: [noTags(practice.intro), practice.packages.join(' '), practice.starter.code].filter(Boolean).join(' ') });
    }
  }
  files.push({ path: 'api/v1/search-index.json', text: `${JSON.stringify(entries)}\n` });
  return files;
}

// ---------- build ----------

export function buildSite(root, { write = false } = {}) {
  const content = loadContent(root);
  const files = [];
  const add = (path, text) => files.push({ path, text });
  add('kb/index.html', shelfPage(content));
  for (const book of content.books) {
    add(`kb/${book.course.id}/index.html`, bookPage(book));
    book.chapters.forEach((chapter, index) => add(`kb/${book.course.id}/${chapter.slug}/index.html`, chapterPage(book, chapter, index)));
    for (const practice of book.practices) add(`practice/${practice.id}/index.html`, practicePage(book, practice));
  }
  add('practice/index.html', practiceListPage(content));
  // The page redraws a chart with the same code the build used.
  for (const name of ['chart.mjs', 'models.mjs']) add(`kb/assets/viz/${name}`, readText(join(root, 'scripts/kb', name)));
  files.push(...apiFiles(content, root));
  return files.map((file) => {
    const path = join(root, file.path);
    const same = existsSync(path) && readText(path) === file.text;
    if (write && !same) writeText(path, file.text);
    return { path: file.path, same };
  });
}
