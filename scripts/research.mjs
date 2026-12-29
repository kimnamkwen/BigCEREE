// Research introduction pages from data files.
//   node scripts/research.mjs build   content/research/<slug>.json -> research/<slug>/index.html, research/index.html, research/index.json
//   node scripts/research.mjs check   every data file is valid and the generated files are up to date
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import publicationCatalog from '../publications-data.js';
import { readJson, readText } from './lib/files.mjs';
import { renderIndex, renderStudy, studyIndex, validateStudy } from './research/format.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = join(root, 'content', 'research');
const outDir = join(root, 'research');
const asJson = value => JSON.stringify(value, null, 2) + '\n';

function writeCrlf(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text.replace(/\r?\n/g, '\r\n'));
}

function readStudies() {
  const slugs = existsSync(dataDir) ? readdirSync(dataDir).filter(file => file.endsWith('.json')).map(file => file.slice(0, -5)).sort() : [];
  const problems = [];
  const studies = slugs.map(slug => {
    const study = readJson(join(dataDir, `${slug}.json`));
    const errors = validateStudy(study, { slug, catalog: publicationCatalog, exists: path => existsSync(join(root, path)) });
    problems.push(...errors.map(error => `${slug}: ${error}`));
    return study;
  });
  if (problems.length) throw new Error(problems.join('\n'));
  return studies;
}

function outputs(studies) {
  return new Map([
    ...studies.map(study => [join(outDir, study.slug, 'index.html'), renderStudy(study, publicationCatalog, studies)]),
    [join(outDir, 'index.html'), renderIndex(studies, publicationCatalog)],
    [join(outDir, 'index.json'), asJson(studyIndex(studies, publicationCatalog))],
  ]);
}

const relative = path => path.slice(root.length + 1).replace(/\\/g, '/');

function build() {
  for (const [path, text] of outputs(readStudies())) {
    writeCrlf(path, text);
    console.log(`만듦 ${relative(path)}`);
  }
}

function check() {
  const studies = readStudies();
  const failures = [...outputs(studies)].filter(([path, text]) => !existsSync(path) || readText(path) !== text).map(([path]) => relative(path));
  const slugs = new Set(studies.map(study => study.slug));
  const orphans = existsSync(outDir)
    ? readdirSync(outDir, { withFileTypes: true }).filter(entry => entry.isDirectory() && !slugs.has(entry.name)).map(entry => `research/${entry.name}/ (데이터 없음)`)
    : [];
  failures.push(...orphans);
  if (failures.length) throw new Error(`데이터와 다른 파일: ${failures.join(', ')}\n실행: node scripts/research.mjs build`);
  console.log(`연구 소개 페이지와 데이터가 같습니다: ${studies.length}개`);
}

const [command] = process.argv.slice(2);
try {
  if (command === 'build') build();
  else if (command === 'check') check();
  else throw new Error('사용법: node scripts/research.mjs build|check');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
