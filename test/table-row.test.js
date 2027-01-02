// 표 한 줄 시험 – 칸 나누기가 읽기 보기와 같은가, 칸에 무엇을 쓰든 옆 칸이 그대로인가 (src/editor/table-row.js)
const assert = require('assert');
const fs = require('fs'), path = require('path');
global.FluoriteSyntax = require('../js/syntax.js');
const md = FluoriteSyntax.createParser({});
const ok = (name) => console.log('  ✓ ' + name);
// 읽기 보기로 그린 표의 몸통 첫 행 – 칸마다의 글
const cellsOf = (row, cols) => {
  const html = md.render('|' + ' a |'.repeat(cols) + '\n|' + '---|'.repeat(cols) + '\n' + row), body = (/<tbody>([^]*?)<\/tbody>/.exec(html) || ['', ''])[1];
  return (body.match(/<td[^>]*>[^]*?<\/td>/g) || []).map((x) => x.replace(/^<td[^>]*>|<\/td>$/g, ''));
};
(async () => {
  const { splitRow, escapeCell, setCell, safeCells, cellText } = await import('data:text/javascript;base64,' + fs.readFileSync(path.join(__dirname, '../src/editor/table-row.js')).toString('base64'));
  const split = (t) => splitRow(t).cells;
  assert.deepStrictEqual(split('| 가 | 나 |'), ['가', '나']);
  assert.deepStrictEqual(split('가 | 나'), ['가', '나'], '바깥 | 없이');
  assert.deepStrictEqual(split('> | 가 | |'), ['가', ''], '인용 안');
  assert.deepStrictEqual(split('|'), [''], '| 하나뿐');
  assert.deepStrictEqual(split('| `a|b` | $|x|$ | [[노트|별칭]] | {漢字|한자} | a\\|b |'), ['`a|b`', '$|x|$', '[[노트|별칭]]', '{漢字|한자}', 'a\\|b'], '코드 · 수식 · 링크 · 루비 안의 |');
  assert.deepStrictEqual(split('| $5 | $10 |'), ['$5', '$10'], '금액은 수식이 아니다');
  assert.deepStrictEqual(split('| ` | 나 |'), ['`', '나'], '짝 없는 `');
  assert.deepStrictEqual(split('| `` | $|x|$ |'), ['``', '$|x|$'], '짝 없는 ` 뒤의 수식');
  ok('칸 나누기: 바깥 | · 인용 · 코드 · 수식 · 링크 · 루비 · 금액 · 짝 없는 기호');

  assert.strictEqual(escapeCell('a|b\n$|x|$ `c|d` e\\|f'), 'a\\|b<br>$|x|$ `c|d` e\\|f');
  assert.strictEqual(escapeCell('[[노트|별칭]]'), '[[노트\\|별칭]]', '다른 앱에서도 읽히게');
  assert.strictEqual(cellText('{漢字\\|한자} `c\\|d` $\\|x\\|$'), '{漢字|한자} `c|d` $\\|x\\|$', '그릴 때는 \\| 를 | 로 (수식은 그대로)');
  // ` 를 치는 도중에도 옆 칸이 그대로 (짝이 생기면 \ 는 저절로 빠진다)
  let row = '| 가 | `코드` | 나 |', typed = '가';
  for (const ch of '`x|y`') {
    typed += ch; const r = setCell(row, 0, escapeCell(typed)); row = r.text;
    assert.deepStrictEqual(split(row).slice(1), ['`코드`', '나'], typed + ' → ' + row);
    assert.deepStrictEqual(r.cells, split(row));
  }
  assert.strictEqual(row, '| 가`x|y` | `코드` | 나 |');
  // 짝 없는 기호가 이미 있는 칸이 옆에 있으면 고치는 칸만 못 박는다 (옆 칸의 글은 건드리지 않는다)
  {
    const r = setCell('| 가 | ` | 나 |', 0, '값`');
    assert.deepStrictEqual([r.text, r.changes.length], ['| 값\\` | ` | 나 |', 1]);
  }
  assert.strictEqual(setCell('| 가 |', 2, '나').text, '| 가 |  | 나 |', '모자란 칸');
  assert.strictEqual(setCell('가 | 나', 1, '다').text, '가 | 다 ');
  assert.deepStrictEqual(safeCells(['`', 'x`']), ['\\`', 'x\\`'], '열을 옮겨 짝 없는 것끼리 이어질 때');
  ok('칸에 쓰기: ` · $ 를 치는 도중에도 옆 칸은 그대로, 모자란 칸 채우기');

  // 무작위: ① 읽기 보기와 같은 칸 수 · 같은 글 ② 칸 하나를 고쳐도 다른 칸은 그대로 ③ 여러 칸을 이어도 그대로
  let x = 20270101; const rnd = (n) => { x = (x * 1103515245 + 12345) % 2147483648; return x % n; };
  const bits = ['가', 'b', ' ', '`', '``', '$', '$$', '|', '\\|', '\\', '[[', ']]', '{', '}', '*', '5', '==', '<br>', '{漢|한}', '[[n|m]]', '$|x|$', '`a|b`', '{{'];
  const word = (n) => { let t = ''; for (let i = rnd(n) + 1; i > 0; i--) t += bits[rnd(bits.length)]; return t; };
  let many = 0;
  for (let k = 0; k < 6000; k++) {
    const line = '| ' + Array.from({ length: 1 + rnd(3) }, () => word(5)).join(' | ') + ' |', cells = split(line);
    const shown = cellsOf(line, cells.length + 2);
    assert.strictEqual(shown.length ? shown.length - 2 : cells.length, cells.length, line);          // 모자란 칸은 빈 칸으로 채워진다
    assert.deepStrictEqual(shown.slice(cells.length).filter(Boolean), [], '읽기 보기에 칸이 더 있음: ' + line);
    const c = rnd(cells.length), text = escapeCell(word(6)), r = setCell(line, c, text), now = split(r.text), html = cellsOf(r.text, cells.length);
    assert.deepStrictEqual(now, r.cells, line + ' → ' + r.text);
    assert.strictEqual(now.length, cells.length, '칸 수: ' + line + ' [' + c + '] ← ' + text + ' → ' + r.text);
    const before = cellsOf(line, cells.length);
    now.forEach((t, i) => { if (i !== c) assert.ok(t === cells[i] || html[i] === before[i], '옆 칸이 바뀜: ' + line + ' [' + c + '] ← ' + text + ' → ' + r.text); });
    if (r.changes.length > 1) many++;
    const list = Array.from({ length: 3 }, () => escapeCell(word(4))), safe = safeCells(list);
    assert.deepStrictEqual(split('| ' + safe.join(' | ') + ' |'), safe, JSON.stringify(list));
  }
  ok('무작위 6,000줄: 읽기 보기와 같은 칸, 고치지 않은 칸은 그대로 (짝을 막은 것 ' + many + '번)');
  console.log('\n표 줄 시험 3묶음 통과');
})().catch((e) => { console.error(e); process.exit(1); });
