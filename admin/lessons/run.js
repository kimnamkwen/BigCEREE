// Runner window: receives one practice from the management window and runs it.
import { runPractice } from './runner.js';

const $ = id => document.getElementById(id);
let practice;

function show(result) {
  const output = $('output');
  const text = document.createElement('pre');
  text.className = result.error ? 'run-output error' : 'run-output';
  text.textContent = result.error ? `오류: ${result.error}` : result.text;
  const images = result.images.map(src => Object.assign(document.createElement('img'), { className: 'run-plot', src, alt: 'R 그래프' }));
  output.replaceChildren(text, ...images);
}

async function run() {
  $('run').disabled = true;
  const status = document.createElement('p');
  status.className = 'run-status';
  $('output').replaceChildren(status);
  show(await runPractice({ ...practice, code: $('code').value }, message => { status.textContent = message; }));
  $('run').disabled = false;
}

window.addEventListener('message', event => {
  if (event.origin !== location.origin || event.data?.type !== 'run-practice' || practice) return;
  practice = event.data.payload;
  document.title = `${practice.title} · R 실습 실행`;
  $('title').textContent = practice.title;
  $('code').value = practice.code;
  $('packages').textContent = practice.packages.length ? practice.packages.join(', ') : '없음';
  $('run').disabled = false;
  $('reset').disabled = false;
  run();
});

$('run').addEventListener('click', run);
$('reset').addEventListener('click', () => { $('code').value = practice.code; });

// Opened as a window by the management screen (or embedded by it as a frame).
const manager = window.opener ?? (window.parent !== window ? window.parent : null);
if (manager) manager.postMessage({ type: 'runner-ready' }, location.origin);
else $('output').replaceChildren(Object.assign(document.createElement('p'), { className: 'run-status', textContent: '관리 화면에서 열어 주세요' }));
