// Lesson materials from Drive to a lesson page (see .claude/skills/class-materials/SKILL.md).
//   node scripts/class-materials.mjs sync [course/NN ...]          Drive -> .materials/<course>/<NN>/source/
//   node scripts/class-materials.mjs prepare course/NN              page images, text, removal proposals, draft
//   node scripts/class-materials.mjs recommend course/NN            suggested R practice templates
//   node scripts/class-materials.mjs status course/NN               checks before apply
//   node scripts/class-materials.mjs apply course/NN [--replace]    publish approved materials into the site
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncMaterials } from './class-materials/drive.mjs';
import { apply } from './class-materials/publish.mjs';
import { check, openWeek, prepare, recommend } from './class-materials/workspace.mjs';
import { recommendationReasons } from './lessons/r-templates.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [command, ...args] = process.argv.slice(2);
const week = () => openWeek(root, args.find(arg => !arg.startsWith('--')));

const commands = {
  async sync() {
    const folderId = process.env.CLASS_MATERIALS_DRIVE_FOLDER_ID;
    const accessToken = process.env.CLASS_MATERIALS_DRIVE_ACCESS_TOKEN;
    if (!folderId || !accessToken) throw new Error('CLASS_MATERIALS_DRIVE_FOLDER_ID와 CLASS_MATERIALS_DRIVE_ACCESS_TOKEN을 설정해 주세요.');
    const { results, skipped } = await syncMaterials({ folderId, accessToken, workDir: join(root, '.materials'), only: args.length ? args : undefined });
    for (const result of results) console.log(`${result.course}/${result.week}: 파일 ${result.files}개, 새로 받음 ${result.changed}개`);
    for (const item of skipped) console.log(`건너뜀 ${item.path} (${item.reason})`);
  },
  async prepare() {
    const target = week();
    const result = await prepare(target);
    console.log(`${target.course}/${target.week}: ${result.totalPages}쪽, 삭제 제안 ${result.proposals}건, 페이지 주소 ${result.slug}`);
    if (result.textless.length) console.log(`글자 정보가 없는 쪽(눈으로 확인): ${result.textless.join(', ')}`);
  },
  recommend() {
    const results = recommend(week());
    if (!results.length) console.log('맞는 템플릿이 없습니다.');
    for (const item of results) console.log(`${item.id}\t${item.title}\t(${recommendationReasons(item).join(', ')})`);
  },
  status() {
    const { errors } = check(week());
    console.log(errors.length ? `반영 전 고칠 것:\n- ${errors.join('\n- ')}` : '반영할 수 있습니다.');
  },
  async apply() {
    const result = await apply(week(), { replace: args.includes('--replace') });
    console.log(`${result.slug}: ${result.publishedCount}쪽 공개${result.excluded.length ? `, 제외 ${result.excluded.join(', ')}쪽` : ''}`);
    console.log(`PR 설명: ${result.prBody}`);
  },
};

try {
  if (!commands[command]) throw new Error('사용법: node scripts/class-materials.mjs sync|prepare|recommend|status|apply [과목/주차]');
  await commands[command]();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
// pdf.js keeps a worker handle open; end the run explicitly.
process.exit(process.exitCode ?? 0);
