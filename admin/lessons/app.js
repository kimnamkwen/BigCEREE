// Administration demo (D5): choose R practice templates for a lesson, decide
// removal proposals, and download the edited files. Nothing is saved to the repository.
import { fillTemplate, recommendTemplates, recommendationReasons, templateDefaults } from '../../scripts/lessons/r-templates.mjs';
import { actions, kinds, validateReview } from '../../scripts/class-materials/review.mjs';
import { lessonEnvironment, runPractice } from './runner.js';

const $ = id => document.getElementById(id);
const root = new URL('../../', import.meta.url);
const sections = ['overview', 'practices', 'recommendations', 'review', 'export'];
const templates = new Map();
const state = { lesson: undefined, original: '', review: undefined, reviewOriginal: '', reviewName: 'review.json' };

async function getJson(path) {
  const response = await fetch(new URL(path, root), { cache: 'no-store' });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.flat().filter(child => child !== undefined && child !== null && child !== false));
  return node;
}

const setting = (label, control, { help, stack } = {}) => h('div', { className: stack ? 'setting stack' : 'setting' },
  h('div', {}, h('div', { className: 'setting-label' }, label), help && h('div', { className: 'setting-help' }, help)),
  h('div', { className: 'setting-control' }, control));

const group = (title, rows, actionsNode) => h('div', { className: 'group' },
  title && h('div', { className: 'group-title' }, h('span', {}, title), actionsNode), rows);

function segmented(options, value, onChange) {
  return h('div', { className: 'segmented', role: 'group' }, options.map(([key, label]) =>
    h('button', { type: 'button', 'aria-pressed': String(key === value), onclick: () => onChange(key) }, label)));
}

function select(options, value, onChange) {
  const node = h('select', { onchange: () => onChange(node.value) }, options.map(([key, label]) => new Option(label, key)));
  node.value = value;
  return node;
}

