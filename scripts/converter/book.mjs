// Outline -> book chapter (content/kb/<course>/<slug>.json), the knowledge-base
// form of a lesson: sections with a flat list of typed nodes, every node
// carrying the source page it came from. Only text from the PDF is used.
//
// Slides repeat their structure from page to page ("1. 개요" on every page of a
// section, "1. CUA vs. CEA" on each page that continues it). Here a repeated
// heading is written once and the pages under it are joined, so a section reads
// as one text instead of a run of slides. A page with a picture on it (or no
// text at all) is shown as its page image after its text.
import { pageBlocks } from './stages/blocks.mjs';
import { cleanTitle, normalize, numbered, sameTitle, similarity } from './text.mjs';

// Stricter than sameTitle: "1. 1종 오류" and "2. 2종 오류" differ by their numbers,
// "가설 검정 개념" and "가설검정 개요" by one word.
const sameHeading = (a, b) => {
  const x = numbered(a);
  const y = numbered(b);
  if (x && y && x.number !== y.number) return false;
  const p = normalize(a);
  const q = normalize(b);
  return Boolean(p && q) && (p === q || similarity(p, q) >= 0.9);
};

// "1. 가설 종류", "Ⅱ. 효용": a short numbered line that opens a topic.
const MAX_TOPIC = 60;
// "(1) Length of follow-up" numbers topics the same way.
const topicNumber = (text) => {
  if (!text || text.length > MAX_TOPIC) return undefined;
  const bracketed = /^\((\d{1,2})\)\s*(.+)$/u.exec(text);
  const parsed = bracketed ? { number: Number(bracketed[1]), text: bracketed[2] } : numbered(text);
  return parsed && parsed.text ? parsed : undefined;
};

function sectionId(title, index, used) {
  const words = title.toLowerCase().match(/[a-z][a-z0-9]*/g) ?? [];
  let id = words.join('-').slice(0, 40).replace(/-+$/, '');
  if (id.length < 3) id = `section-${index + 1}`;
  let unique = id;
  for (let n = 2; used.has(unique); n++) unique = `${id}-${n}`;
  used.add(unique);
  return unique;
}

// A section made only of a divider page, followed by a section with the same title,
// is the same section (a title slide before its pages).
function mergeDividers(sections) {
  const out = [];
  for (const section of sections) {
    const previous = out.at(-1);
    if (previous && previous.pages.every(page => page.kind === 'divider') && sameTitle(previous.title, section.title)) {
      out[out.length - 1] = { ...section, pages: [...previous.pages, ...section.pages], groups: [{ title: '', pages: previous.pages }, ...section.groups] };
    } else {
      out.push(section);
    }
  }
  return out;
}

class SectionWriter {
  constructor(section) {
    this.section = section;
    this.nodes = [];
    this.h3 = undefined;     // current sub-section title
    this.topics = [];        // numbered topics under it: [{ number, text }]
  }

  push(node) {
    const last = this.nodes.at(-1);
    // A list that goes on over the next page stays one list.
    if (node.t === 'list' && last?.t === 'list') { last.items.push(...node.items); return; }
    this.nodes.push(node);
  }

  lastIsHeading() {
    return ['h3', 'h4', 'h5'].includes(this.nodes.at(-1)?.t);
  }

  heading(text, page, base) {
    if (base === 3) {
      if (this.h3 && sameHeading(this.h3, text)) return;        // continued on this page
      if (sameHeading(this.section.title, text)) return;        // repeats the section title
      this.h3 = text;
      this.topics = [];
      this.push({ t: 'h3', text, page });
    } else {
      this.topic(topicNumber(text)?.number ?? 0, text, page, base);
    }
  }

  // Numbered topics nest by their numbers: "1." right after a heading goes one level
  // deeper, otherwise a topic follows the level whose last number is one less.
  topic(number, text, page, base = 4) {
    const seen = this.topics.findIndex(topic => sameHeading(topic.text, text));
    if (seen >= 0) { this.topics.length = seen + 1; return; }
    let depth;
    if (number === 1 && this.lastIsHeading() && this.nodes.at(-1).t !== 'h3') depth = this.topics.length;
    else if (number === 1 && this.lastIsHeading()) depth = 0;
    else {
      depth = this.topics.findLastIndex(topic => topic.number === number - 1);
      if (depth < 0) depth = number === 1 ? this.topics.length : 0;
    }
    this.topics.length = depth;
    this.topics.push({ number, text });
    const level = base + depth;
    this.push(level <= 5 ? { t: `h${level}`, text, page } : { t: 'p', text, strong: true, page });
  }

