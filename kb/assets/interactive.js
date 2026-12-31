// "직접 조절하기": loaded only when a reader presses the button under a chart.
// The chart is redrawn by the same model and drawing code the build used
// (viz/models.mjs and viz/chart.mjs, copied from scripts/kb/ by the build).
// Controls are sliders paired with number boxes, or select boxes; a model with
// `drag` also lets the reader move its points on the chart.
import { MODELS, drawModel } from './viz/models.mjs';
import { chartHtml, chartScale, narrowSpec } from './viz/chart.mjs';

const decimals = step => (String(step).split('.')[1] ?? '').length;
// "points.2.1" reads and writes params.points[2][1].
const getPath = (object, path) => path.split('.').reduce((o, k) => o[k], object);
const setPath = (object, path, value) => {
  const keys = path.split('.'); const last = keys.pop();
  keys.reduce((o, k) => o[k], object)[last] = value;
};
const copy = value => JSON.parse(JSON.stringify(value));
let count = 0;

export function open(figure) {
  if (figure.querySelector('.kb-viz-panel')) return;
  const config = JSON.parse(figure.dataset.viz);
  const model = MODELS[config.kind];
  if (!model) return;
  const start = copy(config.params);
  const params = copy(config.params);
  const panel = document.createElement('div');
  panel.className = 'kb-viz-panel';
  const fieldset = document.createElement('fieldset');
  const legend = document.createElement('legend');
  legend.textContent = model.drag ? '값 바꾸기 (그래프의 점을 끌어도 됩니다)' : '값 바꾸기';
  fieldset.appendChild(legend);
  const inputs = [];

  for (const control of model.controls) {
    const id = `kb-viz-${++count}`;
    const row = document.createElement('div');
    row.className = 'kb-viz-row';
    const label = document.createElement('label');
    label.htmlFor = id;
    label.textContent = control.label;
    row.appendChild(label);
    if (control.type === 'select') {
      row.classList.add('kb-viz-row-select');
      const select = document.createElement('select');
      select.id = id;
      for (const [value, text] of control.options) select.add(new Option(text, value));
      select.value = String(getPath(params, control.key));
      const kind = typeof getPath(start, control.key);
      select.addEventListener('change', () => { setPath(params, control.key, kind === 'number' ? Number(select.value) : select.value); queue(); });
      inputs.push({ control, set: (value) => { select.value = String(value); setPath(params, control.key, value); queue(); } });
      row.appendChild(select);
    } else {
      const range = document.createElement('input');
      Object.assign(range, { type: 'range', id, min: control.min, max: control.max, step: control.step, value: getPath(params, control.key) });
      const number = document.createElement('input');
      Object.assign(number, { type: 'number', min: control.min, max: control.max, step: control.step, value: Number(getPath(params, control.key)).toFixed(decimals(control.step)) });
      number.setAttribute('aria-label', `${control.label} 값`);
      const set = (value, from) => {
        const v = Math.min(control.max, Math.max(control.min, Number(value)));
        if (Number.isNaN(v)) return;
        setPath(params, control.key, v);
        if (from !== range) range.value = v;
        if (from !== number) number.value = v.toFixed(decimals(control.step));
        queue();
      };
      range.addEventListener('input', () => set(range.value, range));
      number.addEventListener('change', () => set(number.value, number));
      inputs.push({ control, set });
      row.append(range, number);
    }
    fieldset.appendChild(row);
  }

  const summary = document.createElement('dl');
  summary.className = 'kb-viz-summary';
  summary.setAttribute('aria-live', 'polite');
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'kb-btn';
  reset.textContent = '처음 값으로';
  reset.addEventListener('click', () => {
    if (model.drag) setPath(params, model.drag.key, copy(getPath(start, model.drag.key)));
    inputs.forEach(({ control, set }) => set(getPath(start, control.key)));
  });
  panel.append(fieldset, summary, reset);

  let spec;
  function redraw() {
    const out = drawModel(config.kind, params);
    spec = out.spec;
    // Both copies (wide and, on phones, narrow) are redrawn in place.
    const olds = [...figure.querySelectorAll('svg.kb-chart-svg')];
    if (olds.length) {
      const holder = document.createElement('div');
      holder.innerHTML = out.before.map(chartHtml).join('') + chartHtml(spec);
      olds[0].before(...holder.children);
      olds.forEach(svg => svg.remove());
    }
    summary.innerHTML = '';
    for (const [term, value] of out.summary) {
      const dt = document.createElement('dt');
      dt.textContent = term;
      const dd = document.createElement('dd');
      dd.textContent = value;
      summary.append(dt, dd);
    }
    // Slider positions follow points moved by dragging.
    for (const { control } of inputs) {
      if (control.type === 'select') continue;
      const row = fieldset.querySelectorAll('.kb-viz-row')[model.controls.indexOf(control)];
      const value = getPath(params, control.key);
      const [range, number] = row.querySelectorAll('input');
      if (Number(range.value) !== value) { range.value = value; number.value = Number(value).toFixed(decimals(control.step)); }
    }
  }
  let waiting = false;
  function queue() {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(() => { waiting = false; redraw(); });
  }

  // Dragging: the nearest point of the drag series within 24px follows the pointer.
  if (model.drag) {
    figure.classList.add('kb-viz-drag');
    const { key, x: [x0, x1], y: [y0, y1] } = model.drag;
    let held = null;
    const toData = (event) => {
      // The copy on screen (the narrow one on phones) and the spec it was drawn from.
      const svg = [...figure.querySelectorAll('svg.kb-chart-svg')].find(el => el.getClientRects().length);
      const shown = svg.classList.contains('kb-narrow') ? narrowSpec(spec) : spec;
      const point = svg.createSVGPoint();
      point.x = event.clientX; point.y = event.clientY;
      const at = point.matrixTransform(svg.getScreenCTM().inverse());
      const scale = chartScale({ width: shown.width ?? 520, height: shown.height ?? 300, x: shown.x, y: shown.y, xLabel: shown.xLabel, yLabel: shown.yLabel });
      return { at, scale };
    };
    figure.addEventListener('pointerdown', (event) => {
      if (!event.target.closest('svg.kb-chart-svg')) return;
      const { at, scale } = toData(event);
      const points = getPath(params, key);
      let best = -1; let distance = 24;
      points.forEach(([px, py], i) => { const d = Math.hypot(scale.sx(px) - at.x, scale.sy(py) - at.y); if (d < distance) { distance = d; best = i; } });
      if (best < 0) return;
      held = best;
      figure.classList.add('is-dragging');
      event.preventDefault();
    });
    window.addEventListener('pointermove', (event) => {
      if (held === null) return;
      const { at, scale } = toData(event);
      const points = getPath(params, key);
      points[held] = [Math.min(x1, Math.max(x0, Math.round(scale.ix(at.x) * 10) / 10)), Math.min(y1, Math.max(y0, Math.round(scale.iy(at.y) * 10) / 10))];
      queue();
    });
    window.addEventListener('pointerup', () => { held = null; figure.classList.remove('is-dragging'); });
  }

  figure.querySelector('.kb-viz-open')?.remove();
  figure.appendChild(panel);
  redraw();
  panel.querySelector('input, select')?.focus();
}
