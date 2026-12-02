// Checks a lesson written from data (a new or converted lesson).
import { loadRTemplates } from './r-template-store.mjs';

const tocIds = (items = []) => items.flatMap(item => [item.id, ...tocIds(item.children)]);

export function validateLesson(lesson) {
  const errors = [];
  const add = message => errors.push(`${lesson?.course}/${lesson?.slug}: ${message}`);
  const { assets, heading, raw = {} } = lesson ?? {};

  if (!/^\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(lesson?.slug ?? '')) add('주소(slug)는 14-reporting 형식이어야 합니다.');
  if (!lesson?.pageTitle) add('pageTitle이 없습니다.');
  if (!raw.assets && (!assets?.dir || !assets?.pdf || !Number.isInteger(assets?.totalSlides))) add('assets에 dir, pdf, totalSlides가 필요합니다.');
  if (!raw.heading && ['courseName', 'weekLabel', 'title', 'meta'].some(key => !heading?.[key])) add('heading이 완전하지 않습니다.');
  if (!Array.isArray(lesson?.blocks) || !lesson.blocks.length) {
    add('본문 블록이 없습니다.');
    return errors;
  }

  const html = lesson.blocks.filter(block => block.t === 'html').map(block => block.html).join('');
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]));
  for (const id of raw.toc ? [] : tocIds(lesson.toc)) {
    if (!ids.has(id)) add(`목차의 #${id}가 본문에 없습니다.`);
  }

  for (const block of lesson.blocks) {
    if (block.t === 'slides' && !(block.from >= 1 && block.to >= block.from && block.to <= (assets?.totalSlides ?? Infinity))) {
      add(`슬라이드 ${block.from}-${block.to}쪽이 범위를 벗어납니다.`);
    } else if (block.t === 'r') {
      if (!block.label) add('이름이 없는 R 실습이 있습니다.');
      if (block.template) {
        if (!loadRTemplates().has(block.template)) add(`없는 R 템플릿입니다: ${block.template}`);
      } else if (typeof block.code !== 'string' || !block.code.trim()) {
        add('코드가 없는 R 실습이 있습니다.');
      }
    } else if (!['html', 'slides'].includes(block.t)) {
      add(`알 수 없는 블록입니다: ${block.t}`);
    }
  }
  return errors;
}
