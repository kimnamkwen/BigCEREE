// Courses with lesson pages (content/courses.json). The ID is the folder name in
// classes/; `asset` prefixes lessons/<asset>-NN/. Drive course folders may use the
// ID or the Korean name.
import { readJson } from '../lib/files.mjs';

const courses = new Map(readJson(new URL('../../content/courses.json', import.meta.url)).map(course => [course.id, course]));

export const courseNames = () => [...courses.values()].map(course => `${course.id}, ${course.name}`).join(' / ');

export function courseInfo(id) {
  const course = courses.get(id);
  if (!course) throw new Error(`등록되지 않은 과목입니다: ${id}`);
  return course;
}

// Drive names typed on a Mac can be decomposed (NFD); compare them composed.
const clean = name => name.normalize('NFC').trim();

export function courseFromFolder(name) {
  const value = clean(name);
  return [...courses.values()].find(course => course.id === value || course.name === value)?.id;
}

// Semester folders: "2026-1", "2026-1학기", "2026년 1학기" all become "2026-1".
export function parseSemesterFolder(name) {
  const match = /^(\d{4})\s*(?:-|년|\s)\s*([12])\s*(?:학기)?$/.exec(clean(name));
  return match ? `${match[1]}-${match[2]}` : undefined;
}

// Drive week folders are named "14" or "14-reporting".
export function parseWeekFolder(name) {
  const match = /^(\d{2})(?:-([a-z0-9]+(?:-[a-z0-9]+)*))?$/.exec(name);
  return match && { week: match[1], slugName: match[2] };
}
