// 웹 앱(PWA) 만들기 – 아이폰 Safari 에서 “홈 화면에 추가”해 앱처럼 쓴다
//  dist/web/ 에 앱 파일, manifest.webmanifest, sw.js(오프라인), 아이콘을 넣는다.
//  아무 정적 호스팅(GitHub Pages 등)에 그대로 올리면 된다.
'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const root = path.join(__dirname, '..');
const out = path.join(root, process.argv[2] || 'dist/web');
const version = require(path.join(root, 'package.json')).version;

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const copy = (rel, to) => fs.cpSync(path.join(root, rel), path.join(out, to || rel), { recursive: true });
copy('css');
copy('js');
fs.rmSync(path.join(out, 'js/vendor/mobile.bundle.js'), { force: true });   // Android 전용
copy('build/icon.svg');
copy('build/web', 'icons');

// index.html – 웹 앱용 머리말과 js/web.js
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const swap = (a, b) => { if (!html.includes(a)) throw new Error('index.html 에서 찾지 못함: ' + a); html = html.replace(a, b); };
swap('<meta name="viewport" content="width=device-width, initial-scale=1">',
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n' +
  '  <link rel="manifest" href="manifest.webmanifest">\n' +
  '  <meta name="theme-color" content="#1e1e1e">\n' +
  '  <meta name="mobile-web-app-capable" content="yes">\n' +
  '  <meta name="apple-mobile-web-app-capable" content="yes">\n' +
  '  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">\n' +
  '  <meta name="apple-mobile-web-app-title" content="Fluorite">\n' +
  '  <link rel="apple-touch-icon" href="icons/apple-touch-icon.png">');
swap('  <script src="js/vendor/mobile.bundle.js"></script>\n', '');
swap('<script src="js/app.js"></script>', '<script src="js/web.js"></script>\n  <script src="js/app.js"></script>');
fs.writeFileSync(path.join(out, 'index.html'), html);

fs.writeFileSync(path.join(out, 'manifest.webmanifest'), JSON.stringify({
  name: 'Fluorite', short_name: 'Fluorite', description: '마크다운·LaTeX 노트 앱',
  lang: 'ko', start_url: './', scope: './', display: 'standalone', orientation: 'any',
  background_color: '#1e1e1e', theme_color: '#1e1e1e',
  icons: [
    { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
  ]
}, null, 2));

// 서비스 워커 – 앱 파일 전부를 미리 저장. 파일이 바뀌면 캐시 이름이 바뀌어 새로 받는다
const list = [];
const walk = (dir) => {
  for (const name of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full);
    else list.push(path.relative(out, full).split(path.sep).join('/'));
  }
};
walk(out);
const hash = crypto.createHash('sha256');
for (const f of list) hash.update(f).update(fs.readFileSync(path.join(out, f)));
const cacheName = 'fluorite-' + version + '-' + hash.digest('hex').slice(0, 10);
// 크고 가끔 쓰는 것(Mermaid·pdf.js)은 미리 받지 않고, 처음 쓸 때 받아 캐시에 넣는다
const LAZY = /^js\/vendor\/(mermaid\.min\.js|pdfjs\/)/;
const assets = ['./'].concat(list.filter((f) => f !== 'index.html' && !LAZY.test(f)), ['index.html']);
fs.writeFileSync(path.join(out, 'sw.js'), `/* Fluorite 웹 앱 서비스 워커 – tools/build-web.js 가 만듦 */
const CACHE = ${JSON.stringify(cacheName)};
const ASSETS = ${JSON.stringify(assets)};
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('fluorite-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  const lazy = /\/js\/vendor\/(mermaid\.min\.js|pdfjs\/)/.test(new URL(req.url).pathname);
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
    if (lazy && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return res;
  }).catch(() => req.mode === 'navigate' ? caches.match('index.html') : Response.error())));
});
`);
fs.writeFileSync(path.join(out, '.nojekyll'), '');
const size = list.reduce((t, f) => t + fs.statSync(path.join(out, f)).size, 0);
console.log('만듦: ' + path.relative(root, out) + '/ (파일 ' + (list.length + 2) + '개, ' + (size / 1048576).toFixed(1) + ' MB, 캐시 ' + cacheName + ')');
