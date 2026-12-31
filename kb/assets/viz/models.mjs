// Models behind the charts a reader can change ("직접 조절하기"). Each model
// turns its parameters into a chart spec (drawn by chart.mjs) and a short
// summary. The build draws the static chart from a model's default values and
// copies this file and chart.mjs to kb/assets/viz/, where the page imports them
// to redraw the same chart when a slider moves, so the two cannot drift apart.
//   power     two normal curves, α, β and power (biostatistics 8 p8, 14 p14)
//   decision  expected deaths per option of the spraying decision tree (economic evaluation 10 p22)
//   markov    a three-state Markov cohort over cycles (economic evaluation 11 p35)
//   and normal, sampling, fdist, logistic, weibull, qaly, tto, halfcycle, discount,
//   regression and frontier (points can be dragged), km (Kaplan-Meier).
import { FN, chartSvg } from './chart.mjs';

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

// ---------- more models ----------
const POPULATION = [6, 8, 10, 12, 14];
const fCritical = (d1, d2, alpha) => {
  const cdf = FN.fCdf({ d1, d2 });
  let lo = 0; let hi = 60;
  for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; if (cdf(mid) < 1 - alpha) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
};
// Least squares line through points.
const fitLine = (points) => {
  const n = points.length; const mx = points.reduce((s, p) => s + p[0], 0) / n; const my = points.reduce((s, p) => s + p[1], 0) / n;
  const sxy = points.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0); const sxx = points.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
  const b = sxx ? sxy / sxx : 0; return { a: my - b * mx, b, my };
};
// Efficiency frontier from the origin (no programme): strong, then extended dominance.
export function frontier(points, names) {
  const items = points.map((p, i) => ({ name: names[i], e: p[0], c: p[1] }));
  for (const it of items) {
    const by = items.find(o => o !== it && o.e >= it.e && o.c <= it.c && (o.e > it.e || o.c < it.c));
    if (by) it.status = 'strong';
  }
  let kept = [{ name: 'O', e: 0, c: 0 }, ...items.filter(it => !it.status).sort((x, y) => x.e - y.e || x.c - y.c)];
  for (;;) {
    const icer = kept.map((it, i) => (i ? (it.c - kept[i - 1].c) / (it.e - kept[i - 1].e) : 0));
    const bad = icer.findIndex((v, i) => i > 0 && i < kept.length - 1 && v > icer[i + 1]);
    if (bad < 0) { kept.forEach((it, i) => { it.icer = icer[i]; }); break; }
    kept[bad].status = 'extended';
    kept = kept.filter((_, i) => i !== bad);
  }
  return { items, kept };
}
const kmCurve = (patients) => {
  const rows = patients.map(([t, d]) => ({ t, d })).sort((a, b) => a.t - b.t || b.d - a.d);
  let s = 1; const steps = [[0, 1]];
  const times = [...new Set(rows.filter(r => r.d).map(r => r.t))];
  for (const t of times) {
    const atRisk = rows.filter(r => r.t >= t).length; const deaths = rows.filter(r => r.t === t && r.d).length;
    s *= (atRisk - deaths) / atRisk; steps.push([t, round(s, 4)]);
  }
  const end = Math.max(...rows.map(r => r.t));
  if (steps.at(-1)[0] < end) steps.push([end, steps.at(-1)[1]]);
  return { steps, last: s, median: steps.find(([, v]) => v <= 0.5)?.[0] };
};

