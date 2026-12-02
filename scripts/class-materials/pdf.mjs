// Reads a lesson PDF into page images and positioned text, and writes the
// public PDF from page images (so removed text cannot remain in a text layer).
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { PDFDocument } from 'pdf-lib';

export const pageWidth = 1440;

async function openPdf(bytes) {
  const { getDocument, VerbosityLevel } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  return getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    useSystemFonts: true,
    verbosity: VerbosityLevel.ERRORS,
  });
}

// Text lines with boxes as fractions of the page: [left, top, width, height].
function textLines(content, viewport) {
  const items = content.items.filter(item => item.str?.trim()).map(item => {
    const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
    const height = Math.hypot(item.transform[2], item.transform[3]) * viewport.scale;
    const width = item.width * viewport.scale;
    // The box runs from the ascender line to below the baseline so descenders are covered.
    return { text: item.str, left: x, top: y - height, width, height: height * 1.3 };
  });
  items.sort((a, b) => a.top - b.top || a.left - b.left);
  const lines = [];
  for (const item of items) {
    const line = lines.at(-1);
    if (line && Math.abs(line.top - item.top) < Math.max(line.height, item.height) * 0.5) {
      line.items.push(item);
      line.top = Math.min(line.top, item.top);
      line.height = Math.max(line.height, item.height);
    } else {
      lines.push({ top: item.top, height: item.height, items: [item] });
    }
  }
  return lines.map(line => {
    line.items.sort((a, b) => a.left - b.left);
    const left = line.items[0].left;
    const right = Math.max(...line.items.map(item => item.left + item.width));
    const round = value => Math.round(value * 10000) / 10000;
    return {
      text: line.items.map(item => item.text).join(' ').replace(/\s+/g, ' ').trim(),
      box: [round(left / viewport.width), round(line.top / viewport.height), round((right - left) / viewport.width), round(line.height / viewport.height)],
    };
  });
}

// Returns [{ n, width, height, webp, lines }] for every page.
export async function readPdfPages(bytes, { width = pageWidth, quality = 82 } = {}) {
  const task = await openPdf(bytes);
  try {
    const pdf = await task.promise;
    const pages = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: width / base.width });
      const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: context, viewport }).promise;
      const lines = textLines(await page.getTextContent(), viewport);
      pages.push({ n, width: canvas.width, height: canvas.height, webp: await canvas.encode('webp', quality), lines });
      page.cleanup();
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

// Covers boxes ([left, top, width, height] as fractions) with white.
export async function maskImage(bytes, boxes, { quality = 82 } = {}) {
  const image = await loadImage(bytes);
  const canvas = createCanvas(image.width, image.height);
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  context.fillStyle = '#fff';
  const pad = 4;
  for (const [left, top, width, height] of boxes) {
    context.fillRect(left * image.width - pad, top * image.height - pad, width * image.width + 2 * pad, height * image.height + 2 * pad);
  }
  return canvas.encode('webp', quality);
}

// A plain page that stands in for a slide whose content is not published.
export async function placeholderImage(width, height, { quality = 82 } = {}) {
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  context.fillStyle = '#f1f5f9';
  context.fillRect(0, 0, width, height);
  context.strokeStyle = '#cbd5e1';
  context.lineWidth = 6;
  context.strokeRect(24, 24, width - 48, height - 48);
  return canvas.encode('webp', quality);
}

// Builds a PDF whose pages are the given images (webp bytes).
export async function imagesToPdf(images) {
  const pdf = await PDFDocument.create();
  for (const bytes of images) {
    const image = await loadImage(bytes);
    const canvas = createCanvas(image.width, image.height);
    canvas.getContext('2d').drawImage(image, 0, 0);
    const jpg = await pdf.embedJpg(await canvas.encode('jpeg', 85));
    const page = pdf.addPage([image.width * 0.5, image.height * 0.5]);
    page.drawImage(jpg, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
  }
  return Buffer.from(await pdf.save());
}
