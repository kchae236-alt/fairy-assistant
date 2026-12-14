// K박사 로더: 앱에 고정되는 유일한 파일.
// 나머지(main.js, preload.js, 화면 src/ 등)는 GitHub에서 받은 최신 버전을 골라 실행한다.
// 받은 버전이 켜지다가 계속 죽으면 그 버전은 건너뛰고 앱에 들어있는 버전으로 켠다.
const { app } = require('electron');
const path = require('path');
const fs = require('fs');

const LOADER_VERSION = 1; // 이 파일을 바꿀 때만 올린다 (= 재설치가 필요한 유일한 경우)
const bundledDir = __dirname;
const bundled = JSON.parse(fs.readFileSync(path.join(bundledDir, 'update.json'), 'utf8'));
const root = path.join(app.getPath('userData'), 'updates');
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')); } catch { return d; } };
const writeJson = (f, v) => { fs.mkdirSync(root, { recursive: true }); fs.writeFileSync(path.join(root, f), JSON.stringify(v)); };

function pick() {
  const cur = readJson('current.json', null);
  const bad = readJson('bad.json', []);
  if (cur && cur.version > bundled.version && (cur.minLoader || 1) <= LOADER_VERSION && !bad.includes(cur.version)) {
    const dir = path.join(root, `v${cur.version}`);
    if (fs.existsSync(path.join(dir, 'main.js'))) return { dir, version: cur.version };
  }
  return { dir: bundledDir, version: bundled.version };
}

function markBad(version) {
  const bad = readJson('bad.json', []);
  if (!bad.includes(version)) writeJson('bad.json', [...bad, version]);
}

let chosen = pick();
// 켜지다 죽은 횟수 세기: 같은 버전으로 2번 연속 실패하면 그 버전은 건너뜀
if (chosen.dir !== bundledDir) {
  const boot = readJson('boot.json', {});
  const tries = boot.version === chosen.version ? (boot.tries || 0) + 1 : 1;
  if (tries > 2) { markBad(chosen.version); chosen = pick(); writeJson('boot.json', {}); }
  else writeJson('boot.json', { version: chosen.version, tries });
}

global.__boot = {
  loaderVersion: LOADER_VERSION,
  bundledVersion: bundled.version,
  bundledDir,
  updatesDir: root,
  version: chosen.version,
  dir: chosen.dir,
  // main.js가 잘 켜지고 나서 부른다
  healthy() { writeJson('boot.json', {}); },
};

try {
  require(path.join(chosen.dir, 'main.js'));
} catch (err) {
  console.error('받은 버전 실행 실패, 기본 버전으로 켬:', err);
  if (chosen.dir === bundledDir) throw err;
  markBad(chosen.version);
  app.relaunch(); // 다음엔 기본 버전으로 켜짐
  app.exit(0);
}
