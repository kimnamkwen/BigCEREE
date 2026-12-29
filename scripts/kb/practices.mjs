// Practices (content/practices/<course>/<id>.json) from the R cells of the
// lesson pages. The R code is moved as it is; nothing is written for it.
//   title, intro  the "실습 N." heading and the paragraph under it
//   requires      earlier practices of the lesson that must run first ("실습 1을 먼저 실행하세요")
//   env           the setup a lesson runs before its cells (content/practices/<course>/_env/<slug>.json):
//                 R setup code, CSV text bound to an R variable, files put in the working folder
//   widget        the calculator on the lesson page that goes with the practice, if any
// Checks are added afterwards by check-practices.mjs, which runs each practice in webR.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, writeJson, writeText } from '../lib/files.mjs';
import { lessonList } from './chapters.mjs';

// The book stands on its own: references to the slides ("원본 슬라이드 21쪽의",
// "# 원본 슬라이드 31쪽 예제") are left out of practice text and code comments.
const SLIDE_PHRASES = [
  /\(슬라이드의[^)]*\)/gu,
  /(?:원본\s*)?슬라이드\s*[\d–~-]+쪽의\s*(?:순서대로\s*)?/gu,
  /원본\s*슬라이드의\s*/gu,
];
export function withoutSlideReferences(text) {
  const sentences = text.split(/(?<=[.!?])\s+/u).map(sentence => SLIDE_PHRASES.reduce((out, pattern) => out.replace(pattern, ''), sentence).replace(/\s{2,}/g, ' ').trim());
  // A sentence still about the slides, or left as just "예제입니다.", says nothing on its own.
  return sentences.filter(sentence => sentence && !/슬라이드/u.test(sentence) && !/^예제입니다\.?$/u.test(sentence)).join(' ');
}

// Sentences the book page already says elsewhere: the data file (once at the top of the
// practices), how RStudio reads it (in the .R download) and which practice runs first
// (run automatically and shown on the card).
const SAID_ELSEWHERE = [
  /^실습 자료 vas\.csv는 수업용 합성/u,
  /^RStudio에서는 작업 폴더에 두고 read\.csv/u,
  /^실습 \d+(?:[과와,·\s]+\d+)?[을를] 먼저 실행하세요\.?$/u,
];
// Lists are written with commas rather than middle dots ("VAS · TTO · SG" -> "VAS, TTO, SG").
// A dot next to a Greek letter is multiplication ("β · 금액", "λ·E") and stays.
const GREEK = /[α-ωΑ-Ω]/u;
export const withCommas = text => text.replace(/(\S?)\s*·\s*(\S?)/gu, (match, before, after) => (GREEK.test(before) || GREEK.test(after) ? match : `${before}, ${after}`));

export function tidyIntro(text) {
  const sentences = withoutSlideReferences(text).split(/(?<=[.!?])\s+/u)
    .filter(sentence => sentence && !SAID_ELSEWHERE.some(pattern => pattern.test(sentence)))
    .map(sentence => sentence.replace(/원본에 없어 예시 값으로 정했습니다/u, '예시 값입니다')
      // Link text from the lesson page that is no longer a link.
      .replace(/\s*[,·]\s*CSV 내려받기(?:\s*[,·]\s*변수 설명)?/gu, ''));
  return withCommas(sentences.join(' '));
}
const withoutSlideComments = code => code.split('\n').map(line => line.replace(/\s*#\s*(?:원본\s*)?슬라이드[^\n]*$/u, '')).join('\n');

// Superscripts and subscripts carry meaning in formulas ("10<sup>−5</sup>", "R<sub>0</sub>"),
// so a practice note keeps those two tags and loses the rest.
const withScripts = html => plain(html.replace(/<(\/?)(sup|sub)>/g, '\uE000$1$2\uE001')).replace(/\uE000(\/?)(sup|sub)\uE001/g, '<$1$2>');
const plain = html => html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

// The setup and data a lesson page prepares for its R cells.
function lessonEnv(lesson, course, root) {
  const runtime = lesson.raw?.runtime ?? '';
  const setup = lesson.setupR ?? /const SETUP_R = `([\s\S]*?)`;/.exec(runtime)?.[1] ?? '';
  const env = { setup: setup.trim() === 'invisible(NULL)' ? '' : setup.trim(), bind: {}, files: [] };
  for (const [, variable, global] of runtime.matchAll(/globalEnv\.bind\("(\w+)", window\.(\w+)\)/g)) {
    const text = new RegExp(`(?:const|let|var)\\s+${global}\\s*=\\s*\`([\\s\\S]*?)\``).exec(lesson.pageScripts ?? '')?.[1];
    if (text === undefined) throw new Error(`${lesson.slug}: ${global} 자료를 찾지 못했습니다.`);
    const file = `content/practices/${course.id}/data/${lesson.slug}-${variable}.csv`;
    writeText(join(root, file), text.replace(/^\n/, ''));
    env.bind[variable] = file;
  }
  if (course.id === 'biostatistics') env.files.push({ path: 'vas.csv', src: 'lessons/bios-data/vas.csv' });
  return env;
}

// The R cells of a lesson with the heading and paragraph before each one.
function lessonCells(lesson) {
  const cells = [];
  let heading;
  let goal;
  let widget = false;
  for (const block of lesson.blocks) {
    if (block.t === 'html') {
      for (const part of block.html.split(/(?=<h[23][\s>])/)) {
        const h3 = /<h3 id="([^"]+)">([\s\S]*?)<\/h3>/.exec(part);
        if (/^<h2[\s>]/.test(part)) { heading = undefined; goal = undefined; widget = false; }
        if (h3) { heading = { id: h3[1], text: plain(h3[2]) }; goal = undefined; widget = false; }
        const paragraph = /<p>([\s\S]*?)<\/p>/.exec(h3 ? part.slice(h3.index + h3[0].length) : part);
        if (heading && !goal && paragraph) goal = withScripts(paragraph[1]);
        if (/class="widget"/.test(part)) widget = true;
      }
    }
    if (block.t === 'r') {
      cells.push({ block, heading, goal, widget });
      goal = undefined;
    }
  }
  return cells;
}

