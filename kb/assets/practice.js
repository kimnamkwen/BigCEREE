// 실습 카드와 본문의 "R로 해보기": 브라우저 안의 R(webR 0.6.1, 수업 페이지와 같은 버전)로
// 코드를 실행합니다. webR은 처음 실행 버튼을 누를 때 불러옵니다.
// 장의 실습은 한 R 세션을 같이 씁니다(수업 페이지와 같음). 장마다 준비 코드와 자료를
// 먼저 넣고, 앞 실습이 필요한 실습은 그 코드를 먼저 돌립니다.
const dataTag = document.getElementById('kb-practice-data');
const data = dataTag ? JSON.parse(dataTag.textContent) : null;

let webRPromise;
const readyEnvs = new Map();
const installed = new Set();
const ran = new Set();

function getWebR() {
  webRPromise ??= (async () => {
    const { WebR } = await import('https://webr.r-wasm.org/v0.6.1/webr.mjs');
    const webR = new WebR();
    await webR.init();
    await webR.evalRVoid('setwd("/home/web_user")');
    return webR;
  })();
  return webRPromise;
}

async function prepareEnv(webR, name) {
  if (!readyEnvs.has(name)) {
    readyEnvs.set(name, (async () => {
      const env = data.envs[name];
      for (const file of env.files) {
        const bytes = new Uint8Array(await (await fetch(file.url)).arrayBuffer());
        await webR.FS.writeFile(`/home/web_user/${file.path}`, bytes);
      }
      for (const [variable, url] of Object.entries(env.bind)) {
        await webR.objs.globalEnv.bind(variable, await (await fetch(url)).text());
      }
      if (env.setup) await webR.evalRVoid(env.setup);
    })());
  }
  return readyEnvs.get(name);
}

async function install(webR, packages) {
  const missing = packages.filter(name => !installed.has(name));
  if (!missing.length) return;
  await webR.installPackages(missing, { quiet: true });
  missing.forEach(name => installed.add(name));
}

async function capture(webR, code, { graphics = true } = {}) {
  const shelter = await new webR.Shelter();
  try {
    const result = await shelter.captureR(code, {
      withAutoprint: true, captureStreams: true, captureConditions: false,
      captureGraphics: graphics ? { width: 640, height: 400 } : false,
    });
    const lines = result.output.map(line => ({ type: line.type, data: line.data }));
    return {
      text: lines.map(line => (line.type === 'stderr' ? '⚠ ' : '') + line.data).join('\n'),
      raw: lines.map(line => line.data).join('\n'),
      error: lines.find(line => line.type === 'stderr' && /^Error\b|^오류/.test(line.data))?.data,
      images: result.images ?? [],
    };
  } finally {
    shelter.purge();
  }
}

function codeOf(id) {
  const card = document.querySelector(`[data-practice="${id}"]`);
  return card ? card.querySelector('textarea').value : data.practices[id]?.code ?? '';
}

async function runPractice(id, card, status) {
  const item = data.practices[id];
  status('R 준비 중… (처음에는 10~30초' + (item.packages.length ? ', 패키지 내려받기 포함' : '') + ')');
  const webR = await getWebR();
  await prepareEnv(webR, item.env);
  for (const needed of item.requires) {
    if (ran.has(needed)) continue;
    status(`실습 ${needed.split('-').at(-1)}의 코드를 먼저 실행하는 중…`);
    await install(webR, data.practices[needed]?.packages ?? []);
    await capture(webR, codeOf(needed), { graphics: false });
    ran.add(needed);
  }
  if (item.packages.length) status(`패키지 준비 중: ${item.packages.join(', ')}`);
  await install(webR, item.packages);
  status('실행 중…');
  const result = await capture(webR, card.querySelector('textarea').value);
  ran.add(id);
  return result;
}

