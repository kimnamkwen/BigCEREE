// Text helpers shared by the converter stages.

// Lower case without spaces, punctuation or a leading number, for comparing titles.
export const normalize = text => text.normalize('NFC').toLowerCase()
  .replace(/^[\s■□▶►●◆◇•·▪○\-–]*(?:\d{1,2}|[ⅰ-ⅻⅠ-Ⅻ]+)?[.)]?\s*/u, '')
  .replace(/[\s\p{P}\p{S}]+/gu, '');

const bigrams = text => {
  const out = new Set();
  for (let i = 0; i < text.length - 1; i++) out.add(text.slice(i, i + 2));
  return out;
};

// Dice coefficient of character pairs, 0..1.
export function similarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const left = bigrams(a);
  const right = bigrams(b);
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const pair of left) if (right.has(pair)) shared++;
  return (2 * shared) / (left.size + right.size);
}

export const sameTitle = (a, b) => {
  const x = normalize(a);
  const y = normalize(b);
  return Boolean(x && y) && (x === y || similarity(x, y) >= 0.8);
};

export const matches = (a, b) => {
  const x = normalize(a);
  const y = normalize(b);
  if (!x || !y) return false;
  return similarity(x, y) >= 0.6 || (Math.min(x.length, y.length) >= 3 && (x.includes(y) || y.includes(x)));
};

const roman = { Ⅰ: 1, Ⅱ: 2, Ⅲ: 3, Ⅳ: 4, Ⅴ: 5, Ⅵ: 6, Ⅶ: 7, Ⅷ: 8, Ⅸ: 9, Ⅹ: 10 };

// "■ 4. 두 모 평균" -> { number: 4, text: "두 모 평균" }; "Ⅱ. 방법" -> { number: 2, ... }.
export function numbered(title) {
  const match = /^[\s■□▶►●◆◇•·▪○\-–]*(\d{1,2}|[Ⅰ-Ⅹ])\s*[.)]\s*(.+)$/u.exec(title ?? '');
  if (!match) return undefined;
  const number = roman[match[1]] ?? Number(match[1]);
  return { number, text: match[2].trim() };
}

// Title without its bullet mark, number, "(계속)" or "cont." suffix.
export const cleanTitle = title => (numbered(title)?.text ?? title ?? '')
  .replace(/^[\s■□▶►●◆◇•·▪○\-–]+/u, '')
  .replace(/\s*[(（]?(?:계속|cont(?:inued)?\.?)[)）]?\s*$/iu, '')
  .replace(/\s+([,.)\]])/g, '$1')
  .replace(/([(\[])\s+/g, '$1')
  .trim();

// Joins a line broken by wrapping. A short Hangul piece ending a sentence ("음", "용됨", "다.")
// at the start of the next line is the end of a word that the wrap split.
export function joinWrapped(previous, next) {
  const head = /^([가-힣]{1,2})(?=$|[\s.,)])/u.exec(next)?.[1];
  const split = head && /[가-힣]$/u.test(previous) && /[음됨함임봄줌짐다라]$/u.test(head);
  return split ? previous + next : `${previous} ${next}`;
}

export const bulletMark = /^([•·▪■□◆◇▶►○●\-–*✓➢❖]|\d{1,2}\)|[①-⑳]|[가-하]\.|[a-z]\))\s*/u;

export const escapeHtml = value => String(value)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
