// KaTeX 수식 → Word 수식(OMML)  js/omml.js
// 실행: node test/omml.test.js   (문서 전체는 e2e 에서 브라우저로)
'use strict';
const assert = require('assert');
global.window = global;
require('../js/omml.js');
const { mathOf } = require('./fixtures/mathml.js');
let n = 0;
// 읽기 쉽게: 글자 꼴과 속성은 빼고, 괄호의 모양만 [] 안에
const omml = (tex, display) => FluoriteOmml.fromMathML(mathOf(tex, display))
  .replace(/<m:r>(?:<m:rPr>.*?<\/m:rPr>)?<m:t[^>]*>(.*?)<\/m:t><\/m:r>/g, '$1').replace(/<\/?m:oMath>/g, '')
  .replace(/<m:(\w+)Pr>.*?<\/m:\1Pr>/g, (a, k) => (k === 'd' ? '[' + (/begChr m:val="([^"]*)/.exec(a) || [])[1] + (/endChr m:val="([^"]*)/.exec(a) || [])[1] + ']' : ''));
for (const [tex, want] of [
  ['\\frac{a}{b}', '<m:f><m:num>a</m:num><m:den>b</m:den></m:f>'],
  ['\\sqrt[3]{x}', '<m:rad><m:deg>3</m:deg><m:e>x</m:e></m:rad>'],
  ['|x|^2+|y|', '<m:sSup><m:e><m:d>[||]<m:e>x</m:e></m:d></m:e><m:sup>2</m:sup></m:sSup>+<m:d>[||]<m:e>y</m:e></m:d>'],
  ['\\left(\\frac12\\right)^2', '<m:sSup><m:e><m:d>[()]<m:e><m:f><m:num>1</m:num><m:den>2</m:den></m:f></m:e></m:d></m:e><m:sup>2</m:sup></m:sSup>'],
  ['\\sum_{i=1}^n i', '<m:nary><m:sub>i=1</m:sub><m:sup>n</m:sup><m:e>i</m:e></m:nary>'],
  ['\\lim_{x\\to0} f', '<m:func><m:fName><m:limLow><m:e>lim</m:e><m:lim>x→0</m:lim></m:limLow></m:fName><m:e>f</m:e></m:func>'],
  ['\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}', '<m:d>[()]<m:e><m:m><m:mr><m:e>1</m:e><m:e>2</m:e></m:mr><m:mr><m:e>3</m:e><m:e>4</m:e></m:mr></m:m></m:e></m:d>'],
  ['\\binom{n}{k}', '<m:d>[()]<m:e><m:f><m:num>n</m:num><m:den>k</m:den></m:f></m:e></m:d>'],
  // 글자 요소 안에 식이 든 것 – 앞에는 "=?" "yx" 처럼 납작하게 풀렸다
  ['\\stackrel{?}{=}', '<m:limUpp><m:e>=</m:e><m:lim>?</m:lim></m:limUpp>'],
  ['\\overset{a}{b}', '<m:limUpp><m:e>b</m:e><m:lim>a</m:lim></m:limUpp>'],
  ['\\underset{x}{y}', '<m:limLow><m:e>y</m:e><m:lim>x</m:lim></m:limLow>'],
  ['\\ce{H2O}', '<m:sSub><m:e>H</m:e><m:sub>2</m:sub></m:sSub>O']
]) { assert.strictEqual(omml(tex), want, tex); n++; }
// 빈 인수에는 줄바꿈 없는 공백 – 비어 있으면 Word 가 점선 네모를 그린다
assert.strictEqual(omml('{}^{14}_{6}C'), '<m:sPre><m:sub>6</m:sub><m:sup>14</m:sup><m:e>C</m:e></m:sPre>'); n++;
assert.strictEqual(omml('\\frac{}{b}'), '<m:f><m:num>\u00a0</m:num><m:den>b</m:den></m:f>'); n++;
console.log(`[Word 수식]          ${n}개 테스트 통과`);
