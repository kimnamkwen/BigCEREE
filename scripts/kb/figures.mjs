// Figures for the book: every picture drawn on a lesson slide, cropped out of a
// high-resolution render of its page and saved as kb/figures/<dir>/pNN-K.webp.
// The book shows these pictures, not whole slides.
// A page replaced for the public PDF is one picture of a whole slide, mostly
// with a notice ('교재 참조' and where the original came from); from it the book
// keeps the notice and what is drawn under it (or, with no notice, what is under
// the slide title), marked `replaced: true` so it can be rebuilt as text later.
// When the lecture's original slides are at
// .materials/<course>/<NN>/source/original.pdf (not in the repository), a
// replaced page is cropped from the matching original slide instead, from where
// its notice begins, and marked `original: true`.
// Left out: a picture drawn in the same place on three or more pages (a slide
// title or decoration drawn as an image).
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cropBoxes, cropOriginal, cropReplaced, imageBoxes, splitReplaced } from '../converter/figures.mjs';
import { readPdf } from '../converter/adapters/pdf.mjs';
import { joinWrapped } from '../converter/text.mjs';

const pad = n => String(n).padStart(2, '0');
const WHOLE_SLIDE = 0.85;
const REPEATED = 3;
// Crops come from a render 1600px wide and are shown at half size, so a figure
// keeps the size it had on a slide about 800px wide.
const RENDER_WIDTH = 1600;

async function pageWords(pdf) {
  const pages = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const content = await (await pdf.getPage(n)).getTextContent();
    pages.push(new Set(content.items.flatMap(item => item.str.split(/\s+/)).filter(word => word.length > 1)));
  }
  return pages;
}

// Public page number -> original page number. Pages with text are matched by
// shared words; a replaced page (no text) follows the page before it.
export function mapPages(publicWords, originalWords) {
  const map = {};
  let last = { n: 0, m: 0 };
  publicWords.forEach((words, i) => {
    const n = i + 1;
    const expected = last.m + (n - last.n);
    if (words.size >= 3) {
      const score = (other) => {
        let shared = 0;
        for (const word of words) if (other.has(word)) shared++;
        return shared / Math.max(words.size, other.size);
      };
      let best = { m: 0, score: 0 };
      originalWords.forEach((other, j) => { const value = score(other); if (value > best.score) best = { m: j + 1, score: value }; });
      // A slide repeated in the lecture (an agenda page) matches several pages:
      // keep the one in order when it scores nearly as well.
      const inOrder = originalWords[expected - 1] ? score(originalWords[expected - 1]) : 0;
      if (inOrder >= 0.5 && inOrder >= best.score - 0.1) best = { m: expected, score: inOrder };
      if (best.score >= 0.5) { map[n] = best.m; last = { n, m: best.m }; return; }
    }
    const m = expected;
    if (m >= 1 && m <= originalWords.length) map[n] = m;
  });
  return map;
}

// Returns { byPage: { [page]: [{ src, width, height, replaced? }] }, replaced: [page], texts: { [page]: [line] } }.
// `texts` are the lines of an original slide still visible on its replaced page,
// `tops` where the crop of what the replaced page withheld begins (a fraction of the page).
// With `write`, also renders the crops into kb/figures/<dir>. A replaced page's
// crop needs a render to find, so without `write` it gets no figure.
// Pages whose pictures stay out of the book at the author's request: the
// questionnaire of a study marked confidential (economic evaluation 7, p67-68).
const LEFT_OUT = { 'econ-07': [67, 68] };

