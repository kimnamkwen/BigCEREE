import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { syncMaterials } from './class-materials/drive.mjs';
import { readPdfPages } from './class-materials/pdf.mjs';
import { fillTemplate, recommendTemplates, validateTemplate } from './lessons/r-templates.mjs';
import { pagePlan, scanPages, validateReview } from './class-materials/review.mjs';
import { renderLesson } from './lessons/format.mjs';
import { loadRTemplates } from './lessons/r-template-store.mjs';
import { validateLesson } from './lessons/validate.mjs';
import { apply } from './class-materials/publish.mjs';
import { openWeek, prepare } from './class-materials/workspace.mjs';

async function makePdf(pages) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const page = pdf.addPage([720, 540]);
    lines.forEach((text, index) => page.drawText(text, { x: 40, y: 480 - index * 30, size: 18, font }));
  }
  return Buffer.from(await pdf.save());
}

test('the scan proposes removing contacts and copyright notices with their location', async () => {
  const pages = await readPdfPages(await makePdf([
    ['Cost-utility analysis', 'Lecture notes'],
    ['Contact: lecturer@example.ac.kr', 'Tel. 051-510-0000', 'Source: Drummond et al. 2015'],
    ['(c) 2020 Publisher. All rights reserved'],
  ]), { width: 720 });
  const proposals = scanPages(pages);
  assert.deepEqual(proposals.map(p => [p.page, p.kind, p.action]), [
    [2, 'email', 'mask'], [2, 'phone', 'mask'], [2, 'third-party-figure', 'replace-page'],
    [3, 'copyright', 'replace-page'],
  ]);
  assert.ok(proposals.every(p => p.decision === 'pending' && p.box.every(v => v >= 0 && v <= 1)));
  assert.deepEqual(validateReview({ proposals }, pages.length), []);
});

test('only approved proposals change pages, and a mask needs a location', () => {
  const proposals = [
    { id: 'r001', page: 2, kind: 'email', text: 'a@b.kr', box: [0.1, 0.1, 0.3, 0.05], action: 'mask', reason: '연락처', source: 'scan', decision: 'approve' },
    { id: 'r002', page: 3, kind: 'photo', action: 'exclude-page', reason: '사진', source: 'claude', decision: 'approve' },
    { id: 'r003', page: 4, kind: 'copyright', action: 'replace-page', reason: '저작권', source: 'scan', decision: 'reject' },
  ];
  const plan = pagePlan({ proposals }, 4);
  assert.deepEqual(plan.get(2).masks, [[0.1, 0.1, 0.3, 0.05]]);
  assert.equal(plan.get(3).exclude, true);
  assert.equal(plan.get(4).replace, false);
  const invalid = validateReview({ proposals: [{ ...proposals[0], box: undefined, decision: 'maybe' }] }, 4);
  assert.equal(invalid.length, 2);
});

test('R templates are valid, fill parameters and are recommended by lesson content', () => {
  const templates = [...loadRTemplates().values()];
  assert.ok(templates.length >= 6);
  for (const template of templates) assert.deepEqual(validateTemplate(template, `${template.id}.json`), []);
  const icer = loadRTemplates().get('icer-nmb');
  assert.match(fillTemplate(icer, { wtp: '25000000' }), /wtp <- 25000000/);
  assert.throws(() => fillTemplate(icer, { wtp: '1\nsystem("x")' }), /한 줄/);
  const lesson = {
    course: 'economic-evaluation',
    heading: { title: '12. Markov model 2', meta: '' },
    toc: [{ id: 'rate', label: 'Rates vs. Probabilities' }],
    blocks: [{ t: 'html', html: '<h2 id="rate">율과 전이확률</h2><p>Weibull 모형</p>' }],
  };
  const ids = recommendTemplates(lesson, templates).map(item => item.id);
  assert.ok(ids.includes('rate-probability') && ids.includes('weibull-transition'));
  assert.ok(!ids.includes('two-sample-t-test'), 'biostatistics templates are not offered to economic evaluation');
});

