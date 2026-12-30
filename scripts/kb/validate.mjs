// Checks the book chapters and practices before pages are built from them.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import katex from 'katex';
import { readJson } from '../lib/files.mjs';

function texProblem(tex) {
  try { katex.renderToString(tex, { throwOnError: true, strict: 'ignore' }); return ''; } catch (error) { return error.message.split('\n')[0]; }
}
// Inline formulas name a piece of their text; the piece has to be there and the LaTeX has to parse.
function mathProblems(text, math, say) {
  if (math === undefined) return;
  if (!Array.isArray(math)) { say('math는 목록이어야 합니다'); return; }
  for (const entry of math) {
    if (!entry.text || !String(text).includes(entry.text)) say(`수식 자리가 글에 없습니다: ${entry.text}`);
    const problem = typeof entry.tex === 'string' ? texProblem(entry.tex) : 'tex가 없습니다';
    if (problem) say(`LaTeX 오류(${entry.text}): ${problem}`);
  }
}

const NODE_TYPES = new Set(['h3', 'h4', 'h5', 'p', 'list', 'table', 'code', 'formula', 'note', 'figure']);
const CHECK_TYPES = new Set(['no-error', 'output-includes']);
const pad = n => String(n).padStart(2, '0');

export function checkChapter(chapter, root, where) {
  const problems = [];
  const say = text => problems.push(`${where}: ${text}`);
  for (const key of ['course', 'slug', 'week', 'title', 'status', 'mode', 'source', 'sections', 'updated']) if (chapter[key] === undefined) say(`${key}가 없습니다`);
  if (!['draft', 'reviewed'].includes(chapter.status)) say(`status는 draft 또는 reviewed입니다: ${chapter.status}`);
  if (!['verbatim', 'summary'].includes(chapter.mode)) say(`mode는 verbatim 또는 summary입니다: ${chapter.mode}`);
  if (chapter.source && !existsSync(join(root, 'lessons', chapter.source.dir, chapter.source.pdf))) say(`원본 PDF가 없습니다: lessons/${chapter.source.dir}/${chapter.source.pdf}`);
  for (const key of ['front', 'back']) {
    for (const page of chapter[key] ?? []) {
      if (!(Number.isInteger(page) && page >= 1 && page <= chapter.source.pages)) say(`${key}: 쪽 번호가 범위 밖입니다: ${page}`);
      else if (!existsSync(join(root, 'lessons', chapter.source.dir, `original-p${pad(page)}.webp`))) say(`${key}: 쪽 이미지가 없습니다: ${page}쪽`);
    }
  }
  // Every page of the PDF is shown once as its image.
  const shown = [...(chapter.front ?? []), ...(chapter.back ?? []), ...(chapter.sections ?? []).flatMap(section => section.body.filter(node => node.t === 'figure').map(node => node.page))];
  const missing = [];
  for (let page = 1; page <= (chapter.source?.pages ?? 0); page++) if (!shown.includes(page)) missing.push(page);
  if (missing.length) say(`쪽 이미지가 빠진 쪽: ${missing.join(', ')}`);
  const ids = new Set();
  for (const section of chapter.sections ?? []) {
    if (!/^[a-z][a-z0-9-]*$/.test(section.id ?? '')) say(`절 id 형식이 맞지 않습니다: ${section.id}`);
    if (ids.has(section.id)) say(`절 id가 겹칩니다: ${section.id}`);
    ids.add(section.id);
    if (!section.title) say(`${section.id}: 절 제목이 없습니다`);
    if (!Array.isArray(section.pages)) say(`${section.id}: pages가 없습니다`);
    for (const node of section.body ?? []) {
      if (!NODE_TYPES.has(node.t)) { say(`${section.id}: 알 수 없는 블록입니다: ${node.t}`); continue; }
      if (node.t === 'list' && !node.items?.every(item => typeof item.text === 'string')) say(`${section.id}: 목록 항목에 text가 없습니다`);
      if (node.t === 'table' && !(Array.isArray(node.rows) && node.rows.length >= 2)) say(`${section.id}: 표에 행이 둘 이상 있어야 합니다`);
      if (node.t === 'figure') {
        const image = join(root, 'lessons', chapter.source.dir, `original-p${pad(node.page)}.webp`);
        if (!existsSync(image)) say(`${section.id}: 쪽 이미지가 없습니다: ${node.page}쪽`);
      } else if (!['list', 'table'].includes(node.t) && typeof node.text !== 'string') say(`${section.id}: ${node.t}에 text가 없습니다`);
      if (node.tex !== undefined) {
        if (node.t !== 'formula') say(`${section.id}: tex는 formula에만 둡니다`);
        const problem = texProblem(node.tex);
        if (problem) say(`${section.id}: LaTeX 오류(${node.page}쪽): ${problem}`);
      }
      if (node.t === 'formula' && !node.text && !(node.tex && node.from === 'image')) say(`${section.id}: 글 없는 수식은 tex와 from: "image"가 있어야 합니다`);
      if (node.t !== 'figure') mathProblems(node.t === 'table' ? node.rows.flat().join('\n') : node.text, node.math, text => say(`${section.id}: ${text}`));
      for (const item of node.items ?? []) mathProblems(item.text, item.math, text => say(`${section.id}: ${text}`));
      if (node.page !== undefined && !(Number.isInteger(node.page) && node.page >= 1 && node.page <= chapter.source.pages)) say(`${section.id}: 쪽 번호가 범위 밖입니다: ${node.page}`);
    }
  }
  return problems;
}

