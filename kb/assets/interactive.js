// "직접 조절하기": loaded only when a reader presses the button under a chart.
// The chart is redrawn by the same model and drawing code the build used
// (viz/models.mjs and viz/chart.mjs, copied from scripts/kb/ by the build).
import { MODELS, drawModel } from './viz/models.mjs';

const decimals = step => (String(step).split('.')[1] ?? '').length;
let count = 0;

export function open(figure) {
  if (figure.querySelector('.kb-viz-panel')) return;
  const config = JSON.parse(figure.dataset.viz);
  const model = MODELS[config.kind];
  if (!model) return;
  const start = { ...config.params };
  const params = { ...config.params };
  const panel = document.createElement('div');
  panel.className = 'kb-viz-panel';
  const fieldset = document.createElement('fieldset');
  const legend = document.createElement('legend');
  legend.textContent = '값 바꾸기';
  fieldset.appendChild(legend);
  const inputs = [];

  for (const control of model.controls) {
    const id = `kb-viz-${++count}`;
    const row = document.createElement('div');
    row.className = 'kb-viz-row';
    const label = document.createElement('label');
    label.htmlFor = id;
    label.textContent = control.label;
    const range = document.createElement('input');
    Object.assign(range, { type: 'range', id, min: control.min, max: control.max, step: control.step, value: params[control.key] });
    const number = document.createElement('input');
    Object.assign(number, { type: 'number', min: control.min, max: control.max, step: control.step, value: Number(params[control.key]).toFixed(decimals(control.step)) });
    number.setAttribute('aria-label', `${control.label} 값`);
    const set = (value, from) => {
      const v = Math.min(control.max, Math.max(control.min, Number(value)));
      if (Number.isNaN(v)) return;
      params[control.key] = v;
      if (from !== range) range.value = v;
      if (from !== number) number.value = v.toFixed(decimals(control.step));
      queue();
    };
    range.addEventListener('input', () => set(range.value, range));
    number.addEventListener('change', () => set(number.value, number));
    inputs.push({ control, set });
    row.append(label, range, number);
    fieldset.appendChild(row);
  }

  const summary = document.createElement('dl');
  summary.className = 'kb-viz-summary';
  summary.setAttribute('aria-live', 'polite');
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'kb-btn';
  reset.textContent = '처음 값으로';
  reset.addEventListener('click', () => inputs.forEach(({ control, set }) => set(start[control.key])));
  panel.append(fieldset, summary, reset);

  function redraw() {
    const { svg, summary: rows } = drawModel(config.kind, params);
    const old = figure.querySelector('svg.kb-chart-svg');
    if (old) old.outerHTML = svg;
    summary.innerHTML = '';
    for (const [term, value] of rows) {
      const dt = document.createElement('dt');
      dt.textContent = term;
      const dd = document.createElement('dd');
      dd.textContent = value;
      summary.append(dt, dd);
    }
  }
  let waiting = false;
  function queue() {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(() => { waiting = false; redraw(); });
  }

  figure.querySelector('.kb-viz-open')?.remove();
  figure.appendChild(panel);
  redraw();
  panel.querySelector('input[type="range"]')?.focus();
}
