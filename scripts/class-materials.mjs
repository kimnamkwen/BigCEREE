// Lesson materials from Drive to a lesson page (see .claude/skills/class-materials/SKILL.md).
//   node scripts/class-materials.mjs sync [course/NN ...]   Drive -> .materials/<course>/<NN>/source/
//   node scripts/class-materials.mjs prepare course/NN       page images, text, removal proposals, draft
//   node scripts/class-materials.mjs recommend course/NN     suggested R practice templates
//   node scripts/class-materials.mjs status course/NN        draft and review checks
//   node scripts/class-materials.mjs apply course/NN [--replace]  publish approved materials into the site
// Nothing under .materials/ is committed: it can hold unreviewed personal data.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { courseInfo, parseWeekFolder } from './class-materials/courses.mjs';
import { syncMaterials } from './class-materials/drive.mjs';
import { imagesToPdf, maskImage, placeholderImage, readPdfPages } from './class-materials/pdf.mjs';
import { recommendTemplates } from './class-materials/r-templates.mjs';
import { pagePlan, reviewSummary, scanPages, numberProposals, validateReview } from './class-materials/review.mjs';
import { loadRTemplates, renderLesson, validateLesson } from './lessons/format.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const workRoot = join(root, '.materials');
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const writeJson = (path, value) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, JSON.stringify(value, null, 2) + '\n'); };

function writeText(path, text) {
  const crlf = existsSync(path) && readFileSync(path, 'utf8').includes('\r\n');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, crlf ? text.replace(/\r?\n/g, '\r\n') : text);
}
const readText = path => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');

function target(arg) {
  const [course, week] = (arg ?? '').split('/');
  if (!course || !/^\d{2}$/.test(week ?? '')) throw new Error('Expected course/NN, for example economic-evaluation/14');
  const info = courseInfo(course);
  const dir = join(workRoot, course, week);
  return { course, week, info, dir, asset: `${info.asset}-${week}` };
}

// The lesson slug comes from the existing page folder or the Drive folder name.
function resolveSlug({ course, week, dir }) {
  const existing = readdirSync(join(root, 'classes', course)).find(name => name.startsWith(`${week}-`));
  if (existing) return existing;
  const manifest = existsSync(join(dir, 'manifest.json')) ? readJson(join(dir, 'manifest.json')) : undefined;
  const slugName = manifest && parseWeekFolder(manifest.folderName)?.slugName;
  if (!slugName) throw new Error(`${course}/${week}: name the Drive folder like ${week}-reporting to set the page address`);
  return `${week}-${slugName}`;
}

// Title shown in the course list, e.g. "경제성평가 연구 결과 보고".
function listTitle(course, week) {
  const html = readText(join(root, 'classes', course, 'index.html'));
  return new RegExp(`<span class="week-no">${week}</span><span class="week-title">([^<]*)</span>`).exec(html)?.[1];
}

function sourcePdf(dir) {
  const sourceDir = join(dir, 'source');
  const pdfs = existsSync(sourceDir) ? readdirSync(sourceDir).filter(name => /\.pdf$/i.test(name)) : [];
  if (pdfs.length !== 1) throw new Error(`${sourceDir}: expected exactly one PDF, found ${pdfs.length}`);
  return join(sourceDir, pdfs[0]);
}

function draftSkeleton(t, slug, totalSlides) {
  const n = Number(t.week);
  const title = listTitle(t.course, t.week) ?? '';
  return {
    course: t.course,
    slug,
    pageTitle: `${n}. ${title} · ${t.info.name} 수업 | BigCEREE`,
    assets: { dir: t.asset, pdf: `${t.asset}-slides.pdf`, totalSlides },
    toc: [],
    heading: { courseName: t.info.name, weekLabel: `${n}주차`, title: `${n}. ${title}`, meta: `${t.info.name} ${n}주차` },
    blocks: [],
  };
}

// Keeps decisions and Claude proposals when the scan runs again.
function mergeReview(previous, scanned) {
  const key = proposal => `${proposal.page}|${proposal.kind}|${proposal.text}`;
  const decided = new Map((previous?.proposals ?? []).filter(p => p.source === 'scan').map(p => [key(p), p]));
  const scans = scanned.map(proposal => {
    const old = decided.get(key(proposal));
    return old ? { ...proposal, action: old.action, decision: old.decision, ...(old.note && { note: old.note }) } : proposal;
  });
  const others = (previous?.proposals ?? []).filter(p => p.source !== 'scan');
  return { proposals: numberProposals([...scans, ...others].map(({ id, ...proposal }) => proposal)) };
}

