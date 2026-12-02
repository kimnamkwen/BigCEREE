// Loads and checks the R practice templates in content/r-templates/ (Node only).
import { existsSync, readdirSync } from 'node:fs';
import { readJson } from '../lib/files.mjs';
import { validateTemplate } from './r-templates.mjs';

const directory = new URL('../../content/r-templates/', import.meta.url);
let templates;

export function loadRTemplates() {
  if (!templates) {
    templates = new Map();
    const files = existsSync(directory) ? readdirSync(directory).filter(name => name.endsWith('.json') && name !== 'index.json').sort() : [];
    for (const name of files) {
      const template = readJson(new URL(name, directory));
      const errors = validateTemplate(template, name);
      if (errors.length) throw new Error(errors.join('\n'));
      templates.set(template.id, template);
    }
  }
  return templates;
}

export function getRTemplate(id) {
  const template = loadRTemplates().get(id);
  if (!template) throw new Error(`없는 R 템플릿입니다: ${id}`);
  return template;
}
