// classes/access.json 형식과 입장 규칙(access.js) 검사.  node --test scripts/access.test.mjs
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const rules = createRequire(import.meta.url)('../access.js');
const access = JSON.parse(readFileSync(join(root, 'classes/access.json'), 'utf8'));

test('classes/access.json passes the format check', () => {
  assert.deepEqual(rules.check(access), []);
});

test('every week in access.json is a lesson that exists', () => {
  for (const key of ['open', 'dates']) {
    for (const [subject, weeks] of Object.entries(access[key] ?? {})) {
      const dir = join(root, 'classes', subject);
      assert.ok(existsSync(dir), `${key}.${subject}: 과목 폴더가 없습니다`);
      const lessons = readdirSync(dir).filter(name => existsSync(join(dir, name, 'present', 'index.html'))).map(name => name.slice(0, 2));
      for (const week of Array.isArray(weeks) ? weeks : Object.keys(weeks)) assert.ok(lessons.includes(week), `${key}.${subject}: ${week}주차 수업이 없습니다`);
    }
  }
});

test('the old format (open lists only) still works', () => {
  const cfg = { open: { 'economic-evaluation': ['12'], biostatistics: [] } };
  assert.deepEqual(rules.check(cfg), []);
  assert.equal(rules.isOpen(cfg, 'economic-evaluation', '12', '2026-01-01'), true);
  assert.equal(rules.isOpen(cfg, 'economic-evaluation', '11', '2026-01-01'), false);
  assert.equal(rules.isOpen(cfg, 'biostatistics', '01', '2026-01-01'), false);
  assert.equal(rules.isOpen({}, 'biostatistics', '01', '2026-01-01'), false);
});

test('a week with a date opens on that day (Korean time) and stays open', () => {
  const cfg = { open: { 'economic-evaluation': [] }, dates: { 'economic-evaluation': { '13': '2027-03-09' } } };
  assert.deepEqual(rules.check(cfg), []);
  assert.equal(rules.isOpen(cfg, 'economic-evaluation', '13', '2027-03-08'), false);
  assert.equal(rules.isOpen(cfg, 'economic-evaluation', '13', '2027-03-09'), true);
  assert.equal(rules.isOpen(cfg, 'economic-evaluation', '13', '2027-06-01'), true);
  assert.equal(rules.openDate(cfg, 'economic-evaluation', '13'), '2027-03-09');
  assert.match(rules.today(), /^\d{4}-\d{2}-\d{2}$/);
});

test('the format check names each problem', () => {
  const bad = [
    [null, '최상위'],
    [{}, 'open은'],
    [{ open: { a: '12' } }, 'open.a는 목록'],
    [{ open: { a: [12] } }, '두 자리 글자'],
    [{ open: { a: ['1'] } }, '두 자리 글자'],
    [{ open: { a: ['12', '12'] } }, '두 번'],
    [{ open: {}, dates: [] }, 'dates는'],
    [{ open: {}, dates: { a: { '12': '2027-02-30' } } }, 'YYYY-MM-DD'],
    [{ open: {}, dates: { a: { '12': '27-3-9' } } }, 'YYYY-MM-DD'],
    [{ open: {}, dates: { a: { '3': '2027-03-09' } } }, '두 자리'],
    [{ open: {}, updated: 'yesterday' }, 'updated'],
  ];
  for (const [cfg, words] of bad) {
    const errors = rules.check(cfg);
    assert.ok(errors.some(e => e.includes(words)), `${JSON.stringify(cfg)} → ${JSON.stringify(errors)}`);
  }
  // A malformed date never opens a week.
  assert.equal(rules.isOpen({ open: {}, dates: { a: { '12': '2027-02-30' } } }, 'a', '12', '2030-01-01'), false);
});

test('pages that check access load access.js, and the board loads only its rules', () => {
  const board = readFileSync(join(root, 'admin/access/index.html'), 'utf8');
  assert.match(board, /<script src="\.\.\/\.\.\/access\.js" data-rules-only><\/script>/);
  assert.match(board, /noindex/);
});
