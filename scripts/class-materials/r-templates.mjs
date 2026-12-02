// R practice templates (content/r-templates/<id>.json) and recommendations.
// Runs in Node and in the browser (the administration demo imports it).

const placeholder = /\{\{(\w+)\}\}/g;

export function templateDefaults(template) {
  return Object.fromEntries(template.params.map(param => [param.name, param.default]));
}

export function fillTemplate(template, values = {}) {
  const merged = { ...templateDefaults(template), ...values };
  return template.code.replace(placeholder, (_, name) => {
    if (!(name in merged)) throw new Error(`${template.id}: no value for ${name}`);
    const value = String(merged[name]);
    if (/[\r\n]/.test(value)) throw new Error(`${template.id}: ${name} must be one line`);
    return value;
  });
}

export function validateTemplate(template, fileName) {
  const errors = [];
  const where = template?.id ?? fileName;
  if (!template || typeof template !== 'object') return [`${fileName}: not an object`];
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(template.id ?? '')) errors.push(`${where}: id must use lower-case words joined by -`);
  if (fileName && fileName !== `${template.id}.json`) errors.push(`${where}: file name must be ${template.id}.json`);
  for (const key of ['title', 'description', 'code']) {
    if (typeof template[key] !== 'string' || !template[key].trim()) errors.push(`${where}: ${key} is missing`);
  }
  for (const key of ['tags', 'keywords', 'params']) {
    if (!Array.isArray(template[key])) errors.push(`${where}: ${key} must be a list`);
  }
  if (errors.length) return errors;
  const names = new Set(template.params.map(param => param.name));
  for (const param of template.params) {
    if (!/^\w+$/.test(param.name ?? '') || !param.label || param.default === undefined) errors.push(`${where}: each parameter needs name, label and default`);
  }
  for (const [, name] of template.code.matchAll(placeholder)) {
    if (!names.has(name)) errors.push(`${where}: {{${name}}} has no parameter`);
  }
  for (const name of names) {
    if (!template.code.includes(`{{${name}}}`)) errors.push(`${where}: parameter ${name} is not used`);
  }
  if (template.example && !Array.isArray(template.example.expect)) errors.push(`${where}: example.expect must be a list`);
  return errors;
}

function plainText(value) {
  return String(value ?? '').replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').normalize('NFKC').toLowerCase();
}

export function lessonText(lesson) {
  return plainText([
    lesson.heading?.title,
    lesson.heading?.meta,
    ...(lesson.toc ?? []).flatMap(item => [item.label, ...(item.children ?? []).map(child => child.label)]),
    ...(lesson.blocks ?? []).map(block => block.t === 'html' ? block.html : block.t === 'r' ? block.label : ''),
  ].join(' '));
}

// Ranks templates by keyword matches in the lesson. Templates already used are left out.
export function recommendTemplates(lesson, templates, { limit = 3 } = {}) {
  const text = lessonText(lesson);
  const used = new Set((lesson.blocks ?? []).filter(block => block.t === 'r' && block.template).map(block => block.template));
  return templates
    .filter(template => !used.has(template.id) && (!template.courses || template.courses.includes(lesson.course)))
    .map(template => {
      const matched = template.keywords.filter(keyword => text.includes(plainText(keyword)));
      return { id: template.id, title: template.title, matched, score: matched.length };
    })
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, limit);
}