Object.assign(MODELS, {
  normal: {
    controls: [
      { key: 'k', label: '표준편차의 배수 k', min: 0.1, max: 3.5, step: 0.01 },
      { key: 'tails', label: '구간', type: 'select', options: [['2', 'μ ± kσ (양쪽)'], ['1', 'kσ 아래 (한쪽)']] },
    ],
    build({ k, tails }) {
      const two = String(tails) === '2';
      const share = two ? 2 * pnorm(k) - 1 : pnorm(k);
      const spec = { type: 'fn', title: '정규분포에서 평균으로부터 표준편차 1, 2, 3배 안의 비율', x: [-3.5, 3.5], y: [0, 0.45], xTicks: [-3, -2, -1, 0, 1, 2, 3], xFormat: 0, yTicks: [0, 0.1, 0.2, 0.3, 0.4], legend: false,
        series: [{ fn: 'normal', params: { mu: 0, sigma: 1 }, name: '정규분포' }],
        bands: [{ from: -3, to: 3, opacity: 0.06 }, { from: -2, to: 2, opacity: 0.08 }, { from: -1, to: 1, opacity: 0.1 }, { from: two ? -k : -3.5, to: k, opacity: 0.28, label: percent(share), labelY: 0.2 }],
        marks: two ? [{ x: -round(k, 2) }, { x: round(k, 2) }] : [{ x: round(k, 2) }],
        xLabel: 'μ로부터 떨어진 표준편차(σ)의 수' };
      return { spec, summary: [[two ? `μ ± ${k.toFixed(2)}σ 안의 비율` : `μ + ${k.toFixed(2)}σ 아래의 비율`, percent(share, 2)], ['그 밖의 비율', percent(1 - share, 2)]] };
    },
  },

  sampling: {
    controls: [{ key: 'n', label: '표본 크기 n', min: 1, max: 4, step: 1 }],
    build({ n }) {
      let counts = new Map([[0, 1]]);
      for (let i = 0; i < n; i++) { const next = new Map(); for (const [sum, c] of counts) for (const v of POPULATION) next.set(sum + v, (next.get(sum + v) ?? 0) + c); counts = next; }
      const sums = [...counts.keys()].sort((a, b) => a - b);
      const values = sums.map(s => counts.get(s));
      const label = s => String(round(s / n, 2));
      const spec = { type: 'bar', title: `크기 ${n}인 표본평균의 분포`, categories: sums.map(label), values, yMax: Math.ceil(Math.max(...values) * 1.2), yLabel: '빈도수', ...(sums.length > 9 ? { labels: false } : {}) };
      return { spec, summary: [['가능한 표본 수 (복원추출)', String(5 ** n)], ['표본평균의 평균', '10'], ['표본평균의 분산 = 8 / n', round(8 / n, 3).toString()]] };
    },
  },

  fdist: {
    controls: [
      { key: 'd1', label: '분자 자유도 df1', min: 1, max: 20, step: 1 },
      { key: 'd2', label: '분모 자유도 df2', min: 1, max: 60, step: 1 },
      { key: 'alpha', label: '유의수준 α', min: 0.01, max: 0.2, step: 0.01 },
    ],
    build({ d1, d2, alpha }) {
      const crit = round(fCritical(d1, d2, alpha), 2);
      const spec = { type: 'fn', title: `F 분포의 확률밀도함수와 누적분포함수 (df1 = ${d1}, df2 = ${d2})`, x: [0, 20], y: [0, 1], xTicks: [0, 5, 10, 15, 20], xFormat: 0, xLabel: 'x value',
        series: [{ fn: 'f', params: { d1, d2 }, from: 0.01, name: 'PDF' }, { fn: 'fCdf', params: { d1, d2 }, from: 0.01, name: 'CDF', dashed: true }],
        marks: [{ x: crit, label: `임계값 ${crit}` }] };
      return { spec, summary: [[`F(${d1}, ${d2})의 임계값 (α = ${alpha})`, String(crit)]] };
    },
  },

  logistic: {
    controls: [
      { key: 'mu', label: '중심 μ', min: -8, max: 8, step: 0.5 },
      { key: 's', label: '척도 s', min: 0.25, max: 4, step: 0.25 },
    ],
    build({ mu, s }) {
      const p = x => 1 / (1 + Math.exp(-(x - mu) / s));
      const spec = { type: 'line', title: 'Logistic regression 함수', x: [-15, 15], y: [0, 1.2], xTicks: [-15, -10, -5, 0, 5, 10, 15], xFormat: 0, yTicks: [0, 0.2, 0.4, 0.6, 0.8, 1, 1.2], legend: false,
        series: [{ name: 'p(x)', markers: true, points: Array.from({ length: 21 }, (_, i) => [i - 10, round(p(i - 10), 6)]) }] };
      return { spec, summary: [['p(0)', p(0).toFixed(3)], ['p = 0.5가 되는 x', String(mu)], ['중심에서의 기울기 1 / (4s)', (1 / (4 * s)).toFixed(3)]] };
    },
  },

  weibull: {
    controls: [
      { key: 'lambda', label: 'λ (척도)', min: 0.00005, max: 0.002, step: 0.00001 },
      { key: 'gamma', label: 'γ (모양)', min: 0.3, max: 3, step: 0.01 },
      { key: 'years', label: '연수', min: 2, max: 30, step: 1 },
    ],
    build({ lambda, gamma, years }) {
      const H = t => lambda * t ** gamma;
      const tp = Array.from({ length: years }, (_, i) => round(1 - Math.exp(H(i * 365) - H((i + 1) * 365)), 6));
      const top = Math.max(0.01, Math.ceil((Math.max(...tp) * 1.2) / 0.005) * 0.005);
      const spec = { type: 'line', title: 'Weibull Model Transition Probability', x: [0, years + 2], y: [0, round(top, 3)], format: '%', xTicks: Array.from({ length: Math.floor((years + 2) / 2) + 1 }, (_, i) => i * 2), yTicks: Array.from({ length: Math.round(top / 0.005) + 1 }, (_, i) => round(i * 0.005, 3)),
        series: [{ name: 'Transition probability', markers: true, points: tp.map((v, i) => [i + 1, v]) }] };
      return { spec, summary: [['1년차 전이확률', percent(tp[0], 2)], [`${years}년차 전이확률`, percent(tp.at(-1), 2)], ['위험의 변화', gamma < 1 ? '시간이 갈수록 감소 (γ < 1)' : gamma > 1 ? '시간이 갈수록 증가 (γ > 1)' : '일정 (γ = 1)']] };
    },
  },

  qaly: {
    controls: [
      { key: 'qolA', label: '침 치료 없음: QOL', min: 0, max: 1, step: 0.05 },
      { key: 'yearsA', label: '침 치료 없음: 생존 연수', min: 1, max: 10, step: 0.5 },
      { key: 'qolB', label: '침 치료: QOL', min: 0, max: 1, step: 0.05 },
      { key: 'yearsB', label: '침 치료: 생존 연수', min: 1, max: 10, step: 0.5 },
    ],
    build({ qolA, yearsA, qolB, yearsB }) {
      const spec = { type: 'line', title: '침 치료 여부에 따른 QOL과 생존 기간', x: [0, 10.5], y: [0, 1], yTicks: [0, round(qolA, 2), round(qolB, 2), 1].filter((v, i, a) => a.indexOf(v) === i).sort((x, y) => x - y), format: 2, xTicks: [], yLabel: 'QOL', xLabel: 'Life years (Quantity of Life)',
        series: [{ name: 'Without Acupuncture', step: true, points: [[0, qolA], [yearsA, qolA], [yearsA, 0]] }, { name: 'With Acupuncture', step: true, dashed: true, points: [[0, qolB], [yearsB, qolB], [yearsB, 0]] }],
        notes: [{ x: yearsA, y: -0.06, text: 'Time 1 dead' }, { x: yearsB, y: -0.06, text: 'Time 2 dead' }, { x: 0.6, y: 0.97, text: 'Perfect Health = 1', anchor: 'start' }] };
      const a = qolA * yearsA; const b = qolB * yearsB;
      return { spec, summary: [['QALY (침 치료 없음)', a.toFixed(2)], ['QALY (침 치료)', b.toFixed(2)], ['얻는 QALY', (b - a).toFixed(2)]] };
    },
  },

  tto: {
    controls: [
      { key: 'x', label: '완전한 건강으로 사는 연수 x', min: 0.5, max: 20, step: 0.5 },
      { key: 't', label: '상태 i로 사는 연수 t', min: 1, max: 20, step: 0.5 },
    ],
    build({ x, t, style = 'types' }) {
      const u = Math.min(1, x / t);
      const span = Math.max(x, t) * 1.15;
      const spec = style === 'utility'
        ? { type: 'line', title: 'Time trade-off for a chronic health state preferred to death', x: [0, round(span, 2)], y: [0, 1.15], xTicks: [], yTicks: [0, round(u, 3), 1].filter((v, i, a) => a.indexOf(v) === i).sort((p, q) => p - q), format: 2, yLabel: 'Value', xLabel: 'Time', legend: false,
          series: [{ name: 'Alternative 2', step: true, points: [[0, 1], [x, 1], [x, 0]], label: { text: 'Alternative 2 (HEALTHY)', at: [0.3, 1], dx: 0, dy: -10 } }, { name: 'Alternative 1', step: true, dashed: true, points: [[0, round(u, 3)], [t, round(u, 3)], [t, 0]], label: { text: 'Alternative 1 (STATE i, hᵢ)', at: [0.3, round(u, 3)], dx: 0, dy: -10 } }],
          notes: [{ x, y: -0.06, text: `x = ${x}` }, { x: t, y: -0.06, text: `t = ${t}` }] }
        : { type: 'line', title: 'Time trade-off', x: [0, round(span, 2)], y: [0, 1.1], yTicks: [0, round(u, 3), 1].filter((v, i, a) => a.indexOf(v) === i).sort((p, q) => p - q), format: 2, xTicks: [], yLabel: 'QOL', xLabel: 'time', legend: false,
          series: [{ name: '완전한 건강', step: true, points: [[0, 1], [x, 1], [x, 0]], label: { text: '완전한 건강 (1)', at: [0.3, 1], dx: 0, dy: -10 } }, { name: '상태 i', step: true, dashed: true, points: [[0, round(u, 3)], [t, round(u, 3)], [t, 0]], label: { text: 'State i', at: [Math.min(x, t) + 0.4, round(u, 3)], dx: 0, dy: -10 } }],
          notes: [{ x, y: -0.06, text: 'x Years' }, { x: t, y: -0.06, text: 't Years' }] };
      return { spec, summary: [['U(i) = x / t', u.toFixed(3)]] };
    },
  },

  halfcycle: {
    controls: [
      { key: 'rate', label: '감소율 r (S(t) = 100 e^(−rt))', min: 0.01, max: 0.3, step: 0.01 },
      { key: 'cycles', label: '주기 수', min: 4, max: 30, step: 1 },
      { key: 'mode', label: '전이 시점', type: 'select', options: [['end', 'cycle 끝 (과소 추정)'], ['start', 'cycle 시작 (과대 추정)'], ['half', 'cycle 중간 (half-cycle correction)']] },
    ],
    build({ rate, cycles, mode }) {
      const S = t => 100 * Math.exp(-rate * t);
      const at = { end: k => k, start: k => k - 1, half: k => k - 0.5 }[mode];
      const bars = Array.from({ length: cycles }, (_, i) => round(S(at(i + 1)), 1));
      const title = { end: 'cycle 끝에서 전이한다고 볼 때 (과소 추정)', start: 'cycle 시작에서 전이한다고 볼 때 (과대 추정)', half: 'Half-cycle correction (cycle 중간)' }[mode];
      const step = cycles <= 16 ? 4 : 5;
      const spec = { type: 'line', title, x: [0, round(cycles + 0.6, 1)], y: [0, 105], xTicks: [1, ...Array.from({ length: Math.floor(cycles / step) }, (_, i) => (i + 1) * step)], yTicks: [0, 25, 50, 75, 100], format: 0, xFormat: 0, xLabel: 'Cycle', yLabel: 'Fraction of cohort in state (%)', legend: false, width: 360, height: 220,
        polygons: bars.map((h, i) => ({ points: [[i + 0.06, 0], [i + 0.06, h], [i + 0.94, h], [i + 0.94, 0]], opacity: 0.22 })),
        series: [{ name: 'S(t)', color: 1, points: Array.from({ length: cycles * 2 + 1 }, (_, k) => [k / 2, round(S(k / 2), 1)]) }] };
      const sum = bars.reduce((a, b) => a + b, 0); const area = (100 * (1 - Math.exp(-rate * cycles))) / rate;
      return { spec, summary: [['막대의 합 (상태에 머문 양)', sum.toFixed(1)], ['곡선 아래 넓이', area.toFixed(1)], ['차이', `${(sum - area >= 0 ? '+' : '')}${(sum - area).toFixed(1)} (${percent((sum - area) / area)})`]] };
    },
  },

  discount: {
    controls: [
      { key: 'rate', label: '할인율 r', min: 0, max: 0.1, step: 0.005 },
      { key: 'years', label: '기간 (년)', min: 1, max: 30, step: 1 },
      { key: 'amount', label: '해마다의 효과', min: 10, max: 200, step: 10 },
    ],
    build({ rate, years, amount }) {
      const values = Array.from({ length: years }, (_, i) => round(amount / (1 + rate) ** i, 2));
      const spec = { type: 'bar', title: '해마다 같은 효과의 현재가치', categories: values.map((_, i) => String(i + 1)), values, yMax: Math.ceil(amount * 1.15), xLabel: '연도', yLabel: '현재가치', ...(years > 12 ? { labels: false } : {}), format: 1 };
      const total = values.reduce((a, b) => a + b, 0);
      return { spec, summary: [['할인한 합계', total.toFixed(1)], ['할인하지 않은 합계', String(amount * years)], [`${years}년차 할인 계수 1 / (1 + r)^${years - 1}`, (1 / (1 + rate) ** (years - 1)).toFixed(4)]] };
    },
  },

  regression: {
    controls: [0, 1, 2, 3].map(i => ({ key: `points.${i}.1`, label: `점 ${i + 1}의 y`, min: 0, max: 9, step: 0.1 })),
    drag: { key: 'points', series: 1, x: [0.3, 10], y: [0, 9] },
    build({ points }) {
      const { a, b, my } = fitLine(points);
      const fit = x => a + b * x;
      const sst = points.reduce((s, [, y]) => s + (y - my) ** 2, 0); const sse = points.reduce((s, [x, y]) => s + (y - fit(x)) ** 2, 0);
      const spec = { type: 'line', title: 'SST = SSR + SSE', x: [0, 11], y: [0, 9.5], xTicks: [], yTicks: [], xLabel: 'X', yLabel: 'Y', legend: false, width: 520, height: 300,
        series: [{ name: 'Ŷ', points: [[0, round(fit(0), 3)], [10.5, round(fit(10.5), 3)]], label: { text: 'Ŷ = β̂₀ + β̂₁X', at: [10.5, round(fit(10.5), 3)], dx: -4, dy: -12, anchor: 'end' } },
          { name: 'y', line: false, markers: true, hollow: true, color: 2, points: points.map(([x, y]) => [round(x, 2), round(y, 2)]) },
          { name: 'ŷ', line: false, markers: true, points: points.map(([x]) => [round(x, 2), round(fit(x), 3)]) }],
        segments: [{ from: [0, round(my, 3)], to: [10.5, round(my, 3)], dashed: true }, ...points.map(([x, y]) => ({ from: [round(x, 2), round(y, 2)], to: [round(x, 2), round(fit(x), 3)] })), ...points.map(([x]) => ({ from: [round(x, 2), round(fit(x), 3)], to: [round(x, 2), round(my, 3)], dashed: true }))],
        notes: [{ x: 0.2, y: round(my, 3) + 0.3, text: 'ȳ', anchor: 'start' }] };
      return { spec, summary: [['회귀식', `ŷ = ${a.toFixed(2)} + ${b.toFixed(2)}x`], ['SST', sst.toFixed(2)], ['SSR', (sst - sse).toFixed(2)], ['SSE', sse.toFixed(2)], ['R² = SSR / SST', sst ? ((sst - sse) / sst).toFixed(3) : '–']] };
    },
  },

  frontier: {
    controls: ['A', 'B', 'C', 'D', 'E', 'F'].map((name, i) => ({ key: `points.${i}.1`, label: `${name}의 비용`, min: 0.2, max: 10, step: 0.1 })),
    drag: { key: 'points', series: 0, x: [0.2, 9.8], y: [0.2, 10.2] },
    build({ points }) {
      const names = ['A', 'B', 'C', 'D', 'E', 'F'];
      const { items, kept } = frontier(points, names);
      const tag = { strong: '강한 열등', extended: '확장 열등' };
      const spec = { type: 'line', title: '비용효과 평면의 효율경계선', x: [0, 10], y: [0, 10.5], xTicks: [], yTicks: [], xLabel: '효과', yLabel: '비용', legend: false, height: 320,
        series: [{ name: '대안', line: false, markers: true, points: points.map(([e, c]) => [round(e, 2), round(c, 2)]) }],
        segments: kept.slice(1).map((it, i) => ({ from: [round(kept[i].e, 2), round(kept[i].c, 2)], to: [round(it.e, 2), round(it.c, 2)] })),
        notes: items.map(it => ({ x: round(it.e, 2) + 0.25, y: round(it.c, 2), text: it.status ? `${it.name}: ${tag[it.status]}` : it.name, anchor: 'start' })) };
      const route = kept.slice(1).map(it => `${it.name} (ICER ${it.icer.toFixed(2)})`).join(' → ');
      return { spec, summary: [['효율경계선', `O → ${route}`], ['열등 대안', items.filter(it => it.status).map(it => `${it.name} ${tag[it.status]}`).join(', ') || '없음']] };
    },
  },

  km: {
    controls: [0, 1, 2, 3, 4].flatMap(i => [
      { key: `patients.${i}.0`, label: `환자 ${i + 1}의 시간(개월)`, min: 1, max: 6, step: 1 },
      { key: `patients.${i}.1`, label: `환자 ${i + 1}`, type: 'select', options: [['1', '사망 (×)'], ['0', '중도절단 (○)']] },
    ]),
    build({ patients }) {
      const list = patients.map(([t, d]) => [Number(t), Number(d)]);
      const { steps, last, median } = kmCurve(list);
      const spec = { type: 'line', title: 'Kaplan-Meier Curve', x: [0, 6.6], y: [0, 1.05], xTicks: [1, 2, 3, 4, 5, 6], yTicks: [0, 0.2, 0.4, 0.6, 0.8, 1], format: 1, xFormat: 0, xLabel: '시간(개월)', yLabel: '생존율', legend: false, width: 460, height: 240,
        series: [{ name: '생존율', step: true, color: 1, points: steps }] };
      // The patients' follow-up above the curve, drawn from the same values.
      const timeline = { type: 'line', title: '환자별 추적', x: [-0.6, 6.6], y: [0.4, 5.6], xTicks: [1, 2, 3, 4, 5, 6], yTicks: [], xFormat: 0, xLabel: '시간(개월)', legend: false, width: 460, height: 240,
        series: [{ name: '추적', line: false, points: [[0, 1]] }],
        segments: list.map(([t], i) => ({ from: [0, 5 - i], to: [t, 5 - i] })).concat([1, 2, 3, 4, 5, 6].map(t => ({ from: [t, 0.4], to: [t, 5.4], dashed: true }))),
        notes: list.map(([t, d], i) => ({ x: t, y: 5 - i, text: d ? '×' : '○' })).concat(list.map((_, i) => ({ x: -0.35, y: 5 - i, text: `환자 ${i + 1}`, anchor: 'end' }))) };
      return { spec, before: [timeline], summary: [['마지막 생존율', last.toFixed(3)], ['중앙 생존 시간', median ? `${median}개월` : '50% 아래로 내려가지 않음']] };
    },
  },
});

// The static chart and the redrawn one both come from here.
// `before` holds charts drawn from the same values that sit above the main one.
export function drawModel(kind, params) {
  const { spec, summary, before = [] } = MODELS[kind].build(params);
  return { spec, before, summary, svg: chartSvg(spec) };
}
