// Checks that an edited chapter uses only text from the converter's version
// (blocks read off pictures, marked `from: "image"`, are left to people):
// every heading, paragraph, list item and table cell (spaces ignored) must be
// found in the converted text of the same chapter, read in order. A table cell
// rebuilt from lines that interleaved several cells only needs each of its words.
//   node scripts/kb/verbatim.mjs <chapter.json> [<converted.json>]
// Without a second file the chapter is converted again from its PDF.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { readPdf } from '../converter/adapters/pdf.mjs';
import { convertChapter, lessonList } from './chapters.mjs';

// Every text line of the PDF, so a line the converter dropped (a heading, a number,
// the end of a wrapped sentence) can still be restored from the source.
export async function pdfLines(root, lesson) {
  const ir = await readPdf(new Uint8Array(readFileSync(join(root, 'lessons', lesson.dir, lesson.pdf))));
  // Each line, and each page's lines run together (a sentence that wraps over lines).
  return ir.pages.flatMap(page => [...page.items.map(item => item.text), page.items.map(item => item.text).join('')]);
}

const squeeze = text => String(text).replace(/\s+/g, '');
// Blocks marked `from: "image"` were read off a picture on the slide, and blocks
// marked `from: "original"` come from the lecture's original slides (kept out of
// the repository); there is no public text to check them against, so people do.
export const texts = chapter => chapter.sections.flatMap(section => [section.title, ...section.body.filter(node => node.from !== 'image' && node.from !== 'original').flatMap((node) => {
  if (node.t === 'list') return node.items.map(item => item.text);
  if (node.t === 'table') return node.rows.flat();
  return node.text === undefined ? [] : [node.text];
})]).filter(text => squeeze(text));

export function foreignText(edited, original, sourceLines = []) {
  const stream = squeeze(texts(original).join('')) + '\u0000' + squeeze(sourceLines.join('\u0000'));
  const cells = new Set(edited.sections.flatMap(section => section.body.filter(node => node.t === 'table').flatMap(node => node.rows.flat())));
  return texts(edited).filter(text => (cells.has(text)
    ? !text.split(/\s+/).filter(Boolean).every(word => stream.includes(word))
    : !stream.split('\u0000').some(part => part.includes(squeeze(text)))));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [file, base] = process.argv.slice(2);
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const edited = JSON.parse(readFileSync(file, 'utf8'));
  const lesson = lessonList(root).find(item => item.course === edited.course && item.slug === edited.slug);
  const original = base ? JSON.parse(readFileSync(base, 'utf8')) : await convertChapter(root, lesson);
  const foreign = foreignText(edited, original, await pdfLines(root, lesson));
  for (const text of foreign) console.log(`원본에 없는 글: ${text}`);
  console.log(foreign.length ? `${foreign.length}개` : '원본 글만 썼습니다.');
  process.exitCode = foreign.length ? 1 : 0;
}
