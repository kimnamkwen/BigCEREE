// Runs every R practice template with its default values in webR (the same
// version the lesson pages use) and checks that each example.expect string
// appears in the output. Slow: webR and the R packages are downloaded.
//   node scripts/lessons/check-r-templates.mjs [template-id ...]
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadRTemplates } from './r-template-store.mjs';
import { fillTemplate } from './r-templates.mjs';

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

const { WebR } = await import('webr');
const vas = readFileSync(new URL('../../lessons/bios-data/vas.csv', import.meta.url));
const timeoutMs = 120_000;

const only = new Set(process.argv.slice(2));
const templates = [...loadRTemplates().values()].filter(template => !only.size || only.has(template.id));
const unknown = [...only].filter(id => !loadRTemplates().has(id));
if (unknown.length) throw new Error(`없는 R 템플릿입니다: ${unknown.join(', ')}`);

const started = Date.now();
const webR = new WebR();
await webR.init();
await webR.FS.writeFile('/home/web_user/vas.csv', vas);
await webR.evalRVoid('setwd("/home/web_user")');
const installed = new Set();

const withTimeout = (promise, label) => Promise.race([
  promise,
  new Promise((_, reject) => setTimeout(() => reject(new Error(`${label}: ${timeoutMs / 1000}초 안에 끝나지 않았습니다.`)), timeoutMs).unref()),
]);

async function run(template) {
  const missing = (template.pkgs ?? []).filter(name => !installed.has(name));
  if (missing.length) {
    await withTimeout(webR.installPackages(missing, { quiet: true }), `패키지 설치 ${missing.join(', ')}`);
    missing.forEach(name => installed.add(name));
  }
  const shelter = await new webR.Shelter();
  try {
    const env = await shelter.evalR('new.env(parent = globalenv())');
    await webR.evalRVoid('grDevices::pdf(NULL)');
    const result = await withTimeout(shelter.captureR(fillTemplate(template), {
      env, withAutoprint: true, captureStreams: true, captureConditions: false, captureGraphics: false,
    }), '실행');
    const error = result.output.find(line => line.type === 'stderr' && /^Error\b/.test(line.data));
    if (error) throw new Error(`R 오류: ${error.data}`);
    return result.output.map(line => line.data).join('\n');
  } finally {
    await webR.evalRVoid('grDevices::graphics.off()');
    shelter.purge();
  }
}

const failures = [];
for (const template of templates) {
  const begin = Date.now();
  let problem;
  try {
    const output = await run(template);
    const missing = (template.example?.expect ?? []).filter(text => !output.includes(text));
    if (missing.length) problem = `출력에 없음: ${missing.map(text => JSON.stringify(text)).join(', ')}\n${output}`;
  } catch (error) {
    problem = error?.message ?? String(error);
  }
  const seconds = ((Date.now() - begin) / 1000).toFixed(1);
  console.log(`${problem ? 'FAIL' : 'ok  '} ${template.id} (${seconds}s)`);
  if (problem) failures.push({ id: template.id, problem });
}
webR.close();

for (const { id, problem } of failures) console.log(`\n--- ${id}\n${problem}`);
console.log(`\n${templates.length - failures.length}/${templates.length} 통과, ${((Date.now() - started) / 1000).toFixed(0)}초`);
process.exitCode = failures.length ? 1 : 0;
