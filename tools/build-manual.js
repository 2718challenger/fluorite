// docs/사용 설명서.md → js/manual.js (앱 안의 “Fluorite 사용 설명서” 노트)
// 설명서를 고친 뒤: node tools/build-manual.js
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const text = fs.readFileSync(path.join(root, 'docs', '사용 설명서.md'), 'utf8').replace(/\r\n/g, '\n');
const out = '/* 처음 쓰는 사람을 위한 사용 설명서 – docs/사용 설명서.md 에서 만든 파일입니다 (node tools/build-manual.js). 직접 고치지 마세요. */\n' +
  "window.FL_MANUAL_PATH = 'Fluorite 사용 설명서.md';\n" +
  'window.FL_MANUAL = ' + JSON.stringify(text) + ';\n' +
  '// 새 보관함을 만들 때 안내 노트와 함께 넣는다\n' +
  'if (window.FL_WELCOME) window.FL_WELCOME[window.FL_MANUAL_PATH] = window.FL_MANUAL;\n';
fs.writeFileSync(path.join(root, 'js', 'manual.js'), out);
console.log('js/manual.js', out.length, 'bytes');
