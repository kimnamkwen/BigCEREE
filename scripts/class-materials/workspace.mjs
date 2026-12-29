// The work folder of one week: .materials/<semester>/<course>/<NN>/ inside the repository
// (.materials/<course>/<NN>/ for Drive folders without a semester).
//   source/          files synced from Drive
//   manifest.json    synced file list (no Drive IDs)
//   pages/, pages.json   page images and positioned text (prepare)
//   review.json      removal proposals and decisions
//   draft.json       lesson data: written by the converter (convert), then edited by people
//   draft.next.json  a new conversion when draft.json was already edited
//   convert-report.json  what the converter found and what to check first
// Nothing here is committed: it can hold unreviewed personal data.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { readJson, readText, writeJson } from '../lib/files.mjs';
import { renderLesson } from '../lessons/format.mjs';
import { loadRTemplates } from '../lessons/r-template-store.mjs';
import { recommendTemplates } from '../lessons/r-templates.mjs';
import { validateLesson } from '../lessons/validate.mjs';
import { courseFromFolder, courseInfo, parseSemesterFolder, parseWeekFolder } from './courses.mjs';
import { convertPdf } from '../converter/index.mjs';
import { readPdfPages } from './pdf.mjs';
import { numberProposals, scanPages, validateReview } from './review.mjs';

const pageName = n => `p${String(n).padStart(2, '0')}.webp`;

// `root` is the repository; tests pass a temporary copy.
// `key` is "2026-1/economic-evaluation/14" or, without a semester, "economic-evaluation/14".
export function openWeek(root, key) {
  const parts = (key ?? '').split('/');
  const semester = parts.length === 3 ? parseSemesterFolder(parts[0]) : undefined;
  const [courseName, week] = parts.slice(-2);
  if (parts.length < 2 || parts.length > 3 || (parts.length === 3 && !semester) || !courseName || !/^\d{2}$/.test(week ?? '')) {
    throw new Error('학기/과목/주차 형식으로 적어 주세요. 예: 2026-1/economic-evaluation/14');
  }
  const course = courseFromFolder(courseName) ?? courseName;
  const info = courseInfo(course);
  const path = [semester, course, week].filter(Boolean);
  const dir = join(root, '.materials', ...path);
  const file = name => join(dir, name);
  return { root, key: path.join('/'), semester, course, week, info, dir, file, asset: `${info.asset}-${week}` };
}

// Week folders made without a semester (".materials/<course>/<NN>"), as keys.
export function unassignedWeeks(root) {
  const base = join(root, '.materials');
  if (!existsSync(base)) return [];
  return readdirSync(base, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && courseFromFolder(entry.name))
    .flatMap(entry => readdirSync(join(base, entry.name)).filter(name => /^\d{2}$/.test(name)).map(week => `${courseFromFolder(entry.name)}/${week}`));
}

// Matches a week with its semester, separately from conversion: moves the week folder to
// ".materials/<semester>/<course>/<NN>" and records the semester in the manifest and drafts.
// A week already in another semester is moved; an occupied target is refused.
export function assignSemester(week, semesterName) {
  const semester = parseSemesterFolder(semesterName ?? '');
  if (!semester) throw new Error(`학기는 2026-1, 2026-2처럼 적어 주세요(입력: ${semesterName ?? '없음'}).`);
  if (!existsSync(week.dir)) throw new Error(`${week.key}: 작업 폴더가 없습니다.`);
  const target = openWeek(week.root, `${semester}/${week.course}/${week.week}`);
  if (target.dir !== week.dir) {
    if (existsSync(target.dir)) throw new Error(`${target.key}: 이미 있는 작업 폴더입니다. 두 폴더를 확인한 뒤 하나를 정리해 주세요.`);
    mkdirSync(dirname(target.dir), { recursive: true });
    renameSync(week.dir, target.dir);
    // Leave no empty course or semester folder behind.
    for (let dir = dirname(week.dir); dir !== join(week.root, '.materials') && existsSync(dir) && !readdirSync(dir).length; dir = dirname(dir)) rmdirSync(dir);
  }
  if (existsSync(target.file('manifest.json'))) writeJson(target.file('manifest.json'), { ...readJson(target.file('manifest.json')), semester });
  for (const name of ['draft.json', 'draft.next.json']) {
    if (!existsSync(target.file(name))) continue;
    const draft = readJson(target.file(name));
    if (draft.kb?.sources) draft.kb.sources = draft.kb.sources.map(source => ({ ...source, semester }));
    writeJson(target.file(name), draft);
  }
  return target;
}

// Warnings of the last sync that concern this week, or the Drive folder as a whole.
export function syncWarnings(week) {
  const path = join(week.root, '.materials', 'sync-warnings.json');
  return existsSync(path) ? readJson(path).filter(warning => !warning.key || warning.key === week.key) : [];
}

// The page address comes from the existing page folder or the Drive folder name.
function resolveSlug(week) {
  const existing = readdirSync(join(week.root, 'classes', week.course)).find(name => name.startsWith(`${week.week}-`));
  if (existing) return existing;
  const manifest = existsSync(week.file('manifest.json')) ? readJson(week.file('manifest.json')) : undefined;
  const slugName = manifest && parseWeekFolder(manifest.folderName)?.slugName;
  if (!slugName) throw new Error(`${week.key}: Drive 폴더 이름을 ${week.week}-reporting처럼 정해 주세요.`);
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

const digest = blocks => createHash('sha256').update(JSON.stringify(blocks)).digest('hex').slice(0, 16);

// Writes the converter's lesson draft. A draft people have edited since the last
// conversion is kept, and the new one goes to draft.next.json.
export async function convert(week) {
  if (!existsSync(week.file('draft.json'))) throw new Error(`${week.key}: prepare를 먼저 실행해 주세요.`);
  const pdf = sourcePdf(week);
  const draft = readJson(week.file('draft.json'));
  const result = await convertPdf(readFileSync(pdf), { week: Number(week.week), file: basename(pdf) });
  const sources = result.kb.sources.map(source => ({ ...source, ...(week.semester && { semester: week.semester }) }));
  const converted = { ...draft, toc: result.toc, blocks: result.blocks, kb: { ...result.kb, sources, generated: digest(result.blocks) } };
  const edited = draft.blocks.length > 0 && draft.kb?.generated !== digest(draft.blocks);
  const target = edited ? 'draft.next.json' : 'draft.json';
  writeJson(week.file(target), converted);
  writeJson(week.file('convert-report.json'), result.report);
  return { target, edited, report: result.report };
}

export function recommend(week) {
  if (!existsSync(week.file('draft.json'))) throw new Error(`${week.key}: prepare를 먼저 실행해 주세요.`);
  return recommendTemplates(readJson(week.file('draft.json')), [...loadRTemplates().values()]);
}

// Everything that must hold before apply. Returns the loaded files with the errors.
export function check(week) {
  if (!existsSync(week.file('pages.json'))) throw new Error(`${week.key}: prepare를 먼저 실행해 주세요.`);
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