export async function extractFigures(root, lesson, { write = false } = {}) {
  const { getDocument, OPS, VerbosityLevel } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: new Uint8Array(readFileSync(join(root, 'lessons', lesson.dir, lesson.pdf))), isEvalSupported: false, useSystemFonts: true, verbosity: VerbosityLevel.ERRORS });
  const folder = join(root, 'kb/figures', lesson.dir);
  const found = {};
  const replaced = [];
  const byPage = {};
  const texts = {};
  const tops = {};
  const originalPath = join(root, '.materials', lesson.course, pad(lesson.week), 'source', 'original.pdf');
  const originalTask = write && existsSync(originalPath) ? getDocument({ data: new Uint8Array(readFileSync(originalPath)), isEvalSupported: false, useSystemFonts: true, verbosity: VerbosityLevel.ERRORS }) : null;
  try {
    const pdf = await task.promise;
    const original = originalTask ? await originalTask.promise : null;
    const toOriginal = original ? mapPages(await pageWords(pdf), await pageWords(original)) : {};
    const originalLines = original ? (await readPdf(new Uint8Array(readFileSync(originalPath)))).pages : [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const hasText = (await page.getTextContent()).items.some(item => item.str.trim());
      const boxes = await imageBoxes(page, OPS);
      const whole = !hasText && boxes.some(box => box[2] * box[3] > WHOLE_SLIDE);
      if (whole) replaced.push(n);
      const { width, height } = page.getViewport({ scale: 1 });
      found[n] = { boxes: whole ? [] : boxes, ratio: height / width };
      page.cleanup();
    }
    const places = {};
    for (const { boxes } of Object.values(found)) for (const box of boxes) places[box.join()] = (places[box.join()] ?? 0) + 1;
    if (write) { rmSync(folder, { recursive: true, force: true }); mkdirSync(folder, { recursive: true }); }
    for (const [n, { boxes: all, ratio }] of Object.entries(found)) {
      if (LEFT_OUT[lesson.dir]?.includes(Number(n))) continue;
      // Top to bottom, then left to right: the order a reader meets them on the slide.
      const boxes = all.filter(box => places[box.join()] < REPEATED).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
      if (replaced.includes(Number(n))) {
        if (!write) continue;
        const rest = await cropReplaced(await pdf.getPage(Number(n)), { width: RENDER_WIDTH, quality: 82 });
        if (!rest) continue;
        if (toOriginal[n]) {
          const page = await original.getPage(toOriginal[n]);
          // The slide title (top) and page number (bottom right) are not part of the
          // content; a line near the bottom edge still is.
          const pageNumber = item => item.box[0] > 0.85 && item.box[1] > 0.88 && /^\d+$/.test(item.text.trim());
          const items = originalLines[toOriginal[n] - 1]?.items ?? [];
          const lines = items.filter(item => item.box[1] > 0.1 && !pageNumber(item));
          const numbers = items.filter(pageNumber).map(item => item.box);
          const split = await splitReplaced(page, await pdf.getPage(Number(n)), lines);
          if (split.kept.length) texts[n] = split.kept;
          if (split.top !== null) tops[n] = split.top;
          const back = split.top === null ? null : await cropOriginal(page, split.top, { width: RENDER_WIDTH, quality: 82, blank: [...split.kept.map(line => line.box), ...numbers] });
          if (split.top === null) continue;
          if (back) {
            const { width, height } = page.getViewport({ scale: 1 });
            const src = `kb/figures/${lesson.dir}/p${pad(Number(n))}-original.webp`;
            writeFileSync(join(root, src), back.webp);
            byPage[n] = [{ src, width: Math.round(back.box[2] * RENDER_WIDTH / 2), height: Math.round(back.box[3] * RENDER_WIDTH * (height / width) / 2), original: true }];
            continue;
          }
        }
        const src = `kb/figures/${lesson.dir}/p${pad(Number(n))}-replaced.webp`;
        writeFileSync(join(root, src), rest.webp);
        byPage[n] = [{ src, width: Math.round(rest.box[2] * RENDER_WIDTH / 2), height: Math.round(rest.box[3] * RENDER_WIDTH * ratio / 2), replaced: true }];
        continue;
      }
      if (!boxes.length) continue;
      const crops = write ? await cropBoxes(await pdf.getPage(Number(n)), boxes, { width: RENDER_WIDTH, quality: 82 }) : [];
      byPage[n] = boxes.map((box, k) => {
        const src = `kb/figures/${lesson.dir}/p${pad(Number(n))}-${k + 1}.webp`;
        if (write) writeFileSync(join(root, src), crops[k].webp);
        return { src, width: Math.round(box[2] * RENDER_WIDTH / 2), height: Math.round(box[3] * RENDER_WIDTH * ratio / 2) };
      });
    }
  } finally {
    await task.destroy();
    await originalTask?.destroy();
  }
  return { byPage, replaced, texts, tops };
}