async function prepare(t) {
  const pdfPath = sourcePdf(t.dir);
  const pages = await readPdfPages(readFileSync(pdfPath));
  const pagesDir = join(t.dir, 'pages');
  rmSync(pagesDir, { recursive: true, force: true });
  mkdirSync(pagesDir, { recursive: true });
  for (const page of pages) writeFileSync(join(pagesDir, `p${String(page.n).padStart(2, '0')}.webp`), page.webp);
  writeJson(join(t.dir, 'pages.json'), {
    totalPages: pages.length,
    pages: pages.map(({ n, width, height, lines }) => ({ n, width, height, image: `pages/p${String(n).padStart(2, '0')}.webp`, lines })),
  });
  const reviewPath = join(t.dir, 'review.json');
  const review = mergeReview(existsSync(reviewPath) ? readJson(reviewPath) : undefined, scanPages(pages));
  writeJson(reviewPath, review);
  const draftPath = join(t.dir, 'draft.json');
  const slug = resolveSlug(t);
  if (!existsSync(draftPath)) writeJson(draftPath, draftSkeleton(t, slug, pages.length));
  const textless = pages.filter(page => !page.lines.length).map(page => page.n);
  console.log(`${t.course}/${t.week}: ${pages.length} pages, ${review.proposals.length} removal proposals, page address ${slug}`);
  if (textless.length) console.log(`Pages without text (check by eye): ${textless.join(', ')}`);
}

function recommend(t) {
  const draftPath = join(t.dir, 'draft.json');
  const lesson = existsSync(draftPath) ? readJson(draftPath) : undefined;
  if (!lesson) throw new Error(`${t.course}/${t.week}: run prepare first`);
  const results = recommendTemplates(lesson, [...loadRTemplates().values()]);
  writeJson(join(t.dir, 'recommendations.json'), results);
  if (!results.length) console.log('No template matches this lesson.');
  for (const item of results) console.log(`${item.id}\t${item.title}\t(${item.matched.join(', ')})`);
  return results;
}

function check(t) {
  const errors = [];
  if (!existsSync(join(t.dir, 'pages.json'))) throw new Error(`${t.course}/${t.week}: run prepare first`);
  const pagesInfo = readJson(join(t.dir, 'pages.json'));
  const review = readJson(join(t.dir, 'review.json'));
  const draft = readJson(join(t.dir, 'draft.json'));
  errors.push(...validateReview(review, pagesInfo.totalPages), ...validateLesson(draft));
  const pending = review.proposals.filter(proposal => proposal.decision === 'pending');
  if (pending.length) errors.push(`Removal proposals not decided yet: ${pending.map(p => p.id).join(', ')}`);
  // Text approved for removal must not appear in the page body either.
  const body = renderLesson(draft);
  for (const proposal of review.proposals) {
    if (proposal.decision === 'approve' && proposal.text && body.includes(proposal.text)) {
      errors.push(`${proposal.id}: text approved for removal still appears in the lesson body`);
    }
  }
  return { errors, pagesInfo, review, draft };
}

// Splits slide ranges around pages that are not published.
function withoutExcluded(blocks, excluded) {
  return blocks.flatMap(block => {
    if (block.t !== 'slides') return [block];
    const ranges = [];
    for (let n = block.from; n <= block.to; n++) {
      if (excluded.has(n)) continue;
      const last = ranges.at(-1);
      if (last && last.to === n - 1) last.to = n;
      else ranges.push({ t: 'slides', from: n, to: n });
    }
    return ranges;
  });
}

function weekLink(slug, label) {
  return `<a class="enter-btn" href="${slug}/present/index.html">${label}</a>`;
}

// Opens the week in the course lists that still show "준비 중".
function updateCourseLists(t, slug, title) {
  const n = Number(t.week);
  const files = [
    [join(root, 'classes', t.course, 'index.html'), `${slug}/present/index.html`],
    [join(root, 'classes', 'index.html'), `${t.course}/${slug}/present/index.html`],
  ];
  const changed = [];
  for (const [file, href] of files) {
    let html = readText(file);
    const before = html;
    const row = new RegExp(`(<li class="week-item"><span class="week-no">${t.week}</span><span class="week-title">[^<]*</span>)<span class="enter-btn is-disabled">준비 중</span>(</li>)`);
    html = html.replace(row, `$1${weekLink(slug, '입장').replace(`${slug}/present/index.html`, href)}$2`);
    if (file.endsWith(join(t.course, 'index.html')) && !html.includes(`<a href="${slug}/present/index.html">`)) {
      html = html.replace(/(<ul class="nav-sub">[\s\S]*?)(<\/ul>)/, `$1<li><a href="${slug}/present/index.html">${n}. ${title}</a></li>$2`);
    }
    if (html !== before) { writeText(file, html); changed.push(file); }
  }
  return changed;
}

