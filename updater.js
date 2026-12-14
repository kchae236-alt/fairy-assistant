// 자동 업데이트: GitHub 저장소의 update.json을 보고, 더 새 버전이면
// 목록의 파일(main.js, preload.js, src/... 등)을 받아 userData/updates/vN 에 저장한다.
// 적용은 앱을 다시 켤 때 로더가 한다.
const { net } = require('electron');
const path = require('path');
const fs = require('fs');

const boot = global.__boot || {
  loaderVersion: 0, bundledVersion: 0, version: 0, dir: __dirname,
  updatesDir: path.join(require('electron').app.getPath('userData'), 'updates'), healthy() {},
};
const pkg = JSON.parse(fs.readFileSync(path.join(boot.bundledDir || __dirname, 'package.json'), 'utf8'));
const BRANCH = 'main';

function baseUrl() {
  if (process.env.FAIRY_UPDATE_BASE) return process.env.FAIRY_UPDATE_BASE.replace(/\/?$/, '/'); // 테스트용
  if (!pkg.updateRepo) return null;
  return `https://raw.githubusercontent.com/${pkg.updateRepo}/${BRANCH}/`;
}

async function get(url) {
  const res = await net.fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res;
}

let downloaded = null; // 이번에 받아서 다시 켜면 적용될 버전
let running = null;
function check() {
  if (!running) running = doCheck().finally(() => { running = null; });
  return running;
}

async function doCheck() {
  const base = baseUrl();
  if (!base) return { status: 'off' };
  const info = await (await get(`${base}update.json?t=${Date.now()}`)).json();
  const have = Math.max(boot.version, downloaded || 0);
  if (!(info.version > have)) return { status: downloaded ? 'ready' : 'latest', version: have };
  let bad = [];
  try { bad = JSON.parse(fs.readFileSync(path.join(boot.updatesDir, 'bad.json'), 'utf8')); } catch {}
  if (bad.includes(info.version)) return { status: 'latest', version: have }; // 고장났던 버전은 다시 안 받음
  if ((info.minLoader || 99) > boot.loaderVersion) return { status: 'reinstall', version: info.version };

  const root = boot.updatesDir;
  const dir = path.join(root, `v${info.version}`);
  const tmp = `${dir}.part`;
  fs.rmSync(tmp, { recursive: true, force: true });
  for (const f of info.files) {
    if (!/^[\w\-./]+$/.test(f) || f.split('/').some((p) => p === '..' || p === '')) throw new Error(`이상한 파일 이름: ${f}`);
    const buf = Buffer.from(await (await get(`${base}${f}?v=${info.version}`)).arrayBuffer());
    fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true });
    fs.writeFileSync(path.join(tmp, f), buf);
  }
  for (const must of ['main.js', 'preload.js', 'src/index.html']) {
    if (!fs.existsSync(path.join(tmp, must))) throw new Error(`${must} 없음`);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  fs.renameSync(tmp, dir);
  fs.writeFileSync(path.join(root, 'current.json'), JSON.stringify({ version: info.version, minLoader: info.minLoader }));
  downloaded = info.version;

  // 지금 실행 중인 버전과 새 버전만 남기고 정리
  for (const d of fs.readdirSync(root)) {
    if (/^v\d+/.test(d) && d !== `v${info.version}` && path.join(root, d) !== boot.dir) {
      fs.rmSync(path.join(root, d), { recursive: true, force: true });
    }
  }
  return { status: 'updated', version: info.version, notes: info.notes || '' };
}

module.exports = { check, version: () => boot.version, healthy: () => boot.healthy(), enabled: () => !!baseUrl() };
