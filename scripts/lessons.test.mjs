import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { parseBlocks, parseLesson, renderLesson, renderRCell } from './lessons/format.mjs';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8').replace(/\r\n/g, '\n');

test('every lesson page parses into data that renders the same page', () => {
  const courses = readdirSync(new URL('classes/', root), { withFileTypes: true }).filter(entry => entry.isDirectory());
  let pages = 0;
  for (const { name: course } of courses) {
    for (const entry of readdirSync(new URL(`classes/${course}/`, root), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const html = read(`classes/${course}/${entry.name}/present/index.html`);
      assert.equal(renderLesson(parseLesson(html, { course, slug: entry.name })), html, `${course}/${entry.name}`);
      pages++;
    }
  }
  assert.ok(pages > 0);
});

test('R cells keep code as plain R and escape it in the page', () => {
  const block = { t: 'r', label: 'R · 실습 1', pkgs: ['survival'], code: 'x <- c(1, 2) & TRUE\nx > 0\n' };
  const html = renderRCell(block);
  assert.match(html, /data-pkgs="survival"/);
  assert.match(html, /x &lt;- c\(1, 2\) &amp; TRUE\nx &gt; 0\n<\/textarea>/);
  assert.deepEqual(parseBlocks(html), [block]);
});

test('a new lesson renders from data alone, with access control, slides and webR', () => {
  const lesson = {
    course: 'economic-evaluation',
    slug: '14-reporting',
    pageTitle: '14. 경제성평가 연구 결과 보고 · 경제성평가 수업 | BigCEREE',
    assets: { dir: 'econ-14', pdf: 'econ-14-slides.pdf', totalSlides: 3 },
    toc: [{ id: 'intro', label: '개요' }, { id: 'practice', label: '실습', children: [{ id: 'r1', label: 'ICER 계산' }] }],
    heading: { courseName: '경제성평가', weekLabel: '14주차', title: '14. 경제성평가 연구 결과 보고', meta: 'Reporting · 경제성평가 14주차' },
    blocks: [
      { t: 'html', html: '    <h2 id="intro">1. 개요</h2>\n' },
      { t: 'slides', from: 1, to: 3 },
      { t: 'html', html: '    <h2 id="practice">실습</h2>\n    <h3 id="r1">ICER 계산</h3>\n' },
      { t: 'r', label: 'R · 실습 1', code: 'dC <- 100; dE <- 0.01\ndC / dE\n' },
    ],
  };
  const html = renderLesson(lesson);
  for (const expected of ['access.js', 'lesson-layout.js', '../../../../lessons/econ-14/', 'data-from="1" data-to="3"', 'webr.r-wasm.org/v0.6.1/webr.mjs', 'id="btn-pdf"']) {
    assert.ok(html.includes(expected), expected);
  }
  assert.deepEqual(parseLesson(html, { course: lesson.course, slug: lesson.slug }), lesson);
});

test('a lesson without a PDF omits the PDF button', () => {
  const html = read('classes/biostatistics/07-presentation/present/index.html');
  const lesson = parseLesson(html, { course: 'biostatistics', slug: '07-presentation' });
  assert.equal(lesson.pdfButton, false);
  assert.ok(!renderLesson(lesson).includes('id="btn-pdf"'));
});
