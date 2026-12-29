// Research introduction pages from content/research/<slug>.json.
//
// Text: a string, or { "text": "...", "verified": false } for an item not yet
// checked against the original paper (shown in orange).
//
// {
//   "slug": "electroacupuncture-cua-2020",       same as the file name
//   "status": "draft" | "reviewed",               draft shows the 검토 전 note
//   "basis": "논문 초록",                          what the summary was written from
//   "section": "trial-based-evaluation",          site section the study type links to
//   "shortTitle": "전침 병행 비용효용분석",         browser tab and list page
//   "title": Text,                                the finding, written as a sentence
//   "studyType": "임상연구 병행 경제성평가",
//   "condition": "요추 수술 후 요통",
//   "intervention": "전침",
//   "lead": Text,
//   "summary": { "population", "comparison", "result", "conclusion": Text },
//   "question": Text,
//   "importance": Text,
//   "methods": [{ "label": "설계", "value": Text }],
//   "results": [{ "label": "증분비용효과비(ICER)", "value": Text }],
//   "limits": [Text],
//   "publication": { "doi" | "pmid" | "kciUrl": "..." }   record in publications-data.js
//   "funding": Text,
//   "related": [{ "label", "publication": { ... }, "note" } | { "label", "href" }]
// }
// The year, citation and DOI come from the publication record. A related item
// with "publication" links to that record and shows its journal and year; "href"
// is a path from the site root (checked to exist) or an https address.

export const statuses = ['draft', 'reviewed'];
const publicationKeys = ['doi', 'pmid', 'kciUrl'];
const summaryFields = [['population', '대상'], ['comparison', '비교'], ['result', '결과'], ['conclusion', '결론']];

// Same menu as renewal/index.html.
const homePage = 'renewal/index.html';
const menus = [
  ['center', '센터 소개', 'index.html#center'],
  ['research', '연구 소개', 'research/index.html'],
  ['clinical', '임상 연구', 'index.html#clinical'],
  ['bigdata', '빅데이터 분석', 'index.html#bigdata'],
  ['economic', '경제성평가', 'index.html#economic'],
  ['classes', '수업', 'classes/index.html'],
  ['project', '프로젝트', 'index.html#project'],
];

const sections = {
  'clinical/case': 'index.html#clinical/case',
  'clinical/trial': 'index.html#clinical/trial',
  'trial-based-evaluation': 'index.html#trial-based-evaluation',
  'model-based-evaluation': 'index.html#model-based-evaluation',
  'budget-impact-analysis': 'index.html#budget-impact-analysis',
};

const escapeHtml = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const isText = value => (typeof value === 'string' && value.trim() !== '')
  || (value !== null && typeof value === 'object' && value.verified === false && typeof value.text === 'string' && value.text.trim() !== '' && Object.keys(value).length === 2);
const textOf = value => (typeof value === 'string' ? value : value.text);
const unverified = value => typeof value === 'object' && value.verified === false;
const isHttps = value => typeof value === 'string' && URL.canParse(value) && new URL(value).protocol === 'https:';

export function findPublication(catalog, ref) {
  if (!ref || typeof ref !== 'object') return undefined;
  const keys = Object.keys(ref);
  if (keys.length !== 1 || !publicationKeys.includes(keys[0])) return undefined;
  const [key] = keys;
  return catalog.find(paper => typeof paper[key] === 'string' && paper[key].toLowerCase() === String(ref[key]).toLowerCase());
}

export function texts(study) {
  return [
    study.title, study.lead, ...Object.values(study.summary ?? {}), study.question, study.importance,
    ...(study.methods ?? []).map(row => row.value), ...(study.results ?? []).map(row => row.value), ...(study.limits ?? []), study.funding,
  ].filter(value => value !== undefined);
}

