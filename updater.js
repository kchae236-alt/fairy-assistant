// 화면 파일(src/) 자동 업데이트
// GitHub 저장소의 update.json을 보고, 버전이 더 높으면 src/ 파일을 받아 저장해 둔다.
// 앱 뼈대(main.js, preload.js)를 바꿔야 하는 업데이트는 minShell로 막고 "새로 설치" 안내만 한다.
const { app, net } = require('electron');
const path = require('path');
const fs = require('fs');

const SHELL_VERSION = 1; // main.js / preload.js 를 바꿀 때만 올린다
const pkg = require('./package.json');
const BRANCH = 'main';
const bundled = JSON.parse(fs.readFileSync(path.join(__dirname, 'update.json'), 'utf8'));

function baseUrl() {
  if (process.env.FAIRY_UPDATE_BASE) return process.env.FAIRY_UPDATE_BASE.replace(/\/?$/, '/'); // 테스트용
  if (!pkg.updateRepo) return null;
  return `https://raw.githubusercontent.com/${pkg.updateRepo}/${BRANCH}/`;
}

const cacheRoot = () => path.join(app.getPath('userData'), 'ui-updates');

// 지금 써야 할 화면 폴더
function current() {
  try {
    const cur = JSON.parse(fs.readFileSync(path.join(cacheRoot(), 'current.json'), 'utf8'));
    const dir = path.join(cacheRoot(), `v${cur.version}`);
    if (cur.version > bundled.version && cur.minShell <= SHELL_VERSION && fs.existsSync(path.join(dir, 'index.html'))) {
      return { dir, version: cur.version };
    }
  } catch {}
  return { dir: path.join(__dirname, 'src'), version: bundled.version };
}

async function getText(url) {
  const res = await net.fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res;
}

let running = null;
function check() {
  if (!running) running = doCheck().finally(() => { running = null; });
  return running;
}

async function doCheck() {
  const base = baseUrl();
  if (!base) return { status: 'off' };
  const info = await (await getText(`${base}update.json?t=${Date.now()}`)).json();
  const cur = current();
  if (!(info.version > cur.version)) return { status: 'latest', version: cur.version };
  if (info.minShell > SHELL_VERSION) return { status: 'reinstall', version: info.version };

  const dir = path.join(cacheRoot(), `v${info.version}`);
  const tmp = `${dir}.part`;
  fs.rmSync(tmp, { recursive: true, force: true });
  for (const f of info.files) {
    if (!/^[\w\-./]+$/.test(f) || f.split('/').includes('..')) throw new Error(`이상한 파일 이름: ${f}`);
    const buf = Buffer.from(await (await getText(`${base}src/${f}?v=${info.version}`)).arrayBuffer());
    fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true });
    fs.writeFileSync(path.join(tmp, f), buf);
  }
  if (!fs.existsSync(path.join(tmp, 'index.html'))) throw new Error('index.html 없음');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.renameSync(tmp, dir);
  fs.writeFileSync(path.join(cacheRoot(), 'current.json'), JSON.stringify({ version: info.version, minShell: info.minShell }));

  // 예전 버전 정리
  for (const d of fs.readdirSync(cacheRoot())) {
    if (/^v\d+/.test(d) && d !== `v${info.version}`) fs.rmSync(path.join(cacheRoot(), d), { recursive: true, force: true });
  }
  return { status: 'updated', version: info.version, notes: info.notes || '' };
}

module.exports = { check, current, enabled: () => !!baseUrl() };
