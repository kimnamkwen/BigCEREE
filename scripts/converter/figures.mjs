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
export async function cropOriginal(page, top, { width = 2200, quality = 85, publicPage } = {}) {
  const canvas = await renderPage(page, width);
  // With the public page, start where the two first differ: the original's
  // withheld content often begins above the notice that replaced it.
  if (publicPage) top = Math.min(top, await firstDifference(canvas, await renderPage(publicPage, width)) ?? top);
  const box = regionBelow(canvas, top);
  return box ? { box, webp: await crop(canvas, box, quality) } : null;
}

// First row (below the slide title, as a fraction of the height) where two renders
// of the same slide differ in more than a few pixels; null if they never do.
async function firstDifference(a, b) {
  const w = Math.min(a.width, b.width); const h = Math.min(a.height, b.height);
  const da = a.getContext('2d').getImageData(0, 0, w, h).data; const db = b.getContext('2d').getImageData(0, 0, w, h).data;
  for (let y = Math.round(h * 0.12); y < h; y++) {
    let differ = 0;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (Math.abs(da[i] + da[i + 1] + da[i + 2] - db[i] - db[i + 1] - db[i + 2]) > 150) differ++;
    }
    if (differ > w * 0.01) return y / h;
  }
  return null;
}