// Puts a page's figures where its old page figure stood (after the text taken
// from that page), or after that page's last block. Front and back matter (the
// cover, contents and closing slides) is not part of the book.
const squeeze = text => String(text).replace(/[\s·•■\-]/g, '');
const BULLET = /^[-•▪◦]\s*/;
const STARTS = /^([-•▪◦■]|[①-⑳]|\d+[.)]|[가나다라마바사아자차카타파하][.)]\s|\(\d+\))/;

// Blocks for the lines of an original slide that its replaced page still shows:
// a ■ line is a subheading, a numbered line a smaller one, a dash line a list
// item, and a line that does not start like that continues the one before.
export function replacedBlocks(lines, page) {
  const joined = [];
  for (const line of lines) {
    const text = line.text.trim();
    if (!text) continue;
    const last = joined.at(-1);
    // A wrapped line: close below the last one, in the same type size, not starting a new item.
    if (last && !STARTS.test(text) && Math.abs(line.box[1] - last.bottom) < line.box[3] * 1.2 && Math.abs(line.size - last.size) < last.size * 0.1) { last.text = joinWrapped(last.text, text); last.bottom = line.box[1] + line.box[3]; continue; }
    joined.push({ text, bottom: line.box[1] + line.box[3], size: line.size });
  }
  const blocks = [];
  for (const { text } of joined) {
    if (text.startsWith('■')) blocks.push({ t: 'h3', text: text.replace(/^■\s*/, ''), page, from: 'original' });
    else if (/^\d+[.)]\s/.test(text) && text.length < 60) blocks.push({ t: 'h4', text, page, from: 'original' });
    else if (BULLET.test(text)) {
      const last = blocks.at(-1);
      if (last?.t === 'list') last.items.push({ text: text.replace(BULLET, '') });
      else blocks.push({ t: 'list', items: [{ text: text.replace(BULLET, '') }], page, from: 'original' });
    } else blocks.push({ t: 'p', text, page, from: 'original' });
  }
  return blocks;
}

