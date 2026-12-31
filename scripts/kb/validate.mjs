// Checks the book chapters and practices before pages are built from them.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import katex from 'katex';
import { CHART_TYPES, chartSvg } from './chart.mjs';
import { MODELS, drawModel } from './models.mjs';
import { DIAGRAM_TYPES, diagramSvg } from './diagram.mjs';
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

// Figure kinds from review: what a cropped picture shows, which decides how it is rebuilt.
const FIGURE_KINDS = new Set(['formula', 'text', 'table', 'diagram', 'chart', 'screen', 'notice']);
const REBUILT = new Set(['tex', 'text', 'table', 'svg']);
const NODE_TYPES = new Set(['h3', 'h4', 'h5', 'p', 'list', 'table', 'code', 'formula', 'note', 'figure', 'diagram', 'chart', 'try']);
const CHECK_TYPES = new Set(['no-error', 'output-includes']);

export function checkChapter(chapter, root, where) {
  const problems = [];
  const say = text => problems.push(`${where}: ${text}`);
  for (const key of ['course', 'slug', 'week', 'title', 'status', 'mode', 'source', 'sections', 'updated']) if (chapter[key] === undefined) say(`${key}가 없습니다`);
  if (!['draft', 'reviewed'].includes(chapter.status)) say(`status는 draft 또는 reviewed입니다: ${chapter.status}`);
  if (!['verbatim', 'summary'].includes(chapter.mode)) say(`mode는 verbatim 또는 summary입니다: ${chapter.mode}`);
  if (chapter.source && !existsSync(join(root, 'lessons', chapter.source.dir, chapter.source.pdf))) say(`원본 PDF가 없습니다: lessons/${chapter.source.dir}/${chapter.source.pdf}`);
  if (chapter.front || chapter.back) say('front와 back은 쓰지 않습니다: 표지, 목차, 마무리 슬라이드는 자료집에 넣지 않습니다');
  // Every picture cropped from the chapter's slides is shown once.
  const shown = (chapter.sections ?? []).flatMap(section => section.body.filter(node => node.t === 'figure').map(node => node.src));
  const folder = join(root, 'kb/figures', chapter.source?.dir ?? '');
  const cropped = existsSync(folder) ? readdirSync(folder).map(name => `kb/figures/${chapter.source.dir}/${name}`) : [];
  const missing = cropped.filter(src => !shown.includes(src));
  if (missing.length) say(`보이지 않는 그림: ${missing.join(', ')}`);
  const twice = shown.filter((src, i) => shown.indexOf(src) !== i);
  if (twice.length) say(`두 번 보이는 그림: ${twice.join(', ')}`);
  const ids = new Set();
  for (const section of chapter.sections ?? []) {
    if (!/^[a-z][a-z0-9-]*$/.test(section.id ?? '')) say(`절 id 형식이 맞지 않습니다: ${section.id}`);
    if (ids.has(section.id)) say(`절 id가 겹칩니다: ${section.id}`);
    ids.add(section.id);
    if (!section.title) say(`${section.id}: 절 제목이 없습니다`);
    if (!Array.isArray(section.pages)) say(`${section.id}: pages가 없습니다`);
    for (const node of section.body ?? []) {
      if (!NODE_TYPES.has(node.t)) { say(`${section.id}: 알 수 없는 블록입니다: ${node.t}`); continue; }
      if (node.t === 'try') {
        if (!/^[a-z0-9-]+$/.test(node.id ?? '')) say(`${section.id}: R로 해보기에 id(소문자, 숫자, -)가 없습니다(${node.page}쪽)`);
        if (!node.code?.trim() || !node.answer?.trim()) say(`${section.id}: R로 해보기에 코드나 정답 결과가 없습니다: ${node.id}`);
        if (!node.checks?.length || node.checks.some(value => !node.answer?.includes(value))) say(`${section.id}: R로 해보기의 확인 값은 정답 결과에 있어야 합니다: ${node.id}`);
      }
      if (node.t === 'list' && !node.items?.every(item => typeof item.text === 'string')) say(`${section.id}: 목록 항목에 text가 없습니다`);
      if (node.t === 'table' && !(Array.isArray(node.rows) && node.rows.length >= 2)) say(`${section.id}: 표에 행이 둘 이상 있어야 합니다`);
      if (node.t === 'figure') {
        if (!node.src || !existsSync(join(root, node.src))) say(`${section.id}: 그림 파일이 없습니다: ${node.src ?? `${node.page}쪽`}`);
        if (!(node.width > 0 && node.height > 0)) say(`${section.id}: 그림 크기가 없습니다: ${node.src}`);
        if (node.kind !== undefined && !FIGURE_KINDS.has(node.kind)) say(`${section.id}: 알 수 없는 그림 종류입니다: ${node.kind} (${node.src})`);
        if (node.rebuilt !== undefined && !REBUILT.has(node.rebuilt)) say(`${section.id}: rebuilt는 ${[...REBUILT].join(', ')} 중 하나입니다: ${node.src}`);
        if (node.kind === 'formula' && node.rebuilt !== 'tex') say(`${section.id}: 수식 그림은 LaTeX로 대신합니다(rebuilt: "tex"): ${node.src}`);
        if (node.rebuilt === 'svg' && !section.body.some(other => ['diagram', 'chart'].includes(other.t) && other.page === node.page)) say(`${section.id}: 도식으로 다시 그렸다는 그림의 쪽에 도식 블록이 없습니다: ${node.src}`);
        if (['text', 'table'].includes(node.rebuilt) && !section.body.some(other => other.from === 'image' && other.t !== 'figure' && other.page === node.page)) say(`${section.id}: 글이나 표로 옮겼다는 그림의 쪽에 옮긴 블록(from: "image")이 없습니다: ${node.src}`);
        if (node.rebuilt === 'tex' && !section.body.some(other => other.t === 'formula' && other.tex && other.page === node.page)) say(`${section.id}: LaTeX로 대신한다는 그림의 쪽에 수식이 없습니다: ${node.src}`);
      } else if (node.t === 'chart' && node.interactive) {
        const model = MODELS[node.interactive.kind];
        if (!model) say(`${section.id}: 직접 조절하기 모델이 없습니다: ${node.interactive.kind}`);
        else if (JSON.stringify((({ spec, before }) => [spec, before])(drawModel(node.interactive.kind, node.interactive.params))) !== JSON.stringify([node.spec, node.before ?? []])) say(`${section.id}: 정적 그래프가 모델의 기본값과 다릅니다(${node.page}쪽)`);
      } else if (node.t === 'chart') {
        if (!CHART_TYPES.has(node.spec?.type)) say(`${section.id}: 그래프 종류가 없거나 맞지 않습니다(${node.page}쪽)`);
        else { try { chartSvg(node.spec); } catch (error) { say(`${section.id}: 그래프를 그릴 수 없습니다(${node.page}쪽): ${error.message}`); } }
      } else if (node.t === 'diagram') {
        if (!DIAGRAM_TYPES.has(node.spec?.type)) say(`${section.id}: 도식 종류가 없거나 맞지 않습니다(${node.page}쪽)`);
        else { try { diagramSvg(node.spec); } catch (error) { say(`${section.id}: 도식을 그릴 수 없습니다(${node.page}쪽): ${error.message}`); } }
      } else if (!['list', 'table', 'try'].includes(node.t) && typeof node.text !== 'string') say(`${section.id}: ${node.t}에 text가 없습니다`);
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