function download(name, value) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2) + '\n'], { type: 'application/json' }));
  h('a', { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}

// ---------- lesson data ----------

const practices = () => state.lesson.blocks.filter(block => block.t === 'r');

// What a test run needs: the current code, its packages and the lesson's R setup.
function practicePayload(block) {
  const template = block.template ? templates.get(block.template) : undefined;
  return {
    title: `${state.lesson.heading?.title ?? state.lesson.slug} · ${block.label}`,
    code: practiceCode(block),
    packages: block.pkgs ?? template?.pkgs ?? [],
    environment: lessonEnvironment(state.lesson),
  };
}

function showResult(container, result) {
  container.replaceChildren(
    h('pre', { className: result.error ? 'run-output error' : 'run-output' }, result.error ? `오류: ${result.error}` : result.text),
    ...result.images.map(src => h('img', { className: 'run-plot', src, alt: 'R 그래프' })),
  );
}

// Runner windows wait for their practice; they ask with a "ready" message.
const runnerWindows = new Map();
window.addEventListener('message', event => {
  if (event.origin !== location.origin || event.data?.type !== 'runner-ready') return;
  const payload = runnerWindows.get(event.source);
  if (payload) event.source.postMessage({ type: 'run-practice', payload }, location.origin);
});

function openRunner(block) {
  const runner = window.open(new URL('run.html', import.meta.url), '_blank');
  if (!runner) {
    $('status').textContent = '새 창이 차단되었습니다';
    return;
  }
  runnerWindows.set(runner, practicePayload(block));
}

function practiceCode(block) {
  return block.template ? fillTemplate(templates.get(block.template), block.values) : block.code;
}

function problems() {
  const list = [];
  for (const block of practices()) {
    if (!block.label?.trim()) list.push('이름이 없는 실습');
    try {
      if (!practiceCode(block)?.trim()) list.push(`${block.label}: 코드 없음`);
    } catch (error) {
      list.push(`${block.label}: ${error.message}`);
    }
  }
  if (state.review) {
    list.push(...validateReview(state.review, Math.max(1, ...state.review.proposals.map(p => p.page))));
    const pending = state.review.proposals.filter(p => p.decision === 'pending').length;
    if (pending) list.push(`결정하지 않은 삭제 제안 ${pending}건`);
  }
  return list;
}

// Places a new practice can go: the end of the body or below a section heading.
function positions() {
  const list = [['end', '본문 끝']];
  state.lesson.blocks.forEach((block, index) => {
    if (block.t !== 'html') return;
    for (const match of block.html.matchAll(/<h[23] id="[^"]+">(.*?)<\/h[23]>/g)) {
      list.push([String(index + 1), `${match[1].replace(/<[^>]+>/g, '')} 아래`]);
    }
  });
  return list;
}

function addPractice(templateId, position = 'end') {
  const template = templates.get(templateId);
  const index = position === 'end' ? state.lesson.blocks.length : Number(position);
  state.lesson.blocks.splice(index, 0, {
    t: 'r', label: `R · 실습 ${practices().length + 1}. ${template.title}`, template: templateId, values: templateDefaults(template),
  });
  render();
}

// ---------- panels ----------

function renderOverview() {
  const { lesson } = state;
  const used = practices().filter(block => block.template).length;
  const pageUrl = new URL(`classes/${lesson.course}/${lesson.slug}/present/index.html?preview=1`, root);
  $('overview').replaceChildren(
    setting('과목', h('span', { className: 'value' }, lesson.heading?.courseName ?? lesson.course)),
    setting('제목', h('span', { className: 'value' }, lesson.heading?.title ?? lesson.slug)),
    setting('원본 슬라이드', h('span', { className: 'value' }, `${lesson.assets?.totalSlides ?? '-'}쪽`)),
    setting('R 실습', h('span', { className: 'value' }, `${practices().length}개 (템플릿 ${used}개)`)),
    setting('수업 화면', h('a', { className: 'btn', href: pageUrl, target: '_blank', rel: 'noopener' }, '열기')),
  );
}

function renderPractice(block, number) {
  const templateOptions = [...templates.values()].map(template => [template.id, template.title]);
  const switchMode = mode => {
    if (mode === 'template' && !block.template) {
      block.template = templateOptions[0][0];
      block.values = templateDefaults(templates.get(block.template));
      delete block.code;
    } else if (mode === 'code' && block.template) {
      block.code = practiceCode(block);
      delete block.template;
      delete block.values;
    }
    render();
  };
  const code = h('textarea', {
    readOnly: Boolean(block.template), spellcheck: false, 'aria-label': `실습 ${number} 코드`,
    oninput: () => { block.code = code.value; updateChrome(); },
  });
  const showCode = () => {
    try { code.value = practiceCode(block); } catch (error) { code.value = `오류: ${error.message}`; }
  };
  showCode();

  const rows = [
    setting('이름', h('input', { type: 'text', value: block.label, oninput: event => { block.label = event.target.value; updateChrome(); } })),
    setting('방식', segmented([['code', '직접 작성'], ['template', '템플릿']], block.template ? 'template' : 'code', switchMode)),
  ];
  if (block.template) {
    const template = templates.get(block.template);
    rows.push(setting('템플릿', select(templateOptions, block.template, id => {
      block.template = id;
      block.values = templateDefaults(templates.get(id));
      render();
    })));
    rows.push(setting('값', h('div', { className: 'params' }, template.params.map(param => h('label', {}, param.label,
      h('input', { type: 'text', value: block.values?.[param.name] ?? param.default, oninput: event => {
        block.values = { ...block.values, [param.name]: event.target.value };
        showCode();
        updateChrome();
      } })))), { stack: true }));
  }
  rows.push(setting('코드', code, { stack: true }));
  const output = h('div', { className: 'run-result', 'aria-live': 'polite' });
  const run = h('button', { type: 'button', className: 'btn primary', onclick: async () => {
    run.disabled = true;
    const payload = practicePayload(block);
    const result = await runPractice(payload, message => output.replaceChildren(h('p', { className: 'run-status' }, message)));
    showResult(output, result);
    run.disabled = false;
  } }, '실행');
  const popup = h('button', { type: 'button', className: 'btn', onclick: () => openRunner(block) }, '새 창에서 실행');
  rows.push(setting('테스트', [run, popup]));
  rows.push(h('div', { className: 'setting stack run-row' }, output));
  const remove = h('button', { type: 'button', className: 'btn danger', onclick: () => {
    state.lesson.blocks.splice(state.lesson.blocks.indexOf(block), 1);
    render();
  } }, '삭제');
  return group(`실습 ${number}`, rows, remove);
}

function renderPractices() {
  const list = practices();
  $('practices').replaceChildren(...(list.length ? list.map((block, index) => renderPractice(block, index + 1)) : [group(null, h('p', { className: 'empty' }, 'R 실습 없음'))]));
  const position = $('new-position');
  position.replaceChildren(...positions().map(([key, label]) => new Option(label, key)));
}

function renderRecommendations() {
  const items = recommendTemplates(state.lesson, [...templates.values()]);
  $('recommendations').replaceChildren(...(items.length
    ? items.map(item => setting(item.title, h('button', { type: 'button', className: 'btn', onclick: () => addPractice(item.id) }, '추가'),
      { help: h('span', {}, recommendationReasons(item).map(word => h('span', { className: 'tag' }, word))) }))
    : [h('p', { className: 'empty' }, '추천 없음')]));
  return items.length;
}

function renderReview() {
  const container = $('review');
  if (!state.review) { container.replaceChildren(); return; }
  const week = state.lesson.slug.slice(0, 2);
  container.replaceChildren(...state.review.proposals.map(proposal => {
    const image = h('img', { className: 'thumb', alt: `${proposal.page}쪽`, loading: 'lazy', onerror: () => image.remove() });
    image.src = new URL(`.materials/${state.lesson.course}/${week}/pages/p${String(proposal.page).padStart(2, '0')}.webp`, root);
    const decisionLabel = { pending: '미결정', approve: '승인', reject: '반려' }[proposal.decision];
    return group(`${proposal.id} · ${proposal.page}쪽 · ${kinds[proposal.kind] ?? proposal.kind}`, [
      setting('이유', h('span', { className: 'value' }, proposal.reason), {
        help: [proposal.text, proposal.source === 'claude' ? 'Claude 제안' : '자동 검사'].filter(Boolean).join(' · '),
      }),
      setting('처리', select(Object.entries(actions), proposal.action, value => { proposal.action = value; render(); })),
      setting('결정', segmented([['approve', '승인'], ['reject', '반려']], proposal.decision, value => {
        proposal.decision = proposal.decision === value ? 'pending' : value;
        render();
      })),
      setting('쪽', image, { stack: true }),
    ], h('span', { className: `decision-${proposal.decision}` }, decisionLabel));
  }));
}

function renderProblems() {
  const list = problems();
  $('problems').replaceChildren(...(list.length
    ? list.map(text => h('li', { className: 'error' }, text))
    : [h('li', { className: 'ok' }, '문제 없음')]));
  return list.length;
}

// Counts in the menu and the save bar follow every edit.
function updateChrome(recommendationCount) {
  const counts = {
    practices: practices().length,
    review: state.review?.proposals.filter(p => p.decision === 'pending').length ?? '',
    problems: renderProblems() || '',
  };
  if (recommendationCount !== undefined) counts.recommendations = recommendationCount || '';
  for (const [key, value] of Object.entries(counts)) {
    const node = document.querySelector(`[data-count="${key}"]`);
    node.textContent = value;
    node.classList.toggle('attention', key !== 'practices' && Boolean(value));
  }
  const dirty = JSON.stringify(state.lesson) !== state.original || (state.review && JSON.stringify(state.review) !== state.reviewOriginal);
  $('savebar').classList.toggle('dirty', Boolean(dirty));
  $('status').textContent = dirty ? '저장하지 않은 변경 있음' : '변경 없음';
  $('discard').disabled = !dirty;
  document.querySelector('[data-download="review"]').disabled = !state.review;
}

function render() {
  renderOverview();
  renderPractices();
  renderReview();
  updateChrome(renderRecommendations());
}

function showSection(name) {
  const section = sections.includes(name) ? name : 'overview';
  for (const panel of document.querySelectorAll('[data-panel]')) panel.hidden = panel.dataset.panel !== section;
  for (const button of document.querySelectorAll('[data-section]')) {
    if (button.dataset.section === section) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
}

async function openLesson(key) {
  const [course, slug] = key.split('/');
  state.lesson = await getJson(`content/lessons/${course}/${slug}.json`);
  state.original = JSON.stringify(state.lesson);
  state.review = undefined;
  $('review-file').value = '';
  render();
}

async function start() {
  const [lessons, templateIds] = await Promise.all([getJson('content/lessons/index.json'), getJson('content/r-templates/index.json')]);
  for (const id of templateIds) templates.set(id, await getJson(`content/r-templates/${id}.json`));
  $('lesson').replaceChildren(...lessons.map(item => new Option(item.title, `${item.course}/${item.slug}`)));
  $('new-template').replaceChildren(...[...templates.values()].map(template => new Option(template.title, template.id)));

  $('lesson').addEventListener('change', () => openLesson($('lesson').value));
  $('add-practice').addEventListener('click', () => addPractice($('new-template').value, $('new-position').value));
  $('discard').addEventListener('click', () => {
    state.lesson = JSON.parse(state.original);
    if (state.review) state.review = JSON.parse(state.reviewOriginal);
    render();
  });
  for (const button of document.querySelectorAll('[data-download]')) {
    button.addEventListener('click', () => {
      if (button.dataset.download === 'lesson') download(`${state.lesson.slug}.json`, state.lesson);
      else if (state.review) download(state.reviewName, state.review);
    });
  }
  for (const button of document.querySelectorAll('[data-section]')) {
    button.addEventListener('click', () => { history.replaceState(null, '', `#${button.dataset.section}`); showSection(button.dataset.section); });
  }
  $('review-file').addEventListener('change', async event => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      state.review = JSON.parse(await file.text());
      state.reviewOriginal = JSON.stringify(state.review);
      state.reviewName = file.name;
    } catch {
      state.review = undefined;
      $('status').textContent = '파일을 읽을 수 없습니다';
    }
    render();
  });
  showSection(location.hash.slice(1));
  await openLesson($('lesson').value);
}

start().catch(error => { $('status').textContent = `불러오지 못했습니다: ${error.message}`; });
