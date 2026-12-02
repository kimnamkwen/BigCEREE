// Administration demo (D5): choose R practice templates for a lesson, decide
// removal proposals, and download the edited files. Nothing is saved to the repository.
import { fillTemplate, recommendTemplates, templateDefaults } from '../../scripts/class-materials/r-templates.mjs';
import { actions, kinds, validateReview } from '../../scripts/class-materials/review.mjs';

const $ = id => document.getElementById(id);
const base = new URL('../../', import.meta.url);
const getJson = async path => {
  const response = await fetch(new URL(path, base), { cache: 'no-store' });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
};

const templates = new Map();
let lesson;
let review;
let reviewName = 'review.json';

function element(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function download(name, value) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2) + '\n'], { type: 'application/json' }));
  element('a', { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}

// Places a new practice can go: the end, or after a section heading.
function positions() {
  const list = [{ label: '본문 끝', index: lesson.blocks.length }];
  lesson.blocks.forEach((block, index) => {
    if (block.t !== 'html') return;
    for (const match of block.html.matchAll(/<h[23] id="([^"]+)">(.*?)<\/h[23]>/g)) {
      list.push({ label: `${match[2].replace(/<[^>]+>/g, '')} 아래`, index: index + 1 });
    }
  });
  return list;
}

function practiceCode(block) {
  return block.template ? fillTemplate(templates.get(block.template), block.values) : block.code;
}

function renderPractice(block, number) {
  const box = element('div', { className: 'practice' });
  const label = element('input', { type: 'text', value: block.label });
  label.addEventListener('input', () => { block.label = label.value; renderProblems(); });
  const mode = element('select');
  mode.add(new Option('직접 쓴 코드', ''));
  for (const template of templates.values()) mode.add(new Option(`템플릿: ${template.title}`, template.id));
  mode.value = block.template ?? '';
  const params = element('div', { className: 'row' });
  const code = element('textarea', { rows: 8 });
  const remove = element('button', { type: 'button', textContent: '삭제' });

  function refresh() {
    params.replaceChildren();
    if (block.template) {
      const template = templates.get(block.template);
      for (const param of template.params) {
        const input = element('input', { type: 'text', value: block.values?.[param.name] ?? param.default });
        input.addEventListener('input', () => {
          block.values = { ...block.values, [param.name]: input.value };
          showCode();
        });
        params.append(element('label', {}, param.label, input));
      }
    }
    showCode();
  }
  function showCode() {
    code.readOnly = Boolean(block.template);
    try {
      code.value = practiceCode(block);
    } catch (error) {
      code.value = `오류: ${error.message}`;
    }
    renderProblems();
  }
  mode.addEventListener('change', () => {
    if (mode.value) {
      block.template = mode.value;
      block.values = {};
      delete block.code;
    } else {
      block.code = practiceCode(block);
      delete block.template;
      delete block.values;
    }
    refresh();
    renderRecommendations();
  });
  code.addEventListener('input', () => { if (!block.template) { block.code = code.value; renderProblems(); } });
  remove.addEventListener('click', () => {
    lesson.blocks.splice(lesson.blocks.indexOf(block), 1);
    render();
  });
  box.append(
    element('div', { className: 'row' }, element('strong', { textContent: `실습 ${number}` }), element('label', {}, '이름', label), element('label', {}, '방식', mode), remove),
    params,
    code,
  );
  refresh();
  return box;
}

function renderRecommendations() {
  const list = $('recommendations');
  const items = recommendTemplates(lesson, [...templates.values()]);
  list.replaceChildren(...items.map(item => {
    const add = element('button', { type: 'button', textContent: '추가' });
    add.addEventListener('click', () => addPractice(item.id, lesson.blocks.length));
    return element('li', {}, `${item.title} (일치: ${item.matched.join(', ')}) `, add);
  }));
  if (!items.length) list.append(element('li', { textContent: '이 수업 내용과 맞는 템플릿이 없습니다.' }));
}

function addPractice(templateId, index) {
  const count = lesson.blocks.filter(block => block.t === 'r').length;
  const template = templates.get(templateId);
  lesson.blocks.splice(index, 0, { t: 'r', label: `R · 실습 ${count + 1}. ${template.title}`, template: templateId, values: templateDefaults(template) });
  render();
}

