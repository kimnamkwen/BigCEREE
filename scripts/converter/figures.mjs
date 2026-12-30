// Pictures drawn on lesson slides (charts, trees, tables pasted as images,
// screenshots), found in the PDF's drawing operations, and cropped out of a
// high-resolution render of their page. The book shows these pictures instead
// of whole slide images.
import { createCanvas } from '@napi-rs/canvas';

const PAINT = ['paintImageXObject', 'paintInlineImageXObject', 'paintImageMaskXObject', 'paintImageXObjectRepeat'];

const multiply = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

// Boxes ([left, top, width, height] as fractions of the page) of every image painted on a page.
export async function imageBoxes(page, OPS) {
  const paint = new Set(PAINT.map(name => OPS[name]));
  const viewport = page.getViewport({ scale: 1 });
  const { fnArray, argsArray } = await page.getOperatorList();
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack = [];
  const boxes = [];
  fnArray.forEach((fn, i) => {
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
    else if (fn === OPS.transform) ctm = multiply(ctm, argsArray[i]);
    else if (fn === OPS.paintFormXObjectBegin && argsArray[i]?.[0]) { stack.push(ctm); ctm = multiply(ctm, argsArray[i][0]); }
    else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
    else if (paint.has(fn)) {
      // An image fills the unit square under the current matrix.
      const m = multiply(viewport.transform, ctm);
      const corners = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
      const xs = corners.map(c => c[0]);
      const ys = corners.map(c => c[1]);
      const clamp = v => Math.min(1, Math.max(0, v));
      const left = clamp(Math.min(...xs) / viewport.width);
      const top = clamp(Math.min(...ys) / viewport.height);
      const right = clamp(Math.max(...xs) / viewport.width);
      const bottom = clamp(Math.max(...ys) / viewport.height);
      if (right - left > 0.005 && bottom - top > 0.005) boxes.push([left, top, right - left, bottom - top].map(v => Math.round(v * 10000) / 10000));
    }
  });
  return boxes;
}

async function renderPage(page, width) {
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: width / base.width });
  const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: context, viewport }).promise;
  return canvas;
}

// On a page replaced for the public PDF, the light-blue notice box (which names
// the textbook, paper or site the original came from) and anything drawn under
// it (code, notes). A replaced page with no notice box is a slide whose text was
// flattened into the picture: everything under its title area. Returns a box as
// fractions of the page, or null for a blank page.
const TITLE_AREA = 0.2;
function replacedRegion(canvas) {
  const { width, height } = canvas;
  const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
  const inked = (x, y) => { const i = (y * width + x) * 4; return data[i] + data[i + 1] + data[i + 2] < 690; };
  // The slide's page number in the bottom right corner is not part of it.
  const pageNumber = (x, y) => x > width * 0.88 && y > height * 0.91;
  const rowInked = y => { for (let x = 0; x < width; x++) if (inked(x, y) && !pageNumber(x, y)) return true; return false; };
  let top = -1;
  for (let y = 0; y < height && top < 0; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const [r, b] = [data[i], data[i + 2]];
      if (b > 235 && r > 215 && b - r > 6 && b - r < 30) { top = y; break; }
    }
  }
  if (top >= 0) {
    // A line of slide text beside the top of the box is kept whole.
    while (top > 0 && rowInked(top - 1)) top--;
  } else {
    // No box: start under the title area, at the first blank row.
    top = Math.round(height * TITLE_AREA);
    while (top < height && rowInked(top)) top++;
  }
  let left = width; let right = 0; let bottom = 0;
  for (let y = top; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (inked(x, y) && !pageNumber(x, y)) { bottom = Math.max(bottom, y); left = Math.min(left, x); right = Math.max(right, x); }
    }
  }
  if (bottom <= top) return null;
  const margin = Math.round(width * 0.006);
  // The margin above reaches only into blank rows, never into the line above.
  let t = top;
  while (t > 0 && top - t < margin && !rowInked(t - 1)) t--;
  const l = Math.max(0, left - margin);
  const r = Math.min(width, right + margin); const b = Math.min(height, bottom + margin);
  return [l / width, t / height, (r - l) / width, (b - t) / height];
}

