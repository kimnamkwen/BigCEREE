// Book chapters (content/kb/<course>/<slug>.json) from the public lesson PDFs
// in lessons/<asset>-NN/, made by the converter without a language model.
//
// A chapter someone has edited is not overwritten: its sections no longer match
// the digest written when it was generated. `force` replaces it anyway.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { toBook, bookStats } from '../converter/book.mjs';
import { readPdf } from '../converter/adapters/pdf.mjs';
import { classify } from '../converter/stages/classify.mjs';
import { clean } from '../converter/stages/clean.mjs';
import { outline } from '../converter/stages/outline.mjs';
import { readJson, writeJson } from '../lib/files.mjs';

export const digest = sections => createHash('sha256').update(JSON.stringify(sections)).digest('hex').slice(0, 16);

export const isEdited = chapter => digest(chapter.sections) !== chapter.generated?.digest;

// Lessons in the order of content/lessons/index.json, with their PDF if there is one.
export function lessonList(root) {
  const courses = readJson(join(root, 'content/courses.json'));
  const index = readJson(join(root, 'content/lessons/index.json'));
  return index.map((entry) => {
    const course = courses.find(item => item.id === entry.course);
    const week = entry.slug.slice(0, 2);
    const dir = `${course.asset}-${week}`;
    const folder = join(root, 'lessons', dir);
    const pdf = existsSync(folder) ? readdirSync(folder).find(name => name.endsWith('.pdf')) : undefined;
    return { ...entry, week: Number(week), dir, pdf, title: entry.title.replace(/^\d+\.\s*/, '') };
  });
}

export async function convertChapter(root, lesson) {
  const bytes = new Uint8Array(readFileSync(join(root, 'lessons', lesson.dir, lesson.pdf)));
  const ir = classify(clean(await readPdf(bytes)));
  const sections = toBook(outline(ir, { week: lesson.week }));
  return { sections, pages: ir.pages.length };
}

// Writes every chapter. Returns one line per lesson for the command output.
export async function convertChapters(root, { force = false, only, date = new Date().toISOString().slice(0, 10) } = {}) {
  const lines = [];
  for (const lesson of lessonList(root)) {
    if (only && !only.has(`${lesson.course}/${lesson.slug}`) && !only.has(lesson.course)) continue;
    if (!lesson.pdf) { lines.push(`${lesson.dir}\t건너뜀: 공개 PDF가 없습니다`); continue; }
    const path = join(root, 'content/kb', lesson.course, `${lesson.slug}.json`);
    const previous = existsSync(path) ? readJson(path) : undefined;
    if (previous && isEdited(previous) && !force) { lines.push(`${lesson.dir}\t건너뜀: 사람이 고친 장입니다(--force로 덮어씀)`); continue; }
    const { sections, pages } = await convertChapter(root, lesson);
    const sum = digest(sections);
    const same = previous?.generated?.digest === sum;
    const chapter = {
      course: lesson.course,
      slug: lesson.slug,
      week: lesson.week,
      title: lesson.title,
      status: 'draft',
      mode: 'verbatim',
      source: { dir: lesson.dir, pdf: lesson.pdf, pages },
      sections,
      generated: { by: 'converter', date: same ? previous.generated.date : date, digest: sum },
      updated: same ? previous.updated : date,
    };
    writeJson(path, chapter);
    const stats = bookStats(sections);
    lines.push(`${lesson.dir}\t${same ? '그대로' : '새로 씀'}\t절 ${stats.sections}, 제목 ${stats.headings}, 그림 ${stats.figures}, 표 ${stats.tables}, 코드 ${stats.code}, 반복 줄 ${stats.repeatedLines}`);
  }
  return lines;
}
