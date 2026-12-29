import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { openWeek, convert, prepare } from './class-materials/workspace.mjs';
import { convertPdf } from './converter/index.mjs';
import { pageBlocks } from './converter/stages/blocks.mjs';
import { classify } from './converter/stages/classify.mjs';
import { clean } from './converter/stages/clean.mjs';
import { outline } from './converter/stages/outline.mjs';
import { cleanTitle, joinWrapped, numbered } from './converter/text.mjs';
import { validateLesson } from './lessons/validate.mjs';

// A slide deck: each page is a list of [text, { x, y, size, mono }]; y is from the top.
async function makeDeck(pages, { footer } = {}) {
  const pdf = await PDFDocument.create();
  const fonts = { sans: await pdf.embedFont(StandardFonts.Helvetica), mono: await pdf.embedFont(StandardFonts.Courier) };
  pages.forEach((lines, index) => {
    const page = pdf.addPage([720, 540]);
    for (const [text, { x = 50, y, size = 16, mono = false }] of lines) {
      page.drawText(text, { x, y: 540 - y - size, size, font: mono ? fonts.mono : fonts.sans });
    }
    if (footer && index > 0) {
      page.drawText(footer, { x: 50, y: 15, size: 10, font: fonts.sans });
      page.drawText(String(index + 1), { x: 680, y: 15, size: 10, font: fonts.sans });
    }
  });
  return pdf.save();
}

const title = (text, y = 30) => [text, { y, size: 28 }];
const line = (text, y, x = 50, size = 16) => [text, { x, y, size }];

const deck = () => makeDeck([
  [title('Health Economics', 200), line('Week 3', 260)],
  [title('Contents'), line('1. Overview', 120), line('2. Costs', 160)],
  [title('3. Economic evaluation', 240)],
  [title('1. Overview'), line('- First point', 120), line('- Detail of the first point', 150, 80), line('- Second point', 180)],
  [title('1. Overview'), line('Evaluations compare two or more', 120), line('alternatives in costs and outcomes.', 140)],
  [title('2. Costs'), line('Item', 120, 50), line('Cost', 120, 300), line('Year', 120, 500),
    line('Drug', 150, 50), line('100', 150, 300), line('2024', 150, 500),
    line('Visit', 180, 50), line('40', 180, 300), line('2025', 180, 500)],
  [title('2. Costs (cont.)'), ['x <- c(1, 2, 3)', { y: 120, size: 14, mono: true }], ['mean(x)', { y: 140, size: 14, mono: true }]],
  [title('Q&A', 220), line('Thank you', 280)],
], { footer: 'BigCEREE Lab' });

test('a slide PDF becomes sections, lists, a table and code without a language model', async () => {
  const result = await convertPdf(await deck(), { week: 3, file: 'week3.pdf', date: '2026-12-25' });
  const { report } = result;
  assert.equal(report.basis, 'agenda');
  assert.deepEqual(report.sections, [{ title: 'Overview', pages: [4, 5] }, { title: 'Costs', pages: [6, 7] }]);
  assert.deepEqual(report.unmapped.map(page => [page.n, page.kind]), [[1, 'cover'], [2, 'agenda'], [3, 'cover'], [8, 'end']]);
  assert.ok(report.removedLines.some(item => item.text.startsWith('BigCEREE Lab')), 'the running footer is removed');

  const html = result.blocks.filter(block => block.t === 'html').map(block => block.html).join('');
  assert.doesNotMatch(html, /BigCEREE Lab/);
  assert.match(html, /<h2 id="overview">1\. Overview<\/h2>/);
  assert.match(html, /<ul>\n<li>First point<ul>\n<li>Detail of the first point<\/li>\n<\/ul>\n<\/li>\n<li>Second point<\/li>\n<\/ul>/);
  assert.match(html, /<p>Evaluations compare two or more alternatives in costs and outcomes\.<\/p>/);
  assert.match(html, /<table>\n<tr><th>Item<\/th><th>Cost<\/th><th>Year<\/th><\/tr>\n<tr><td>Drug<\/td><td>100<\/td><td>2024<\/td><\/tr>/);
  assert.match(html, /<pre><code>x &lt;- c\(1, 2, 3\)\nmean\(x\)<\/code><\/pre>/);
  assert.deepEqual(result.blocks.filter(block => block.t === 'slides'), [{ t: 'slides', from: 4, to: 5 }, { t: 'slides', from: 6, to: 7 }]);
  assert.deepEqual(result.kb, {
    status: 'draft', mode: 'verbatim', summary: 'Overview · Costs', sources: [{ file: 'week3.pdf', pages: '1-8' }],
    sections: { overview: { pages: [4, 5], basis: 'agenda' }, costs: { pages: [6, 7], basis: 'agenda' } }, updated: '2026-12-25',
  });

  const draft = {
    course: 'economic-evaluation', slug: '03-test', pageTitle: 't',
    heading: { courseName: '경제성평가', weekLabel: '3주차', title: '3. t', meta: 'm' },
    assets: { dir: 'econ-03', pdf: 'econ-03-slides.pdf', totalSlides: 8 }, toc: result.toc, blocks: result.blocks,
  };
  assert.deepEqual(validateLesson(draft), []);
});

const page = (n, items) => ({ n, items: items.map(([text, top, size = 0.03, left = 0.06], i) => ({ id: `p${n}-${i + 1}`, text, box: [left, top, 0.5, size], size, spans: [{ text, left, right: left + 0.5 }], from: 'text' })) });

