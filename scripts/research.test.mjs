import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import publicationCatalog from '../publications-data.js';
import { renderIndex, renderStudy, studyIndex, validateStudy } from './research/format.mjs';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8').replace(/\r\n/g, '\n');
const exists = path => existsSync(new URL(path, root));
const sample = () => JSON.parse(read('content/research/electroacupuncture-cua-2020.json'));
const validate = (study, slug = study.slug) => validateStudy(study, { slug, catalog: publicationCatalog, exists });
const escape = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeRe = value => escape(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const unverified = value => typeof value === 'object' && value?.verified === false;
const verifyAll = value => unverified(value) ? value.text
  : Array.isArray(value) ? value.map(verifyAll)
  : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, verifyAll(item)]))
  : value;

test('every data file is valid and renders its committed page', () => {
  const slugs = readdirSync(new URL('content/research/', root)).filter(file => file.endsWith('.json')).map(file => file.slice(0, -5));
  assert.ok(slugs.length > 0);
  const studies = slugs.map(slug => JSON.parse(read(`content/research/${slug}.json`)));
  for (const study of studies) {
    assert.deepEqual(validate(study), [], study.slug);
    assert.equal(renderStudy(study, publicationCatalog, studies), read(`research/${study.slug}/index.html`), study.slug);
  }
  assert.equal(renderIndex(studies, publicationCatalog), read('research/index.html'));
  assert.deepEqual(JSON.parse(read('research/index.json')), studyIndex(studies, publicationCatalog));
});

test('the page shows every text from the data file', () => {
  const study = sample();
  const html = renderStudy(study, publicationCatalog);
  const values = [study.title, study.lead, ...Object.values(study.summary), study.question, study.importance,
    ...study.methods.flatMap(row => [row.label, row.value]), ...study.results.flatMap(row => [row.label, row.value]), ...study.limits,
    ...study.related.flatMap(item => [item.label, item.note ?? ''])];
  for (const value of values) {
    const text = typeof value === 'string' ? value : value.text;
    assert.ok(html.includes(escape(text)), text);
  }
  const todos = [...study.methods, ...study.results].map(row => row.value).filter(unverified);
  for (const value of todos) assert.match(html, new RegExp(`<td class="(num )?rs-todo">${escapeRe(value.text)}</td>`));
  for (const value of study.limits.filter(unverified)) assert.match(html, new RegExp(`<li class="rs-todo">${escapeRe(value.text)}</li>`));
  if (unverified(study.funding)) assert.match(html, /<p class="rs-cite rs-todo">연구비: /);
  else assert.match(html, /<p class="rs-cite">연구비: /);
  assert.match(html, /<i>Sustainability<\/i>\. 2020;12\(12\):5033\. <a href="https:\/\/doi\.org\/10\.3390\/su12125033"/);
  assert.match(html, /href="https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/29368636\/"[^>]*>임상시험 계획<\/a> · Trials, 2018\./);
  assert.match(html, /href="\.\.\/\.\.\/style\.css"/);
  assert.doesNotMatch(html, /<style|style="/);
});

test('draft pages carry the 검토 전 note and noindex; reviewed pages do not', () => {
  const draft = renderStudy(sample(), publicationCatalog);
  assert.match(draft, /<p class="rs-note">검토 전: /);
  assert.match(draft, /name="robots" content="noindex"/);

  const reviewed = verifyAll(sample());
  reviewed.status = 'reviewed';
  assert.deepEqual(validate(reviewed), []);
  const html = renderStudy(reviewed, publicationCatalog);
  assert.doesNotMatch(html, /검토 전|rs-todo|noindex/);
  assert.match(renderIndex([reviewed], publicationCatalog), /<li>\n {12}<a href="electroacupuncture-cua-2020\/index\.html">/);
});

test('the side menu lists every study and marks the current one', () => {
  const studies = [sample(), JSON.parse(read('content/research/knee-oa-acupuncture-markov-2023.json'))];
  const html = renderStudy(studies[0], publicationCatalog, studies);
  for (const study of studies) assert.ok(html.includes(`research/${study.slug}/index.html`), study.slug);
  assert.match(html, /class="nav-link active" href="\.\.\/\.\.\/research\/electroacupuncture-cua-2020\/index\.html" aria-current="page">전침 병행 비용효용분석</);
  assert.match(html, /<a href="\.\.\/\.\.\/index\.html#trial-based-evaluation">임상연구 병행 경제성평가<\/a>/);
});

test('validation reports each problem', () => {
  const cases = [
    [study => { study.slug = 'other'; }, /^slug:/],
    [study => { study.status = 'done'; }, /^status:/],
    [study => { study.status = 'reviewed'; }, /^status: reviewed인데/],
    [study => { delete study.lead; }, /^lead:/],
    [study => { study.question = { text: '질문', verified: true }; }, /^question:/],
    [study => { study.funding = { text: '', verified: false }; }, /^funding:/],
    [study => { delete study.summary.result; }, /^summary\.result:/],
    [study => { study.methods = []; }, /^methods:/],
    [study => { study.results[0].label = ''; }, /^results\[0\]\.label:/],
    [study => { study.limits = ['ok', 3]; }, /^limits:/],
    [study => { study.section = 'nowhere'; }, /^section:/],
    [study => { study.publication = { doi: '10.0000/missing' }; }, /^publication:/],
    [study => { study.publication = { title: 'x' }; }, /^publication:/],
    [study => { study.related[0].publication = { pmid: '1' }; }, /^related\[0\]\.publication:/],
    [study => { study.related[2].href = 'classes/missing/index.html'; }, /^related\[2\]\.href:/],
    [study => { study.related[2].href = '../outside.html'; }, /^related\[2\]\.href:/],
    [study => { study.related[2].href = 'http://example.com'; }, /^related\[2\]\.href:/],
  ];
  for (const [change, expected] of cases) {
    const study = sample();
    change(study);
    const errors = validate(study, 'electroacupuncture-cua-2020');
    assert.ok(errors.some(error => expected.test(error)), `${expected}: ${errors.join(' | ')}`);
  }
});

test('text is escaped in the page', () => {
  const study = sample();
  study.question = '<script>a & b</script>';
  assert.match(renderStudy(study, publicationCatalog), /<p>&lt;script&gt;a &amp; b&lt;\/script&gt;<\/p>/);
});