  figure(page) {
    this.push({ t: 'figure', page: page.n });
  }

  page(page, base) {
    if (page.kind === 'empty') { if (page.images !== 0) this.figure(page); return; }
    const blocks = pageBlocks(page).filter(block => (block.text ?? block.lines?.join('') ?? 'x').trim());
    blocks.forEach((block, index) => {
      const text = block.text?.trim();
      const isFirst = index === 0;
      if (block.type === 'heading' || (isFirst && ['text', 'bullet'].includes(block.type) && topicNumber(text) && base === 3)) {
        this.heading(text, page.n, base);
        return;
      }
      const next = blocks[index + 1];
      if (block.type === 'text' && topicNumber(text) && (!next || next.type === 'bullet' || topicNumber(next.text))) {
        this.topic(topicNumber(text).number, text, page.n, base === 3 ? 4 : 5);
        return;
      }
      switch (block.type) {
        case 'bullet': this.push({ t: 'list', items: [{ text, level: block.level }], page: page.n }); break;
        case 'table': this.push({ t: 'table', rows: block.rows, page: page.n }); break;
        case 'code': this.push({ t: 'code', text: block.lines.join('\n'), page: page.n }); break;
        case 'formula': this.push({ t: 'formula', text, page: page.n }); break;
        case 'source-note': this.push({ t: 'note', text, page: page.n }); break;
        default: this.push({ t: 'p', text, page: page.n });
      }
    });
    if (page.images > 0) this.figure(page);
  }

  write() {
    for (const group of this.section.groups) {
      let base = 3;
      if (group.title && !sameTitle(group.title, this.section.title)) {
        this.heading(cleanTitle(group.title), group.pages[0].n, 3);
        base = 4;
      }
      for (const page of group.pages) this.page(page, base);
    }
    return levelled(this.nodes);
  }
}

// Headings never skip a level: an h4 with no h3 before it in the section becomes an h3.
function levelled(nodes) {
  let open = 2;
  return nodes.map((node) => {
    const level = /^h([3-5])$/.exec(node.t)?.[1];
    if (!level) return node;
    const fixed = Math.min(Number(level), open + 1);
    open = fixed;
    return fixed === Number(level) ? node : { ...node, t: `h${fixed}` };
  });
}

// result: outline(ir). Returns the sections of a chapter.
export function toBook(result) {
  const used = new Set();
  return mergeDividers(result.sections).map((section, index) => ({
    id: sectionId(section.title, index, used),
    title: section.title,
    pages: section.pages.map(page => page.n),
    basis: section.basis,
    body: new SectionWriter(section).write(),
  }));
}

// Counts used to compare converter versions (and the editing after it).
export function bookStats(sections) {
  const nodes = sections.flatMap(section => section.body);
  const count = type => nodes.filter(node => node.t === type).length;
  return {
    sections: sections.length,
    emptySections: sections.filter(section => !section.body.some(node => node.t !== 'figure')).length,
    figureOnlySections: sections.filter(section => section.body.length && section.body.every(node => node.t === 'figure')).length,
    headings: count('h3') + count('h4') + count('h5'),
    figures: count('figure'),
    lists: count('list'),
    tables: count('table'),
    code: count('code'),
    repeatedLines: repeated(nodes),
  };
}

function repeated(nodes) {
  const seen = new Map();
  for (const node of nodes) {
    const texts = node.t === 'list' ? node.items.map(item => item.text) : node.text ? [node.text] : [];
    for (const text of texts) if (text.length > 8) seen.set(text, (seen.get(text) ?? 0) + 1);
  }
  return [...seen.values()].filter(n => n > 1).reduce((sum, n) => sum + n - 1, 0);
}