// A figure's `kind` and `rebuilt` (set by review, not by the converter) stay
// with its crop when the figures are placed again. `texts` (lines of original
// slides still visible on replaced pages) go where they stand on the slide: the
// lines above the crop (`tops`) before the page's pictures and what rebuilds them,
// the lines below after the page; text the page already holds is skipped.
export function placeFigures(chapter, byPage, texts = {}, tops = {}) {
  const placed = new Set();
  const kept = {};
  for (const section of chapter.sections) {
    for (const node of section.body) {
      if (node.t === 'figure' && node.src) kept[node.src] = Object.fromEntries(['kind', 'rebuilt'].filter(key => node[key] !== undefined).map(key => [key, node[key]]));
    }
  }
  const withKept = figure => ({ ...figure, ...kept[figure.src] });
  const sections = chapter.sections.map((section) => {
    const placedSrc = new Set();
    const body = section.body.flatMap((node) => {
      // A piece cut out of a crop (`partOf`) is not a page picture: leave it.
      if (node.t !== 'figure' || node.partOf) return [node];
      const crops = byPage[node.page] ?? [];
      // A crop that is already in the chapter stays where it is (it may sit next
      // to the text or table that rebuilt it); a crop that no longer exists goes.
      const same = crops.find(figure => figure.src === node.src);
      if (same) { placedSrc.add(same.src); placed.add(node.page); return [{ t: 'figure', page: node.page, ...withKept(same) }]; }
      if (node.src && !node.src.startsWith('kb/figures/')) return [node];
      if (placed.has(node.page) || !crops.length || crops.some(figure => section.body.some(other => other.src === figure.src))) return [];
      placed.add(node.page);
      return crops.map((figure) => { placedSrc.add(figure.src); return { t: 'figure', page: node.page, ...withKept(figure) }; });
    });
    // Crops new to a page that already had some: after that page's last figure.
    for (const page of section.pages) {
      const missing = (byPage[page] ?? []).filter(figure => !placedSrc.has(figure.src));
      if (!missing.length || !placed.has(page)) continue;
      const at = body.findLastIndex(node => node.t === 'figure' && node.page === page) + 1;
      body.splice(at, 0, ...missing.map((figure) => { placedSrc.add(figure.src); return { t: 'figure', page, ...withKept(figure) }; }));
    }
    for (const page of section.pages) {
      if (placed.has(page) || !byPage[page]) continue;
      placed.add(page);
      const lastOfPage = body.findLastIndex(node => node.page === page);
      const nextPage = body.findIndex(node => node.page > page);
      const at = lastOfPage >= 0 ? lastOfPage + 1 : nextPage >= 0 ? nextPage : body.length;
      body.splice(at, 0, ...byPage[page].map(figure => ({ t: 'figure', page, ...withKept(figure) })));
    }
    for (const page of section.pages) {
      if (!texts[page]) continue;
      const present = squeeze(body.filter(node => node.page === page && node.t !== 'figure').map(node => [node.text, ...(node.items ?? []).map(item => item.text), ...(node.rows ?? []).flat()].join(' ')).join(' '));
      const top = tops[page] ?? Infinity;
      const above = texts[page].filter(line => line.box[1] < top); const below = texts[page].filter(line => line.box[1] >= top);
      const keep = (block) => {
        const all = squeeze([block.text, ...(block.items ?? []).map(item => item.text)].join(' '));
        // Skip what is already there, and a subheading equal to the one before.
        if (all && present.includes(all)) return false;
        // A subheading repeated on every slide of a section: the section title or an earlier subheading.
        const bare = text => squeeze(String(text ?? '').replace(/^\s*\(?\d{1,2}[.)]\s*/, ''));
        if (/^h[345]$/.test(block.t) && [section.title, ...body.filter(node => /^h[345]$/.test(node.t) && node.page <= page).map(node => node.text)].some(text => bare(text) === bare(block.text))) return false;
        return true;
      };
      const before = replacedBlocks(above, page).filter(keep); const after = replacedBlocks(below, page).filter(keep);
      // Pictures of the page and the blocks read off them (from: 'image', charts, diagrams).
      const first = body.findIndex(node => node.page === page && (node.t === 'figure' || node.from === 'image'));
      if (before.length) body.splice(first >= 0 ? first : body.findLastIndex(node => node.page <= page) + 1, 0, ...before);
      if (after.length) body.splice(body.findLastIndex(node => node.page <= page) + 1, 0, ...after);
    }
    return { ...section, body };
  });
  const { front, back, ...rest } = chapter;
  return { ...rest, sections };
}

// Deletes crops the chapter does not show (pictures on the cover, contents and
// closing slides).
export function removeUnshown(root, chapter) {
  const folder = join(root, 'kb/figures', chapter.source.dir);
  if (!existsSync(folder)) return [];
  const shown = new Set(chapter.sections.flatMap(section => section.body.filter(node => node.t === 'figure').map(node => node.src)));
  const removed = readdirSync(folder).map(name => `kb/figures/${chapter.source.dir}/${name}`).filter(src => !shown.has(src));
  for (const src of removed) rmSync(join(root, src));
  return removed;
}
