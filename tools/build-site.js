// 배포 사이트 만들기 – site/ 를 dist/pages/ 로 옮기고 웹 앱을 dist/pages/app/ 에 넣는다
//  GitHub Pages: https://2718challenger.github.io/fluorite/ (사이트), …/fluorite/app/ (웹 앱)
'use strict';
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const out = path.join(root, process.argv[2] || 'dist/pages');
const version = require(path.join(root, 'package.json')).version;

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, 'site'), out, { recursive: true });
for (const f of ['index.html', 'site.js']) {
  const p = path.join(out, f);
  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/\{\{VERSION\}\}/g, version));
}
execFileSync(process.execPath, [path.join(root, 'tools/build-web.js'), path.relative(root, path.join(out, 'app'))], { stdio: 'inherit' });
fs.writeFileSync(path.join(out, '.nojekyll'), '');
console.log('만듦: ' + path.relative(root, out) + '/ (사이트 + app/ 웹 앱, 버전 ' + version + ')');
