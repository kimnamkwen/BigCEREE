// Runs every practice in webR (the version the pages use) and checks it.
//   node scripts/kb/check-practices.mjs [id ...]           check: no R error, every check passes
//   node scripts/kb/check-practices.mjs --write [id ...]   (re)write checks and example output from a run
//
// The practices of a lesson run one after another in one R environment, as on
// the page, after the lesson's setup (R code, CSV text bound to variables,
// files in the working folder). `--write` runs each lesson twice and keeps only
// output lines that come out the same both times (random numbers differ).
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson, writeJson } from '../lib/files.mjs';

// webR's worker imports R.js through a plain path, which Node's ESM loader
// rejects on Windows; this hook turns such paths into file URLs. The worker
// inherits it only from the command line, so the script restarts itself.
const resolveHook = `import { pathToFileURL } from 'node:url';
export async function resolve(specifier, context, next) {
  return /^[a-zA-Z]:/.test(specifier) ? { url: pathToFileURL(specifier).href, shortCircuit: true } : next(specifier, context);
}`;
const windowsPathHook = `import { register } from 'node:module';
register(${JSON.stringify(`data:text/javascript,${encodeURIComponent(resolveHook)}`)});`;
if (process.platform === 'win32' && !process.env.R_TEMPLATE_CHECK_HOOKED) {
  const { status } = spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(windowsPathHook)}`, fileURLToPath(import.meta.url), ...process.argv.slice(2)], {
    stdio: 'inherit', env: { ...process.env, R_TEMPLATE_CHECK_HOOKED: '1' },
  });
  process.exit(status ?? 1);
}

const root = fileURLToPath(new URL('../..', import.meta.url));
const args = process.argv.slice(2);
const write = args.includes('--write');
const only = new Set(args.filter(arg => !arg.startsWith('--')));
const timeoutMs = 180_000;
// survminer and its dependencies can take several minutes to download.
const installTimeoutMs = 600_000;

const courses = readJson(join(root, 'content/courses.json'));
const practices = courses.flatMap((course) => {
  const folder = join(root, 'content/practices', course.id);
  return readdirSync(folder).filter(name => name.endsWith('.json')).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .map(name => ({ path: join(folder, name), practice: readJson(join(folder, name)) }));
});
const chosen = practices.filter(({ practice }) => !only.size || only.has(practice.id) || only.has(practice.env) || only.has(practice.course));
const byLesson = Map.groupBy(chosen, ({ practice }) => `${practice.course}/${practice.env}`);

const { WebR } = await import('webr');
const webR = new WebR();
await webR.init();
await webR.evalRVoid('setwd("/home/web_user")');
const installed = new Set();

const withTimeout = (promise, label, ms = timeoutMs) => Promise.race([
  promise,
  new Promise((_, reject) => setTimeout(() => reject(new Error(`${label}: ${ms / 1000}초 안에 끝나지 않았습니다.`)), ms).unref()),
]);

async function install(packages) {
  const missing = packages.filter(name => !installed.has(name));
  if (!missing.length) return;
  await withTimeout(webR.installPackages(missing, { quiet: true }), `패키지 설치 ${missing.join(', ')}`, installTimeoutMs);
  missing.forEach(name => installed.add(name));
}

// A fresh environment with the lesson's setup in it.
async function lessonEnv(shelter, course, slug) {
  const env = readJson(join(root, 'content/practices', course, '_env', `${slug}.json`));
  for (const file of env.files) await webR.FS.writeFile(`/home/web_user/${file.path}`, readFileSync(join(root, file.src)));
  const renv = await shelter.evalR('new.env(parent = globalenv())');
  for (const [name, file] of Object.entries(env.bind)) await renv.bind(name, readFileSync(join(root, file), 'utf8'));
  if (env.setup) await shelter.captureR(env.setup, { env: renv, captureStreams: true, captureConditions: false, captureGraphics: false });
  return renv;
}

async function runCode(shelter, renv, code) {
  await webR.evalRVoid('grDevices::pdf(NULL)');
  try {
    const result = await withTimeout(shelter.captureR(code, {
      env: renv, withAutoprint: true, captureStreams: true, captureConditions: false, captureGraphics: false,
    }), '실행');
    const lines = result.output.map(line => ({ type: line.type, data: line.data }));
    const error = lines.find(line => line.type === 'stderr' && /^Error\b|^오류/.test(line.data));
    return { output: lines.map(line => line.data).join('\n'), error: error?.data };
  } catch (error) {
    return { output: '', error: error?.message ?? String(error) };
  } finally {
    await webR.evalRVoid('grDevices::graphics.off()');
  }
}

async function runLesson(key, items) {
  const [course, slug] = key.split('/');
  const shelter = await new webR.Shelter();
  try {
    await install([...new Set(items.flatMap(({ practice }) => practice.packages))]);
    const renv = await lessonEnv(shelter, course, slug);
    const results = new Map();
    for (const { practice } of items) {
      // A practice checked alone still gets the ones it needs.
      for (const id of practice.requires ?? []) {
        if (!results.has(id)) {
          const needed = practices.find(other => other.practice.id === id)?.practice;
          if (needed) results.set(id, await runCode(shelter, renv, needed.starter.code));
        }
      }
      results.set(practice.id, await runCode(shelter, renv, practice.starter.code));
    }
    return results;
  } finally {
    shelter.purge();
  }
}

// Output lines worth checking: with a number or a word, not just punctuation, and the same in both runs.
function stableLines(first, second) {
  const again = new Set(second.split('\n').map(line => line.trim()));
  const lines = first.split('\n').map(line => line.trim()).filter(line => line.length >= 3 && again.has(line) && /[0-9A-Za-z가-힣]/.test(line));
  const withNumbers = lines.filter(line => /\d/.test(line));
  const pick = (withNumbers.length ? withNumbers : lines);
  return [...new Set(pick)].slice(-3);
}

function checkOutput(practice, result) {
  const problems = [];
  if (result.error) problems.push(`R 오류: ${result.error}`);
  for (const check of practice.checks) {
    if (check.type === 'output-includes' && !result.output.includes(check.value)) problems.push(`출력에 없음: ${JSON.stringify(check.value)}`);
  }
  if (!practice.checks.length) problems.push('확인 조건이 없습니다(--write로 만듦)');
  return problems;
}

const started = Date.now();
const failures = [];
for (const [key, items] of byLesson) {
  const begin = Date.now();
  let first;
  try {
    first = await runLesson(key, items);
  } catch (error) {
    for (const { practice } of items) failures.push({ id: practice.id, problem: error?.message ?? String(error) });
    console.log(`FAIL ${key}: ${error?.message ?? error}`);
    continue;
  }
  const second = write ? await runLesson(key, items) : undefined;
  for (const { path, practice } of items) {
    const result = first.get(practice.id);
    if (write) {
      const again = second.get(practice.id);
      const lines = result.error ? [] : stableLines(result.output, again.output);
      practice.checks = [{ type: 'no-error' }, ...lines.map(value => ({ type: 'output-includes', value }))];
      practice.example = { output: result.output, ...(result.output !== again.output && { varies: true }) };
      writeJson(path, practice);
    }
    const problems = checkOutput(practice, result);
    if (problems.length) failures.push({ id: practice.id, problem: problems.join('\n') });
  }
  const failed = items.filter(({ practice }) => failures.some(failure => failure.id === practice.id)).length;
  console.log(`${failed ? 'FAIL' : 'ok  '} ${key} 실습 ${items.length}개 (${((Date.now() - begin) / 1000).toFixed(1)}s)`);
}
webR.close();

for (const { id, problem } of failures) console.log(`\n--- ${id}\n${problem}`);
console.log(`\n${chosen.length - failures.length}/${chosen.length} 통과, ${((Date.now() - started) / 1000).toFixed(0)}초`);
process.exitCode = failures.length ? 1 : 0;
