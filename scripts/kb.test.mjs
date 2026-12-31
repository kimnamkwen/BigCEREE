// node --test scripts/kb.test.mjs
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { convertChapter, convertChapters, isEdited, lessonList } from './kb/chapters.mjs';
import { boxKind, buildSite } from './kb/site.mjs';
import { chartSvg } from './kb/chart.mjs';
import { MODELS, drawModel } from './kb/models.mjs';
import { diagramSvg } from './kb/diagram.mjs';
import { placeFigures } from './kb/figures.mjs';
import { checkContent } from './kb/validate.mjs';
import { foreignText, pdfLines } from './kb/verbatim.mjs';
import { readJson, writeJson } from './lib/files.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

test('a chapter reads as headings and text, not a run of slides', async () => {
  const lesson = lessonList(root).find(item => item.dir === 'bios-08');
  const { sections } = await convertChapter(root, lesson);
  const first = sections[0];
  // The week title slide joins the first section instead of making its own.
  assert.equal(first.title, '가설검정 개요');
  assert.deepEqual(first.body.filter(node => node.t !== 'figure').slice(0, 3).map(node => [node.t, node.text]), [
    ['h3', '1. 가설 검정 개념'],
    ['h4', '1. 가설 종류'],
    ['h5', '1. 연구 가설'],
  ]);
  // A sub-heading repeated on every slide of a section is written once.
  const process = sections[1].body.filter(node => node.t === 'h3');
  assert.deepEqual(process.map(node => node.text), ['1. 가설 검정의 과정']);
  // Pictures are cropped out of the slides and follow the text of their page;
  // no slide is shown whole.
  const figures = sections.flatMap(section => section.body.filter(node => node.t === 'figure'));
  assert.ok(figures.length > 0 && figures.every(node => /^kb\/figures\/bios-08\/p\d{2}-\d+\.webp$/.test(node.src) && node.width > 0 && node.height > 0));
  for (const section of sections) {
    for (const figure of section.body.filter(node => node.t === 'figure')) {
      const at = section.body.indexOf(figure);
      assert.ok(at > section.body.findLastIndex(node => node.page === figure.page && node.t !== 'figure') || !section.body.some(node => node.page === figure.page && node.t !== 'figure'));
    }
  }
  // Lists that go on over a page break stay one list.
  const lists = first.body.filter(node => node.t === 'list');
  assert.ok(lists.every((list, i) => i === 0 || first.body[first.body.indexOf(list) - 1].t !== 'list'));
});

test('content passes its checks and the pages match it', () => {
  assert.deepEqual(checkContent(root), []);
  const stale = buildSite(root, { write: false }).filter(file => !file.same).map(file => file.path);
  assert.deepEqual(stale, []);
});

test('every chapter links only its own lecture', () => {
  for (const course of readJson(join(root, 'content/courses.json'))) {
    for (const slug of readdirSync(join(root, 'kb', course.id)).filter(name => /^\d\d-/.test(name))) {
      const week = slug.slice(0, 2);
      const html = readFileSync(join(root, 'kb', course.id, slug, 'index.html'), 'utf8');
      const targets = [...html.matchAll(/(?:href|src)="([^"]+)"|"(\.\.\/[^"]+)"/g)].map(match => match[1] ?? match[2]);
      for (const target of targets) {
        const asset = /lessons\/([a-z]+)-(\d\d)\//.exec(target);
        if (asset && asset[1] !== 'bios' && asset[1] !== course.asset) assert.fail(`${slug}: ${target}`);
        if (asset && asset[2] !== week && !target.includes('bios-data')) assert.fail(`${slug}: ${target}`);
        const lessonPage = /classes\/([^/]+)\/(\d\d)-/.exec(target);
        if (lessonPage) assert.deepEqual([lessonPage[1], lessonPage[2]], [course.id, week], `${slug}: ${target}`);
        const practice = /practice\/([a-z]+)-(\d\d)-\d+\//.exec(target);
        if (practice) assert.deepEqual([practice[1], practice[2]], [course.asset, week], `${slug}: ${target}`);
        const data = /content\/practices\/([^/]+)\/data\/(\d\d)-/.exec(target);
        if (data) assert.deepEqual([data[1], data[2]], [course.id, week], `${slug}: ${target}`);
      }
      for (const [, id] of html.matchAll(/data-practice="([^"]+)"/g)) assert.ok(id.replace(/^try-/, '').startsWith(`${course.asset}-${week}-`), `${slug}: ${id}`);
    }
  }
});

