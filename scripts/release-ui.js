// 업데이트 배포 준비: update.json 버전을 올리고 받을 파일 목록을 갱신한다.
// 사용: node scripts/release-ui.js "바뀐 내용 한 줄"  →  그다음 commit + push
// loader.js만은 업데이트로 못 바꾼다 (바꾸면 LOADER_VERSION과 minLoader를 올리고 재설치).
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const file = path.join(root, 'update.json');
const info = JSON.parse(fs.readFileSync(file, 'utf8'));

function walk(dir, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`]
  );
}

const loaderVersion = Number(/LOADER_VERSION = (\d+)/.exec(fs.readFileSync(path.join(root, 'loader.js'), 'utf8'))[1]);
info.version += 1;
info.minLoader = loaderVersion;
info.minShell = 99; // 로더 없는 예전 앱에게는 "새로 설치" 안내
info.files = ['main.js', 'preload.js', 'updater.js', 'claude-bridge.js', 'package.json',
  ...walk(path.join(root, 'src')).map((f) => `src/${f}`),
  ...walk(path.join(root, 'integrations')).map((f) => `integrations/${f}`)].sort();
info.notes = process.argv[2] || '';
info.date = new Date().toISOString().slice(0, 10);
fs.writeFileSync(file, JSON.stringify(info, null, 2) + '\n');
console.log(`update.json → v${info.version} (${info.files.length}개 파일, 로더 v${loaderVersion} 이상)`);
