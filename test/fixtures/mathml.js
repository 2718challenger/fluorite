// KaTeX 가 만든 MathML 을 브라우저 없이 읽는 아주 작은 DOM (js/hwp.js · js/omml.js 의 fromMathML 이 쓰는 만큼만)
'use strict';
const katex = require('katex');
require('../../js/vendor/katex/mhchem.min.js');

function element(name, attrs) {
  const o = {
    nodeType: 1, localName: name, childNodes: [], attrs: {},
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    get textContent() { return this.childNodes.map((c) => (c.nodeType === 3 ? c.nodeValue : c.textContent)).join(''); }
  };
  (attrs || '').replace(/([\w:-]+)\s*=\s*"([^"]*)"/g, (all, k, v) => { o.attrs[k] = text(v); });
  return o;
}
function text(s) { return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, '&'); }
function parse(xml) {
  const root = element('root'), stack = [root], re = /<(\/?)([\w:-]+)((?:\s+[\w:-]+\s*=\s*"[^"]*")*)\s*(\/?)>|([^<]+)/g;
  for (let m; (m = re.exec(xml));) {
    const top = stack[stack.length - 1];
    if (m[5] != null) { top.childNodes.push({ nodeType: 3, nodeValue: text(m[5]) }); continue; }
    if (m[1]) { stack.pop(); continue; }
    const o = element(m[2], m[3]);
    o.parentNode = top; top.childNodes.push(o);
    if (!m[4]) stack.push(o);
  }
  return root.childNodes[0];
}
// LaTeX → <math> 요소
exports.mathOf = (tex, display) => {
  const html = katex.renderToString(tex, { throwOnError: true, output: 'mathml', strict: 'ignore', displayMode: !!display });
  return parse(/<math[\s\S]*<\/math>/.exec(html)[0].replace(/<annotation[\s\S]*<\/annotation>/, ''));
};