test('edited chapters use only text the converter found in the PDF', async () => {
  for (const lesson of lessonList(root).filter(item => item.pdf)) {
    const chapter = readJson(join(root, 'content/kb', lesson.course, `${lesson.slug}.json`));
    if (!chapter.edited) continue;
    assert.equal(chapter.mode, 'verbatim');
    assert.deepEqual(foreignText(chapter, await convertChapter(root, lesson), await pdfLines(root, lesson)), [], lesson.dir);
  }
});

test('a picture rebuilt as LaTeX shows only as a folded original while in review', () => {
  let rebuilt = 0;
  for (const lesson of lessonList(root).filter(item => item.pdf)) {
    const chapter = readJson(join(root, 'content/kb', lesson.course, `${lesson.slug}.json`));
    const html = readFileSync(join(root, 'kb', lesson.course, lesson.slug, 'index.html'), 'utf8');
    for (const node of chapter.sections.flatMap(section => section.body).filter(item => item.t === 'figure')) {
      if (node.kind === 'formula') assert.equal(node.rebuilt, 'tex', node.src);
      if (!node.rebuilt) continue;
      rebuilt++;
      const at = html.indexOf(node.src);
      if (chapter.status === 'draft') assert.ok(html.lastIndexOf('<details class="kb-source-figure">', at) > html.lastIndexOf('</details>', at), node.src);
      else assert.equal(at, -1, node.src);
    }
  }
  assert.ok(rebuilt >= 50);
});

test('diagrams redrawn from pictures keep their labels as text', () => {
  let count = 0;
  for (const lesson of lessonList(root).filter(item => item.pdf)) {
    const chapter = readJson(join(root, 'content/kb', lesson.course, `${lesson.slug}.json`));
    for (const section of chapter.sections) {
      for (const node of section.body.filter(item => item.t === 'diagram')) {
        count++;
        const svg = diagramSvg(node.spec);
        assert.match(svg, /^<svg /);
        const labels = JSON.stringify(node.spec).match(/"(?:label|edge)":"([^"\\]{3,})"/g)?.map(found => found.split('":"')[1].slice(0, -1).split('\\n')[0]) ?? [];
        for (const label of labels.slice(0, 5)) assert.ok(svg.includes(label.replace(/&/g, '&amp;')), `${lesson.dir} ${node.page}쪽: ${label}`);
      }
      for (const figure of section.body.filter(item => item.rebuilt === 'svg')) assert.ok(section.body.some(item => ['diagram', 'chart'].includes(item.t) && item.page === figure.page), figure.src);
    }
  }
  assert.ok(count >= 25);
});

test('formulas are typeset and keep their text', async () => {
  const { texHtml } = await import('./kb/site.mjs');
  assert.match(texHtml('\\frac{C_1 - C_0}{E_1 - E_0}', true), /class="katex-display"/);
  assert.match(texHtml('\\mu_1'), /<math/);
  for (const course of readJson(join(root, 'content/courses.json'))) {
    for (const name of readdirSync(join(root, 'content/kb', course.id))) {
      const chapter = readJson(join(root, 'content/kb', course.id, name));
      const nodes = chapter.sections.flatMap(section => section.body);
      const typeset = nodes.some(node => node.tex || node.math || node.items?.some(item => item.math));
      const html = readFileSync(join(root, 'kb', course.id, chapter.slug, 'index.html'), 'utf8');
      assert.equal(html.includes('katex/katex.min.css'), typeset, name);
      if (typeset) assert.match(html, /class="katex"/, name);
      // A formula taken from a slide image has no text of its own and says so.
      for (const node of nodes.filter(item => item.t === 'formula' && !item.text)) assert.equal(node.from, 'image', name);
    }
  }
});

