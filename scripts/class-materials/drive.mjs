// Downloads lesson materials from the Drive folder "<root>/<semester>/<course>/<week>/".
// Uses the Drive client of the publication collector (read-only access token).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { driveRequest } from '../publication-drive.mjs';
import { courseFromFolder, courseNames, parseSemesterFolder, parseWeekFolder } from './courses.mjs';

const folderType = 'application/vnd.google-apps.folder';
const allowed = /\.(pdf|r|csv)$/i;
const maxFileBytes = 50 * 1024 * 1024;

async function listChildren(folderId, accessToken) {
  if (!/^[A-Za-z0-9_-]+$/.test(folderId)) throw new Error('Drive 폴더 ID 형식이 올바르지 않습니다.');
  const files = [];
  let pageToken;
  do {
    const response = await driveRequest('', {
      q: `'${folderId}' in parents and trashed = false`,
      fields: 'nextPageToken,files(id,name,mimeType,size,md5Checksum,modifiedTime)',
      pageSize: '100',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
      ...(pageToken && { pageToken }),
    }, accessToken);
    const page = await response.json();
    files.push(...page.files);
    pageToken = page.nextPageToken;
  } while (pageToken);
  return files.sort((a, b) => a.name.localeCompare(b.name));
}

// File names become local paths, so keep only plain names.
function safeFileName(name) {
  const clean = name.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  if (!clean || clean.startsWith('.')) throw new Error(`쓸 수 없는 파일 이름입니다: ${name}`);
  return clean;
}

// Layout: <root>/<semester>/<course>/<week>/, or the older <root>/<course>/<week>/.
// Anything that does not fit is reported as a warning and left out; warnings never stop a sync.
async function listMaterials({ folderId, accessToken, only }) {
  const weeks = [];
  const warnings = [];
  const warn = (kind, path, message, key) => warnings.push({ kind, path, message, ...(key && { key }) });
  const seen = new Map();

  async function listCourse(semester, course, folder, path) {
    for (const item of await listChildren(folder.id, accessToken)) {
      const name = item.name.normalize('NFC').trim();
      const weekPath = `${path}/${name}`;
      if (item.mimeType !== folderType) { warn('misplaced-file', weekPath, '주차 폴더 밖에 있는 파일은 받지 않습니다.'); continue; }
      const parsed = parseWeekFolder(name);
      if (!parsed) { warn('week-folder', weekPath, '주차 폴더 이름을 14 또는 14-reporting처럼 정해 주세요.'); continue; }
      const key = [semester, course, parsed.week].filter(Boolean).join('/');
      if (seen.has(key)) { warn('duplicate', weekPath, `${key} 폴더가 둘 이상입니다. ${seen.get(key)} 폴더만 받습니다.`, key); continue; }
      seen.set(key, weekPath);
      if (only && !only.includes(key)) continue;
      const files = [];
      for (const file of await listChildren(item.id, accessToken)) {
        const filePath = `${weekPath}/${file.name}`;
        if (file.mimeType === folderType) { warn('subfolder', filePath, '주차 폴더 안의 하위 폴더는 받지 않습니다. 파일을 주차 폴더로 옮겨 주세요.', key); continue; }
        if (!allowed.test(file.name)) { warn('file-type', filePath, 'PDF, R, CSV 파일만 받습니다.', key); continue; }
        if (Number(file.size) > maxFileBytes) { warn('too-large', filePath, '50MB보다 큰 파일은 받지 않습니다.', key); continue; }
        files.push(file);
      }
      const pdfs = files.filter(file => /\.pdf$/i.test(file.name)).length;
      if (pdfs !== 1) warn('pdf-count', weekPath, `PDF가 한 개여야 합니다(현재 ${pdfs}개).`, key);
      weeks.push({ key, semester, course, ...parsed, folderName: name, files });
    }
  }

  for (const item of await listChildren(folderId, accessToken)) {
    const name = item.name.normalize('NFC').trim();
    if (item.mimeType !== folderType) { warn('misplaced-file', name, '학기 폴더 밖에 있는 파일은 받지 않습니다.'); continue; }
    const legacyCourse = courseFromFolder(name);
    if (legacyCourse) { await listCourse(undefined, legacyCourse, item, name); continue; }
    const semester = parseSemesterFolder(name);
    if (!semester) { warn('semester-folder', name, '학기 폴더 이름을 2026-1 또는 2026년 1학기처럼 정해 주세요.'); continue; }
    for (const courseItem of await listChildren(item.id, accessToken)) {
      const courseName = courseItem.name.normalize('NFC').trim();
      const path = `${name}/${courseName}`;
      if (courseItem.mimeType !== folderType) { warn('misplaced-file', path, '과목 폴더 밖에 있는 파일은 받지 않습니다.'); continue; }
      const course = courseFromFolder(courseName);
      if (!course) { warn('course-folder', path, `등록되지 않은 과목 폴더입니다. 과목 ID나 이름으로 적어 주세요(${courseNames()}).`); continue; }
      await listCourse(semester, course, courseItem, path);
    }
  }
  return { weeks, warnings };
}

// Downloads changed files into <workDir>/<semester>/<course>/<week>/source/ and records a manifest.
// The manifest keeps a hash of the Drive file ID, never the ID or a link.
// Warnings of the run go to <workDir>/sync-warnings.json for `status`.
export async function syncMaterials({ folderId, accessToken, workDir, only }) {
  const { weeks, warnings } = await listMaterials({ folderId, accessToken, only });
  const results = [];
  for (const week of weeks) {
    const dir = join(workDir, ...week.key.split('/'));
    const sourceDir = join(dir, 'source');
    mkdirSync(sourceDir, { recursive: true });
    const manifestPath = join(dir, 'manifest.json');
    const previous = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : { files: [] };
    const files = [];
    let changed = 0;
    for (const file of week.files) {
      const name = safeFileName(file.name);
      const ref = createHash('sha256').update(file.id).digest('hex').slice(0, 16);
      const known = previous.files.find(entry => entry.ref === ref);
      const path = join(sourceDir, name);
      if (!known || known.md5 !== file.md5Checksum || !existsSync(path)) {
        const response = await driveRequest('/' + encodeURIComponent(file.id), { alt: 'media', supportsAllDrives: 'true' }, accessToken);
        const bytes = Buffer.from(await response.arrayBuffer());
        if (bytes.length > maxFileBytes) throw new Error(`${week.key}/${name}: 파일이 너무 큽니다.`);
        if (file.md5Checksum && createHash('md5').update(bytes).digest('hex') !== file.md5Checksum) {
          throw new Error(`${week.key}/${name}: 받은 파일이 Drive 체크섬과 다릅니다.`);
        }
        writeFileSync(path, bytes);
        changed++;
      }
      files.push({ ref, name, md5: file.md5Checksum, modifiedTime: file.modifiedTime, size: Number(file.size) });
    }
    // Files removed from Drive are removed from the work folder too.
    for (const old of previous.files) {
      if (!files.some(file => file.name === old.name)) rmSync(join(sourceDir, old.name), { force: true });
    }
    const manifest = { ...(week.semester && { semester: week.semester }), course: week.course, week: week.week, folderName: week.folderName, files };
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    results.push({ key: week.key, files: files.length, changed });
  }
  mkdirSync(workDir, { recursive: true });
  writeFileSync(join(workDir, 'sync-warnings.json'), JSON.stringify(warnings, null, 2) + '\n');
  return { results, warnings };
}