// Returns a list of problems; empty means the file can be built.
export function validateStudy(study, { slug, catalog, exists }) {
  const errors = [];
  const need = (ok, message) => { if (!ok) errors.push(message); };
  const isString = value => typeof value === 'string' && value.trim() !== '';
  const rows = (name, value) => {
    need(Array.isArray(value) && value.length > 0, `${name}: 한 줄 이상 필요합니다.`);
    (Array.isArray(value) ? value : []).forEach((row, i) => {
      need(isString(row?.label), `${name}[${i}].label: 필요합니다.`);
      need(isText(row?.value), `${name}[${i}].value: 글 또는 {"text", "verified": false}가 필요합니다.`);
    });
  };

  need(study.slug === slug, `slug: 파일 이름(${slug})과 같아야 합니다.`);
  need(statuses.includes(study.status), `status: ${statuses.join(' 또는 ')}여야 합니다.`);
  for (const key of ['basis', 'shortTitle', 'studyType', 'condition', 'intervention']) need(isString(study[key]), `${key}: 필요합니다.`);
  need(Object.hasOwn(sections, study.section), `section: 알 수 없는 연구 분야입니다 (${study.section}).`);
  for (const key of ['title', 'lead', 'question', 'importance', 'funding']) need(isText(study[key]), `${key}: 글 또는 {"text", "verified": false}가 필요합니다.`);
  for (const [key] of summaryFields) need(isText(study.summary?.[key]), `summary.${key}: 필요합니다.`);
  rows('methods', study.methods);
  rows('results', study.results);
  need(Array.isArray(study.limits) && study.limits.length > 0 && study.limits.every(isText), 'limits: 글 목록이 필요합니다.');
  need(Boolean(findPublication(catalog, study.publication)), `publication: publications-data.js에서 찾을 수 없습니다 (${JSON.stringify(study.publication)}).`);
  (Array.isArray(study.related) ? study.related : []).forEach((item, i) => {
    need(isString(item?.label), `related[${i}].label: 필요합니다.`);
    if (item?.publication !== undefined) {
      need(Boolean(findPublication(catalog, item.publication)), `related[${i}].publication: publications-data.js에서 찾을 수 없습니다.`);
      need(item.href === undefined, `related[${i}]: publication과 href를 함께 쓸 수 없습니다.`);
    } else if (isHttps(item?.href)) {
      // external page
    } else {
      need(isString(item?.href) && !item.href.startsWith('/') && !item.href.includes('..') && exists(item.href), `related[${i}].href: 사이트 안의 파일이나 https 주소가 필요합니다 (${item?.href}).`);
    }
  });
  need(study.related === undefined || Array.isArray(study.related), 'related: 목록이어야 합니다.');
  if (study.status === 'reviewed' && errors.length === 0) {
    need(!texts(study).some(unverified), 'status: reviewed인데 확인되지 않은 항목이 남아 있습니다.');
  }
  return errors;
}

function text(value) {
  return escapeHtml(textOf(value));
}

function cell(tag, value, className = '') {
  const classes = [className, unverified(value) ? 'rs-todo' : ''].filter(Boolean).join(' ');
  return `<${tag}${classes ? ` class="${classes}"` : ''}>${text(value)}</${tag}>`;
}

function publicationLink(paper, ref) {
  if (ref.pmid) return `https://pubmed.ncbi.nlm.nih.gov/${ref.pmid}/`;
  if (ref.doi) return `https://doi.org/${paper.doi}`;
  return paper.kciUrl;
}

function citation(paper) {
  const title = paper.title.replace(/\.$/, '');
  const volume = paper.volume ? `${paper.volume}${paper.issue ? `(${paper.issue})` : ''}` : '';
  const place = [String(paper.year), [volume, paper.pages].filter(Boolean).join(':')].filter(Boolean).join(';');
  const link = paper.doi
    ? `<a href="https://doi.org/${escapeHtml(paper.doi)}" target="_blank" rel="noopener">doi:${escapeHtml(paper.doi)}</a>`
    : `<a href="${escapeHtml(paper.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${paper.pmid}/` : paper.kciUrl)}" target="_blank" rel="noopener">${paper.pmid ? `PMID ${escapeHtml(paper.pmid)}` : 'KCI'}</a>`;
  return `${escapeHtml(paper.authors)}. ${escapeHtml(title)}. <i>${escapeHtml(paper.journal)}</i>. ${escapeHtml(place)}. ${link}`;
}

function header(base, activeMenu) {
  const items = menus.map(([key, label, href]) => key === activeMenu
    ? `        <a class="menu-item active" href="${base}${href}" aria-current="location">${label}</a>`
    : `        <a class="menu-item" href="${base}${href}">${label}</a>`).join('\n');
  return `    <header class="main-header">
      <div class="logo-section">
        <svg width="46" height="46" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <rect x="2" y="3" width="20" height="18" rx="3" fill="#0369a1"></rect>
          <path d="M7 9h10M7 13h6" stroke="#fff" stroke-width="1.5" stroke-linecap="round"></path>
        </svg>
        <div>
          <a class="home-link" href="${base}${homePage}"><h1>보건의료 빅데이터 및 비교효과연구 경제성평가 센터</h1></a>
          <div class="lab-title">BigCEREE Lab<span class="lab-title-full"> (Center for Big data &amp; Comparative Effectiveness Research, Economic Evaluation in Health and Medicine)</span></div>
        </div>
      </div>
      <nav class="menu-bar" id="main-menu" aria-label="주 메뉴">
${items}
      </nav>
    </header>`;
}

function page({ base, title, noindex, body }) {
  const activeMenu = 'research';
  return `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
${noindex ? '  <meta name="robots" content="noindex" />\n' : ''}  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="${base}style.css">
  <link rel="stylesheet" href="${base}research/research.css">
  <script src="${base}site-navigation.js" defer></script>
</head>
<body>
  <a class="skip-link" href="#main-content">본문 바로가기</a>
  <div class="container">
${header(base, activeMenu)}

${body}
  </div>
</body>
</html>
`;
}

