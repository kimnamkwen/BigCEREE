// Runs every "R로 해보기" block (`{ t: 'try' }` in content/kb) in webR, the
// version the pages use, and checks it: no R error, and every value in `checks`
// (the slide's answer) in the output.
//   node scripts/kb/check-tries.mjs [id ...]           check
//   node scripts/kb/check-tries.mjs --write [id ...]   also store the output as the folded answer
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson, writeJson } from '../lib/files.mjs';

// The same Windows path hook as check-practices.mjs (webR's worker imports R.js by a plain path).
const resolveHook = `import { pathToFileURL } from 'node:url';
export async function resolve(specifier, context, next) {
  return /^[a-zA-Z]:/.test(specifier) ? { url: pathToFileURL(specifier).href, shortCircuit: true } : next(specifier, context);
}`;
if (process.platform === 'win32' && !process.env.R_TEMPLATE_CHECK_HOOKED) {
  const hook = `import { register } from 'node:module';\nregister(${JSON.stringify(`data:text/javascript,${encodeURIComponent(resolveHook)}`)});`;
  const { status } = spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(hook)}`, fileURLToPath(import.meta.url), ...process.argv.slice(2)], {
    stdio: 'inherit', env: { ...process.env, R_TEMPLATE_CHECK_HOOKED: '1' },
  });
  process.exit(status ?? 1);
}

const root = fileURLToPath(new URL('../..', import.meta.url));
const args = process.argv.slice(2);
const write = args.includes('--write');
const only = new Set(args.filter(arg => !arg.startsWith('--')));

const files = readdirSync(join(root, 'content/kb'), { withFileTypes: true }).filter(entry => entry.isDirectory())
  .flatMap(dir => readdirSync(join(root, 'content/kb', dir.name)).filter(name => name.endsWith('.json')).map(name => join(root, 'content/kb', dir.name, name)));

const { WebR } = await import('webr');
const webR = new WebR();
await webR.init();
let total = 0; const failures = [];
for (const path of files) {
  const chapter = readJson(path);
  const tries = chapter.sections.flatMap(section => section.body.filter(node => node.t === 'try' && (!only.size || only.has(node.id))));
  if (!tries.length) continue;
  for (const node of tries) {
    total++;
    const shelter = await new webR.Shelter();
    try {
      const env = await shelter.evalR('new.env(parent = globalenv())');
      const result = await shelter.captureR(node.code, { env, withAutoprint: true, captureStreams: true, captureConditions: false, captureGraphics: false });
      const lines = result.output.map(line => ({ type: line.type, data: line.data }));
      const output = lines.map(line => line.data).join('\n');
      const error = lines.find(line => line.type === 'stderr' && /^Error\b|^오류/.test(line.data))?.data;
      if (write && !error) node.answer = output;
      const missing = (node.checks ?? []).filter(value => !output.includes(value));
      const problems = [error && `R 오류: ${error}`, missing.length && `출력에 없음: ${missing.join(' / ')}`].filter(Boolean);
      if (problems.length) failures.push(`${node.id}: ${problems.join(', ')}`);
      console.log(`${problems.length ? 'FAIL' : 'ok  '} ${node.id}`);
    } finally {
      shelter.purge();
    }
  }
  if (write) writeJson(path, chapter);
}
webR.close();
for (const failure of failures) console.log(`--- ${failure}`);
console.log(`${total - failures.length}/${total} 통과`);
process.exitCode = failures.length ? 1 : 0;
