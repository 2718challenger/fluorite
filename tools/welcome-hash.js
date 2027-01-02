// 손대지 않은 안내 노트(환영 · 문법 안내 · 사용 설명서 …)를 앱이 새 판으로 바꿔 줄 수 있게,
// 나간 판마다 글의 지문을 js/welcome.js 의 FL_WELCOME_OLD 에 적어 둔다 (지문이 없는 글은 사람이 고친 것으로 보고 그대로 둔다)
//   안내 노트 · 설명서를 고친 판을 낼 때:  node tools/welcome-hash.js         지금 글의 지문을 더한다 (빠뜨리면 npm test 가 알린다)
//   처음부터 다시 만들 때:                 node tools/welcome-hash.js --all   git 기록(origin/main)의 모든 판에서
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');
const { hash } = require('../js/text.js');

const root = path.join(__dirname, '..'), FILES = ['js/welcome.js', 'js/manual.js'];
// 두 파일을 읽어 { 노트 경로: 글 } 로
function notesOf(read) {
  const window = {};
  for (const f of FILES) { const src = read(f); if (src != null) vm.runInNewContext(src, { window }); }
  return window;
}
const now = () => notesOf((f) => fs.readFileSync(path.join(root, f), 'utf8'));
// 지금 글 가운데 지문이 적혀 있지 않은 것
const missing = (w = now()) => Object.entries(w.FL_WELCOME).filter(([p, text]) => !((w.FL_WELCOME_OLD || {})[p] || []).includes(hash(text))).map(([p]) => p);
module.exports = { missing };

if (require.main === module) {
  const w = now(), list = {}, git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
  const add = (notes) => { for (const [p, text] of Object.entries(notes || {})) if (p in w.FL_WELCOME) { const h = hash(text), l = list[p] = list[p] || []; if (!l.includes(h)) l.push(h); } };
  if (process.argv.includes('--all')) {
    for (const c of git('log', '--reverse', '--format=%H', 'origin/main', '--', ...FILES).split('\n').filter(Boolean)) {
      try { add(notesOf((f) => { try { return git('show', c + ':' + f); } catch (e) { return null; } }).FL_WELCOME); } catch (e) { console.warn('건너뜀', c.slice(0, 7), e.message); }
    }
  }
  for (const [p, l] of Object.entries(w.FL_WELCOME_OLD || {})) { const mine = list[p] = list[p] || []; for (const h of l) if (!mine.includes(h)) mine.push(h); }
  add(w.FL_WELCOME);
  const p = path.join(root, 'js/welcome.js'), src = fs.readFileSync(p, 'utf8'), at = src.indexOf('window.FL_WELCOME_OLD = {');
  const body = Object.keys(w.FL_WELCOME).map((k) => "  '" + k + "': [" + (list[k] || []).map((h) => "'" + h + "'").join(', ') + ']').join(',\n');
  fs.writeFileSync(p, src.slice(0, at) + 'window.FL_WELCOME_OLD = {\n' + body + '\n};\n' + src.slice(src.indexOf('};', at) + 2).replace(/^\n+/, ''));
  console.log(Object.entries(list).map(([k, l]) => k + ': ' + l.length + '개').join('\n'));
}