export function extractPractices(root) {
  const courses = readJson(join(root, 'content/courses.json'));
  const lines = [];
  const written = new Set();
  for (const entry of lessonList(root)) {
    const course = courses.find(item => item.id === entry.course);
    const lesson = readJson(join(root, 'content/lessons', entry.course, `${entry.slug}.json`));
    const cells = lessonCells(lesson);
    if (!cells.length) continue;
    writeJson(join(root, 'content/practices', course.id, '_env', `${entry.slug}.json`), lessonEnv(lesson, course, root));
    const script = existsSync(join(root, 'lessons', entry.dir, `${entry.dir}.R`)) ? `lessons/${entry.dir}/${entry.dir}.R` : undefined;
    cells.forEach(({ block, heading, goal, widget }, index) => {
      const id = `${entry.dir}-${index + 1}`;
      const path = join(root, 'content/practices', course.id, `${id}.json`);
      const previous = existsSync(path) ? readJson(path) : {};
      const title = withCommas(heading ? heading.text.replace(/^실습\s*\d*\.\s*/, '') : block.label.replace(/^R\s*·\s*/, ''));
      const requires = [...(goal ?? '').matchAll(/실습\s*(\d+)(?:[과와,·\s]+(\d+))?[을를]\s*먼저/g)]
        .flatMap(match => match.slice(1).filter(Boolean)).map(n => `${entry.dir}-${n}`).filter(other => other !== id);
      const practice = {
        id,
        course: course.id,
        chapters: [entry.slug],
        title,
        ...(goal && tidyIntro(goal) && { intro: tidyIntro(goal) }),
        ...(requires.length && { requires }),
        env: entry.slug,
        packages: block.pkgs ?? [],
        starter: { code: withoutSlideComments(block.code) },
        solutionVisible: true,
        ...(widget && heading && { widget: { href: `classes/${course.id}/${entry.slug}/present/index.html#${heading.id}` } }),
        ...(script && { script }),
        // Kept when the practices are made again: they come from running the code.
        checks: previous.checks ?? [],
        source: { lesson: entry.slug, cell: index + 1, ...(heading && { heading: heading.id }) },
        ...(previous.example && { example: previous.example }),
      };
      writeJson(path, practice);
      written.add(`${id}.json`);
    });
    lines.push(`${entry.dir}\t실습 ${cells.length}개${script ? `, ${script}` : ''}`);
  }
  // Practices whose lesson cell is gone.
  for (const course of courses) {
    const folder = join(root, 'content/practices', course.id);
    if (!existsSync(folder)) continue;
    for (const name of readdirSync(folder).filter(file => file.endsWith('.json') && !written.has(file))) lines.push(`${course.id}/${name}\t수업에 없는 실습입니다(지우거나 수업에 다시 넣으세요)`);
  }
  return lines;
}
