// Runs the converter on the public PDFs in lessons/ and compares the result
// with the lessons people made (content/lessons). Sections are compared by
// where they start, because people often renamed or translated slide titles.
//   boundary   lesson sections (with slides) whose first page is a converter section start (±1)
//   named      lesson sections whose name matches a converter h2 or h3
//   placed     of the named ones, those the converter put on the right pages (±1)
//   sections   converter sections per lesson section (1 = same granularity)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateLesson } from '../lessons/validate.mjs';
import { convertPdf } from './index.mjs';
import { matches } from './text.mjs';

function lessonSections(lesson) {
  const sections = [];
  let current;
  for (const block of lesson.blocks) {
    if (block.t === 'html') {
      for (const match of block.html.matchAll(/<h2 id="([^"]+)">([^<]+)<\/h2>/g)) {
        current = { id: match[1], label: match[2].replace(/^\d+\.\s*/, ''), ranges: [] };
        sections.push(current);
      }
    }
    if (block.t === 'slides' && current) current.ranges.push([block.from, block.to]);
  }
  return sections.filter(section => section.ranges.length);
}

export async function evaluate(root) {
  const courses = JSON.parse(readFileSync(join(root, 'content/courses.json'), 'utf8'));
  const rows = [];
  for (const course of courses) {
    for (const file of readdirSync(join(root, 'content/lessons', course.id)).sort()) {
      const lesson = JSON.parse(readFileSync(join(root, 'content/lessons', course.id, file), 'utf8'));
      const week = lesson.slug.slice(0, 2);
      const dir = join(root, 'lessons', `${course.asset}-${week}`);
      const pdf = existsSync(dir) && readdirSync(dir).find(name => name.endsWith('.pdf'));
      if (!pdf) continue;
      const result = await convertPdf(readFileSync(join(dir, pdf)), { week: Number(week), file: pdf });
      const produced = result.outline.sections;
      const starts = produced.map(section => section.range[0]);
      const headings = produced.flatMap(section => [
        { title: section.title, range: section.range },
        ...section.groups.filter(group => group.title).map(group => ({ title: group.title, range: [group.pages[0].n, group.pages.at(-1).n] })),
      ]);
      const expected = lessonSections(lesson);
      let boundary = 0;
      let named = 0;
      let placed = 0;
      for (const section of expected) {
        const first = section.ranges[0][0];
        if (starts.some(start => Math.abs(start - first) <= 1)) boundary++;
        const heading = headings.find(item => matches(section.label, item.title));
        if (heading) {
          named++;
          if (section.ranges.some(([from, to]) => heading.range[0] <= to + 1 && heading.range[1] >= from - 1)) placed++;
        }
      }
      const draft = {
        course: course.id, slug: lesson.slug, pageTitle: lesson.pageTitle, heading: lesson.heading,
        assets: { dir: `${course.asset}-${week}`, pdf, totalPages: 0, totalSlides: result.report.pages.total },
        toc: result.toc, blocks: result.blocks,
      };
      rows.push({
        id: `${course.asset}-${week}`,
        pages: result.report.pages.total,
        basis: result.report.basis,
        expected: expected.length,
        produced: produced.length,
        boundary,
        named,
        placed,
        valid: validateLesson(draft).length === 0,
        checkFirst: result.report.checkFirst.length,
      });
    }
  }
  const sum = key => rows.reduce((total, row) => total + row[key], 0);
  const totals = {
    lessons: rows.length,
    expected: sum('expected'),
    boundary: sum('boundary'),
    named: sum('named'),
    placed: sum('placed'),
    produced: sum('produced'),
    valid: rows.filter(row => row.valid).length,
  };
  totals.boundaryRate = totals.boundary / totals.expected;
  totals.placedRate = totals.named ? totals.placed / totals.named : 0;
  totals.granularity = totals.produced / totals.expected;
  return { rows, totals };
}
