// Courses whose lesson materials come from Drive. The ID is the folder name in
// classes/ and in the Drive folder; `asset` prefixes lessons/<asset>-NN/.
export const courses = {
  'economic-evaluation': { asset: 'econ', name: '경제성평가' },
  biostatistics: { asset: 'bios', name: '보건의료통계학' },
};

export function courseInfo(course) {
  const info = courses[course];
  if (!info) throw new Error(`Unknown course: ${course}`);
  return info;
}

// Drive week folders are named "14" or "14-reporting".
export function parseWeekFolder(name) {
  const match = /^(\d{2})(?:-([a-z0-9]+(?:-[a-z0-9]+)*))?$/.exec(name);
  return match && { week: match[1], slugName: match[2] };
}
