// Sections (h2) and sub-sections (h3) from page titles.
// Section starts come from, in order of preference:
//   agenda   agenda-page items that match page titles
//   number   numbered titles ("■ 2. ...", "Ⅱ. ...") changing number
//   divider  pages with only a large title
//   title    runs of pages with the same title
// Pages without a title stay with the page before them.
import { cleanTitle, matches, normalize, numbered, sameTitle } from '../text.mjs';

const OUTSIDE = new Set(['cover', 'agenda', 'end']);

function agendaItems(pages) {
  return pages.filter(page => page.kind === 'agenda')
    .flatMap(page => page.items.filter(item => !page.titleItems.includes(item.id)).map(item => item.text))
    .map(text => text.trim())
    .filter(text => normalize(text).length >= 2);
}

// The first numbered title, numbered with the week ("8. 가설검정 개요" in week 8) and followed by
// a different "1." title, is the lesson title rather than a section.
function isWeekTitle(page, pages, week) {
  const first = pages.find(other => numbered(other.title));
  if (!week || first !== page || page.n > 6 || numbered(page.title).number !== week) return false;
  const next = pages.find(other => other.n > page.n && numbered(other.title));
  return numbered(next?.title)?.number === 1 && normalize(numbered(next.title).text) !== normalize(numbered(page.title).text);
}

function startsFromAgenda(body, items) {
  const starts = new Map();
  let from = 0;
  for (const text of items) {
    const index = body.findIndex((page, i) => i >= from && page.title && matches(text, page.title));
    if (index >= 0) { starts.set(index, cleanTitle(text)); from = index + 1; }
  }
  return starts.size >= 2 ? starts : undefined;
}

function startsFromNumbers(body) {
  const titled = body.filter(page => page.title);
  const withNumber = titled.filter(page => numbered(page.title));
  if (withNumber.length < 2 || withNumber.length < titled.length * 0.3) return undefined;
  const starts = new Map();
  let current;
  body.forEach((page, index) => {
    const parsed = numbered(page.title);
    if (!parsed) return;
    // A section starts where the number changes; the same number with another title stays in it.
    if (current && current.number === parsed.number) return;
    current = { number: parsed.number };
    starts.set(index, cleanTitle(page.title));
  });
  return starts.size >= 2 ? starts : undefined;
}

function startsFromDividers(body) {
  const starts = new Map();
  body.forEach((page, index) => { if (page.kind === 'divider') starts.set(index, cleanTitle(page.title)); });
  return starts.size >= 2 ? starts : undefined;
}

function startsFromTitles(body) {
  const starts = new Map();
  let previous;
  body.forEach((page, index) => {
    if (!page.title) return;
    if (previous === undefined || !sameTitle(previous, page.title)) starts.set(index, cleanTitle(page.title));
    previous = page.title;
  });
  return starts;
}

export function outline(ir, { week } = {}) {
  const pages = ir.pages.map(page => (isWeekTitle(page, ir.pages, week) ? { ...page, kind: 'cover', kindScore: 0.7 } : page));
  const firstBody = pages.findIndex(page => !OUTSIDE.has(page.kind) && page.kind !== 'empty');
  const body = pages.filter((page, index) => index >= firstBody && firstBody >= 0 && !OUTSIDE.has(page.kind));
  const items = agendaItems(pages);
  let basis = 'agenda';
  let starts = startsFromAgenda(body, items);
  if (!starts) { basis = 'number'; starts = startsFromNumbers(body); }
  if (!starts) { basis = 'divider'; starts = startsFromDividers(body); }
  if (!starts) { basis = 'title'; starts = startsFromTitles(body); }
  // Pages before the first start: their own section if the first has a title, else part of the next section.
  if (!starts.has(0) && body.length) {
    const first = Math.min(...starts.keys());
    if (body[0].title) starts.set(0, cleanTitle(body[0].title));
    else if (Number.isFinite(first)) { starts.set(0, starts.get(first)); starts.delete(first); }
    else starts.set(0, '들어가며');
  }

  const sections = [];
  body.forEach((page, index) => {
    if (starts.has(index)) sections.push({ title: starts.get(index), basis, pages: [] });
    sections.at(-1).pages.push(page);
  });
  // Sub-sections: runs of the same title inside a section, when that title differs from the section's.
  for (const section of sections) {
    section.groups = [];
    for (const page of section.pages) {
      const title = page.title ? cleanTitle(page.title) : '';
      const group = section.groups.at(-1);
      if (group && (!title || sameTitle(group.title || section.title, title))) group.pages.push(page);
      else section.groups.push({ title: sameTitle(section.title, title) ? '' : title, pages: [page] });
    }
    section.range = [section.pages[0].n, section.pages.at(-1).n];
  }
  const inBody = new Set(body.map(page => page.n));
  const unmapped = pages.filter(page => !inBody.has(page.n)).map(page => ({ n: page.n, kind: page.kind }));
  return { pages, sections, unmapped, basis, agenda: items };
}
