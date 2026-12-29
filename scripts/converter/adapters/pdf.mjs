// PDF -> document IR: positioned text lines with font size and the gaps
// between text runs (for tables), and the number of pictures drawn on each
// page (charts, diagrams pasted as images). Page images come from `prepare`.
const round = value => Math.round(value * 10000) / 10000;

async function openPdf(bytes) {
  const { getDocument, VerbosityLevel } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  return getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    useSystemFonts: true,
    verbosity: VerbosityLevel.ERRORS,
  });
}

// Text runs on one baseline become a line. `spans` keeps the runs so later
// stages can see column gaps. Positions are fractions of the page.
function pageLines(content, viewport, n) {
  // A lone character from a symbol font (Wingdings bullets) comes out as a Latin-1 or private-use letter.
  // Math signs in that range (× ± ÷ ° µ ² ³) are kept.
  const symbol = text => /^[\u0080-\u02ff\uf000-\uf0ff]$/u.test(text.trim()) && !/^[±×÷°µ²³¹¬·]$/u.test(text.trim());
  const runs = content.items.filter(item => item.str?.trim() && !symbol(item.str)).map(item => {
    const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
    const size = Math.hypot(item.transform[2], item.transform[3]) / viewport.height;
    return {
      text: item.str,
      left: x / viewport.width,
      right: (x + item.width) / viewport.width,
      top: y / viewport.height - size,
      size,
      mono: content.styles[item.fontName]?.fontFamily === 'monospace',
    };
  });
  runs.sort((a, b) => a.top - b.top || a.left - b.left);
  const lines = [];
  for (const run of runs) {
    const line = lines.at(-1);
    if (line && Math.abs(line.top - run.top) < Math.max(line.size, run.size) * 0.5) {
      line.runs.push(run);
      line.top = Math.min(line.top, run.top);
      line.size = Math.max(line.size, run.size);
    } else {
      lines.push({ top: run.top, size: run.size, runs: [run] });
    }
  }
  return lines.map((line, index) => {
    line.runs.sort((a, b) => a.left - b.left);
    const spans = [];
    for (const run of line.runs) {
      const last = spans.at(-1);
      // Runs closer than one character belong to the same span.
      if (last && run.left - last.right < line.size * 0.9) {
        last.text += (run.left - last.right > line.size * 0.15 ? ' ' : '') + run.text;
        last.right = Math.max(last.right, run.right);
      } else {
        spans.push({ text: run.text, left: run.left, right: run.right });
      }
    }
    const left = spans[0].left;
    const right = Math.max(...spans.map(span => span.right));
    return {
      id: `p${n}-${index + 1}`,
      text: spans.map(span => span.text).join(' ').replace(/\s+/g, ' ').trim(),
      box: [round(left), round(line.top), round(right - left), round(line.size)],
      size: round(line.size),
      mono: line.runs.every(run => run.mono),
      spans: spans.map(span => ({ text: span.text.trim(), left: round(span.left), right: round(span.right) })),
      from: 'text',
    };
  }).filter(line => line.text);
}

async function imageCount(page) {
  const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const paint = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObject]);
  const { fnArray } = await page.getOperatorList();
  return fnArray.filter(fn => paint.has(fn)).length;
}

// Returns { pages: [{ n, items, images }] }.
export async function readPdf(bytes) {
  const task = await openPdf(bytes);
  try {
    const pdf = await task.promise;
    const pages = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const viewport = page.getViewport({ scale: 1 });
      pages.push({ n, items: pageLines(await page.getTextContent(), viewport, n), images: await imageCount(page) });
      page.cleanup();
    }
    return { pages };
  } finally {
    await task.destroy();
  }
}