function renderReview() {
  const container = $('review');
  $('download-review').hidden = !review;
  if (!review) { container.replaceChildren(); return; }
  const errors = validateReview(review, Math.max(...review.proposals.map(p => p.page), 1));
  const rows = review.proposals.map(proposal => {
    const decision = element('select');
    for (const [value, text] of [['pending', '미결정'], ['approve', '승인'], ['reject', '반려']]) decision.add(new Option(text, value));
    decision.value = proposal.decision;
    decision.addEventListener('change', () => { proposal.decision = decision.value; renderReview(); renderProblems(); });
    const action = element('select');
    for (const [value, text] of Object.entries(actions)) action.add(new Option(text, value));
    action.value = proposal.action;
    action.addEventListener('change', () => { proposal.action = action.value; renderReview(); });
    const image = element('img', { className: 'page', alt: `${proposal.page}쪽`, loading: 'lazy' });
    image.src = new URL(`../../.materials/${lesson.course}/${lesson.slug.slice(0, 2)}/pages/p${String(proposal.page).padStart(2, '0')}.webp`, import.meta.url);
    image.onerror = () => image.remove();
    return element('tr', {},
      element('td', { textContent: proposal.id }),
      element('td', {}, `${proposal.page}쪽`, element('br'), image),
      element('td', { textContent: `${kinds[proposal.kind] ?? proposal.kind}: ${proposal.text ?? ''}` }),
      element('td', { textContent: `${proposal.reason} (${proposal.source === 'claude' ? 'Claude' : '자동 검사'})` }),
      element('td', {}, action),
      element('td', {}, decision));
  });
  const head = element('tr', {}, ...['ID', '쪽', '내용', '이유', '처리', '결정'].map(text => element('th', { textContent: text })));
  container.replaceChildren(
    element('table', {}, element('thead', {}, head), element('tbody', {}, ...rows)),
    ...errors.map(error => element('p', { className: 'error', textContent: error })),
  );
}

function renderProblems() {
  const problems = [];
  lesson.blocks.forEach(block => {
    if (block.t !== 'r') return;
    if (!block.label?.trim()) problems.push('이름이 없는 실습이 있습니다.');
    try { if (!practiceCode(block)?.trim()) problems.push(`${block.label}: 코드가 비어 있습니다.`); } catch (error) { problems.push(`${block.label}: ${error.message}`); }
  });
  const pending = review?.proposals.filter(p => p.decision === 'pending').length ?? 0;
  if (pending) problems.push(`결정하지 않은 삭제 제안이 ${pending}건 있습니다. 모두 결정해야 공개할 수 있습니다.`);
  $('problems').replaceChildren(...(problems.length ? problems.map(text => element('li', { className: 'error', textContent: text })) : [element('li', { className: 'ok', textContent: '내보낼 수 있습니다.' })]));
}

function render() {
  const practices = lesson.blocks.filter(block => block.t === 'r');
  $('practices').replaceChildren(...practices.map((block, index) => renderPractice(block, index + 1)));
  if (!practices.length) $('practices').append(element('p', { textContent: '이 수업에는 R 실습이 없습니다.' }));
  $('new-position').replaceChildren(...positions().map(item => new Option(item.label, item.index)));
  renderRecommendations();
  renderReview();
  renderProblems();
}

async function openLesson(key) {
  const [course, slug] = key.split('/');
  lesson = await getJson(`content/lessons/${course}/${slug}.json`);
  review = undefined;
  $('review-file').value = '';
  $('status').textContent = `${lesson.heading?.title ?? slug}: R 실습 ${lesson.blocks.filter(b => b.t === 'r').length}개`;
  render();
}

async function start() {
  const [lessons, templateIds] = await Promise.all([getJson('content/lessons/index.json'), getJson('content/r-templates/index.json')]);
  for (const id of templateIds) templates.set(id, await getJson(`content/r-templates/${id}.json`));
  for (const item of lessons) $('lesson').add(new Option(`${item.course} · ${item.title}`, `${item.course}/${item.slug}`));
  for (const template of templates.values()) $('new-template').add(new Option(template.title, template.id));
  $('lesson').addEventListener('change', () => openLesson($('lesson').value));
  $('add-practice').addEventListener('click', () => addPractice($('new-template').value, Number($('new-position').value)));
  $('download-lesson').addEventListener('click', () => download(`${lesson.slug}.json`, lesson));
  $('download-review').addEventListener('click', () => download(reviewName, review));
  $('review-file').addEventListener('change', async event => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      review = JSON.parse(await file.text());
      reviewName = file.name;
    } catch {
      review = undefined;
      $('status').textContent = 'review.json을 읽을 수 없습니다.';
    }
    renderReview();
    renderProblems();
  });
  await openLesson($('lesson').value);
}

start().catch(error => { $('status').textContent = `불러오지 못했습니다: ${error.message}`; });
