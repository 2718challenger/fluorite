// Fluorite 확장 문법 단위 테스트
'use strict';
const assert = require('assert');
const { createParser } = require('../js/syntax.js');
const md = createParser();
const r = (s, env) => md.renderInline(s, env);
const cases = [
  ['==형광펜==', '<mark>형광펜</mark>'],
  ['a ==b *c*== d', 'a <mark>b <em>c</em></mark> d'],
  ['===세 개===', '=<mark>세 개</mark>='],
  ['== 공백 ==', '== 공백 =='],
  ['\\==이스케이프==', '==이스케이프=='],
  ['`==코드==`', '<code>==코드==</code>'],
  ['++밑줄++', '<u>밑줄</u>'],
  ['==형광(螢光)==이고', '<mark>형광(螢光)</mark>이고'],
  ['++“밑줄”++을', '<u>“밑줄”</u>을'],
  ['a == b == c', 'a == b == c'],
  ['1++2++3', '1<u>2</u>3'],
  ['c++ 언어', 'c++ 언어'],
  ['~~취소~~', '<s>취소</s>'],
  ['{漢字|한자}', '<ruby>漢字<rp>(</rp><rt>한자</rt><rp>)</rp></ruby>'],
  ['{螢石|형|석}', '<ruby>螢<rp>(</rp><rt>형</rt><rp>)</rp>石<rp>(</rp><rt>석</rt><rp>)</rp></ruby>'],
  ['{Tokyo|도쿄 | 東京}', '<ruby>Tokyo<rp>(</rp><rt>도쿄 東京</rt><rp>)</rp></ruby>'],
  ['{그냥 중괄호}', '{그냥 중괄호}'],
  ['\\{漢|한}', '{漢|한}'],
  ['{a|}', '{a|}'],
  ['U+1F48E 보석', '💎 보석'],
  ['한글 U+AC00', '한글 가'],
  ['\\U+1F48E 그대로', 'U+1F48E 그대로'],
  ['\\u{1F48E}', '💎'],
  ['\\u{1F468 200D 1F469 200D 1F467}', '👨‍👩‍👧'],
  ['`U+1F48E`', '<code>U+1F48E</code>'],
  ['xU+1F48E', 'xU+1F48E'],
  ['U+1F48EZ', 'U+1F48EZ'],
  ['U+D800 U+110000', 'U+D800 U+110000'],
  ['[U+2192](https://e.com/U+2192)', '<a href="https://e.com/U+2192">→</a>'],
  ['**U+2605**', '<strong>★</strong>'],
  ['[[노트]]', '<a class="internal-link" data-href="노트" href="#">노트</a>'],
  ['[[노트|별칭]]', '<a class="internal-link" data-href="노트" href="#">별칭</a>'],
  ['[[노트#제목]]', '<a class="internal-link" data-href="노트#제목" href="#">노트 › 제목</a>'],
];
let n = 0;
for (const [src, want] of cases) { assert.strictEqual(r(src), want, src); n++; }

// 없는 노트는 is-unresolved
assert.strictEqual(r('[[없음]]', { resolve: () => false }),
  '<a class="internal-link is-unresolved" data-href="없음" href="#">없음</a>'); n++;

// 할 일 목록
const tl = md.render('- [ ] 하나\n- [x] 둘\n- 셋\n');
assert.ok(tl.includes('<ul class="contains-task-list">'), tl);
assert.ok(tl.includes('<li class="task-list-item"><input type="checkbox" class="task-list-item-checkbox" data-line="0">하나</li>'), tl);
assert.ok(tl.includes('<li class="task-list-item is-checked"><input type="checkbox" class="task-list-item-checkbox" checked data-line="1">둘</li>'), tl);
assert.ok(tl.includes('<li>셋</li>'), tl); n++;
// 목록 밖의 [ ] 는 그대로
assert.strictEqual(md.render('[ ] 그냥'), '<p>[ ] 그냥</p>\n'); n++;

// sourceMap 옵션
const sm = createParser({ sourceMap: true }).render('# 제목\n\n본문\n\n    코드\n');
assert.ok(sm.includes('<h1 data-line="0">') && sm.includes('<p data-line="2">') && sm.includes('data-line="4"'), sm); n++;

// HTML 은 이스케이프
assert.strictEqual(r('{<b>|x}'), '<ruby>&lt;b&gt;<rp>(</rp><rt>x</rt><rp>)</rp></ruby>'); n++;
console.log(`[Fluorite 문법]      ${n}개 테스트 통과`);