async function apply(t, { replace = false } = {}) {
  const { errors, pagesInfo, review, draft } = check(t);
  if (errors.length) throw new Error(`Cannot apply ${t.course}/${t.week}:\n- ${errors.join('\n- ')}`);
  // Existing weeks have hand-edited images and pages; replace them only on request.
  if (!replace && existsSync(join(root, 'classes', t.course, draft.slug, 'present', 'index.html'))) {
    throw new Error(`${t.course}/${draft.slug} already has a lesson page. Run apply with --replace to overwrite it and its slide images.`);
  }
  const plan = pagePlan(review, pagesInfo.totalPages);
  const excluded = new Set([...plan].filter(([, page]) => page.exclude).map(([n]) => n));
  const assetDir = join(root, 'lessons', draft.assets.dir);
  mkdirSync(assetDir, { recursive: true });
  for (const name of readdirSync(assetDir)) {
    if (/^original-p\d+\.webp$/.test(name) || name === draft.assets.pdf) rmSync(join(assetDir, name));
  }
  const published = [];
  for (const page of pagesInfo.pages) {
    const step = plan.get(page.n);
    if (step.exclude) continue;
    let image = readFileSync(join(t.dir, page.image));
    if (step.replace) image = await placeholderImage(page.width, page.height);
    else if (step.masks.length) image = await maskImage(image, step.masks);
    writeFileSync(join(assetDir, `original-p${String(page.n).padStart(2, '0')}.webp`), image);
    published.push(image);
  }
  writeFileSync(join(assetDir, draft.assets.pdf), await imagesToPdf(published));
  for (const name of readdirSync(join(t.dir, 'source')).filter(name => /\.(r|csv)$/i.test(name))) {
    copyFileSync(join(t.dir, 'source', name), join(assetDir, name));
  }
  const lesson = { ...draft, blocks: withoutExcluded(draft.blocks, excluded) };
  writeJson(join(root, 'content', 'lessons', t.course, `${draft.slug}.json`), lesson);
  writeText(join(root, 'classes', t.course, draft.slug, 'present', 'index.html'), renderLesson(lesson));
  const title = draft.heading.title.replace(/^\d+\.\s*/, '');
  const lists = updateCourseLists(t, draft.slug, title);
  const recommendations = recommend(t);
  const body = [
    `## ${t.info.name} ${Number(t.week)}주차 수업 자료`,
    '',
    `- 원본 ${pagesInfo.totalPages}쪽 중 ${published.length}쪽 공개${excluded.size ? ` (제외: ${[...excluded].join(', ')}쪽)` : ''}`,
    '- 공개용 PDF는 공개하는 쪽 이미지로 다시 만들었습니다. 가린 글자는 PDF 글자 정보에도 남지 않습니다.',
    `- 수업 공개 여부는 이 PR과 별개로 \`classes/access.json\`에서 정합니다.${lists.length ? ' 수업 목록의 \'준비 중\'은 \'입장\'으로 바꿨습니다.' : ''}`,
    '',
    '### 삭제 제안과 결정 (D6)',
    '',
    review.proposals.length ? reviewSummary(review) : '제안 없음',
    '',
    '### 추천 R 실습',
    '',
    recommendations.length ? recommendations.map(item => `- \`${item.id}\` ${item.title} (일치: ${item.matched.join(', ')})`).join('\n') : '추천 없음',
    '',
    '### 확인할 것',
    '',
    '- [ ] 쪽 이미지에 남은 개인정보·저작권 자료가 없는지',
    '- [ ] 본문 내용이 원본과 맞는지',
    '- [ ] R 실습이 실행되는지',
  ].join('\n');
  writeFileSync(join(t.dir, 'pr-body.md'), body + '\n');
  console.log(`Applied ${t.course}/${t.week} as ${draft.slug}. PR description: ${join(t.dir, 'pr-body.md')}`);
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === 'sync') {
    const folderId = process.env.CLASS_MATERIALS_DRIVE_FOLDER_ID;
    const accessToken = process.env.CLASS_MATERIALS_DRIVE_ACCESS_TOKEN;
    if (!folderId || !accessToken) throw new Error('Set CLASS_MATERIALS_DRIVE_FOLDER_ID and CLASS_MATERIALS_DRIVE_ACCESS_TOKEN');
    const { results, skipped } = await syncMaterials({ folderId, accessToken, workDir: workRoot, only: args.length ? args : undefined });
    for (const result of results) console.log(`${result.course}/${result.week}: ${result.files} files, ${result.changed} downloaded`);
    for (const item of skipped) console.log(`skipped ${item.path} (${item.reason})`);
  } else if (command === 'prepare') {
    await prepare(target(args[0]));
  } else if (command === 'recommend') {
    recommend(target(args[0]));
  } else if (command === 'status') {
    const { errors } = check(target(args[0]));
    console.log(errors.length ? `Not ready:\n- ${errors.join('\n- ')}` : 'Ready to apply.');
  } else if (command === 'apply') {
    await apply(target(args.find(arg => !arg.startsWith('--'))), { replace: args.includes('--replace') });
  } else {
    throw new Error('Usage: node scripts/class-materials.mjs sync|prepare|recommend|status|apply [course/NN]');
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
// pdf.js keeps a worker handle open; end the run explicitly.
process.exit(process.exitCode ?? 0);
