const root = new URL('../', document.currentScript.src);

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  Object.assign(el, props);
  el.append(...children.filter(child => child != null));
  return el;
}

async function getJson(path) {
  const response = await fetch(new URL(path, root), { cache: 'no-cache' });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}

function fill(list, items, empty) {
  list.replaceChildren(...(items.length ? items : [h('li', { className: 'rn-empty', textContent: empty })]));
}

function link(href, text) {
  return h('a', { href: new URL(href, root).href, textContent: text });
}

async function showClasses() {
  const openList = document.querySelector('[data-open-lessons]');
  const courseList = document.querySelector('[data-courses]');
  try {
    const [courses, lessons, access] = await Promise.all([
      getJson('content/courses.json'),
      getJson('content/lessons/index.json'),
      getJson('classes/access.json').catch(() => ({ open: {} })),
    ]);
    const open = courses.flatMap(course => (access.open?.[course.id] ?? []).map(week => {
      const lesson = lessons.find(item => item.course === course.id && item.slug.startsWith(`${week}-`));
      if (!lesson) return null;
      return h('li', {},
        link(`classes/${course.id}/${lesson.slug}/present/index.html`, lesson.title.replace(/^\d+\.\s*/, '')),
        h('span', { className: 'rn-meta', textContent: `${course.name} ${Number(week)}주차` }));
    })).filter(Boolean);
    fill(openList, open, '지금 입장할 수 있는 수업이 없습니다.');
    fill(courseList, courses.map(course => {
      const count = lessons.filter(item => item.course === course.id).length;
      return h('li', {},
        link(`classes/${course.id}/index.html`, course.name),
        h('span', { className: 'rn-meta', textContent: `준비된 주차 ${count}개` }));
    }), '등록된 과목이 없습니다.');
  } catch {
    fill(openList, [], '수업 정보를 불러오지 못했습니다.');
    courseList.replaceChildren();
  }
}

async function showResearch() {
  const list = document.querySelector('[data-research]');
  try {
    const studies = await getJson('research/index.json');
    fill(list, studies.slice(0, 4).map(study => h('li', {},
      link(`research/${study.slug}/index.html`, study.title),
      h('span', { className: 'rn-meta', textContent: [study.type ?? study.studyType, study.year].filter(Boolean).join(' · ') }))),
    '아직 소개한 연구가 없습니다.');
  } catch {
    fill(list, [], '연구 소개를 불러오지 못했습니다.');
  }
}

function paperHref(paper) {
  if (paper.doi) return `https://doi.org/${paper.doi}`;
  if (paper.pmid) return `https://pubmed.ncbi.nlm.nih.gov/${paper.pmid}/`;
  return paper.kciUrl || paper.url;
}

function showPapers() {
  const list = document.querySelector('[data-papers]');
  const papers = typeof publicationCatalog === 'undefined' ? [] : publicationCatalog;
  const recent = papers
    .map((paper, index) => ({ paper, index }))
    .sort((a, b) => b.paper.year - a.paper.year || a.index - b.index)
    .slice(0, 5)
    .map(({ paper }) => {
      const href = paperHref(paper);
      const title = href
        ? h('a', { href, target: '_blank', rel: 'noopener', textContent: paper.title })
        : h('span', { textContent: paper.title });
      return h('li', {}, title, h('span', { className: 'rn-meta', textContent: `${paper.journal} · ${paper.year}` }));
    });
  fill(list, recent, '논문 목록을 불러오지 못했습니다.');
}

showPapers();
showClasses();
showResearch();