test('a lesson practice can use a template and still renders plain R', () => {
  const lesson = {
    course: 'economic-evaluation',
    slug: '14-reporting',
    pageTitle: 'T',
    assets: { dir: 'econ-14', pdf: 'econ-14-slides.pdf', totalSlides: 2 },
    toc: [{ id: 'p1', label: '실습' }],
    heading: { courseName: '경제성평가', weekLabel: '14주차', title: '14. 보고', meta: '경제성평가 14주차' },
    blocks: [
      { t: 'html', html: '    <h2 id="p1">실습</h2>\n' },
      { t: 'r', label: 'R · 실습 1', template: 'icer-nmb', values: { wtp: '25000000' } },
    ],
  };
  assert.deepEqual(validateLesson(lesson), []);
  assert.match(renderLesson(lesson), /wtp &lt;- 25000000/);
  assert.match(validateLesson({ ...lesson, toc: [{ id: 'missing', label: 'x' }] }).join(), /#missing/);
});

test('Drive sync downloads changed files only and keeps no Drive IDs', async t => {
  const workDir = mkdtempSync(join(tmpdir(), 'materials-'));
  t.after(() => rmSync(workDir, { recursive: true, force: true }));
  const pdf = Buffer.from('%PDF-1.4 test');
  const md5 = createHash('md5').update(pdf).digest('hex');
  const tree = {
    root: [{ id: 'course-econ', name: 'economic-evaluation', mimeType: 'application/vnd.google-apps.folder' },
      { id: 'other', name: 'unknown-course', mimeType: 'application/vnd.google-apps.folder' }],
    'course-econ': [{ id: 'week-14', name: '14-reporting', mimeType: 'application/vnd.google-apps.folder' },
      { id: 'bad', name: 'week fourteen', mimeType: 'application/vnd.google-apps.folder' }],
    'week-14': [
      { id: 'secret-file-id', name: 'slides.pdf', mimeType: 'application/pdf', size: String(pdf.length), md5Checksum: md5, modifiedTime: '2026-12-01T00:00:00Z' },
      { id: 'img', name: 'photo.png', mimeType: 'image/png', size: '10' },
    ],
  };
  let downloads = 0;
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.searchParams.get('alt') === 'media') { downloads++; return new Response(pdf); }
    const parent = /'([^']+)' in parents/.exec(url.searchParams.get('q'))[1];
    return Response.json({ files: tree[parent] ?? [] });
  });
  const first = await syncMaterials({ folderId: 'root', accessToken: 'token', workDir });
  assert.deepEqual(first.results, [{ course: 'economic-evaluation', week: '14', files: 1, changed: 1 }]);
  assert.deepEqual(first.skipped.map(item => item.reason).sort(), ['file-type', 'folder-name']);
  const second = await syncMaterials({ folderId: 'root', accessToken: 'token', workDir });
  assert.equal(second.results[0].changed, 0);
  assert.equal(downloads, 1);
  assert.deepEqual(readdirSync(join(workDir, 'economic-evaluation', '14', 'source')), ['slides.pdf']);
  const manifest = readFileSync(join(workDir, 'economic-evaluation', '14', 'manifest.json'), 'utf8');
  assert.doesNotMatch(manifest, /secret-file-id|token/);
  assert.match(manifest, /"folderName": "14-reporting"/);
});

