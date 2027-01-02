// 한글 수식 → LaTeX (js/hwpx-import.js) – Fluorite 의 LaTeX → 한글 수식(js/hwp.js)과 맞물려 되돌아오는지, KaTeX 가 그리는지
// 실행: node test/hwpx.test.js   (문서 전체 바꾸기는 e2e 에서 브라우저로)
'use strict';
const assert = require('assert');
const katex = require('katex');
global.window = global;
require('../js/docbuild.js');
require('../js/hwp.js');
const { hwpToLatex } = require('../js/hwpx-import.js');
let n = 0;
const draws = (tex) => { katex.renderToString(tex, { throwOnError: true }); return true; };
// 한글 수식 스크립트 → LaTeX
for (const [h, want] of [
  ['{a+b} over {c}', '\\frac{a + b}{c}'], ['1 over 2 + x', '\\frac{1}{2} + x'], ['x sup 2 + y sub 3', 'x^{2} + y_{3}'], ['x ^{2} _{i}', 'x^{2}_{i}'],
  ['sqrt {x+1}', '\\sqrt{x + 1}'], ['root {3} of {y}', '\\sqrt[3]{y}'], ['LEFT ( a over b RIGHT )', '\\left( \\frac{a}{b} \\right)'],
  ['sum from {k=1} to {n} k', '\\sum_{k = 1}^{n} k'], ['int _{0} ^{1} f(x) dx', '\\int_{0}^{1} f ( x ) dx'], ['lim from {x -> 0} {sin x} over x', '\\lim_{x \\to 0} \\frac{\\sin x}{x}'],
  ['pmatrix { 1 & 2 # 3 & 4 }', '\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}'], ['cases { x & x > 0 # -x & x leq 0 }', '\\begin{cases} x & x > 0 \\\\ - x & x \\leq 0 \\end{cases}'],
  ['alpha + beta neq GAMMA', '\\alpha + \\beta \\neq \\Gamma'], ['ALPHA', 'A'], ['a IN A SMALLINTER B', 'a \\in A \\cap B'], ['x +- y <= z', 'x \\pm y \\leq z'],
  ['vec {F} = m vec a', '\\vec{F} = m \\vec{a}'], ['bar {AB}', '\\overline{AB}'], ['{n} choose {k}', '\\binom{n}{k}'], ['rm {kg} cdot m', '\\mathrm{kg} \\cdot m'],
  ['"속도" = d over t', '\\text{속도} = \\frac{d}{t}'], ['a # b', '\\begin{gathered} a \\\\ b \\end{gathered}'], ['eqalign { a &= b # &= c }', '\\begin{aligned} a & = b \\\\ & = c \\end{aligned}'],
  ['inf', '\\infty'], ['TIMES', '\\times'], ['90 deg', '90^{\\circ}']
]) { const got = hwpToLatex(h); assert.strictEqual(got, want, h + ' → ' + got); assert.ok(draws(got), got); n++; }
// LaTeX → 한글 수식 → LaTeX 가 KaTeX 로 그려지고, 다시 한글 수식으로 바꾸면 같은 스크립트
for (const t of ['\\frac{a}{b}', 'x^2 \\le \\sqrt[3]{y}', 'x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}', '\\int_0^1 f(x)\\,dx', '\\lim_{x \\to 0} \\frac{\\sin x}{x} = 1',
  '\\left( \\frac{1}{2} \\right)^2', '\\begin{cases} x & x>0 \\\\ -x & x \\le 0 \\end{cases}', '\\vec{F} = m\\vec{a}', '\\binom{n}{k}', '\\sum_{k=1}^{n} \\Gamma \\pm \\text{속도}',
  'e^{i\\pi}+1=0', '\\frac{\\frac{1}{2}}{3}', '\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}', 'a \\in A \\cap B', '\\overline{AB}']) {
  const h = FluoriteHwp.latexToHwp(t), back = hwpToLatex(h);
  assert.ok(draws(back), t + ' → ' + back); n++;
  assert.strictEqual(FluoriteHwp.latexToHwp(back).replace(/\s+/g, ''), h.replace(/\s+/g, ''), '되돌림: ' + t + ' → ' + back); n++;
}
// LaTeX → 한글 수식: 한글이 그리는 철자로 (소문자 forall · iint 는 글자로 나오고, inf 는 ∞, rm 은 it 를 만날 때까지 이어진다)
for (const [t, want] of [
  ['\\forall x \\in \\mathbb{R}', 'FORALL x IN ℝ'], ['\\iint_D f', 'dint _{ D } f'], ['\\inf A \\le \\infty', '{rm "inf" it} A leq inf'], ['A \\rightleftharpoons B', 'A EXARROW B'],
  ['\\text{속력} x', '{rm "속력" it} x'], ['\\mathbf{v}', '{rm {bold { v }} it}'], ['\\|v\\|', 'VERT v VERT'], ['\\langle a \\rangle', 'LEFT < a RIGHT >'], ['\\not\\subset', '⊄'], ['{}_nC_r', '{} _{ n } C _{ r }'],
  ['\\ce{SO4^2-}', '{ {rm S O it} _{4} ^{2 - }}'], ['x \\tag{2}', 'x ~~ ( {rm "2" it} )']
]) { const got = FluoriteHwp.latexToHwp(t).replace(/\s+/g, ' ').trim(); assert.strictEqual(got, want, t + ' → ' + got); n++; }
// 규칙에 없는 명령은 KaTeX 가 그린 MathML 에서
{
  const { mathOf } = require('./fixtures/mathml.js');
  const el = (tex) => ({ querySelector: (q) => (q === 'math' ? mathOf(tex) : null) });
  assert.throws(() => FluoriteHwp.latexToHwp('\\mathring{x} + 1')); n++;
  assert.strictEqual(FluoriteHwp.equationScript('\\mathring{x} + 1', el('\\mathring{x} + 1'), null).replace(/\s+/g, ' ').trim(), '{ x } ^{˚} + 1'); n++;
  for (const t of ['\\frac{a}{b}', '\\sqrt[3]{x}', '\\sum_{i=1}^n i', '\\vec{v}', '\\sin x', '|x|^2 + |y|']) { assert.strictEqual(FluoriteHwp.fromMathML(mathOf(t)).replace(/\s+/g, ''), FluoriteHwp.latexToHwp(t).replace(/\s+/g, ''), '두 길이 같은 수식: ' + t); n++; }
}
// \pu (LaTeX 내보내기에서도 씀) · 그림 파일의 크기
assert.strictEqual(FluoriteHwp.puToLatex('9.8 m/s^2').replace(/\s+/g, ''), '9.8\\,\\mathrm{m/s^{2}}'); n++;
{
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGP4z8AAQQwQCgAd6gP9FzZ5UgAAAABJRU5ErkJggg==', 'base64'), info = (b) => FluoriteHwp.pictureInfo(new Uint8Array(b));
  assert.deepStrictEqual(info(png), { ext: 'png', w: 3, h: 2 }); n++;
  assert.deepStrictEqual(info(Buffer.from('GIF89a\x05\x00\x04\x00', 'latin1')), { ext: 'gif', w: 5, h: 4 }); n++;
  const jpg = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0, 4, 0, 0, 0xFF, 0xC0, 0, 11, 8, 0, 7, 0, 9, 1, 1, 0x11, 0, 0xFF, 0xD9]);
  assert.deepStrictEqual([info(jpg).ext, info(jpg).w, info(jpg).h], ['jpg', 9, 7]); n++;
  for (const bad of [Buffer.from('<svg/>'), png.subarray(0, 12), Buffer.alloc(0)]) { assert.strictEqual(info(bad), null); n++; }
}
// 표의 열 너비: 종이보다 넓으면 나눌 수 없는 것의 너비를 먼저 주고, 짧은 열은 그대로 둔다
for (const [want, least, avail, out] of [[[100, 200], [50, 50], 400, [100, 200]], [[100, 300, 1000], [40, 60, 80], 400, [100, 114, 185]], [[500, 600, 900], [400, 300, 500], 1000, [330, 300, 369]], [[20, 20, 200], [5, 5, 70], 100, [9, 9, 81]]]) {
  assert.deepStrictEqual(FluoriteDocBuild.colWidths(want, least, avail), out); n++;
}
// 한글 수식 → LaTeX: 한글에서 쓰는 다른 꼴들
for (const [h, want] of [
  ['{rm Na it} x', '\\mathrm{Na} x'], ['x ~~~~ {rm "(3)" it}', 'x \\ \\ \\ \\ \\text{(3)}'], ['LEFT | a RIGHT |', '\\left| a \\right|'], ['a EXARROW b', 'a \\rightleftharpoons b'], ['FORALL x', '\\forall x'], ['box {x}', '\\boxed{x}'], ['{->} ^{k}', '\\xrightarrow{k}']
]) { const got = hwpToLatex(h); assert.ok(draws(got), got); assert.strictEqual(got.replace(/\s+/g, ' ').trim(), want, h + ' → ' + got); n++; }
assert.strictEqual(hwpToLatex('x = 1 ~~~~ {rm "(3)" it}', true), 'x = 1 \\tag{3}'); n++;
console.log(`[한글 수식 가져오기] ${n}개 테스트 통과`);