function compare(item, result, against = '예시 결과') {
  if (result.error) return { pass: false, text: `R 오류가 났습니다: ${result.error}` };
  const lines = item.checks.filter(check => check.type === 'output-includes');
  const missing = lines.filter(check => !result.raw.includes(check.value));
  if (!lines.length) return { pass: true, text: '오류 없이 끝났습니다.' };
  if (!missing.length) return { pass: true, text: `${against}과 같습니다(확인한 값 ${lines.length}개).` };
  return { pass: false, text: `${against}과 다른 값이 있습니다: ${missing.map(check => check.value).join(' / ')}` };
}

function rScript(id, card) {
  const item = data.practices[id];
  const env = data.envs[item.env];
  const title = card.querySelector('h1, h3, h4').textContent;
  const parts = [`# ${title}`, `# BigCEREE 수업 자료집 실습 ${id}`, ''];
  for (const file of env.files) parts.push(`# 작업 폴더에 ${file.path}를 두세요: ${file.url}`);
  for (const [variable, url] of Object.entries(env.bind)) parts.push(`# ${url.split('/').at(-1)}을 내려받아 작업 폴더에 두세요: ${url}`, `${variable} <- paste(readLines("${url.split('/').at(-1)}", encoding = "UTF-8"), collapse = "\\n")`);
  if (env.setup) parts.push('', '# 수업 준비 코드', env.setup);
  for (const needed of item.requires) parts.push('', `# 실습 ${needed.split('-').at(-1)}`, codeOf(needed));
  parts.push('', '# 실습 코드', card.querySelector('textarea').value);
  return `${parts.join('\n')}\n`;
}

function setupCard(card) {
  const id = card.dataset.practice;
  const item = data.practices[id];
  const textarea = card.querySelector('textarea');
  const out = card.querySelector('.kb-practice-out');
  const statusLine = card.querySelector('.kb-practice-status');
  const original = textarea.value;
  const buttons = [...card.querySelectorAll('button[data-action]')];
  const autosize = () => { textarea.style.height = 'auto'; textarea.style.height = `${textarea.scrollHeight + 4}px`; };
  autosize();
  textarea.addEventListener('input', autosize);
  const status = (text, kind = '') => { statusLine.textContent = text; statusLine.className = `kb-practice-status${kind ? ` is-${kind}` : ''}`; };
  const clearPlots = () => card.querySelectorAll('img.kb-plot').forEach(img => img.remove());
  let busy = false;

  async function run(checkAfter) {
    if (busy) return;
    busy = true;
    buttons.forEach(button => { button.disabled = true; });
    clearPlots();
    try {
      const result = await runPractice(id, card, status);
      out.hidden = false;
      out.textContent = result.text || '(출력 없음)';
      for (const bitmap of result.images) {
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext('2d').drawImage(bitmap, 0, 0);
        const img = document.createElement('img');
        img.className = 'kb-plot';
        img.alt = '실행 결과 그래프';
        img.src = canvas.toDataURL('image/png');
        out.after(img);
      }
      if (checkAfter) {
        const verdict = compare(item, result, card.classList.contains('kb-try') ? '정답' : '예시 결과');
        status(verdict.text, verdict.pass ? 'pass' : 'fail');
      } else {
        status(result.error ? 'R 오류가 났습니다. 출력을 확인하세요.' : '실행했습니다.', result.error ? 'fail' : '');
      }
    } catch (error) {
      status(`실행하지 못했습니다: ${error?.message ?? error}`, 'fail');
    } finally {
      busy = false;
      buttons.forEach(button => { button.disabled = false; });
    }
  }

  card.addEventListener('click', (event) => {
    const action = event.target.closest('button[data-action]')?.dataset.action;
    if (action === 'run') run(false);
    if (action === 'check') run(true);
    if (action === 'reset') {
      textarea.value = original;
      autosize();
      out.hidden = true;
      out.textContent = '';
      clearPlots();
      status('');
    }
    if (action === 'download') {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([rScript(id, card)], { type: 'text/plain;charset=utf-8' }));
      link.download = `${id}.R`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }
  });
}

if (data) document.querySelectorAll('[data-practice]').forEach(setupCard);
