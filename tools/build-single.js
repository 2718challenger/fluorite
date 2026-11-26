// 브라우저용: index.html 과 CSS·JS 를 한 파일(dist/fluorite.html)로 묶는다.
// 사용: node tools/build-single.js [--artifact]
//   --artifact: claude.ai 아티팩트용 (문서 골격 태그 제거, dist/fluorite-artifact.html)
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const artifact = process.argv.includes('--artifact');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

let html = read('index.html');
html = html.replace(/<link rel="stylesheet" href="([^"]+)">/g, (m, href) => '<style>\n' + read(href) + '\n</style>');
html = html.replace(/<script src="([^"]+)"><\/script>/g, (m, src) =>
  '<script>\n' + read(src).replace(/<\/script/gi, '<\\/script') + '\n</script>');
// 아이콘을 data URI 로 넣는다
const iconUri = 'data:image/svg+xml;base64,' + Buffer.from(read('build/icon.svg')).toString('base64');
html = html.replace(/(href|src)="build\/icon\.svg"/g, '$1="' + iconUri + '"');

if (artifact) {
  html = html.replace(/<!doctype html>\s*/i, '').replace(/<\/?html[^>]*>\s*/gi, '').replace(/<\/?head>\s*/gi, '')
    .replace(/<\/?body>\s*/gi, '').replace(/\s*<meta (charset|name="viewport"|http-equiv)[^>]*>/gi, '');
}
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
const out = path.join(root, 'dist', artifact ? 'fluorite-artifact.html' : 'fluorite.html');
fs.writeFileSync(out, html);
console.log('만듦: ' + path.relative(root, out) + ' (' + (Buffer.byteLength(html) / 1024).toFixed(0) + ' KB)');
