// 배포 사이트 만들기 – site/ 를 dist/pages/ 로 옮기고, 안내서를 guide/ 에, 웹 앱을 app/ 에 넣는다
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
// 안내서 – docs 의 설명서를 장마다 페이지로 (guide/)
const guide = require('./build-guide.js');
const pages = guide.build(out);
for (const f of ['index.html', 'site.js', '404.html']) {
  const p = path.join(out, f);
  if (!fs.existsSync(p)) continue;
  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/\{\{VERSION\}\}/g, version).replace('{{TOP_BAR}}', () => guide.topBar('', '', pages, '')));
}
// 없는 주소 – GitHub Pages 는 어느 깊이에서든 이 파일을 보여 주므로 주소를 /fluorite/ 기준으로 쓴다
const BASE = '/fluorite/';
fs.writeFileSync(path.join(out, '404.html'), guide.head('찾는 페이지가 없습니다 – Fluorite', 'Fluorite 사이트에 없는 주소입니다.', BASE) + `
<body>${guide.topBar(BASE, '', pages, '')}
  <main id="main" class="wrap notfound">
    <h1>찾는 페이지가 없습니다</h1>
    <p>주소가 바뀌었거나 잘못 적혔을 수 있습니다. 아래에서 가려던 곳을 골라 주세요.</p>
    <p class="cta"><a class="btn btn-primary" href="${BASE}">첫 화면</a> <a class="btn btn-quiet" href="${BASE}guide/">안내서</a> <a class="btn btn-quiet" href="${BASE}app/">웹 앱</a></p>
  </main>${guide.foot(BASE)}
  <script src="${BASE}nav.js"></script>
</body>
</html>
`);
execFileSync(process.execPath, [path.join(root, 'tools/build-web.js'), path.relative(root, path.join(out, 'app'))], { stdio: 'inherit' });
fs.writeFileSync(path.join(out, '.nojekyll'), '');
console.log('만듦: ' + path.relative(root, out) + '/ (사이트 + guide/ 안내서 ' + pages.length + '쪽 + app/ 웹 앱, 버전 ' + version + ')');