test('divisions are written as fractions', async () => {
  const { slashToFrac } = await import('./kb/tex.mjs');
  assert.equal(slashToFrac('\\text{ICER} = (C_1-C_0)/(E_1-E_0)'), '\\text{ICER} = \\frac{C_1-C_0}{E_1-E_0}');
  assert.equal(slashToFrac('\\Delta C/\\Delta E'), '\\frac{\\Delta C}{\\Delta E}');
  assert.equal(slashToFrac('h(t) = f(t)/S(t)'), 'h(t) = \\frac{f(t)}{S(t)}');
  assert.equal(slashToFrac('\\text{SE}=\\sqrt{p(1-p)/n}'), '\\text{SE}=\\sqrt{\\frac{p(1-p)}{n}}');
  // A slash in a script or a name stays.
  for (const tex of ['z_{\\alpha/2}', 'e^{-(x-\\mu)/s}', '\\mathit{P/I\\ ratio}']) assert.equal(slashToFrac(tex), tex);
  for (const course of readJson(join(root, 'content/courses.json'))) {
    for (const name of readdirSync(join(root, 'content/kb', course.id))) {
      const chapter = readJson(join(root, 'content/kb', course.id, name));
      const texts = chapter.sections.flatMap(section => section.body.flatMap(node => [node.tex, ...(node.math ?? []).map(m => m.tex), ...(node.items ?? []).flatMap(item => (item.math ?? []).map(m => m.tex))])).filter(Boolean);
      for (const tex of texts) assert.equal(slashToFrac(tex), tex, `${name}: ${tex}`);
    }
  }
});

test('practice text and code do not point at the slides', () => {
  for (const course of readJson(join(root, 'content/courses.json'))) {
    const folder = join(root, 'content/practices', course.id);
    for (const name of readdirSync(folder).filter(file => file.endsWith('.json'))) {
      const practice = readJson(join(folder, name));
      assert.doesNotMatch(`${practice.intro ?? ''}\n${practice.starter.code}`, /슬라이드/, name);
    }
  }
});

test('practices keep the lesson code and say which practice must run first', () => {
  const needs = readJson(join(root, 'content/practices/biostatistics/bios-13-2.json'));
  assert.deepEqual(needs.requires, ['bios-13-1']);
  const lesson = readJson(join(root, 'content/lessons/biostatistics/13-survival.json'));
  const cells = lesson.blocks.filter(block => block.t === 'r');
  assert.equal(needs.starter.code, cells[1].code);
  assert.equal(needs.title, 'Kaplan-Meier와 log-rank 검정');
});

test('placing figures again keeps pieces cut out of a crop', () => {
  const chapter = { sections: [{ id: 's', pages: [1], body: [
    { t: 'figure', page: 1, src: 'kb/figures/x/p01-1.webp', kind: 'text', rebuilt: 'text' },
    { t: 'figure', page: 1, src: 'kb/figure-parts/x/p01-1-1.webp', partOf: 'kb/figures/x/p01-1.webp', kind: 'chart' },
  ] }] };
  const placed = placeFigures(chapter, { 1: [{ src: 'kb/figures/x/p01-1.webp', width: 10, height: 10 }] });
  assert.deepEqual(placed.sections[0].body.map(node => node.src), ['kb/figures/x/p01-1.webp', 'kb/figure-parts/x/p01-1-1.webp']);
  assert.equal(placed.sections[0].body[0].rebuilt, 'text');
});

test('placing figures again keeps each crop where it was', () => {
  const chapter = { sections: [{ id: 's', pages: [1], body: [
    { t: 'figure', page: 1, src: 'kb/figures/x/p01-1.webp', kind: 'screen' },
    { t: 'table', page: 1, rows: [['a'], ['b']], from: 'image' },
    { t: 'figure', page: 1, src: 'kb/figures/x/p01-2.webp', kind: 'table', rebuilt: 'table' },
  ] }] };
  const crops = { 1: [{ src: 'kb/figures/x/p01-1.webp', width: 1, height: 1 }, { src: 'kb/figures/x/p01-2.webp', width: 2, height: 2 }] };
  const body = placeFigures(chapter, crops).sections[0].body;
  assert.deepEqual(body.map(node => node.src ?? node.t), ['kb/figures/x/p01-1.webp', 'table', 'kb/figures/x/p01-2.webp']);
  assert.equal(body[2].width, 2);
});