test('Korean slide titles: numbering, continuation marks, agenda and the week title', () => {
  assert.deepEqual(numbered('■ 4. 두 모 평균 차이의 신뢰구간'), { number: 4, text: '두 모 평균 차이의 신뢰구간' });
  assert.deepEqual(numbered('Ⅱ. 연구 방법'), { number: 2, text: '연구 방법' });
  assert.equal(cleanTitle('■ 2. Library (계속)'), 'Library');
  assert.equal(cleanTitle('2.경제성평가의 개요'), '경제성평가의 개요');
  assert.equal(joinWrapped('가치를 포함하지 않', '음'), '가치를 포함하지 않음');
  assert.equal(joinWrapped('미래 할인 등이 같이 적', '용됨'), '미래 할인 등이 같이 적용됨');
  assert.equal(joinWrapped('비용과', '효과를 비교'), '비용과 효과를 비교');

  const ir = classify(clean({ pages: [
    page(1, [['보건의료통계학', 0.4, 0.08]]),
    page(2, [['목 차', 0.05, 0.06], ['01. 강의개요', 0.2], ['02. 프로그램', 0.3]]),
    page(3, [['8. 가설검정', 0.4, 0.08]]),
    page(4, [['1. 가설검정 개요', 0.05, 0.06], ['귀무가설과 대립가설', 0.2]]),
    page(5, [['1. 가설검정 개요', 0.05, 0.06], ['1종 오류와 2종 오류', 0.2]]),
    page(6, []),
    page(7, [['2. 검정 절차', 0.05, 0.06], ['자료와 가정', 0.2]]),
    page(8, [['■ 2. 검정 절차 (계속)', 0.05, 0.06], ['검정통계량', 0.2]]),
  ] }));
  assert.deepEqual(ir.pages.map(p => p.kind), ['cover', 'agenda', 'divider', 'content', 'content', 'empty', 'content', 'content']);
  const result = outline(ir, { week: 8 });
  assert.equal(result.basis, 'number');
  assert.deepEqual(result.sections.map(section => [section.title, section.range]), [['가설검정 개요', [4, 6]], ['검정 절차', [7, 8]]]);
  assert.deepEqual(result.unmapped.map(p => [p.n, p.kind]), [[1, 'cover'], [2, 'agenda'], [3, 'cover']]);
});

test('fixed-width Korean or plain English lines are text; prompts and R syntax are code', () => {
  const item = (id, text, top) => ({ id, text, box: [0.06, top, 0.8, 0.03], size: 0.03, mono: true, spans: [{ text, left: 0.06, right: 0.86 }] });
  const blocks = pageBlocks({ titleItems: [], items: [
    item('a', '② 보정에 대한 명확하고 객관적인 방법이 있는 경우', 0.2),
    item('b', 'CUA vs. CEA', 0.3),
    item('c', '. oneway mmpi1 ses, tabulate bonferroni', 0.4),
    item('d', 'fit <- lm(cost ~ age)', 0.45),
    item('e', '■ 1. Survival function(생존함수) : S(t)', 0.6),
    item('f', 'Probability density function(PDF) :', 0.65),
  ] });
  assert.deepEqual(blocks.map(block => block.type), ['bullet', 'text', 'code', 'bullet', 'text']);
  assert.deepEqual(blocks[2].lines, ['. oneway mmpi1 ses, tabulate bonferroni', 'fit <- lm(cost ~ age)']);
});

test('a repeated section title is kept; a line on nearly every page is removed', () => {
  const pages = Array.from({ length: 10 }, (_, i) => page(i + 1, [
    [i < 6 ? '1. 같은 절 제목' : '2. 다른 절', 0.05, 0.06],
    [`본문 ${i + 1}`, 0.3],
    ['부산대학교 한의학전문대학원', 0.95, 0.02],
  ]));
  const cleaned = clean({ pages });
  assert.ok(cleaned.pages.slice(0, 6).every(p => p.items.some(item => item.text === '1. 같은 절 제목')));
  assert.ok(cleaned.pages.every(p => !p.items.some(item => item.text.startsWith('부산대학교'))));
});

test('convert writes the draft, and keeps a draft people already edited', async t => {
  const root = mkdtempSync(join(tmpdir(), 'site-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = new URL('../', import.meta.url);
  for (const path of ['classes/index.html', 'classes/economic-evaluation/index.html']) {
    mkdirSync(join(root, dirname(path)), { recursive: true });
    copyFileSync(new URL(path, repo), join(root, path));
  }
  const week = openWeek(root, '2026-2/economic-evaluation/14');
  mkdirSync(week.file('source'), { recursive: true });
  writeFileSync(week.file('source/slides.pdf'), await deck());
  writeFileSync(week.file('manifest.json'), JSON.stringify({ folderName: '14-reporting', files: [] }));
  await prepare(week);

  const first = await convert(week);
  assert.equal(first.target, 'draft.json');
  const draft = JSON.parse(readFileSync(week.file('draft.json'), 'utf8'));
  assert.equal(draft.slug, '14-reporting');
  assert.equal(draft.kb.sources[0].semester, '2026-2');
  assert.deepEqual(validateLesson(draft), []);
  assert.ok(JSON.parse(readFileSync(week.file('convert-report.json'), 'utf8')).sections.length >= 1);

  assert.equal((await convert(week)).target, 'draft.json', 'an unedited draft is replaced');
  draft.blocks[0].html += '<p>사람이 고친 문장</p>\n';
  writeFileSync(week.file('draft.json'), JSON.stringify(draft));
  const second = await convert(week);
  assert.equal(second.target, 'draft.next.json');
  assert.match(readFileSync(week.file('draft.json'), 'utf8'), /사람이 고친 문장/);
});
