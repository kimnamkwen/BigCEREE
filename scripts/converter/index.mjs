// Lesson PDF -> lesson draft, without a language model (docs/specs/converter.md).
//   readPdf -> clean -> classify -> outline -> render, then a report of what to check first.
// Every stage takes the document IR and returns a new one; none of them invents text.
import { readPdf } from './adapters/pdf.mjs';
import { classify } from './stages/classify.mjs';
import { clean } from './stages/clean.mjs';
import { outline } from './stages/outline.mjs';
import { render } from './render.mjs';

export async function convertPdf(bytes, { week, file = 'source.pdf', date = new Date().toISOString().slice(0, 10) } = {}) {
  const ir = classify(clean(await readPdf(bytes)));
  const result = outline(ir, { week });
  const { toc, blocks, sections } = render(result);
  const kb = {
    status: 'draft',
    mode: 'verbatim',
    summary: result.sections.map(section => section.title).join(' · '),
    sources: [{ file, pages: `1-${ir.pages.length}` }],
    sections,
    updated: date,
  };
  return { toc, blocks, kb, report: report(ir, result), outline: result };
}

function report(ir, result) {
  const kinds = {};
  for (const page of result.pages) kinds[page.kind] = (kinds[page.kind] ?? 0) + 1;
  const sectionPages = new Set(result.sections.flatMap(section => section.pages.map(page => page.n)));
  const checkFirst = [];
  for (const page of result.pages) {
    if (page.kind === 'empty') checkFirst.push({ page: page.n, reason: '글자 정보가 없는 쪽입니다(OCR 전).' });
    else if (page.kindScore < 0.7) checkFirst.push({ page: page.n, reason: `쪽 종류(${page.kind}) 판단이 애매합니다.` });
    else if (page.kind === 'content' && !page.title) checkFirst.push({ page: page.n, reason: '제목을 찾지 못했습니다.' });
  }
  return {
    pages: { total: ir.pages.length, ...kinds },
    basis: result.basis,
    agenda: result.agenda,
    sections: result.sections.map(section => ({ title: section.title, pages: section.range })),
    unmapped: result.unmapped.filter(page => !sectionPages.has(page.n)),
    removedLines: ir.removed,
    checkFirst,
  };
}
