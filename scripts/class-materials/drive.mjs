// Downloads lesson materials from the Drive folder "<root>/<course>/<week>/".
// Uses the Drive client of the publication collector (read-only access token).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { driveRequest } from '../publication-drive.mjs';
import { isCourse, parseWeekFolder } from './courses.mjs';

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

async function listMaterials({ folderId, accessToken, only }) {
  const weeks = [];
  const skipped = [];
  for (const courseFolder of await listChildren(folderId, accessToken)) {
    if (courseFolder.mimeType !== folderType || !isCourse(courseFolder.name)) continue;
    for (const weekFolder of await listChildren(courseFolder.id, accessToken)) {
      if (weekFolder.mimeType !== folderType) continue;
      const parsed = parseWeekFolder(weekFolder.name);
      if (!parsed) { skipped.push({ path: `${courseFolder.name}/${weekFolder.name}`, reason: 'folder-name' }); continue; }
      const key = `${courseFolder.name}/${parsed.week}`;
      if (only && !only.includes(key)) continue;
      const files = [];
      for (const file of await listChildren(weekFolder.id, accessToken)) {
        if (file.mimeType === folderType) continue;
        if (!allowed.test(file.name)) { skipped.push({ path: `${key}/${file.name}`, reason: 'file-type' }); continue; }
        if (Number(file.size) > maxFileBytes) { skipped.push({ path: `${key}/${file.name}`, reason: 'too-large' }); continue; }
        files.push(file);
      }
      weeks.push({ course: courseFolder.name, ...parsed, folderName: weekFolder.name, files });
    }
  }
  return { weeks, skipped };
}

// Downloads changed files into <workDir>/<course>/<week>/source/ and records a manifest.
// The manifest keeps a hash of the Drive file ID, never the ID or a link.
export async function syncMaterials({ folderId, accessToken, workDir, only }) {
  const { weeks, skipped } = await listMaterials({ folderId, accessToken, only });
  const results = [];
  for (const week of weeks) {
    const dir = join(workDir, week.course, week.week);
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
        if (bytes.length > maxFileBytes) throw new Error(`${week.course}/${week.week}/${name}: 파일이 너무 큽니다.`);
        if (file.md5Checksum && createHash('md5').update(bytes).digest('hex') !== file.md5Checksum) {
          throw new Error(`${week.course}/${week.week}/${name}: 받은 파일이 Drive 체크섬과 다릅니다.`);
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
    const manifest = { course: week.course, week: week.week, folderName: week.folderName, files };
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    results.push({ course: week.course, week: week.week, files: files.length, changed });
  }
  return { results, skipped };
}
