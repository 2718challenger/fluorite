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
  fs.copyFileSync(path.join(kd, 'contrib/mhchem.min.js'), path.join(out, 'mhchem.min.js'));   // 화학식 \ce{…}
  for (const f of fs.readdirSync(path.join(kd, 'fonts'))) if (f.endsWith('.woff2')) fs.copyFileSync(path.join(kd, 'fonts', f), path.join(out, 'fonts', f));
  fs.copyFileSync(path.join(root, 'node_modules/katex/LICENSE'), path.join(out, 'LICENSE'));
  // HTML 내보내기용: 스타일을 파일 안에 넣고, 글꼴만 CDN 에서 (인터넷이 없어도 수식 모양은 유지)
  const kver = require(path.join(root, 'node_modules/katex/package.json')).version;
  const kcss = fs.readFileSync(path.join(kd, 'katex.min.css'), 'utf8').replace(/url\(fonts\//g, 'url(https://cdn.jsdelivr.net/npm/katex@' + kver + '/dist/fonts/');
  fs.writeFileSync(path.join(out, 'katex-css.js'), '/* tools/build-editor.js 가 만듦 – HTML 내보내기에 넣는 KaTeX 스타일 */\nwindow.FL_KATEX_CSS = ' + JSON.stringify(kcss) + ';\n');
  console.log('복사: js/vendor/katex');
  // Mermaid (다이어그램) – 처음 쓸 때만 읽는다
  fs.copyFileSync(path.join(root, 'node_modules/mermaid/dist/mermaid.min.js'), path.join(root, 'js/vendor/mermaid.min.js'));
  fs.copyFileSync(path.join(root, 'node_modules/mermaid/LICENSE'), path.join(root, 'js/vendor/mermaid.LICENSE'));
  console.log('복사: js/vendor/mermaid.min.js');
  // pdf.js (PDF 보기) – ES 모듈을 file:// 에서도 읽히는 일반 스크립트로 묶는다
  const pd = path.join(root, 'node_modules/pdfjs-dist');
  const po = path.join(root, 'js/vendor/pdfjs');
  fs.mkdirSync(po, { recursive: true });
  const es = require('esbuild');
  const common = { bundle: true, format: 'iife', minify: true, legalComments: 'none', target: ['chrome120'], logLevel: 'warning' };
  return Promise.all([
    es.build(Object.assign({ stdin: { contents: "export * from './pdf.mjs';", resolveDir: path.join(pd, 'build') }, globalName: 'pdfjsLib', outfile: path.join(po, 'pdf.min.js') }, common)),
    es.build(Object.assign({ entryPoints: [path.join(pd, 'build/pdf.worker.mjs')], outfile: path.join(po, 'pdf.worker.min.js') }, common))
  ]).then(() => {
    fs.copyFileSync(path.join(pd, 'LICENSE'), path.join(po, 'LICENSE'));
    console.log('만듦: js/vendor/pdfjs (text-layer.css 는 저장소에 둔다)');
  });
}).catch((e) => { console.error(e); process.exit(1); });
