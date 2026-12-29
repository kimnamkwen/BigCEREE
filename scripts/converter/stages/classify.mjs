// Page title and page kind.
//   cover, agenda, divider, content, code, figure, references, end, empty
import { normalize } from '../text.mjs';

const AGENDA = /^(?:강의)?(?:목차|차례|순서|contents|tableofcontents|outline|agenda)$/;
const END = /q\s*&\s*a|감사합니다|thank\s*you|질문\s*(?:있|받)/i;
const REFERENCES = /^(?:참고\s*문헌|참고\s*자료|references?|bibliography)$/i;
export const R_LINE = /<-|library\(|function\s*\([\w.,\s=]*\)\s*\{|read\.(?:csv|table)\(|summary\(|t\.test\(|\blm\(|glm\(|ggplot\(|data\.frame\(|%>%|\bc\(\s*\d/;

// A code line: R syntax, or a fixed-width line without Hangul that has code marks (=, braces, $, #) or
// starts with a console prompt (". " in Stata, "> " in R). Korean fonts are often marked
// fixed-width, so fixed width alone is not enough.
export const isCodeLine = item => R_LINE.test(item.text)
  || (item.mono && !/[가-힣]/u.test(item.text) && (/[={}<>$#]/.test(item.text) || /^[.>]\s/.test(item.text)));

// The largest line in the top part of the page, joined with a second title line of the same size.
export function pageTitle(items) {
  const top = items.filter(item => item.box[1] < 0.35);
  const pool = top.length ? top : items;
  const max = Math.max(0, ...pool.map(item => item.size));
  const sizes = items.map(item => item.size).sort((a, b) => a - b);
  const median = sizes[Math.floor(sizes.length / 2)] ?? 0;
  // Without a top line, a page of one or two lines (a divider) or a clearly larger line has a title.
  if (!top.length && items.length > 2 && max < median * 1.2) return undefined;
  const first = pool.find(item => item.size >= max * 0.92);
  if (!first) return undefined;
  const next = items[items.indexOf(first) + 1];
  const joined = next && next.size >= max * 0.92 && next.box[1] - (first.box[1] + first.size) < first.size * 0.8 && next.box[1] < 0.35;
  return { items: joined ? [first, next] : [first], text: joined ? `${first.text} ${next.text}` : first.text, size: max };
}

export function classify(ir) {
  const sizes = ir.pages.flatMap(page => page.items.map(item => item.size)).sort((a, b) => a - b);
  const median = sizes[Math.floor(sizes.length / 2)] ?? 0;
  const pages = ir.pages.map(page => {
    const title = pageTitle(page.items);
    const rest = page.items.filter(item => !title?.items.includes(item));
    const text = page.items.map(item => item.text).join(' ');
    const codeLines = rest.filter(isCodeLine).length;
    let kind;
    let score = 0.9;
    if (!page.items.length) kind = 'empty';
    else if (title && AGENDA.test(normalize(title.text))) kind = 'agenda';
    else if (page.items.length <= 6 && END.test(text)) kind = 'end';
    else if (title && REFERENCES.test(title.text.replace(/^[\s■□▶►●◆◇•·▪○\-–\d.]+/u, '').trim())) kind = 'references';
    else if (page.n === 1 && page.items.length <= 8) kind = 'cover';
    else if (rest.length && codeLines >= Math.max(2, rest.length * 0.3)) kind = 'code';
    else if (rest.length === 0 && title) { kind = 'divider'; if (title.size < median * 1.3) score = 0.6; }
    else kind = 'content';
    if (kind === 'content' && !title) score = 0.5;
    return { ...page, title: title?.text ?? '', titleItems: (title?.items ?? []).map(item => item.id), kind, kindScore: score };
  });
  return { ...ir, pages, medianSize: median };
}
