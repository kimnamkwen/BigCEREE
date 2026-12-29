// Lesson book (/kb/) and practices (/practice/).
//   node scripts/kb.mjs convert [course | course/slug ...] [--force]   PDF -> content/kb/ (converter)
//   node scripts/kb.mjs practices                                      lesson R cells -> content/practices/
//   node scripts/kb.mjs build                                          content -> kb/, practice/, api/v1/
//   node scripts/kb.mjs check                                          built files match the content
import { fileURLToPath } from 'node:url';
import { convertChapters } from './kb/chapters.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const [command, ...args] = process.argv.slice(2);
const flags = new Set(args.filter(arg => arg.startsWith('--')));
const names = args.filter(arg => !arg.startsWith('--'));

async function main() {
  switch (command) {
    case 'convert': {
      const lines = await convertChapters(root, { force: flags.has('--force'), only: names.length ? new Set(names) : undefined });
      console.log(lines.join('\n'));
      break;
    }
    case 'practices': {
      const { extractPractices } = await import('./kb/practices.mjs');
      console.log(extractPractices(root).join('\n'));
      break;
    }
    case 'build': {
      const { buildSite } = await import('./kb/site.mjs');
      const files = buildSite(root, { write: true });
      console.log(`자료집 파일 ${files.length}개를 만들었습니다.`);
      break;
    }
    case 'check': {
      const { buildSite } = await import('./kb/site.mjs');
      const { checkContent } = await import('./kb/validate.mjs');
      const problems = checkContent(root);
      const stale = buildSite(root, { write: false }).filter(file => !file.same).map(file => `${file.path}: 데이터와 다릅니다(build를 다시 실행)`);
      for (const line of [...problems, ...stale]) console.log(line);
      if (problems.length || stale.length) process.exitCode = 1;
      else console.log('자료집 데이터와 페이지가 맞습니다.');
      break;
    }
    default:
      console.log('사용법: node scripts/kb.mjs convert|practices|build|check');
      process.exitCode = 1;
  }
}

await main();
