// Removes running headers, footers and page numbers: lines that repeat at the
// same height on many pages. A line that is a page's title is kept unless it
// repeats on almost every page (a true running header).
const key = item => `${item.text.replace(/\d+/g, '#')}|${Math.round(item.box[1] * 20)}`;
const isPageNumber = item => /^[-–(]?\s*\d{1,3}\s*(?:\/\s*\d{1,3})?\s*[-–)]?$/.test(item.text) && (item.box[1] < 0.1 || item.box[1] > 0.85);

function largestTopLine(items) {
  const top = items.filter(item => item.box[1] < 0.35);
  const max = Math.max(0, ...top.map(item => item.size));
  return top.find(item => item.size >= max * 0.92);
}

export function clean(ir, { ratio = 0.4, headerRatio = 0.8 } = {}) {
  const pageCount = ir.pages.length;
  const counts = new Map();
  for (const page of ir.pages) for (const k of new Set(page.items.map(key))) counts.set(k, (counts.get(k) ?? 0) + 1);
  const limit = Math.max(3, pageCount * ratio);
  const removed = new Map();
  const pages = ir.pages.map(page => {
    const title = largestTopLine(page.items);
    const items = page.items.filter(item => {
      const count = counts.get(key(item)) ?? 0;
      const repeated = count >= limit && (item !== title || count >= pageCount * headerRatio);
      if (!repeated && !isPageNumber(item)) return true;
      const text = repeated ? item.text.replace(/\d+/g, '#') : '(쪽 번호)';
      removed.set(text, (removed.get(text) ?? 0) + 1);
      return false;
    });
    return { ...page, items };
  });
  return { ...ir, pages, removed: [...removed].map(([text, count]) => ({ text, count })) };
}
