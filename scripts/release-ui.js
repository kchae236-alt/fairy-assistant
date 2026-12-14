// 화면 업데이트 배포 준비: update.json 버전을 올리고 src/ 파일 목록을 갱신한다.
// 사용: node scripts/release-ui.js "바뀐 내용 한 줄"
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

info.version += 1;
info.files = walk(path.join(root, 'src')).sort();
info.notes = process.argv[2] || '';
info.date = new Date().toISOString().slice(0, 10);
fs.writeFileSync(file, JSON.stringify(info, null, 2) + '\n');
console.log(`update.json → v${info.version} (${info.files.length}개 파일)`);
