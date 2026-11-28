// Android 앱용 묶음과 웹 자산 만들기
//  1) src/mobile → js/vendor/mobile.bundle.js (Capacitor 플러그인 연결)
//  2) www/ 에 앱 화면 파일 복사 (Capacitor 가 이 폴더를 앱에 넣는다)
'use strict';
const path = require('path');
const fs = require('fs');
const root = path.join(__dirname, '..');
const www = path.join(root, 'www');

require('esbuild').build({
  entryPoints: [path.join(root, 'src/mobile/index.js')],
  bundle: true,
  format: 'iife',
  outfile: path.join(root, 'js/vendor/mobile.bundle.js'),
  minify: true,
  legalComments: 'none',
  target: ['chrome100'],
  banner: { js: '/* Fluorite Android 연결 – Capacitor (MIT). 원본: src/mobile, 빌드: npm run build:mobile */' }
}).then(() => {
  console.log('만듦: js/vendor/mobile.bundle.js (' + (fs.statSync(path.join(root, 'js/vendor/mobile.bundle.js')).size / 1024).toFixed(0) + ' KB)');
  fs.rmSync(www, { recursive: true, force: true });
  const copy = (rel) => fs.cpSync(path.join(root, rel), path.join(www, rel), { recursive: true });
  ['index.html', 'css', 'js', 'build/icon.svg', 'build/icon.png'].forEach(copy);
  console.log('복사: www/ (index.html, css, js, 아이콘)');
}).catch((e) => { console.error(e); process.exit(1); });
