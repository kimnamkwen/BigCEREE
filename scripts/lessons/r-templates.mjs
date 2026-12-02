// R practice templates (content/r-templates/<id>.json) and recommendations.
// Runs in Node and in the browser (the administration demo imports it).

const placeholder = /\{\{(\w+)\}\}/g;

export function templateDefaults(template) {
  return Object.fromEntries(template.params.map(param => [param.name, param.default]));
}

export function fillTemplate(template, values = {}) {
  const merged = { ...templateDefaults(template), ...values };
  return template.code.replace(placeholder, (_, name) => {
    if (!(name in merged)) throw new Error(`${template.id}: ${name} 값이 없습니다.`);
    const value = String(merged[name]);
    if (/[\r\n]/.test(value)) throw new Error(`${template.id}: ${name} 값은 한 줄이어야 합니다.`);
    return value;
  });
}

export function validateTemplate(template, fileName) {
  const errors = [];
  const where = template?.id ?? fileName;
  if (!template || typeof template !== 'object') return [`${fileName}: 객체가 아닙니다.`];
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(template.id ?? '')) errors.push(`${where}: id는 소문자 단어를 -로 이어야 합니다.`);
  if (fileName && fileName !== `${template.id}.json`) errors.push(`${where}: 파일 이름은 ${template.id}.json이어야 합니다.`);
  for (const key of ['title', 'description', 'code']) {
    if (typeof template[key] !== 'string' || !template[key].trim()) errors.push(`${where}: ${key}가 없습니다.`);
  }
  for (const key of ['tags', 'keywords', 'params']) {
    if (!Array.isArray(template[key])) errors.push(`${where}: ${key}는 목록이어야 합니다.`);
  }
  for (const key of ['courses', 'lessons', 'pkgs']) {
    if (template[key] !== undefined && !(Array.isArray(template[key]) && template[key].every(value => typeof value === 'string'))) {
      errors.push(`${where}: ${key}는 글자 목록이어야 합니다.`);
    }
  }
  for (const lesson of template.lessons ?? []) {
    if (!/^[a-z-]+\/\d{2}-[a-z0-9-]+$/.test(lesson)) errors.push(`${where}: lessons는 과목/주차 형식이어야 합니다: ${lesson}`);
  }
  if (errors.length) return errors;
  const names = new Set(template.params.map(param => param.name));
  for (const param of template.params) {
    if (!/^\w+$/.test(param.name ?? '') || !param.label || param.default === undefined) errors.push(`${where}: 값마다 name, label, default가 필요합니다.`);
  }
  for (const [, name] of template.code.matchAll(placeholder)) {
    if (!names.has(name)) errors.push(`${where}: {{${name}}}에 해당하는 값 정의가 없습니다.`);
  }
  for (const name of names) {
    if (!template.code.includes(`{{${name}}}`)) errors.push(`${where}: ${name} 값이 코드에 쓰이지 않습니다.`);
  }
  if (template.example && !Array.isArray(template.example.expect)) errors.push(`${where}: example.expect는 목록이어야 합니다.`);
  return errors;
}

function plainText(value) {
  return String(value ?? '').replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').normalize('NFKC').toLowerCase();
}

function lessonText(lesson) {
  return plainText([
    lesson.heading?.title,
    lesson.heading?.meta,
    ...(lesson.toc ?? []).flatMap(item => [item.label, ...(item.children ?? []).map(child => child.label)]),
    ...(lesson.blocks ?? []).map(block => block.t === 'html' ? block.html : block.t === 'r' ? block.label : ''),
  ].join(' '));
}

// Ranks templates written for this lesson first, then by keyword matches in the
// lesson. Templates already used are left out.
export function recommendTemplates(lesson, templates, { limit = 5 } = {}) {
  const text = lessonText(lesson);
  const key = `${lesson.course}/${lesson.slug}`;
  const used = new Set((lesson.blocks ?? []).filter(block => block.t === 'r' && block.template).map(block => block.template));
  return templates
    .filter(template => !used.has(template.id) && (!template.courses || template.courses.includes(lesson.course)))
    .map(template => {
      const forLesson = template.lessons?.includes(key) ?? false;
      const matched = template.keywords.filter(keyword => text.includes(plainText(keyword)));
      return { id: template.id, title: template.title, forLesson, matched, score: matched.length + (forLesson ? 100 : 0) };
    })
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, limit);
}

// Why a template was recommended: written for this lesson, then the matched words.
export const recommendationReasons = item => [...(item.forLesson ? ['이 수업용'] : []), ...item.matched];