test('prepare and apply publish only approved materials into a copy of the site', async t => {
  const root = mkdtempSync(join(tmpdir(), 'site-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = new URL('../', import.meta.url);
  for (const path of ['classes/index.html', 'classes/economic-evaluation/index.html']) {
    mkdirSync(join(root, dirname(path)), { recursive: true });
    copyFileSync(new URL(path, repo), join(root, path));
  }
  const week = openWeek(root, 'economic-evaluation/14');
  mkdirSync(week.file('source'), { recursive: true });
  writeFileSync(week.file('source/slides.pdf'), await makePdf([
    ['Reporting economic evaluations'],
    ['Email: lecturer@example.ac.kr'],
    ['1. CHEERS 2022 checklist'],
    ['Q&A'],
  ]));
  writeFileSync(week.file('source/icer.R'), 'dC / dE\n');
  writeFileSync(week.file('manifest.json'), JSON.stringify({ folderName: '14-reporting', files: [] }));

  const prepared = await prepare(week);
  assert.equal(prepared.slug, '14-reporting');
  assert.equal(prepared.totalPages, 4);
  await assert.rejects(apply(week), /본문 블록이 없습니다|결정하지 않은 삭제 제안/);

  const draft = JSON.parse(readFileSync(week.file('draft.json'), 'utf8'));
  draft.toc = [{ id: 'cheers', label: 'CHEERS' }];
  draft.blocks = [
    { t: 'html', html: '    <h2 id="cheers">1. CHEERS 2022 checklist</h2>\n' },
    { t: 'slides', from: 1, to: 4 },
    { t: 'r', label: 'R · 실습 1', template: 'icer-nmb', values: {} },
  ];
  writeFileSync(week.file('draft.json'), JSON.stringify(draft));
  const review = JSON.parse(readFileSync(week.file('review.json'), 'utf8'));
  assert.deepEqual(review.proposals.map(p => [p.page, p.kind]), [[2, 'email']]);
  review.proposals[0].decision = 'approve';
  review.proposals.push({ id: 'r002', page: 4, kind: 'other', action: 'exclude-page', reason: '빈 쪽', source: 'claude', decision: 'approve' });
  writeFileSync(week.file('review.json'), JSON.stringify(review));

  const result = await apply(week);
  assert.deepEqual(result.excluded, [4]);
  const assets = readdirSync(join(root, 'lessons', 'econ-14')).sort();
  assert.deepEqual(assets, ['econ-14-slides.pdf', 'icer.R', 'original-p01.webp', 'original-p02.webp', 'original-p03.webp']);
  const publicPdf = await readPdfPages(readFileSync(join(root, 'lessons', 'econ-14', 'econ-14-slides.pdf')), { width: 200 });
  assert.equal(publicPdf.length, 3);
  assert.ok(publicPdf.every(page => !page.lines.length), 'the public PDF has no text layer');
  const lesson = JSON.parse(readFileSync(join(root, 'content', 'lessons', 'economic-evaluation', '14-reporting.json'), 'utf8'));
  assert.deepEqual(lesson.blocks[1], { t: 'slides', from: 1, to: 3 });
  const page = readFileSync(join(root, 'classes', 'economic-evaluation', '14-reporting', 'present', 'index.html'), 'utf8');
  assert.match(page, /wtp &lt;- 30000000/);
  assert.match(readFileSync(join(root, 'classes', 'economic-evaluation', 'index.html'), 'utf8'), /href="14-reporting\/present\/index.html">입장/);
  assert.match(readFileSync(join(root, 'classes', 'index.html'), 'utf8'), /href="economic-evaluation\/14-reporting\/present\/index.html">입장/);
  const description = readFileSync(result.prBody, 'utf8');
  assert.doesNotMatch(description, /lecturer@example/);
  await assert.rejects(apply(week), /--replace/);
  await apply(week, { replace: true });
});

test('templates written for a lesson are recommended first for that lesson', () => {
  const lesson = JSON.parse(readFileSync(new URL('../content/lessons/biostatistics/13-survival.json', import.meta.url), 'utf8'));
  const results = recommendTemplates(lesson, [...loadRTemplates().values()]);
  assert.deepEqual(results.slice(0, 2).map(item => item.id).sort(), ['bios-cox-model', 'bios-kaplan-meier']);
  assert.ok(results.slice(0, 2).every(item => item.forLesson));
  for (const template of loadRTemplates().values()) {
    for (const key of template.lessons ?? []) {
      assert.ok(readdirSync(new URL(`../content/lessons/${key.split('/')[0]}/`, import.meta.url)).includes(`${key.split('/')[1]}.json`), `${template.id}: ${key}`);
    }
  }
});
