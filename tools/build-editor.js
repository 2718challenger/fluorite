// CodeMirror 편집기 묶음 만들기: src/editor → js/vendor/editor.bundle.js (window.FluoriteEditor)
'use strict';
const path = require('path');
const fs = require('fs');
const root = path.join(__dirname, '..');
require('esbuild').build({
  entryPoints: [path.join(root, 'src/editor/index.js')],
  bundle: true,
  format: 'iife',
  globalName: 'FluoriteEditor',
  outfile: path.join(root, 'js/vendor/editor.bundle.js'),
  minify: true,
  legalComments: 'none',
  target: ['chrome120'],
  banner: { js: '/* Fluorite 편집기 – CodeMirror 6 (MIT) 묶음. 원본: src/editor, 빌드: npm run build:editor */' }
}).then(() => {
  const size = fs.statSync(path.join(root, 'js/vendor/editor.bundle.js')).size;
  console.log('만듦: js/vendor/editor.bundle.js (' + (size / 1024).toFixed(0) + ' KB)');
  // KaTeX (수식)
  const kd = path.join(root, 'node_modules/katex/dist');
  const out = path.join(root, 'js/vendor/katex');
  fs.mkdirSync(path.join(out, 'fonts'), { recursive: true });
  fs.copyFileSync(path.join(kd, 'katex.min.js'), path.join(out, 'katex.min.js'));
  fs.copyFileSync(path.join(kd, 'katex.min.css'), path.join(out, 'katex.min.css'));
  for (const f of fs.readdirSync(path.join(kd, 'fonts'))) if (f.endsWith('.woff2')) fs.copyFileSync(path.join(kd, 'fonts', f), path.join(out, 'fonts', f));
  fs.copyFileSync(path.join(root, 'node_modules/katex/LICENSE'), path.join(out, 'LICENSE'));
  console.log('복사: js/vendor/katex');
}).catch((e) => { console.error(e); process.exit(1); });
