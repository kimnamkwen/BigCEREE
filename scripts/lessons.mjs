// Lesson pages from data files.
//   node scripts/lessons.mjs import [course/slug ...]  page HTML -> content/lessons/<course>/<slug>.json
//   node scripts/lessons.mjs build  [course/slug ...]  content/lessons -> page HTML
//   node scripts/lessons.mjs check                     every data file renders its committed page unchanged
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson, readText, writeJson, writeText } from './lib/files.mjs';
import { parseLesson, renderLesson } from './lessons/format.mjs';
import { getRTemplate, loadRTemplates } from './lessons/r-template-store.mjs';
import { fillTemplate } from './lessons/r-templates.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pagePath = (course, slug) => join(root, 'classes', course, slug, 'present', 'index.html');
const dataDir = join(root, 'content', 'lessons');
const dataPath = (course, slug) => join(dataDir, course, `${slug}.json`);
const byKey = (a, b) => a.join('/').localeCompare(b.join('/'));
const subfolders = dir => readdirSync(dir, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name);

function listPages() {
  return subfolders(join(root, 'classes'))
    .flatMap(course => subfolders(join(root, 'classes', course)).map(slug => [course, slug]))
    .filter(([course, slug]) => existsSync(pagePath(course, slug)))
    .sort(byKey);
}

function listData() {
  if (!existsSync(dataDir)) return [];
  return subfolders(dataDir)
    .flatMap(course => readdirSync(join(dataDir, course)).filter(file => file.endsWith('.json')).map(file => [course, file.slice(0, -5)]))
    .sort(byKey);
}

function selected(args, all) {
  if (!args.length) return all;
  return args.map(arg => {
    const [course, slug] = arg.split('/');
    if (!course || !slug) throw new Error(`과목/주차 형식으로 적어 주세요: ${arg}`);
    return [course, slug];
  });
}

function readLesson(course, slug) {
  const lesson = readJson(dataPath(course, slug));
  if (lesson.course !== course || lesson.slug !== slug) throw new Error(`${course}/${slug}: 파일 이름과 course·slug가 다릅니다.`);
  return lesson;
}

// A page keeps only the R code. When the code still matches the template that
// the data file used, keep the template choice instead of the plain code.
function keepTemplates(lesson, previous) {
  const before = previous?.blocks.filter(block => block.t === 'r') ?? [];
  let index = 0;
  lesson.blocks = lesson.blocks.map(block => {
    if (block.t !== 'r') return block;
    const old = before[index++];
    if (!old?.template || old.label !== block.label) return block;
    return fillTemplate(getRTemplate(old.template), old.values) === block.code ? old : block;
  });
  return lesson;
}

// Lists for the administration demo (admin/lessons/), which cannot read folders.
function indexes() {
  return new Map([
    [join(dataDir, 'index.json'), listData().map(([course, slug]) => ({ course, slug, title: readLesson(course, slug).heading?.title ?? slug }))],
    [join(root, 'content', 'r-templates', 'index.json'), [...loadRTemplates().keys()]],
  ]);
}

const asJson = value => JSON.stringify(value, null, 2) + '\n';

function importPages(args) {
  for (const [course, slug] of selected(args, listPages())) {
    const html = readText(pagePath(course, slug));
    const previous = existsSync(dataPath(course, slug)) ? readLesson(course, slug) : undefined;
    const lesson = keepTemplates(parseLesson(html, { course, slug }), previous);
    if (renderLesson(lesson) !== html) throw new Error(`${course}/${slug}: 가져온 데이터로 같은 페이지를 만들 수 없습니다.`);
    writeJson(dataPath(course, slug), lesson);
    console.log(`${course}/${slug}${lesson.raw ? ` (원래 글 그대로: ${Object.keys(lesson.raw).join(', ')})` : ''}`);
  }
}

function buildPages(args) {
  for (const [course, slug] of selected(args, listData())) {
    writeText(pagePath(course, slug), renderLesson(readLesson(course, slug)));
    console.log(`만듦 ${course}/${slug}`);
  }
}

function checkPages() {
  const lessons = listData();
  const failures = lessons.filter(([course, slug]) => {
    const path = pagePath(course, slug);
    return !existsSync(path) || renderLesson(readLesson(course, slug)) !== readText(path);
  }).map(key => key.join('/'));
  for (const [path, value] of indexes()) {
    if (!existsSync(path) || readText(path) !== asJson(value)) failures.push(path.slice(root.length + 1));
  }
  if (failures.length) throw new Error(`데이터와 다른 파일: ${failures.join(', ')}\n실행: node scripts/lessons.mjs build`);
  console.log(`수업 페이지와 데이터가 같습니다: ${lessons.length}개`);
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === 'import') importPages(args);
  else if (command === 'build') buildPages(args);
  else if (command === 'check') checkPages();
  else throw new Error('사용법: node scripts/lessons.mjs import|build|check [과목/주차 ...]');
  if (command !== 'check') for (const [path, value] of indexes()) writeText(path, asJson(value));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
