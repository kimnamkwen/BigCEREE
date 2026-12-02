// Runs R practice code with webR the way a lesson page does: the same webR
// version, the course data (biostatistics reads vas.csv) and the lesson's R setup.
const webrUrl = 'https://webr.r-wasm.org/v0.6.1/webr.mjs';
const vasUrl = new URL('../../lessons/bios-data/vas.csv', import.meta.url);

// R setup and data a lesson page prepares before its practices run.
export function lessonEnvironment(lesson) {
  const runtime = lesson.raw?.runtime ?? '';
  const setupR = lesson.setupR ?? /const SETUP_R = `([\s\S]*?)`;/.exec(runtime)?.[1] ?? '';
  const bindings = {};
  for (const [, name, variable] of runtime.matchAll(/globalEnv\.bind\("(\w+)", window\.(\w+)\)/g)) {
    const value = new RegExp(`const ${variable} = \`([\\s\\S]*?)\`;`).exec(lesson.pageScripts ?? '')?.[1];
    if (value !== undefined) bindings[name] = value;
  }
  return { course: lesson.course, setupR, bindings };
}

let session;

async function start(environment) {
  const { WebR } = await import(webrUrl);
  const webR = new WebR();
  await webR.init();
  if (environment.course === 'biostatistics') {
    const csv = await (await fetch(vasUrl)).text();
    await webR.FS.writeFile('/home/web_user/vas.csv', new TextEncoder().encode(csv));
    await webR.evalRVoid('setwd("/home/web_user")');
  }
  for (const [name, value] of Object.entries(environment.bindings)) await webR.objs.globalEnv.bind(name, value);
  if (environment.setupR.trim()) await webR.evalRVoid(environment.setupR);
  return { webR, key: JSON.stringify(environment), packages: new Set() };
}

// One webR per lesson environment; switching lessons starts a fresh one.
async function webRFor(environment) {
  const key = JSON.stringify(environment);
  if (!session || (await session).key !== key) {
    if (session) (await session).webR.close();
    session = start(environment);
  }
  return session;
}

function toDataUrl(bitmap) {
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d').drawImage(bitmap, 0, 0);
  return canvas.toDataURL('image/png');
}

// Returns { text, images, error }. `onStatus` receives progress messages.
export async function runPractice({ code, packages = [], environment }, onStatus = () => {}) {
  try {
    onStatus('R 준비 중 (처음 실행 시 10~30초)');
    const current = await webRFor(environment);
    const missing = packages.filter(name => !current.packages.has(name));
    if (missing.length) {
      onStatus(`패키지 설치 중: ${missing.join(', ')}`);
      await current.webR.installPackages(missing, { quiet: true });
      missing.forEach(name => current.packages.add(name));
    }
    onStatus('실행 중');
    const shelter = await new current.webR.Shelter();
    try {
      const result = await shelter.captureR(code, {
        withAutoprint: true, captureStreams: true, captureConditions: false, captureGraphics: { width: 640, height: 400 },
      });
      const text = result.output.map(line => (line.type === 'stderr' ? '⚠ ' : '') + line.data).join('\n');
      return { text: text || '(출력 없음)', images: (result.images ?? []).map(toDataUrl) };
    } finally {
      shelter.purge();
    }
  } catch (error) {
    return { text: '', images: [], error: error?.message ?? String(error) };
  }
}
