// Writes approved materials of one week into the site and a PR description.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readText, writeJson, writeText } from '../lib/files.mjs';
import { renderLesson } from '../lessons/format.mjs';
import { recommendationReasons } from '../lessons/r-templates.mjs';
import { imagesToPdf, maskImage, placeholderImage } from './pdf.mjs';
import { pagePlan, reviewSummary } from './review.mjs';
import { check, recommend } from './workspace.mjs';

const slideName = n => `original-p${String(n).padStart(2, '0')}.webp`;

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

// Opens the week in the course lists that still show "준비 중".
function updateCourseLists(week, slug, title) {
  const lists = [
    { file: join(week.root, 'classes', week.course, 'index.html'), href: `${slug}/present/index.html`, navigation: true },
    { file: join(week.root, 'classes', 'index.html'), href: `${week.course}/${slug}/present/index.html` },
  ];
  const closedRow = new RegExp(`(<li class="week-item"><span class="week-no">${week.week}</span><span class="week-title">[^<]*</span>)<span class="enter-btn is-disabled">준비 중</span>(</li>)`);
  const changed = [];
  for (const { file, href, navigation } of lists) {
    const before = readText(file);
    let html = before.replace(closedRow, `$1<a class="enter-btn" href="${href}">입장</a>$2`);
    if (navigation && !html.includes(`<a href="${href}">`)) {
      html = html.replace(/(<ul class="nav-sub">[\s\S]*?)(<\/ul>)/, `$1<li><a href="${href}">${Number(week.week)}. ${title}</a></li>$2`);
    }
    if (html !== before) {
      writeText(file, html);
      changed.push(file);
    }
  }
  return changed;
}

async function writeSlides(week, pagesInfo, plan, assetDir, pdfName) {
  for (const name of readdirSync(assetDir)) {
    if (/^original-p\d+\.webp$/.test(name) || name === pdfName) rmSync(join(assetDir, name));
  }
  const published = [];
  for (const page of pagesInfo.pages) {
    const step = plan.get(page.n);
    if (step.exclude) continue;
    let image = readFileSync(week.file(page.image));
    if (step.replace) image = await placeholderImage(page.width, page.height);
    else if (step.masks.length) image = await maskImage(image, step.masks);
    writeFileSync(join(assetDir, slideName(page.n)), image);
    published.push(image);
  }
  // The public PDF is made from the published images, so masked text has no text layer.
  writeFileSync(join(assetDir, pdfName), await imagesToPdf(published));
  return published.length;
}

function prDescription({ week, totalPages, publishedCount, excluded, listsChanged, review, recommendations }) {
  return [
    `## ${week.info.name} ${week.semester ? `${week.semester}학기 ` : ''}${Number(week.week)}주차 수업 자료`,
    '',
    `- 원본 ${totalPages}쪽 중 ${publishedCount}쪽 공개${excluded.length ? ` (제외: ${excluded.join(', ')}쪽)` : ''}`,
    '- 공개용 PDF는 공개하는 쪽 이미지로 다시 만들었습니다.',
    `- 수업 열기는 \`classes/access.json\`에서 따로 합니다.${listsChanged ? ' 수업 목록의 \'준비 중\'은 \'입장\'으로 바꿨습니다.' : ''}`,
    '',
    '### 삭제 제안과 결정',
    '',
    review.proposals.length ? reviewSummary(review) : '제안 없음',
    '',
    '### 추천 R 실습',
    '',
    recommendations.length ? recommendations.map(item => `- \`${item.id}\` ${item.title} (${recommendationReasons(item).join(', ')})`).join('\n') : '추천 없음',
    '',
    '### 확인할 것',
    '',
    '- [ ] 쪽 이미지에 남은 개인정보·저작권 자료가 없는지',
    '- [ ] 본문 내용이 원본과 맞는지',
    '- [ ] R 실습이 실행되는지',
    '',
  ].join('\n');
}

export async function apply(week, { replace = false } = {}) {
  const { errors, pagesInfo, review, draft } = check(week);
  if (errors.length) throw new Error(`반영할 수 없습니다:\n- ${errors.join('\n- ')}`);
  const pagePath = join(week.root, 'classes', week.course, draft.slug, 'present', 'index.html');
  // Existing weeks have hand-edited images and pages; replace them only on request.
  if (!replace && existsSync(pagePath)) throw new Error(`${week.course}/${draft.slug} 페이지가 이미 있습니다. 덮어쓰려면 --replace를 붙여 주세요.`);

  const plan = pagePlan(review, pagesInfo.totalPages);
  const excluded = [...plan].filter(([, step]) => step.exclude).map(([n]) => n);
  const assetDir = join(week.root, 'lessons', draft.assets.dir);
  mkdirSync(assetDir, { recursive: true });
  const publishedCount = await writeSlides(week, pagesInfo, plan, assetDir, draft.assets.pdf);
  for (const name of readdirSync(week.file('source')).filter(name => /\.(r|csv)$/i.test(name))) {
    copyFileSync(join(week.file('source'), name), join(assetDir, name));
  }

  const lesson = { ...draft, blocks: withoutExcluded(draft.blocks, new Set(excluded)) };
  writeJson(join(week.root, 'content', 'lessons', week.course, `${draft.slug}.json`), lesson);
  writeText(pagePath, renderLesson(lesson));
  const listsChanged = updateCourseLists(week, draft.slug, draft.heading.title.replace(/^\d+\.\s*/, '')).length > 0;

  const description = prDescription({
    week, totalPages: pagesInfo.totalPages, publishedCount, excluded, listsChanged, review, recommendations: recommend(week),
  });
  writeFileSync(week.file('pr-body.md'), description);
  return { slug: draft.slug, publishedCount, excluded, prBody: week.file('pr-body.md') };
}
