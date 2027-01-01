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
console.log(`[한글 수식 가져오기] ${n}개 테스트 통과`);