test('every chapter ends with links to the chapters before and after it', () => {
  for (const course of readJson(join(root, 'content/courses.json'))) {
    const slugs = readdirSync(join(root, 'kb', course.id)).filter(name => /^\d\d-/.test(name)).sort();
    slugs.forEach((slug, i) => {
      const html = readFileSync(join(root, 'kb', course.id, slug, 'index.html'), 'utf8');
      const pager = /<nav class="kb-pager"[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1];
      assert.ok(pager, `${slug}: 이전/다음 장 링크가 없습니다`);
      const prev = /class="kb-prev" href="\.\.\/([^/]+)\/index\.html" data-week="(\d\d)"/.exec(pager);
      const next = /class="kb-next" href="\.\.\/([^/]+)\/index\.html" data-week="(\d\d)"/.exec(pager);
      assert.deepEqual(prev?.slice(1), i ? [slugs[i - 1], slugs[i - 1].slice(0, 2)] : undefined, `${slug}: 이전 장`);
      assert.deepEqual(next?.slice(1), i < slugs.length - 1 ? [slugs[i + 1], slugs[i + 1].slice(0, 2)] : undefined, `${slug}: 다음 장`);
    });
  }
});

test('every chapter has a contents list of its own sections beside the text', () => {
  for (const course of readJson(join(root, 'content/courses.json'))) {
    for (const file of readdirSync(join(root, 'content/kb', course.id)).filter(name => name.endsWith('.json'))) {
      const chapter = readJson(join(root, 'content/kb', course.id, file));
      const html = readFileSync(join(root, 'kb', course.id, file.replace(/\.json$/, ''), 'index.html'), 'utf8');
      const aside = /<aside class="kb-aside" aria-label="이 페이지">([\s\S]*?)<\/aside>/.exec(html)?.[1];
      assert.ok(aside, `${file}: 쪽 목차가 없습니다`);
      for (const section of chapter.sections) {
        assert.ok(aside.includes(`href="#${section.id}"`), `${file}: 쪽 목차에 ${section.id}가 없습니다`);
        assert.ok(html.includes(`<h2 id="${section.id}">`), `${file}: ${section.id} 제목이 없습니다`);
      }
    }
  }
});