export function checkPractice(practice, root, where, { ids, chapters }) {
  const problems = [];
  const say = text => problems.push(`${where}: ${text}`);
  if (`${practice.id}.json` !== where.split('/').at(-1)) say('id와 파일 이름이 다릅니다');
  for (const key of ['id', 'course', 'chapters', 'title', 'env', 'packages', 'starter', 'checks']) if (practice[key] === undefined) say(`${key}가 없습니다`);
  if (typeof practice.starter?.code !== 'string') say('starter.code가 없습니다');
  if (!practice.checks?.length) say('확인 조건(checks)이 없습니다');
  for (const check of practice.checks ?? []) {
    if (!CHECK_TYPES.has(check.type)) say(`알 수 없는 확인 조건입니다: ${check.type}`);
    if (check.type === 'output-includes' && !check.value) say('output-includes에 value가 없습니다');
  }
  for (const slug of practice.chapters ?? []) if (!chapters.has(`${practice.course}/${slug}`)) say(`없는 수업입니다: ${slug}`);
  for (const id of practice.requires ?? []) if (!ids.has(id)) say(`먼저 실행할 실습이 없습니다: ${id}`);
  const envPath = join(root, 'content/practices', practice.course, '_env', `${practice.env}.json`);
  if (!existsSync(envPath)) say(`실행 환경 파일이 없습니다: ${practice.env}`);
  else {
    const env = readJson(envPath);
    for (const file of Object.values(env.bind ?? {})) if (!existsSync(join(root, file))) say(`자료가 없습니다: ${file}`);
    for (const file of env.files ?? []) if (!existsSync(join(root, file.src))) say(`자료가 없습니다: ${file.src}`);
  }
  if (practice.widget && !existsSync(join(root, practice.widget.href.split('#')[0]))) say(`계산기 페이지가 없습니다: ${practice.widget.href}`);
  if (practice.script && !existsSync(join(root, practice.script))) say(`스크립트가 없습니다: ${practice.script}`);
  return problems;
}

export function checkContent(root) {
  const problems = [];
  const courses = readJson(join(root, 'content/courses.json'));
  const lessons = new Set(readJson(join(root, 'content/lessons/index.json')).map(entry => `${entry.course}/${entry.slug}`));
  const practices = [];
  for (const course of courses) {
    const kbFolder = join(root, 'content/kb', course.id);
    for (const name of existsSync(kbFolder) ? readdirSync(kbFolder).filter(file => file.endsWith('.json')) : []) {
      const where = `content/kb/${course.id}/${name}`;
      const chapter = readJson(join(kbFolder, name));
      if (`${chapter.slug}.json` !== name || chapter.course !== course.id) problems.push(`${where}: course·slug가 파일 위치와 다릅니다`);
      if (!lessons.has(`${course.id}/${chapter.slug}`)) problems.push(`${where}: content/lessons에 없는 수업입니다`);
      problems.push(...checkChapter(chapter, root, where));
    }
    const practiceFolder = join(root, 'content/practices', course.id);
    for (const name of existsSync(practiceFolder) ? readdirSync(practiceFolder).filter(file => file.endsWith('.json')) : []) {
      practices.push({ where: `content/practices/${course.id}/${name}`, practice: readJson(join(practiceFolder, name)) });
    }
  }
  const ids = new Set(practices.map(({ practice }) => practice.id));
  for (const { where, practice } of practices) problems.push(...checkPractice(practice, root, where, { ids, chapters: lessons }));
  return problems;
}