export function renderStudy(study, catalog, studies = [study]) {
  const base = '../../';
  const paper = findPublication(catalog, study.publication);
  const navLinks = studyIndex(studies, catalog).map(item => item.slug === study.slug
    ? `          <li><a class="nav-link active" href="${base}research/${item.slug}/index.html" aria-current="page">${escapeHtml(item.shortTitle)}</a></li>`
    : `          <li><a class="nav-link" href="${base}research/${item.slug}/index.html">${escapeHtml(item.shortTitle)}</a></li>`).join('\n');
  const hasTodo = texts(study).some(unverified);
  const note = study.status === 'draft'
    ? `            <p class="rs-note">검토 전: 내용은 ${escapeHtml(study.basis)} 기준이며${hasTodo ? ', 주황색 항목은 원문 확인이 필요합니다.' : ' 아직 검토하지 않았습니다.'}</p>\n`
    : '';
  const meta = [`<a href="${base}${sections[study.section]}">${escapeHtml(study.studyType)}</a>`, ...[study.condition, study.intervention, paper.year].map(escapeHtml)].join(' · ');
  const table = rows => rows.map(row => `                <tr><th>${escapeHtml(row.label)}</th>${row.cell}</tr>`).join('\n');
  const methods = table(study.methods.map(row => ({ label: row.label, cell: cell('td', row.value) })));
  const results = table(study.results.map(row => ({ label: row.label, cell: cell('td', row.value, 'num') })));
  const limits = study.limits.map(item => `              ${cell('li', item)}`).join('\n');
  const related = (study.related ?? []).map(item => {
    if (item.publication) {
      const record = findPublication(catalog, item.publication);
      const href = publicationLink(record, item.publication);
      const note = item.note ? ` ${escapeHtml(item.note)}` : '';
      return `              <li><a href="${escapeHtml(href)}" target="_blank" rel="noopener">${escapeHtml(item.label)}</a> · ${escapeHtml(record.journal)}, ${record.year}.${note}</li>`;
    }
    const external = isHttps(item.href);
    const href = external ? item.href : base + item.href;
    return `              <li><a href="${escapeHtml(href)}"${external ? ' target="_blank" rel="noopener"' : ''}>${escapeHtml(item.label)}</a>${item.note ? ` · ${escapeHtml(item.note)}` : ''}</li>`;
  }).join('\n');
  const summary = summaryFields.map(([key, label]) => {
    const value = study.summary[key];
    return `            <div><b>${label}</b><span${unverified(value) ? ' class="rs-todo"' : ''}>${text(value)}</span></div>`;
  }).join('\n');
  const section = (heading, content) => `
          <section>
            <h4>${heading}</h4>
${content}
          </section>
`;
  const fundingClass = unverified(study.funding) ? 'rs-cite rs-todo' : 'rs-cite';

  const body = `    <div class="layout">
      <aside class="side-nav">
        <h2><a href="${base}research/index.html">연구 소개</a></h2>
        <ul class="nav-list">
${navLinks}
        </ul>
      </aside>

      <main class="main-content" id="main-content" tabindex="-1">
        <article class="rs">
          <header>
${note}            ${cell('h3', study.title)}
            <p class="rs-meta">${meta}</p>
          </header>

          ${cell('p', study.lead, 'rs-lead')}

          <div class="rs-summary" role="group" aria-label="연구 요약">
${summary}
          </div>
${section('연구 질문', `            ${cell('p', study.question)}`)}${section('왜 중요한가', `            ${cell('p', study.importance)}`)}${section('연구 방법', `            <table>
              <tbody>
${methods}
              </tbody>
            </table>`)}${section('핵심 결과', `            <table>
              <tbody>
${results}
              </tbody>
            </table>`)}${section('해석 범위', `            <ul>
${limits}
            </ul>`)}${section('논문', `            <p class="rs-cite">${citation(paper)}</p>
            <p class="${fundingClass}">연구비: ${text(study.funding)}</p>`)}${related ? section('관련 자료', `            <ul class="rs-related">
${related}
            </ul>`) : ''}        </article>
      </main>
    </div>`;

  return page({ base, title: `연구 소개 · ${study.shortTitle} | BigCEREE`, noindex: study.status === 'draft', body });
}

export function studyIndex(studies, catalog) {
  return studies.map(study => ({
    slug: study.slug,
    title: textOf(study.title),
    shortTitle: study.shortTitle,
    studyType: study.studyType,
    year: findPublication(catalog, study.publication).year,
    status: study.status,
  })).sort((a, b) => b.year - a.year || a.slug.localeCompare(b.slug));
}

export function renderIndex(studies, catalog) {
  const items = studyIndex(studies, catalog)
    .map(item => `          <li>
            <a href="${escapeHtml(item.slug)}/index.html">${escapeHtml(item.title)}</a>
            <p>${escapeHtml(item.studyType)} · ${item.year}${item.status === 'draft' ? ' · <span class="rs-todo">검토 전</span>' : ''}</p>
          </li>`).join('\n');
  const body = `    <div class="layout rs-layout">
      <aside class="side-nav" hidden></aside>
      <main class="main-content" id="main-content" tabindex="-1">
        <h3>연구 소개</h3>
        <ul class="rs-list">
${items}
        </ul>
      </main>
    </div>`;
  return page({ base: '../', title: '연구 소개 | BigCEREE', noindex: studies.some(study => study.status === 'draft'), body });
}
