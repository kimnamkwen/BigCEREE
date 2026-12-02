// Courses with lesson pages (content/courses.json). The ID is the folder name in
// classes/ and in the Drive folder; `asset` prefixes lessons/<asset>-NN/.
import { readJson } from '../lib/files.mjs';

const courses = new Map(readJson(new URL('../../content/courses.json', import.meta.url)).map(course => [course.id, course]));

export const isCourse = id => courses.has(id);

export function courseInfo(id) {
  const course = courses.get(id);
  if (!course) throw new Error(`등록되지 않은 과목입니다: ${id}`);
  return course;
}

// Drive week folders are named "14" or "14-reporting".
export function parseWeekFolder(name) {
  const match = /^(\d{2})(?:-([a-z0-9]+(?:-[a-z0-9]+)*))?$/.exec(name);
  return match && { week: match[1], slugName: match[2] };
}
