// Lesson pages from data files.
//   node scripts/lessons.mjs import [course/slug ...]  page HTML -> content/lessons/<course>/<slug>.json
//   node scripts/lessons.mjs build  [course/slug ...]  content/lessons -> page HTML
//   node scripts/lessons.mjs check                     every data file renders its committed page unchanged
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fillTemplate } from './class-materials/r-templates.mjs';
import { loadRTemplates, parseLesson, renderLesson } from './lessons/format.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pagePath = (course, slug) => join(root, 'classes', course, slug, 'present', 'index.html');
const dataPath = (course, slug) => join(root, 'content', 'lessons', course, `${slug}.json`);

function listPages() {
  const pages = [];
  for (const course of readdirSync(join(root, 'classes'), { withFileTypes: true })) {
    if (!course.isDirectory()) continue;
    for (const slug of readdirSync(join(root, 'classes', course.name), { withFileTypes: true })) {
      if (slug.isDirectory() && existsSync(pagePath(course.name, slug.name))) pages.push([course.name, slug.name]);
    }
  }
  return pages.sort((a, b) => a.join('/').localeCompare(b.join('/')));
}

function listData() {
  const dir = join(root, 'content', 'lessons');
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).flatMap(course => readdirSync(join(dir, course))
    .filter(file => file.endsWith('.json')).map(file => [course, file.slice(0, -5)]))
    .sort((a, b) => a.join('/').localeCompare(b.join('/')));
}

function selected(args, all) {
  if (!args.length) return all;
  return args.map(arg => {
    const [course, slug] = arg.split('/');
    if (!course || !slug) throw new Error(`Expected course/slug: ${arg}`);
    return [course, slug];
  });
}

const readText = path => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');

// Keep the line endings the file already uses in this checkout.
function writeText(path, text) {
  const crlf = existsSync(path) && readFileSync(path, 'utf8').includes('\r\n');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, crlf ? text.replace(/\n/g, '\r\n') : text);
}

function readLesson(course, slug) {
  const lesson = JSON.parse(readFileSync(dataPath(course, slug), 'utf8'));
  if (lesson.course !== course || lesson.slug !== slug) throw new Error(`${course}/${slug}: course or slug does not match the file name`);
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
    const code = fillTemplate(loadRTemplates().get(old.template), old.values);
    return code === block.code ? old : block;
  });
  return lesson;
}

// Lists for the administration demo (admin/lessons/), which cannot read folders.
function indexes() {
  return {
    [join(root, 'content', 'lessons', 'index.json')]: listData().map(([course, slug]) => {
      const lesson = readLesson(course, slug);
      return { course, slug, title: lesson.heading?.title ?? slug };
    }),
    [join(root, 'content', 'r-templates', 'index.json')]: [...loadRTemplates().keys()],
  };
}

function writeIndexes() {
  for (const [path, value] of Object.entries(indexes())) writeText(path, JSON.stringify(value, null, 2) + '\n');
}

const [command, ...args] = process.argv.slice(2);
if (command === 'import') {
  for (const [course, slug] of selected(args, listPages())) {
    const html = readText(pagePath(course, slug));
    const lesson = keepTemplates(parseLesson(html, { course, slug }), existsSync(dataPath(course, slug)) ? readLesson(course, slug) : undefined);
    if (renderLesson(lesson) !== html) throw new Error(`${course}/${slug}: the imported data does not reproduce the page`);
    writeText(dataPath(course, slug), JSON.stringify(lesson, null, 2) + '\n');
    console.log(`${course}/${slug}${lesson.raw ? ` (kept as written: ${Object.keys(lesson.raw).join(', ')})` : ''}`);
  }
  writeIndexes();
} else if (command === 'build') {
  for (const [course, slug] of selected(args, listData())) {
    writeText(pagePath(course, slug), renderLesson(readLesson(course, slug)));
    console.log(`built ${course}/${slug}`);
  }
  writeIndexes();
} else if (command === 'check') {
  const failures = [];
  const lessons = listData();
  for (const [course, slug] of lessons) {
    const path = pagePath(course, slug);
    if (!existsSync(path) || renderLesson(readLesson(course, slug)) !== readText(path)) failures.push(`${course}/${slug}`);
  }
  for (const [path, value] of Object.entries(indexes())) {
    if (!existsSync(path) || readText(path) !== JSON.stringify(value, null, 2) + '\n') failures.push(path.slice(root.length + 1));
  }
  if (failures.length) {
    console.error(`Pages differ from their data files: ${failures.join(', ')}\nRun: node scripts/lessons.mjs build`);
    process.exitCode = 1;
  } else {
    console.log(`Lesson pages match their data files: ${lessons.length}.`);
  }
} else {
  console.error('Usage: node scripts/lessons.mjs import|build|check [course/slug ...]');
  process.exitCode = 1;
}