// Everything drawn from `top` (a fraction of the page height) down, leaving out
// the page number. Used on an original slide to take back what a replaced page
// covered. Returns a box as fractions of the page, or null.
function regionBelow(canvas, top) {
  const { width, height } = canvas;
  const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
  const inked = (x, y) => { const i = (y * width + x) * 4; return data[i] + data[i + 1] + data[i + 2] < 690; };
  const pageNumber = (x, y) => x > width * 0.88 && y > height * 0.91;
  const rowInked = y => { for (let x = 0; x < width; x++) if (inked(x, y) && !pageNumber(x, y)) return true; return false; };
  let start = Math.round(top * height);
  // A line cut by `top` is kept whole.
  while (start > 0 && rowInked(start - 1)) start--;
  let left = width; let right = 0; let bottom = 0;
  for (let y = start; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (inked(x, y) && !pageNumber(x, y)) { bottom = Math.max(bottom, y); left = Math.min(left, x); right = Math.max(right, x); }
    }
  }
  if (bottom <= start) return null;
  const margin = Math.round(width * 0.006);
  const l = Math.max(0, left - margin); const r = Math.min(width, right + margin); const b = Math.min(height, bottom + margin);
  return [l / width, start / height, (r - l) / width, (b - start) / height];
}

function crop(canvas, [l, t, w, h], quality) {
  const x = Math.floor(l * canvas.width);
  const y = Math.floor(t * canvas.height);
  const cw = Math.max(1, Math.ceil(w * canvas.width));
  const ch = Math.max(1, Math.ceil(h * canvas.height));
  const out = createCanvas(cw, ch);
  out.getContext('2d').drawImage(canvas, x, y, cw, ch, 0, 0, cw, ch);
  return out.encode('webp', quality);
}

// Renders a page and crops each box out of it as WebP.
export async function cropBoxes(page, boxes, { width = 2200, quality = 85 } = {}) {
  const canvas = await renderPage(page, width);
  return Promise.all(boxes.map(async box => ({ webp: await crop(canvas, box, quality) })));
}

// Renders a replaced page and crops what is left of it. Returns { box, webp } or null.
export async function cropReplaced(page, { width = 2200, quality = 85 } = {}) {
  const canvas = await renderPage(page, width);
  const box = replacedRegion(canvas);
  return box ? { box, webp: await crop(canvas, box, quality) } : null;
}

// Crops an original slide from where its replaced page's notice begins.
export async function cropOriginal(page, top, { width = 2200, quality = 85, blank = [] } = {}) {
  const canvas = await renderPage(page, width);
  // Lines that are written out as text are painted over so the crop does not repeat them.
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  // Descenders reach below a line's box, so the bottom gets a third of its height more.
  for (const [l, t, w, h] of blank) context.fillRect(l * canvas.width - 3, t * canvas.height - 3, w * canvas.width + 6, h * canvas.height * 1.35 + 6);
  const box = regionBelow(canvas, top);
  return box ? { box, webp: await crop(canvas, box, quality) } : null;
}

// Grey levels of a page render, averaged over cells of `cell` pixels so that the
// anti-aliasing of a raster copy and of the vector original does not count.
async function cells(page, width = 640, cell = 4) {
  const canvas = await renderPage(page, width);
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  const cw = Math.floor(canvas.width / cell); const ch = Math.floor(canvas.height / cell);
  const out = new Float32Array(cw * ch);
  for (let y = 0; y < ch * cell; y++) for (let x = 0; x < cw * cell; x++) {
    const i = (y * canvas.width + x) * 4;
    out[Math.floor(y / cell) * cw + Math.floor(x / cell)] += (data[i] + data[i + 1] + data[i + 2]) / 3 / (cell * cell);
  }
  return { out, cw, ch };
}

// For a replaced page: which text lines of the original are still visible on the
// public page (they become text), and where the withheld part begins (it is
// cropped). `lines` are the original page's text lines with boxes as fractions.
export async function splitReplaced(originalPage, publicPage, lines) {
  const a = await cells(originalPage); const b = await cells(publicPage);
  const { cw, ch } = a;
  const at = (img, x, y) => img.out[y * cw + x];
  const boxDiff = ([l, t, w, h]) => {
    let sum = 0; let n = 0;
    for (let y = Math.max(0, Math.floor(t * ch)); y < Math.min(ch, Math.ceil((t + h) * ch)); y++) {
      for (let x = Math.max(0, Math.floor(l * cw)); x < Math.min(cw, Math.ceil((l + w) * cw)); x++) { sum += Math.abs(at(a, x, y) - at(b, x, y)); n++; }
    }
    return n ? sum / n : 0;
  };
  const kept = lines.filter(line => boxDiff(line.box) < 14);
  const keptRow = y => kept.some(line => y >= Math.floor(line.box[1] * ch) - 1 && y <= Math.ceil((line.box[1] + line.box[3]) * ch) + 1);
  let top = null;
  for (let y = Math.round(ch * 0.12); y < Math.round(ch * 0.9) && top === null; y++) {
    if (keptRow(y)) continue;
    let differ = 0;
    for (let x = 0; x < cw; x++) if (Math.abs(at(a, x, y) - at(b, x, y)) > 40) differ++;
    if (differ > cw * 0.02) top = y / ch;
  }
  return { kept, top };
}


