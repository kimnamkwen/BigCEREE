// The work folder of one week: .materials/<course>/<NN>/ inside the repository.
//   source/          files synced from Drive
//   manifest.json    synced file list (no Drive IDs)
//   pages/, pages.json   page images and positioned text (prepare)
//   review.json      removal proposals and decisions
//   draft.json       lesson data written by Claude Code
// Nothing here is committed: it can hold unreviewed personal data.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, readText, writeJson } from '../lib/files.mjs';
import { renderLesson } from '../lessons/format.mjs';
import { loadRTemplates } from '../lessons/r-template-store.mjs';
import { recommendTemplates } from '../lessons/r-templates.mjs';
import { validateLesson } from '../lessons/validate.mjs';
import { courseInfo, parseWeekFolder } from './courses.mjs';
import { readPdfPages } from './pdf.mjs';
import { numberProposals, scanPages, validateReview } from './review.mjs';

const pageName = n => `p${String(n).padStart(2, '0')}.webp`;

// `root` is the repository; tests pass a temporary copy.
export function openWeek(root, key) {
  const [course, week] = (key ?? '').split('/');
  if (!course || !/^\d{2}$/.test(week ?? '')) throw new Error('과목/주차 형식으로 적어 주세요. 예: economic-evaluation/14');
  const info = courseInfo(course);
  const dir = join(root, '.materials', course, week);
  const file = name => join(dir, name);
  return { root, course, week, info, dir, file, asset: `${info.asset}-${week}` };
}

// The page address comes from the existing page folder or the Drive folder name.
function resolveSlug(week) {
  const existing = readdirSync(join(week.root, 'classes', week.course)).find(name => name.startsWith(`${week.week}-`));
  if (existing) return existing;
  const manifest = existsSync(week.file('manifest.json')) ? readJson(week.file('manifest.json')) : undefined;
  const slugName = manifest && parseWeekFolder(manifest.folderName)?.slugName;
  if (!slugName) throw new Error(`${week.course}/${week.week}: Drive 폴더 이름을 ${week.week}-reporting처럼 정해 주세요.`);
  return `${week.week}-${slugName}`;
}

// Title shown in the course list, e.g. "경제성평가 연구 결과 보고".
function listTitle(week) {
  const html = readText(join(week.root, 'classes', week.course, 'index.html'));
  return new RegExp(`<span class="week-no">${week.week}</span><span class="week-title">([^<]*)</span>`).exec(html)?.[1] ?? '';
}

function sourcePdf(week) {
  const sourceDir = week.file('source');
  const pdfs = existsSync(sourceDir) ? readdirSync(sourceDir).filter(name => /\.pdf$/i.test(name)) : [];
  if (pdfs.length !== 1) throw new Error(`${sourceDir}: PDF가 한 개여야 합니다(현재 ${pdfs.length}개).`);
  return join(sourceDir, pdfs[0]);
}

function draftSkeleton(week, slug, totalSlides) {
  const n = Number(week.week);
  const title = listTitle(week);
  return {
    course: week.course,
    slug,
    pageTitle: `${n}. ${title} · ${week.info.name} 수업 | BigCEREE`,
    assets: { dir: week.asset, pdf: `${week.asset}-slides.pdf`, totalSlides },
    toc: [],
    heading: { courseName: week.info.name, weekLabel: `${n}주차`, title: `${n}. ${title}`, meta: `${week.info.name} ${n}주차` },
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

export async function prepare(week) {
  const pages = await readPdfPages(readFileSync(sourcePdf(week)));
  rmSync(week.file('pages'), { recursive: true, force: true });
  mkdirSync(week.file('pages'), { recursive: true });
  for (const page of pages) writeFileSync(join(week.file('pages'), pageName(page.n)), page.webp);
  writeJson(week.file('pages.json'), {
    totalPages: pages.length,
    pages: pages.map(({ n, width, height, lines }) => ({ n, width, height, image: `pages/${pageName(n)}`, lines })),
  });
  const reviewPath = week.file('review.json');
  const review = mergeReview(existsSync(reviewPath) ? readJson(reviewPath) : undefined, scanPages(pages));
  writeJson(reviewPath, review);
  const slug = resolveSlug(week);
  if (!existsSync(week.file('draft.json'))) writeJson(week.file('draft.json'), draftSkeleton(week, slug, pages.length));
  return { slug, totalPages: pages.length, proposals: review.proposals.length, textless: pages.filter(page => !page.lines.length).map(page => page.n) };
}

export function recommend(week) {
  if (!existsSync(week.file('draft.json'))) throw new Error(`${week.course}/${week.week}: prepare를 먼저 실행해 주세요.`);
  return recommendTemplates(readJson(week.file('draft.json')), [...loadRTemplates().values()]);
}

// Everything that must hold before apply. Returns the loaded files with the errors.
export function check(week) {
  if (!existsSync(week.file('pages.json'))) throw new Error(`${week.course}/${week.week}: prepare를 먼저 실행해 주세요.`);
  const pagesInfo = readJson(week.file('pages.json'));
  const review = readJson(week.file('review.json'));
  const draft = readJson(week.file('draft.json'));
  const errors = [...validateReview(review, pagesInfo.totalPages), ...validateLesson(draft)];
  const pending = review.proposals.filter(proposal => proposal.decision === 'pending');
  if (pending.length) errors.push(`결정하지 않은 삭제 제안: ${pending.map(p => p.id).join(', ')}`);
  if (!errors.length) {
    // Text approved for removal must not appear in the lesson body either.
    const body = renderLesson(draft);
    for (const proposal of review.proposals) {
      if (proposal.decision === 'approve' && proposal.text && body.includes(proposal.text)) {
        errors.push(`${proposal.id}: 삭제를 승인한 글이 본문에 남아 있습니다.`);
      }
    }
  }
  return { errors, pagesInfo, review, draft };
}
