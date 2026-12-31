// Models behind the charts a reader can change ("직접 조절하기"). Each model
// turns its parameters into a chart spec (drawn by chart.mjs) and a short
// summary. The build draws the static chart from a model's default values and
// copies this file and chart.mjs to kb/assets/viz/, where the page imports them
// to redraw the same chart when a slider moves, so the two cannot drift apart.
//   power     two normal curves, α, β and power (biostatistics 8 p8, 14 p14)
//   decision  expected deaths per option of the spraying decision tree (economic evaluation 10 p22)
//   markov    a three-state Markov cohort over cycles (economic evaluation 11 p35)
import { chartSvg } from './chart.mjs';

// Standard normal distribution: CDF (Abramowitz and Stegun 7.1.26, error < 1.5e-7)
// and quantile (Acklam's rational approximation, relative error < 1.2e-9).
export function pnorm(x) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}
export function qnorm(p) {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (p < lo) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - lo) return -qnorm(1 - p);
  const q = p - 0.5; const r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
const round = (v, digits) => Math.round(v * 10 ** digits) / 10 ** digits;
const percent = (v, digits = 1) => `${(v * 100).toFixed(digits)}%`;

export const MODELS = {
  // Two normal curves: H0 at 0, H1 at δ√n (effect size in standard deviations times √n).
  power: {
    controls: [
      { key: 'alpha', label: '유의수준 α', min: 0.01, max: 0.2, step: 0.01 },
      { key: 'effect', label: '효과 크기 δ (표준편차 단위)', min: 0, max: 0.6, step: 0.01 },
      { key: 'n', label: '표본 수 n', min: 10, max: 400, step: 10 },
    ],
    build({ alpha, effect, n, tails = 1, title }) {
      const shift = round(effect * Math.sqrt(n), 4);
      const crit = round(qnorm(1 - alpha / tails), 4);
      const beta = pnorm(crit - shift) - (tails === 2 ? pnorm(-crit - shift) : 0);
      const xmax = Math.max(5.2, Math.ceil(shift + 3.2));
      const H0 = { name: '귀무가설', fn: 'normal', params: { mu: 0, sigma: 1 } };
      const H1 = { name: '대립가설', fn: 'normal', params: { mu: shift, sigma: 1 } };
      const spec = tails === 1
        ? { type: 'fn', title, x: [-3.2, xmax], y: [0, 0.46], xTicks: [], yTicks: [], xLabel: 'μ', legend: false, width: 560,
          series: [{ ...H0, name: '귀무가설 확률분포', label: { text: '귀무가설 확률분포', at: [0, 0.399], dx: 0, dy: -10, anchor: 'middle' } },
            { ...H1, name: '대립가설 확률분포', color: 3, label: { text: '대립가설 확률분포', at: [shift, 0.399], dx: 0, dy: -10, anchor: 'middle' } }],
          bands: [{ from: crit, to: xmax, color: 0, opacity: 0.28 }, { from: -3.2, to: crit, series: 1, color: 3, opacity: 0.35 }],
          marks: [{ x: crit }, { x: 0 }],
          notes: [{ x: 0, y: -0.03, text: 'μ₀' }, { x: crit, y: -0.03, text: '임계값' }, { x: crit - 2.6, y: 0.04, text: '채택역' }, { x: crit + 2.2, y: 0.04, text: '기각역' }, { x: crit + 0.5, y: 0.1, text: 'α' }, { x: crit - 0.5, y: 0.1, text: 'β' }] }
        : { type: 'fn', title, x: [-3.2, xmax], y: [0, 0.42], xTicks: Array.from({ length: xmax + 4 }, (_, i) => i - 3), yTicks: [0, 0.1, 0.2, 0.3], format: 1, xFormat: 0, legend: false, width: 560,
          series: [{ ...H0, color: 1 }, { ...H1, color: 0, dashed: true }],
          bands: [{ from: -3.2, to: crit, series: 1, color: 0, opacity: 0.3 }, { from: crit, to: xmax, series: 0, color: 1, opacity: 0.35 }],
          marks: [{ x: -crit }, { x: crit, label: `임계값 z = ${crit.toFixed(2)}` }],
          notes: [{ x: crit - 0.4, y: 0.08, text: 'β' }, { x: crit + 0.5, y: 0.07, text: 'α/2' }, { x: -0.9, y: 0.36, text: '귀무가설', anchor: 'end' }, { x: shift + 0.9, y: 0.36, text: '대립가설', anchor: 'start' }] };
      return { spec, summary: [['임계값', crit.toFixed(3)], ['대립가설의 중심', shift.toFixed(2)], ['β (2종 오류)', percent(beta)], ['검정력 1−β', percent(1 - beta)]] };
    },
  },

  // Expected deaths per person by the probability that spraying kills (p), from
  // the tree of economic evaluation 10 p18-19: outbreak, encephalitis, death.
  decision: {
    controls: [
      { key: 'outbreak', label: '유행 확률', min: 0, max: 1, step: 0.01 },
      { key: 'death', label: '뇌염일 때 사망 확률', min: 0, max: 1, step: 0.01 },
      { key: 'encSpray', label: 'Spray의 뇌염 확률', min: 0, max: 0.05, step: 0.001 },
      { key: 'encTest', label: 'Test의 뇌염 확률', min: 0, max: 0.05, step: 0.001 },
      { key: 'encNone', label: "Don't spray의 뇌염 확률", min: 0, max: 0.05, step: 0.001 },
    ],
    // Each option is a line a + b p.
    lines({ outbreak, death, encSpray, encTest, encNone }) {
      return [
        { name: 'Spray', a: outbreak * encSpray * death, b: outbreak * (1 - encSpray) + (1 - outbreak) },
        { name: 'Test', a: outbreak * encTest * death, b: outbreak * (1 - encTest) },
        { name: "Don't spray", a: outbreak * encNone * death, b: 0 },
      ];
    },
    // Where the option with the fewest deaths changes, within the chart's range.
    switches(lines, to) {
      const best = p => lines.reduce((m, l) => (l.a + l.b * p < m.a + m.b * p - 1e-15 ? l : m));
      const points = [];
      for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
        if (lines[i].b === lines[j].b) continue;
        const p = (lines[j].a - lines[i].a) / (lines[i].b - lines[j].b);
        if (p > 0 && p < to && best(p - 1e-9) !== best(p + 1e-9)) points.push(p);
      }
      return points.sort((x, y) => x - y).map(p => ({ p, from: best(p - 1e-9).name, to: best(p + 1e-9).name }));
    },
    build(params) {
      const to = 0.0118;
      const lines = this.lines(params);
      const changes = this.switches(lines, to);
      const at = [0, 0.0025, 0.005, 0.0075, 0.01];
      const top = Math.max(0.002, ...lines.map(l => l.a + l.b * 0.01)) * 1.1;
      const spec = { type: 'line', title: 'p에 따른 대안별 기대값', x: [0, to], y: [0, round(top, 4)], xTicks: at, format: 3, xFormat: 4, xLabel: 'p (살충제로 인한 사망 확률)', yLabel: 'Expected Value', legend: false, width: 560,
        series: lines.map(l => ({ name: l.name, markers: true, points: at.map(p => [p, round(l.a + l.b * p, 7)]), label: { text: l.name, at: [0.01, round(l.a + l.b * 0.01, 7)], dx: 10 } })),
        marks: changes.map(c => ({ x: round(c.p, 6), label: c.p.toFixed(5) })) };
      const first = lines.reduce((m, l) => (l.a < m.a ? l : m)).name;
      const route = changes.length ? `${first} → ${changes.map(c => `${c.p.toFixed(5)}에서 ${c.to}`).join(' → ')}` : `범위 안에서 ${first}`;
      return { spec, summary: [['사망이 가장 적은 대안', route], ['p = 0.001일 때 Spray, Test, Don\'t spray', lines.map(l => round((l.a + l.b * 0.001) * 100000, 0)).join(', ') + ' (10만 명당)']] };
    },
  },

  // Well, Disease, Dead with one-cycle transition probabilities; everyone starts Well.
  markov: {
    controls: [
      { key: 'wellDisease', label: 'Well → Disease', min: 0, max: 0.9, step: 0.01 },
      { key: 'wellDead', label: 'Well → Dead', min: 0, max: 0.9, step: 0.01 },
      { key: 'diseaseDead', label: 'Disease → Dead', min: 0, max: 1, step: 0.01 },
      { key: 'uDisease', label: 'Disease의 효용', min: 0, max: 1, step: 0.05 },
      { key: 'cycles', label: '주기 수', min: 1, max: 30, step: 1 },
    ],
    trace({ wellDisease, wellDead, diseaseDead, cycles }) {
      const stay = Math.max(0, 1 - wellDisease - wellDead);
      const rows = [[1, 0, 0]];
      for (let k = 1; k <= cycles; k++) {
        const [w, d, x] = rows[k - 1];
        rows.push([w * stay, w * wellDisease + d * (1 - diseaseDead), x + w * wellDead + d * diseaseDead]);
      }
      return rows;
    },
    build(params) {
      const rows = this.trace(params);
      const names = ['Well', 'Disease', 'Dead'];
      const qaly = rows.reduce((sum, [w, d]) => sum + w + d * params.uDisease, 0);
      const life = rows.reduce((sum, [w, d]) => sum + w + d, 0);
      const last = rows.length - 1;
      const spec = { type: 'line', title: '주기별 상태 비율', x: [0, last + Math.max(1, last * 0.22)], y: [0, 1], yTicks: [0, 0.25, 0.5, 0.75, 1], format: '%', xFormat: 0, xLabel: 'Cycle', yLabel: '코호트 비율', legend: false, width: 520, height: 280,
        xTicks: Array.from({ length: Math.min(last, 10) + 1 }, (_, i) => Math.round((i * last) / Math.min(last, 10))),
        series: names.map((name, s) => ({ name, markers: last <= 12, points: rows.map((row, k) => [k, round(row[s], 4)]), label: { text: name, at: [last, round(rows[last][s], 4)], dx: 8, dy: s === 1 ? 10 : s === 0 ? -6 : 0 } })) };
      return { spec, summary: [[`${last}주기 뒤 Well, Disease, Dead`, rows[last].map(v => percent(v)).join(', ')], ['1인당 누적 QALY (0주기 포함)', qaly.toFixed(3)], ['1인당 생존 주기 수', life.toFixed(3)]] };
    },
  },
};

// The static chart and the redrawn one both come from here.
export function drawModel(kind, params) {
  const { spec, summary } = MODELS[kind].build(params);
  return { spec, summary, svg: chartSvg(spec) };
}