test('example and caution headings open a guide box, definitions do not, and boxes close', () => {
  assert.equal(boxKind('1. 정의'), undefined);
  assert.equal(boxKind('2. 추정의 정의'), undefined);
  assert.equal(boxKind('3. 예제'), 'example');
  assert.equal(boxKind('7. 예제 (stat5_1)'), 'example');
  assert.equal(boxKind('2, 보기'), 'example');
  assert.equal(boxKind('Decision tree의 한계점'), 'caution');
  assert.equal(boxKind('2. 단점'), 'caution');
  assert.equal(boxKind('1. 개요'), undefined);
  assert.equal(boxKind('비용의 여러 정의 (Drummond 외, Box 4.3)'), undefined);
  for (const course of readJson(join(root, 'content/courses.json'))) {
    for (const slug of readdirSync(join(root, 'kb', course.id)).filter(name => /^\d\d-/.test(name))) {
      const html = readFileSync(join(root, 'kb', course.id, slug, 'index.html'), 'utf8');
      for (const section of html.split('<section class="kb-section"').slice(1)) {
        const body = section.split('</section>')[0];
        const opened = (body.match(/<div class="kb-box /g) ?? []).length;
        const lastOpen = body.lastIndexOf('<div class="kb-box ');
        assert.ok(!opened || body.indexOf('</div>', lastOpen) > lastOpen, `${slug}: 닫히지 않은 안내 상자`);
      }
    }
  }
});

test('charts a reader can change start from their model and match the slides', () => {
  const decision = MODELS.decision;
  const changes = decision.switches(decision.lines({ outbreak: 0.2, death: 0.3, encSpray: 0.001, encTest: 0.01, encNone: 0.02 }), 0.0118);
  assert.deepEqual(changes.map(c => c.p.toFixed(5)), ['0.00067', '0.00303']);
  const trace = MODELS.markov.trace({ wellDisease: 0.3, wellDead: 0.1, diseaseDead: 0.2, cycles: 6 });
  assert.deepEqual(trace[1].map(v => Math.round(v * 1000)), [600, 300, 100]);
  assert.deepEqual(trace[6].map(v => Math.round(v * 1000)), [47, 323, 630]);
  assert.equal(drawModel('power', { alpha: 0.05, effect: 0.28, n: 100, tails: 2, title: '' }).summary[0][1], '1.960');
  let charts = 0;
  for (const course of readJson(join(root, 'content/courses.json'))) {
    for (const file of readdirSync(join(root, 'content/kb', course.id)).filter(name => name.endsWith('.json'))) {
      const chapter = readJson(join(root, 'content/kb', course.id, file));
      for (const node of chapter.sections.flatMap(section => section.body)) {
        if (node.t !== 'chart' || !node.interactive) continue;
        charts++;
        const drawn = drawModel(node.interactive.kind, node.interactive.params);
        assert.deepEqual([node.spec, node.before ?? []], [drawn.spec, drawn.before], `${file}: ${node.spec.title}`);
        for (const control of MODELS[node.interactive.kind].controls) {
          const value = control.key.split('.').reduce((o, k) => o[k], node.interactive.params);
          if (control.type === 'select') assert.ok(control.options.some(([v]) => v === String(value)), `${file}: ${control.key} 기본값이 선택지에 없음`);
          else assert.ok(value >= control.min && value <= control.max, `${file}: ${control.key} 기본값이 범위 밖`);
        }
      }
    }
  }
  assert.equal(charts, 19);
  for (const name of ['chart.mjs', 'models.mjs']) assert.equal(readFileSync(join(root, 'kb/assets/viz', name), 'utf8'), readFileSync(join(root, 'scripts/kb', name), 'utf8'));
});

test('slide text above a crop goes before the page pictures, text below after the page', () => {
  const chapter = { sections: [{ id: 's', title: '절', pages: [1], body: [
    { t: 'p', page: 1, text: '앞쪽 글' },
    { t: 'table', page: 1, rows: [['a'], ['b']], from: 'image' },
    { t: 'figure', page: 1, src: 'kb/figures/x/p01-original.webp', kind: 'table', rebuilt: 'table' },
  ] }] };
  const line = (text, y) => ({ text, box: [0.05, y, 0.5, 0.04], size: 20 });
  const texts = { 1: [line('■ 소제목', 0.15), line('출처 줄', 0.92)] };
  const body = placeFigures(chapter, { 1: [{ src: 'kb/figures/x/p01-original.webp', width: 1, height: 1 }] }, texts, { 1: 0.3 }).sections[0].body;
  assert.deepEqual(body.map(node => node.text ?? node.t), ['앞쪽 글', '소제목', 'table', 'figure', '출처 줄']);
});

test('box plots and error bars draw as SVG', () => {
  const box = chartSvg({ type: 'box', y: [0, 10], groups: [{ name: 'a', min: 1, q1: 3, median: 5, q3: 7, max: 9 }] });
  assert.match(box, /<rect class="kb-ch-box"/);
  assert.match(box, /중앙값 5/);
  const line = chartSvg({ type: 'line', x: [0, 2], y: [0, 2], series: [{ name: 's', markers: true, points: [[1, 1, 0.5, 1.5]] }], polygons: [{ points: [[0, 0], [1, 1], [1, 0]] }], segments: [{ from: [0, 0], to: [1, 1], arrow: 'both' }] });
  assert.match(line, /kb-ch-err/);
  assert.match(line, /kb-ch-band/);
  assert.equal((line.match(/kb-ch-head/g) ?? []).length, 2);
});

test('an edited chapter is not overwritten by the converter', async () => {
  const work = mkdtempSync(join(tmpdir(), 'kb-'));
  try {
    for (const path of ['content/courses.json', 'content/lessons/index.json', 'lessons/bios-08']) cpSync(join(root, path), join(work, path), { recursive: true });
    const only = new Set(['biostatistics/08-hypothesis-testing']);
    await convertChapters(work, { only, date: '2026-01-01' });
    const path = join(work, 'content/kb/biostatistics/08-hypothesis-testing.json');
    const chapter = readJson(path);
    assert.equal(isEdited(chapter), false);
    chapter.sections[0].title = '가설검정의 개요';
    writeJson(path, chapter);
    const [line] = await convertChapters(work, { only, date: '2026-01-02' });
    assert.match(line, /고친 장/);
    assert.equal(readJson(path).sections[0].title, '가설검정의 개요');
    await convertChapters(work, { only, force: true, date: '2026-01-03' });
    assert.equal(readJson(path).sections[0].title, '가설검정 개요');
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
