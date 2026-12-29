// Lesson materials from Drive to a lesson page (see .claude/skills/class-materials/SKILL.md).
// A week is "semester/course/NN" (e.g. 2026-1/economic-evaluation/14), or "course/NN" for
// Drive folders without a semester.
//   node scripts/class-materials.mjs sync [week ...]               Drive -> .materials/<week>/source/
//   node scripts/class-materials.mjs prepare week                  page images, text, removal proposals, draft
//   node scripts/class-materials.mjs convert week                  lesson draft from the PDF (no language model)
//   node scripts/class-materials.mjs convert --evaluate            converter against the lessons in this repository
//   node scripts/class-materials.mjs semester 2026-2 week [...]      match weeks with their semester (--all: every week without one)
//   node scripts/class-materials.mjs recommend week                suggested R practice templates
//   node scripts/class-materials.mjs status week                   Drive folder warnings and checks before apply
//   node scripts/class-materials.mjs apply week [--replace]        publish approved materials into the site
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncMaterials } from './class-materials/drive.mjs';
import { apply } from './class-materials/publish.mjs';
import { assignSemester, check, convert, openWeek, prepare, recommend, syncWarnings, unassignedWeeks } from './class-materials/workspace.mjs';
import { evaluate } from './converter/evaluate.mjs';
import { recommendationReasons } from './lessons/r-templates.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [command, ...args] = process.argv.slice(2);
const week = () => openWeek(root, args.find(arg => !arg.startsWith('--')));
const printWarnings = warnings => {
  if (warnings.length) console.log(`Drive 폴더 경고 ${warnings.length}건:\n- ${warnings.map(warning => `${warning.path}: ${warning.message}`).join('\n- ')}`);
};

const commands = {
  async sync() {
    const folderId = process.env.CLASS_MATERIALS_DRIVE_FOLDER_ID;
    const accessToken = process.env.CLASS_MATERIALS_DRIVE_ACCESS_TOKEN;
    if (!folderId || !accessToken) throw new Error('CLASS_MATERIALS_DRIVE_FOLDER_ID와 CLASS_MATERIALS_DRIVE_ACCESS_TOKEN을 설정해 주세요.');
    const only = args.length ? args.map(arg => openWeek(root, arg).key) : undefined;
    const { results, warnings } = await syncMaterials({ folderId, accessToken, workDir: join(root, '.materials'), only });
    for (const result of results) console.log(`${result.key}: 파일 ${result.files}개, 새로 받음 ${result.changed}개`);
    printWarnings(warnings);
  },
  async prepare() {
    const target = week();
    const result = await prepare(target);
    console.log(`${target.key}: ${result.totalPages}쪽, 삭제 제안 ${result.proposals}건, 페이지 주소 ${result.slug}`);
    if (result.textless.length) console.log(`글자 정보가 없는 쪽(눈으로 확인): ${result.textless.join(', ')}`);
  },
  async convert() {
    if (args.includes('--evaluate')) {
      const { rows, totals } = await evaluate(root);
      for (const row of rows) console.log(`${row.id}\t${row.pages}쪽\t절 경계 ${row.boundary}/${row.expected}\t근거 쪽 ${row.placed}/${row.named}\t절 ${row.produced}개(${row.basis})\t${row.valid ? '' : '형식 오류'}`);
      const percent = value => `${Math.round(value * 100)}%`;
      console.log(`\n${totals.lessons}주차: 절 경계 ${totals.boundary}/${totals.expected} (${percent(totals.boundaryRate)}, 목표 75%), 근거 쪽 ${totals.placed}/${totals.named} (${percent(totals.placedRate)}, 목표 95%), 절 개수 비율 ${totals.granularity.toFixed(2)}, 형식 통과 ${totals.valid}/${totals.lessons}`);
      return;
    }
    const target = week();
    const result = await convert(target);
    const { report } = result;
    console.log(`${target.key}: ${report.pages.total}쪽, 절 ${report.sections.length}개(근거: ${report.basis}) -> ${result.target}`);
    for (const section of report.sections) console.log(`  ${section.pages.join('-')}쪽  ${section.title}`);
    if (result.edited) console.log('draft.json을 이미 고쳐서 새 초안은 draft.next.json에 두었습니다.');
    if (report.checkFirst.length) console.log(`먼저 볼 곳 ${report.checkFirst.length}건: convert-report.json`);
  },
  semester() {
    const [semester, ...rest] = args.filter(arg => !arg.startsWith('--'));
    const keys = args.includes('--all') ? unassignedWeeks(root) : rest;
    if (!keys.length) throw new Error('사용법: node scripts/class-materials.mjs semester 2026-2 economic-evaluation/06 [...] 또는 semester 2026-2 --all');
    for (const key of keys) console.log(`${key} -> ${assignSemester(openWeek(root, key), semester).key}`);
  },
  recommend() {
    const results = recommend(week());
    if (!results.length) console.log('맞는 템플릿이 없습니다.');
    for (const item of results) console.log(`${item.id}\t${item.title}\t(${recommendationReasons(item).join(', ')})`);
  },
  status() {
    const target = week();
    if (!target.semester) console.log(`학기가 정해지지 않았습니다. 정하려면: node scripts/class-materials.mjs semester <학기> ${target.key}`);
    printWarnings(syncWarnings(target));
    const { errors } = check(target);
    console.log(errors.length ? `반영 전 고칠 것:\n- ${errors.join('\n- ')}` : '반영할 수 있습니다.');
  },
  async apply() {
    const result = await apply(week(), { replace: args.includes('--replace') });
    console.log(`${result.slug}: ${result.publishedCount}쪽 공개${result.excluded.length ? `, 제외 ${result.excluded.join(', ')}쪽` : ''}`);
    console.log(`PR 설명: ${result.prBody}`);
  },
};

try {
  if (!commands[command]) throw new Error('사용법: node scripts/class-materials.mjs sync|prepare|convert|semester|recommend|status|apply [학기/과목/주차]');
  await commands[command]();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
// pdf.js keeps a worker handle open; end the run explicitly.
process.exit(process.exitCode ?? 0);
