// LaTeX Suite – Obsidian 플러그인 "LaTeX Suite" 의 핵심 기능을 Fluorite 편집기에 맞게 옮긴 것
//  · 스니펫 자동 완성 (수식 안: sr → ^{2}, @a → \alpha, sum → \sum_{ }^{ } …, 글 안: mk → $ $, dm → $$ $$)
//  · 자동 분수 (분자 뒤에 / 를 치면 \frac{분자}{ })
//  · 글자 아래첨자 자동 (x1 → x_{1})
//  · 함수 이름에 \ 자동 (sin → \sin )
//  · Tab 으로 칸 이동 / 괄호 밖으로 나가기, 행렬·cases 안에서 Tab → &, Enter → \\
//  · 글자를 고른 채 / U O 를 치면 분수·밑괄호·윗괄호로 감싸기
//  · 인라인 수식에 커서를 잠시 두면 위에 작은 미리보기 (Obsidian 의 수식 미리보기)
import { EditorView, keymap, showTooltip } from '@codemirror/view';
import { StateField, StateEffect, Prec } from '@codemirror/state';
import { syntaxTree, indentUnit } from '@codemirror/language';
import { snippet, hasNextSnippetField } from '@codemirror/autocomplete';
import { isolateHistory } from '@codemirror/commands';

/* ------------------------------------------------------------------
 * 스니펫 목록  [트리거, 바꿀 글, 옵션]
 *   바꿀 글: ${1} ${2} … 는 Tab 으로 옮겨 다니는 칸, ${0} 은 마지막 커서 자리
 *   옵션 w: 트리거 앞이 글자·백슬래시가 아닐 때만
 * ------------------------------------------------------------------ */
const GREEK = {
  a: 'alpha', b: 'beta', g: 'gamma', d: 'delta', e: 'epsilon', z: 'zeta', h: 'eta', t: 'theta', i: 'iota', k: 'kappa',
  l: 'lambda', m: 'mu', n: 'nu', x: 'xi', p: 'pi', r: 'rho', s: 'sigma', u: 'upsilon', f: 'phi', c: 'chi', y: 'psi', w: 'omega',
  G: 'Gamma', D: 'Delta', T: 'Theta', L: 'Lambda', X: 'Xi', P: 'Pi', S: 'Sigma', U: 'Upsilon', F: 'Phi', Y: 'Psi', W: 'Omega'
};
const VAR_GREEK = { ve: 'varepsilon', vt: 'vartheta', vp: 'varpi', vr: 'varrho', vs: 'varsigma', vf: 'varphi' };

export const MATH_SNIPPETS = [
  // 첨자·분수
  ['sr', '^{2}'], ['cb', '^{3}'], ['td', '^{${1}}${0}'], ['rd', '^{(${1})}${0}'], ['__', '_{${1}}${0}'],
  ['//', '\\frac{${1}}{${2}}${0}'], ['ee', 'e^{${1}}${0}'], ['invs', '^{-1}'], ['conj', '^{*}'],
  ['sq', '\\sqrt{${1}}${0}'],
  // 기호
  ['ooo', '\\infty'], ['<=', '\\leq '], ['>=', '\\geq '], ['!=', '\\neq '], ['->', '\\to '], ['<-', '\\gets '],
  ['=>', '\\implies '], ['=<', '\\impliedby '], ['~~', '\\approx '], ['xx', '\\times '], ['**', '\\cdot '],
  ['...', '\\dots '], ['lll', '\\ell'], ['nabl', '\\nabla '], ['AA', '\\forall '], ['EE', '\\exists '],
  ['inn', '\\in '], ['notin', '\\not\\in '], ['cap', '\\cap '], ['cup', '\\cup '], ['sub', '\\subset '], ['sbe', '\\subseteq '],
  ['<<', '\\ll '], ['>>', '\\gg '], ['+-', '\\pm '], ['-+', '\\mp '], ['emp', '\\emptyset'],
  // 집합
  ['RR', '\\mathbb{R}'], ['QQ', '\\mathbb{Q}'], ['ZZ', '\\mathbb{Z}'], ['NN', '\\mathbb{N}'], ['CC', '\\mathbb{C}'], ['HH', '\\mathbb{H}'], ['PP', '\\mathbb{P}'],
  // 글꼴·꾸밈
  ['mbb', '\\mathbb{${1}}${0}'], ['mcal', '\\mathcal{${1}}${0}'], ['mbf', '\\mathbf{${1}}${0}'], ['mrm', '\\mathrm{${1}}${0}'],
  ['bf', '\\boldsymbol{${1}}${0}'], ['tt', '\\text{${1}}${0}'], ['text', '\\text{${1}}${0}'],
  ['bar', '\\overline{${1}}${0}'], ['hat', '\\hat{${1}}${0}'], ['vec', '\\vec{${1}}${0}'], ['tild', '\\tilde{${1}}${0}'],
  ['dot', '\\dot{${1}}${0}'], ['ddot', '\\ddot{${1}}${0}'], ['und', '\\underline{${1}}${0}'], ['box', '\\boxed{${1}}${0}'],
  ['ceil', '\\left\\lceil ${1} \\right\\rceil ${0}'], ['floor', '\\left\\lfloor ${1} \\right\\rfloor ${0}'],
  ['bra', '\\langle ${1} |${0}'], ['ket', '| ${1} \\rangle ${0}'], ['brk', '\\langle ${1} | ${2} \\rangle ${0}'],
  // 괄호 (크기 자동)
  ['lr(', '\\left( ${1} \\right)${0}'], ['lr[', '\\left[ ${1} \\right]${0}'], ['lr{', '\\left\\\\{ ${1} \\right\\\\}${0}'],
  ['lr|', '\\left| ${1} \\right|${0}'], ['lra', '\\left\\langle ${1} \\right\\rangle ${0}'],
  // 합·곱·극한·적분·미분
  ['sum', '\\sum_{${1:n}=${2:1}}^{${3:\\infty}} ${0}'], ['prod', '\\prod_{${1:n}=${2:1}}^{${3:\\infty}} ${0}'],
  ['lim', '\\lim_{${1:n} \\to ${2:\\infty}} ${0}'], ['int', '\\int ${0}'], ['dint', '\\int_{${1:0}}^{${2:1}} ${3} \\, \\mathrm{d}${4:x}${0}'],
  ['oint', '\\oint ${0}'], ['iint', '\\iint ${0}'],
  ['part', '\\frac{\\partial ${1}}{\\partial ${2}}${0}'], ['dv', '\\frac{\\mathrm{d}${1}}{\\mathrm{d}${2}}${0}'],
  ['ddv', '\\frac{\\mathrm{d}^{2}${1}}{\\mathrm{d}${2}^{2}}${0}'],
  // 환경
  ['beg', '\\begin{${1}}\n\t${0}\n\\end{${1}}'],
  ['pmat', '\\begin{pmatrix}\n\t${0}\n\\end{pmatrix}'], ['bmat', '\\begin{bmatrix}\n\t${0}\n\\end{bmatrix}'],
  ['Bmat', '\\begin{Bmatrix}\n\t${0}\n\\end{Bmatrix}'], ['vmat', '\\begin{vmatrix}\n\t${0}\n\\end{vmatrix}'],
  ['Vmat', '\\begin{Vmatrix}\n\t${0}\n\\end{Vmatrix}'], ['cases', '\\begin{cases}\n\t${0}\n\\end{cases}'],
  ['align', '\\begin{aligned}\n\t${0}\n\\end{aligned}'], ['array', '\\begin{array}{${1:cc}}\n\t${0}\n\\end{array}']
];
for (const [k, v] of Object.entries(GREEK)) MATH_SNIPPETS.push(['@' + k, '\\' + v + ' ']);
for (const [k, v] of Object.entries(VAR_GREEK)) MATH_SNIPPETS.push(['@' + k, '\\' + v + ' ']);

// 수식 밖(글)에서 쓰는 것 – 앞이 공백이거나 줄 처음일 때
export const TEXT_SNIPPETS = [
  ['mk', '$${0}$'],
  ['dm', '$$\n${0}\n$$\n']
];

// 앞에 \ 를 자동으로 붙이는 함수 이름 (긴 것부터)
export const FUNCTIONS = ['arcsin', 'arccos', 'arctan', 'arcsec', 'arccsc', 'arccot', 'sinh', 'cosh', 'tanh', 'coth', 'sin', 'cos', 'tan', 'csc', 'sec', 'cot', 'log', 'ln', 'exp', 'det', 'gcd', 'max', 'min', 'sup', 'inf', 'arg'];

// 그리스 문자 이름 – 치면 앞에 \ 를 붙인다 (pi → \pi, theta → \theta). Obsidian LaTeX Suite 와 같다
export const GREEK_NAMES = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'varepsilon', 'zeta', 'eta', 'theta', 'vartheta', 'iota', 'kappa', 'lambda',
  'mu', 'nu', 'xi', 'pi', 'varpi', 'rho', 'varrho', 'sigma', 'varsigma', 'tau', 'upsilon', 'phi', 'varphi', 'chi', 'psi', 'omega',
  'Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Upsilon', 'Phi', 'Psi', 'Omega'];
// KaTeX·LaTeX 에 명령이 없는 함수 이름은 \operatorname{…} 으로 쓴다
const OPERATOR_NAMES = new Set(['arcsec', 'arccsc', 'arccot']);
const AUTO_NAMES = FUNCTIONS.concat(GREEK_NAMES).sort((a, b) => b.length - a.length);
// 앞에 글자가 붙어도 펼치는 트리거 (변수 바로 뒤에 치는 첨자: xsr → x^{2})
const SUFFIX_TRIGGERS = new Set(['sr', 'cb', 'td', 'rd', 'invs', 'conj']);

// 접미 악센트 (xhat → \hat{x})
const POSTFIX = { hat: 'hat', bar: 'overline', dot: 'dot', ddot: 'ddot', tilde: 'tilde', vec: 'vec', und: 'underline' };

// 사용자 스니펫의 변수: {{date}} {{time}} {{date:YYYY년 M월 D일}} {{time:HH:mm:ss}} – 펼치는 순간의 날짜·시각
function fmtDate(d, f) {
  const days = ['일', '월', '화', '수', '목', '금', '토'];
  const two = (n) => String(n).padStart(2, '0');
  return f.replace(/YYYY|YY|MM|M|DD|D|dddd|ddd|HH|mm|ss/g, (t) => ({
    YYYY: d.getFullYear(), YY: String(d.getFullYear()).slice(2), MM: two(d.getMonth() + 1), M: d.getMonth() + 1, DD: two(d.getDate()), D: d.getDate(),
    dddd: days[d.getDay()] + '요일', ddd: days[d.getDay()], HH: two(d.getHours()), mm: two(d.getMinutes()), ss: two(d.getSeconds())
  }[t]));
}
export function fillVars(r, now) {
  if (!/\{\{(date|time)/.test(r)) return r;
  const d = now || new Date();
  return r.replace(/\{\{(date|time)(?::([^{}]+))?\}\}/g, (m, k, f) => fmtDate(d, f || (k === 'date' ? 'YYYY-MM-DD' : 'HH:mm')).replace(/[{}$]/g, '\\$&'));
}

// 글자를 고르고 이 글자를 치면 감싼다
const VISUAL = {
  '/': '\\frac{SEL}{${1}}${0}',
  U: '\\underbrace{SEL}_{${1}}${0}',
  O: '\\overbrace{SEL}^{${1}}${0}',
  B: '\\boxed{SEL}${0}',
  C: '\\cancel{SEL}${0}',
  S: '\\sqrt{SEL}${0}'
};

// 칸 이동·행 바꿈 단축키가 동작하는 환경
const GRID_ENV = /^(p|b|B|v|V)?matrix\*?$|^cases\*?$|^aligned?\*?$|^alignedat$|^array$|^gathered?\*?$|^split$|^eqnarray\*?$/;

/* ------------------------------------------------------------------
 * 수식 안인지 알아내기
 * ------------------------------------------------------------------ */
const CODE_NODES = new Set(['FencedCode', 'CodeBlock', 'CodeText', 'InlineCode', 'CodeInfo']);

/** 커서(pos)가 수식 안이면 { from, to, inner: {from, to}, kind } , 아니면 null */
export function mathAt(state, pos) {
  const tree = syntaxTree(state);
  for (const side of [-1, 1]) {
    for (let n = tree.resolveInner(pos, side); n; n = n.parent) {
      const name = n.name;
      if (name === 'InlineMath' || name === 'DisplayMath' || name === 'MathBlock') {
        const d = name === 'InlineMath' ? 1 : 2;
        let innerTo = n.to - d;
        if (name === 'MathBlock') {                       // 닫는 $$ 가 없으면 끝까지가 수식
          const body = state.sliceDoc(n.from, n.to);
          const close = /\$\$[ \t]*$/.exec(body) || /\n(?:\s{0,3}>[ \t]?)*\s*\$\$[^\n]*$/.exec(body);   // “$$.” 처럼 $$ 로 시작하는 닫는 줄
          const at = close ? close.index + close[0].indexOf('$$') : -1;
          innerTo = at >= 2 ? n.from + at : n.to;
        }
        const inner = { from: n.from + d, to: innerTo };
        if (pos >= inner.from && pos <= inner.to) return { from: n.from, to: n.to, inner, kind: name };
      }
    }
  }
  if (inCode(state, pos)) return null;
  return fallbackInline(state, pos);
}
// 구문 트리가 수식으로 보지 않을 때(예: 닫는 $ 바로 앞이 공백 \alpha␣$)를 위한, 한 줄 안의 $ 짝 맞추기
function fallbackInline(state, pos) {
  const line = state.doc.lineAt(pos);
  const text = line.text;
  const at = pos - line.from;
  const dollars = [];                                         // 짝이 되는 한 글자 $ 의 위치 (\$ 와 $$ 는 제외)
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') { i++; continue; }
    if (text[i] === '`') {                                    // `코드` 안의 $ 는 세지 않는다
      let n = 1; while (text[i + n] === '`') n++;
      const tick = '`'.repeat(n);
      let j = text.indexOf(tick, i + n);
      while (j >= 0 && text[j + n] === '`') { let e = j; while (text[e] === '`') e++; j = text.indexOf(tick, e); }
      if (j < 0) { i += n - 1; continue; }
      if (at > i && at < j + n) return null;
      i = j + n - 1; continue;
    }
    if (text[i] !== '$') continue;
    if (text[i + 1] === '$') { i++; continue; }
    dollars.push(i);
  }
  for (let k = 0; k < dollars.length; k += 2) {
    const open = dollars[k], close = dollars[k + 1];
    if (close == null) {
      // 닫지 않은 $ 뒤가 “$5 이고”, “$1,000” 처럼 값이면 돈 표시이지 수식이 아니다
      if (/^\d[\d,.]*(\s|$)/.test(text.slice(open + 1))) continue;
      if (/^\s/.test(text.slice(open + 1))) continue;            // “5$ 와” 처럼 $ 바로 뒤가 빈칸이면 여는 $ 가 아니다
      if (at > open) return { from: line.from + open, to: line.to, inner: { from: line.from + open + 1, to: line.to }, kind: 'InlineMath' };
    } else if (at > open && at <= close) {
      return { from: line.from + open, to: line.from + close + 1, inner: { from: line.from + open + 1, to: line.from + close }, kind: 'InlineMath' };
    }
  }
  return null;
}
function inCode(state, pos) {
  const tree = syntaxTree(state);
  for (let n = tree.resolveInner(pos, -1); n; n = n.parent) if (CODE_NODES.has(n.name)) return true;
  return false;
}
// \begin{ \end{ \mathbb{ \operatorname{ … 처럼 이름·글자를 받는 명령의 중괄호 안(이름을 치는 중)인지
const NAME_ARG = /\\(?:begin|end|operatorname\*?|mathbb|mathrm|mathcal|mathbf|mathit|mathsf|mathtt|mathfrak|boldsymbol|label|ref|eqref|tag|color|textcolor|pagecolor)\{[^{}]*$/;
// \text{ … } 안인지 (한 줄 안에서 닫히지 않은 \text{ 가 있으면 글)
function inTextCmd(before) {
  const i = Math.max(before.lastIndexOf('\\text{'), before.lastIndexOf('\\mathrm{'), before.lastIndexOf('\\textbf{'));
  if (i < 0) return false;
  let depth = 0;
  for (let j = before.indexOf('{', i); j < before.length; j++) { if (before[j] === '{') depth++; else if (before[j] === '}') depth--; }
  return depth > 0;
}

/* ------------------------------------------------------------------
 * 자동 분수: 커서 앞의 분자를 찾는다
 * ------------------------------------------------------------------ */
export function findNumerator(text) {
  let i = text.length;
  if (!i) return null;
  if (text[i - 1] === ')') {
    let depth = 0;
    for (let j = i - 1; j >= 0; j--) {
      if (text[j] === ')') depth++;
      else if (text[j] === '(') {
        depth--;
        if (depth === 0) {
          // \left( … \right) 이면 \left 부터 통째로 분자 (괄호를 벗기지 않는다)
          if (text.slice(0, j).endsWith('\\left') && text.slice(0, i - 1).endsWith('\\right')) {
            const st = j - '\\left'.length;
            return { start: st, numer: text.slice(st, i) };
          }
          // f(x)/ · \sin(x)/ · 2(a+b)/ – 괄호 앞에 붙은 이름·수까지 분자 (괄호는 그대로)
          let k = j;
          while (k > 0 && /[A-Za-z0-9\\_^']/.test(text[k - 1])) k--;
          if (k < j) return { start: k, numer: text.slice(k, i) };
          return { start: j, numer: text.slice(j + 1, i - 1) };
        }
      }
    }
    return null;
  }
  if (text[i - 1] === ']') {                                  // [a]/2 · [x]_n/2 – 대괄호는 남긴 채 분자로
    let depth = 0;
    for (let j = i - 1; j >= 0; j--) {
      if (text[j] === ']') depth++;
      else if (text[j] === '[' && --depth === 0) {
        if (text.slice(0, j).endsWith('\\left')) j -= 5;
        let k = j;
        while (k > 0 && /[A-Za-z0-9\\_^']/.test(text[k - 1])) k--;
        return { start: k, numer: text.slice(k, i) };
      }
    }
    return null;
  }
  let j = i;
  while (j > 0) {
    const c = text[j - 1];
    if (c === '}') {
      let depth = 0, k = j - 1;
      for (; k >= 0; k--) { if (text[k] === '}') depth++; else if (text[k] === '{') { depth--; if (depth === 0) break; } }
      if (k < 0) break;
      j = k;
      if (text[j - 1] === ']') {                               // \sqrt[3]{x} 의 [3] 도 함께
        const o = text.lastIndexOf('[', j - 1);
        if (o > 0 && /\\[A-Za-z]+$/.test(text.slice(0, o))) j = o;
      }
      continue;
    }
    if (/[A-Za-z0-9.\\_^|]/.test(c)) { j--; continue; }
    break;
  }
  if (j === i) return null;
  return { start: j, numer: text.slice(j, i) };
}

const escTpl = (t) => t.replace(/[{}]/g, '\\$&');          // 템플릿 안에서 글자 그대로의 중괄호
const needsSpace = (rep) => /\\[A-Za-z]+$/.test(rep);

// 템플릿 넣기. Tab 으로 옮겨 다닐 칸(${1} …)이 없으면(마지막 자리 ${0} 만 있으면) 스니펫 상태를 남기지 않고 바로 넣는다.
// (남겨 두면 그 뒤 Tab 이 스니펫 끝으로 튀어 행렬 Tab → & 같은 동작을 가로챈다)
export function expandTyped(view, from, text, ex) {
  if (text) {
    view.dispatch({ changes: { from, insert: text }, selection: { anchor: from + text.length }, userEvent: 'input.snippet', annotations: isolateHistory.of('after') });
  } else view.dispatch({ annotations: isolateHistory.of('after') });
  applyTemplate(view, ex.from, ex.to + text.length, ex.template);
  view.dispatch({ annotations: isolateHistory.of('after') });       // 펼친 뒤 치는 글은 따로 되돌린다
  return true;
}

export function applyTemplate(view, from, to, template) {
  const fields = new Set();
  template.replace(/[#$]\{(\d*)(?::[^{}]*)?\}/g, (m, d) => { fields.add(d || 'x'); return m; });
  fields.delete('0');
  if (fields.size) { snippet(template)(view, null, from, to); return true; }
  const state = view.state;
  const line = state.doc.lineAt(from);
  const q = /^(\s{0,3}>[ \t]?)+/.exec(line.text);
  const prefix = q ? q[0] : '';                                   // 콜아웃·인용문 줄이면 새 줄에도 > 를 붙인다
  let base = /^\s*/.exec(line.text.slice(prefix.length))[0];
  // 목록 항목 안이면 다음 줄들도 항목 글 자리에 맞춘다 (- $$ → 두 칸 들여쓰기) – 그래야 목록이 끊기지 않는다
  const li = /^(\s*)([-*+]|\d{1,9}[.)])([ \t]+)(\[[ xX]\][ \t]+)?/.exec(line.text.slice(prefix.length));
  if (li && from - line.from >= prefix.length + li[0].length) base = ' '.repeat(li[1].length + li[2].length + li[3].length);   // [ ] 은 글의 일부라 빼고 잰다
  const unit = state.facet(indentUnit);
  let out = '', cursor = -1;
  template.split('\n').forEach((ln, i) => {
    const tabs = /^\t*/.exec(ln)[0].length;
    out += i ? '\n' + prefix + base + unit.repeat(tabs) : '';
    ln.slice(tabs).split(/([#$]\{0\})|\\([{}])/).forEach((part, k, arr) => {
      if (part === undefined) return;
      if (/^[#$]\{0\}$/.test(part)) cursor = out.length;
      else out += part;
    });
  });
  view.dispatch({ changes: { from, to, insert: out }, selection: { anchor: from + (cursor < 0 ? out.length : cursor) }, scrollIntoView: true, userEvent: 'input' });
  return true;
}

// 기본 스니펫을 사용자 스니펫과 같은 모양으로 (끈 것은 뺀다)
const builtinList = (arr, o) => {
  const off = new Set(o.disabled || []);
  return arr.filter(([t]) => !off.has(t)).map(([t, r]) => ({ t, r, builtin: true }));
};
// 사용자 스니펫 중 이 자리(수식/글)에 맞는 것. only: 'tab' → Tab 으로 펼치는 것만, 그 밖 → 바로 펼치는 것만
const customFor = (o, where, only) => (o.custom || []).filter((s) =>
  s && s.t && (s.scope === 'both' || (s.scope || 'math') === where) && (only === 'tab' ? s.auto === false : s.auto !== false));
const LETTER = /[\p{L}\p{N}]/u;

/**
 * 커서(from) 앞의 글 + 방금 친 글자(text)가 스니펫이면 { from, to, template } 를 돌려준다.
 * text 가 '' 이면(명령으로 펼치기) 커서 앞의 글만 본다.
 * only: undefined → 바로 펼치는 것 전부 / 'custom' → 바로 펼치는 사용자 스니펫만 / 'tab' → Tab 으로 펼치는 사용자 스니펫만
 */
export function expansionAt(state, from, text, o, only) {
  const line = state.doc.lineAt(from);
  const math = mathAt(state, from);
  if (!math) {
    if (inCode(state, from)) return null;
    // 아직 닫지 않은 `인라인 코드 안 (줄에서 커서 앞의 ` 가 홀수 개)
    if (((state.sliceDoc(line.from, from).replace(/\\`/g, '').match(/`/g) || []).length) % 2) return null;
    const cur = state.sliceDoc(line.from, from) + text;
    const list = customFor(o, 'text', only).concat(only ? [] : builtinList(TEXT_SNIPPETS, o)).sort((a, b) => b.t.length - a.t.length);
    for (const sn of list) {
      const t = sn.t;
      if (!cur.endsWith(t)) continue;
      const before = cur.slice(0, cur.length - t.length), prev = before[before.length - 1];
      // 기본(mk, dm): 앞이 영어 낱말·숫자·$ 가 아닐 때 (admin 은 그대로, “식:dm” · “다음과 같다dm” 은 펼친다)
      //  사용자: 글자로 시작하는 트리거는 앞이 글자가 아닐 때만
      if (sn.builtin ? (prev && /[A-Za-z0-9_\\$`]/.test(prev)) : (prev && LETTER.test(t[0]) && LETTER.test(prev))) continue;
      // dm 을 글 뒤(같은 줄)에서 펼치면 $$ 가 줄 중간에 생겨 수식 블록이 되지 않는다 → 다음 줄에서 시작
      if (sn.builtin && t === 'dm') {
        const body = before.replace(/^\s*(?:>\s?)*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?/, '');
        if (body.trim()) {
          const sp = /[ \t]*$/.exec(before)[0].length;           // 글 뒤의 빈칸은 지운다
          return { from: from - (t.length - text.length) - sp, to: from, template: '\n' + sn.r };
        }
      }
      return { from: from - (t.length - text.length), to: from, template: sn.builtin ? sn.r : fillVars(sn.r) };
    }
    return null;
  }
  if (from > math.inner.to || from < math.inner.from) return null;
  const mBefore = state.sliceDoc(Math.max(math.inner.from, line.from), from);
  if (inTextCmd(mBefore) || NAME_ARG.test(mBefore)) return null;
  const cur = mBefore + text;
  const after = state.sliceDoc(from, Math.min(line.to, from + 1));
  // 스니펫 (긴 트리거 먼저, 길이가 같으면 사용자 스니펫 먼저)
  const list = customFor(o, 'math', only).concat(only ? [] : builtinList(MATH_SNIPPETS, o)).sort((a, b) => b.t.length - a.t.length);
  for (const sn of list) {
    const t = sn.t;
    if (!cur.endsWith(t)) continue;
    const prev = cur[cur.length - t.length - 1];
    // 글자로 된 트리거(text, sum …)는 앞이 글자·백슬래시가 아닐 때만. 기호(@a, //, <= …)는 아무 데서나
    //  sr · cb 같은 첨자는 변수 바로 뒤(xsr)에서도. 다만 \명령 이름 안(\usr)은 아니다
    if (/^[A-Za-z]/.test(t) && prev && /[A-Za-z\\]/.test(prev)) {
      if (!(sn.builtin && SUFFIX_TRIGGERS.has(t) && prev !== '\\' && !/\\[A-Za-z]*$/.test(cur.slice(0, cur.length - t.length)))) continue;
    }
    let r = sn.builtin ? sn.r : fillVars(sn.r);
    if (needsSpace(r) && !/^\s/.test(after)) r += ' ';        // \infty 뒤에 글자가 붙지 않게
    return { from: from - (t.length - text.length), to: from, template: r };
  }
  if (only) return null;
  // 접미 악센트: xhat → \hat{x}, ybar → \overline{y} … (Obsidian LaTeX Suite 기본값)
  if (o.postfix !== false) {
    const pm = /(^|[^A-Za-z\\])([A-Za-z])(hat|bar|dot|ddot|tilde|vec|und)$/.exec(cur);
    if (pm) {
      const t = pm[2].length + pm[3].length;
      return { from: from - (t - text.length), to: from, template: '\\' + POSTFIX[pm[3]] + '{' + pm[2] + '}' };
    }
  }
  // 함수·그리스 문자 이름 앞에 \
  if (o.functions !== false && (text === '' || /[A-Za-z]/.test(text))) {
    for (const fn of AUTO_NAMES) {
      if (!cur.endsWith(fn)) continue;
      const prev = cur[cur.length - fn.length - 1];
      if (prev && /[A-Za-z\\]/.test(prev)) continue;
      return { from: from - (fn.length - text.length), to: from, template: OPERATOR_NAMES.has(fn) ? '\\operatorname{' + fn + '} ' : '\\' + fn + ' ', auto: OPERATOR_NAMES.has(fn) ? null : fn };
    }
  }
  return null;
}

/** 명령: 커서 바로 앞의 트리거(sum, @a, mk …)를 펼친다. 조합 입력(휴대폰 키보드)처럼 글자를 칠 때 바로 안 바뀌는 경우에 쓴다 */
export function expandAtCursor(view, o) {
  const sel = view.state.selection.main;
  if (!sel.empty || view.state.readOnly) return false;
  const opts = Object.assign({ functions: true, custom: [] }, o || {});
  const ex = expansionAt(view.state, sel.head, '', opts) || expansionAt(view.state, sel.head, '', opts, 'tab');
  if (!ex) return false;
  return expandTyped(view, sel.head, '', ex);
}


/* ------------------------------------------------------------------
 * 사용자 스니펫
 *   { trigger, replacement, scope: 'math' | 'text' | 'both', auto: true(바로) | false(Tab 으로) }
 *   바꿀 글: $1 $2 … 는 Tab 으로 옮겨 다니는 칸, $0 은 마지막 커서 자리, ${1:기본 글} 도 된다. 여러 줄 가능.
 * ------------------------------------------------------------------ */
/** 사람이 쓴 바꿀 글 → 편집기 템플릿 */
export function snippetTemplate(text) {
  return String(text)
    .replace(/\r\n?/g, '\n')
    // LaTeX 의 \{ \} 는 글자 그대로 남긴다 (템플릿에서 \{ 는 그냥 { 로 바뀌므로 백슬래시를 하나 더)
    .replace(/\\([{}])/g, (m, b) => '\\\\' + b)
    .replace(/\$(\d)/g, (m, d) => '${' + d + '}');
}
/** 설정에 저장된 스니펫 목록 → 편집기가 쓰는 모양 { t, r, scope, auto } (빈 것은 뺀다) */
export function normalizeSnippets(list) {
  const out = [];
  for (const sn of list || []) {
    if (!sn) continue;
    const t = String(sn.trigger || '').trim();
    const r = String(sn.replacement || '');
    if (!t || !r) continue;
    out.push({ t, r: snippetTemplate(r), scope: sn.scope === 'text' || sn.scope === 'both' ? sn.scope : 'math', auto: sn.auto !== false });
  }
  return out;
}

// 글 형식의 옵션 [글] [둘 다] [Tab] (영문 t, mt, tab 도)
const OPT_WORDS = { '글': 'text', t: 'text', text: 'text', '수식': 'math', m: 'math', math: 'math', '둘다': 'both', '둘 다': 'both', mt: 'both', tm: 'both', both: 'both', tab: 'tab', 'Tab': 'tab' };
/**
 * 글로 쓴 스니펫(한 줄에 하나) → 목록.  `[옵션] 트리거 => 바꿀 글`
 *   옵션(생략 가능): 글 · 둘 다 · Tab (쉼표로 여러 개).  바꿀 글의 ⏎ 는 줄바꿈.  // 로 시작하면 주석
 */
export function parseSnippetText(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    let line = raw.replace(/\s+$/, '');
    if (!line.trim() || line.trim().startsWith('//')) continue;
    let scope = 'math', auto = true;
    const om = /^\s*\[([^\]]+)\]\s+/.exec(line);
    if (om) {
      const words = om[1].split(/\s*,\s*/).map((w) => OPT_WORDS[w.trim()] || OPT_WORDS[w.trim().toLowerCase()]);
      if (words.every(Boolean)) {
        for (const w of words) { if (w === 'tab') auto = false; else scope = w; }
        line = line.slice(om[0].length);
      }
    }
    let at = line.indexOf(' => '), len = 4;
    if (at < 1) { at = line.indexOf('=>', 1); len = 2; }              // 띄어 쓰지 않은 a=>b 도
    if (at < 1) continue;
    const trigger = line.slice(0, at).trim();
    const replacement = line.slice(at + len).replace(/⏎/g, '\n');
    if (!trigger || !replacement) continue;
    out.push({ trigger, replacement, scope, auto });
  }
  return out;
}
/** 목록 → 글 (내보내기) */
export function formatSnippetText(list) {
  return (list || []).filter((sn) => sn && sn.trigger).map((sn) => {
    const opts = [];
    if (sn.scope === 'text') opts.push('글'); else if (sn.scope === 'both') opts.push('둘 다');
    if (sn.auto === false) opts.push('Tab');
    return (opts.length ? '[' + opts.join(', ') + '] ' : '') + sn.trigger + ' => ' + String(sn.replacement || '').replace(/\r?\n/g, '⏎');
  }).join('\n');
}
/** 예전 형식 호환: 글 → 편집기 모양 */
export function parseCustomSnippets(text) { return normalizeSnippets(parseSnippetText(text)); }

/**
 * 스니펫 목록의 문제를 찾는다 → 항목마다 [{ level: 'error'|'warn'|'info', text }]
 *   빈 칸, 같은 트리거, 기본 스니펫을 대신함, 다른 트리거가 먼저 바뀌어 끝까지 칠 수 없음
 */
export function snippetProblems(list, o) {
  o = Object.assign({ disabled: [], functions: true, subscript: true, postfix: true }, o || {});
  const off = new Set(o.disabled || []);
  const all = (list || []).map((sn, i) => ({ i, t: String((sn && sn.trigger) || '').trim(), r: String((sn && sn.replacement) || ''),
    scope: sn && (sn.scope === 'text' || sn.scope === 'both') ? sn.scope : 'math', auto: !sn || sn.auto !== false }));
  const meets = (a, b) => a === 'both' || b === 'both' || a === b;
  const builtins = [];
  for (const [t] of MATH_SNIPPETS) if (!off.has(t)) builtins.push({ t, scope: 'math', builtin: true });
  for (const [t] of TEXT_SNIPPETS) if (!off.has(t)) builtins.push({ t, scope: 'text', builtin: true });
  return all.map((a) => {
    const out = [];
    if (!a.t) out.push({ level: 'error', text: '트리거가 비어 있습니다' });
    if (!a.r) out.push({ level: 'error', text: '바꿀 글이 비어 있습니다' });
    if (!a.t || !a.r) return out;
    if (/\s/.test(a.t)) out.push({ level: 'warn', text: '트리거에 띄어쓰기가 있습니다' });
    if (a.auto && /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7A3]/.test(a.t)) out.push({ level: 'warn', text: '한글 트리거는 글자를 조합하는 동안 바로 펼쳐지지 않습니다. 펼치기를 “Tab” 으로 바꾸세요 (트리거를 다 치고 Tab).' });
    const dup = all.find((b) => b.i < a.i && b.t === a.t && meets(a.scope, b.scope) && b.auto === a.auto);
    if (dup) out.push({ level: 'warn', text: (dup.i + 1) + '번째 스니펫과 트리거가 같아 이 스니펫은 쓰이지 않습니다' });
    const same = builtins.find((b) => b.t === a.t && meets(a.scope, b.scope));
    if (same && a.auto) out.push({ level: 'info', text: '기본 스니펫 “' + a.t + '” 대신 이 스니펫을 씁니다' });
    if (!a.auto) return out;
    // 트리거를 한 글자씩 칠 때, 중간에 다른 트리거가 먼저 바뀌는지
    const others = all.filter((b) => b.i !== a.i && b.t && b.r && b.auto && meets(a.scope, b.scope)).map((b) => ({ t: b.t, label: '내 스니펫 “' + b.t + '”' }))
      .concat(builtins.filter((b) => meets(a.scope, b.scope)).map((b) => ({ t: b.t, label: '기본 스니펫 “' + b.t + '”', builtin: true })));
    if (a.scope !== 'text' && o.functions !== false) for (const fn of AUTO_NAMES) others.push({ t: fn, label: (FUNCTIONS.includes(fn) ? '함수' : '그리스 문자') + ' 이름 “' + fn + '”' });
    let hit = null;
    for (let k = 1; k < a.t.length && !hit; k++) {
      const typed = a.t.slice(0, k);
      for (const b of others) {
        if (!typed.endsWith(b.t)) continue;
        const prev = typed[typed.length - b.t.length - 1];
        if (/^[A-Za-z]/.test(b.t) && prev && /[A-Za-z\\]/.test(prev)) continue;
        hit = b; break;
      }
    }
    if (hit) out.push({ level: 'warn', text: hit.label + ' 가 먼저 바뀌어 “' + a.t + '” 를 끝까지 칠 수 없습니다. 펼치기를 “Tab” 으로 바꾸' + (hit.builtin ? '거나 그 기본 스니펫을 끄' : '') + '세요.' });
    return out;
  });
}

/* ------------------------------------------------------------------
 * 수식 기호 팔레트  [넣을 글(템플릿), 이름·찾을 말, 묶음]
 * ------------------------------------------------------------------ */
const G = (cmd, ko, en) => ['\\' + cmd, ko + ' ' + (en || cmd), '그리스 문자'];
export const SYMBOLS = [
  G('alpha', '알파'), G('beta', '베타'), G('gamma', '감마'), G('delta', '델타'), G('epsilon', '엡실론'), G('varepsilon', '엡실론 변형'),
  G('zeta', '제타'), G('eta', '에타'), G('theta', '세타'), G('vartheta', '세타 변형'), G('iota', '요타'), G('kappa', '카파'),
  G('lambda', '람다'), G('mu', '뮤'), G('nu', '뉴'), G('xi', '크시'), G('pi', '파이'), G('rho', '로'), G('sigma', '시그마'),
  G('tau', '타우'), G('upsilon', '입실론'), G('phi', '파이 phi'), G('varphi', '파이 변형'), G('chi', '카이'), G('psi', '프시'), G('omega', '오메가'),
  G('Gamma', '대문자 감마'), G('Delta', '대문자 델타'), G('Theta', '대문자 세타'), G('Lambda', '대문자 람다'), G('Xi', '대문자 크시'),
  G('Pi', '대문자 파이'), G('Sigma', '대문자 시그마'), G('Phi', '대문자 파이'), G('Psi', '대문자 프시'), G('Omega', '대문자 오메가'),
  ['\\frac{${1}}{${2}}${0}', '분수 frac', '구조'], ['\\sqrt{${1}}${0}', '제곱근 루트 sqrt', '구조'], ['\\sqrt[${1}]{${2}}${0}', 'n제곱근 거듭제곱근', '구조'],
  ['^{${1}}${0}', '위첨자 지수 거듭제곱', '구조'], ['_{${1}}${0}', '아래첨자 첨자', '구조'], ['\\binom{${1}}{${2}}${0}', '이항계수 조합 binom', '구조'],
  ['\\sum_{${1:n=1}}^{${2:\\infty}} ${0}', '합 시그마 sum', '큰 연산자'], ['\\prod_{${1:n=1}}^{${2:\\infty}} ${0}', '곱 product', '큰 연산자'],
  ['\\int_{${1:a}}^{${2:b}} ${3} \\, \\mathrm{d}${4:x}${0}', '정적분 적분 integral', '큰 연산자'], ['\\int ', '부정적분 적분 int', '큰 연산자'],
  ['\\iint ', '이중적분', '큰 연산자'], ['\\oint ', '선적분 폐곡선', '큰 연산자'], ['\\lim_{${1:x} \\to ${2:\\infty}} ${0}', '극한 limit', '큰 연산자'],
  ['\\bigcup_{${1}} ${0}', '합집합 큰 union', '큰 연산자'], ['\\bigcap_{${1}} ${0}', '교집합 큰 intersection', '큰 연산자'],
  ['\\frac{\\mathrm{d}${1}}{\\mathrm{d}${2:x}}${0}', '미분 도함수 derivative', '미적분'], ['\\frac{\\partial ${1}}{\\partial ${2:x}}${0}', '편미분 partial', '미적분'],
  ['\\partial ', '편미분 기호 partial', '미적분'], ['\\nabla ', '나블라 기울기 gradient', '미적분'], ['\\infty', '무한대 infinity', '미적분'],
  ['\\pm ', '플러스마이너스 ±', '연산'], ['\\mp ', '마이너스플러스', '연산'], ['\\times ', '곱하기 ×', '연산'], ['\\div ', '나누기 ÷', '연산'],
  ['\\cdot ', '점곱 가운데점 dot', '연산'], ['\\circ ', '합성 동그라미', '연산'], ['\\oplus ', '직합 xor', '연산'], ['\\otimes ', '텐서곱', '연산'],
  ['\\leq ', '작거나 같다 ≤', '관계'], ['\\geq ', '크거나 같다 ≥', '관계'], ['\\neq ', '같지 않다 ≠', '관계'], ['\\approx ', '근사 약 ≈', '관계'],
  ['\\equiv ', '합동 항등 ≡', '관계'], ['\\sim ', '닮음 비슷 ~', '관계'], ['\\simeq ', '동형 비슷하거나 같다', '관계'], ['\\cong ', '합동 ≅', '관계'],
  ['\\propto ', '비례 ∝', '관계'], ['\\ll ', '훨씬 작다', '관계'], ['\\gg ', '훨씬 크다', '관계'], ['\\perp ', '수직 ⊥', '관계'], ['\\parallel ', '평행 ∥', '관계'],
  ['\\in ', '원소 속한다 ∈', '집합'], ['\\notin ', '원소 아님 ∉', '집합'], ['\\subset ', '부분집합 ⊂', '집합'], ['\\subseteq ', '부분집합 같거나 ⊆', '집합'],
  ['\\supset ', '포함 ⊃', '집합'], ['\\cup ', '합집합 ∪', '집합'], ['\\cap ', '교집합 ∩', '집합'], ['\\setminus ', '차집합 ∖', '집합'],
  ['\\emptyset', '공집합 ∅', '집합'], ['\\mathbb{R}', '실수 집합 R', '집합'], ['\\mathbb{N}', '자연수 집합 N', '집합'], ['\\mathbb{Z}', '정수 집합 Z', '집합'],
  ['\\mathbb{Q}', '유리수 집합 Q', '집합'], ['\\mathbb{C}', '복소수 집합 C', '집합'], ['\\{ ${1} \\mid ${2} \\}${0}', '조건 제시법 집합 set', '집합'],
  ['\\forall ', '모든 ∀', '논리'], ['\\exists ', '존재 ∃', '논리'], ['\\neg ', '부정 not ¬', '논리'], ['\\land ', '그리고 and ∧', '논리'],
  ['\\lor ', '또는 or ∨', '논리'], ['\\implies ', '이면 ⇒', '논리'], ['\\iff ', '필요충분 동치 ⇔', '논리'], ['\\therefore ', '그러므로 ∴', '논리'], ['\\because ', '왜냐하면 ∵', '논리'],
  ['\\to ', '화살표 오른쪽 →', '화살표'], ['\\gets ', '화살표 왼쪽 ←', '화살표'], ['\\leftrightarrow ', '양쪽 화살표 ↔', '화살표'],
  ['\\Rightarrow ', '이중 화살표 ⇒', '화살표'], ['\\Leftarrow ', '이중 왼쪽 ⇐', '화살표'], ['\\Leftrightarrow ', '이중 양쪽 ⇔', '화살표'],
  ['\\mapsto ', '대응 ↦', '화살표'], ['\\uparrow ', '위 화살표 ↑', '화살표'], ['\\downarrow ', '아래 화살표 ↓', '화살표'],
  ['\\hat{${1}}${0}', '햇 악센트 hat', '악센트'], ['\\bar{${1}}${0}', '바 평균 bar', '악센트'], ['\\overline{${1}}${0}', '윗줄 켤레 overline', '악센트'],
  ['\\vec{${1}}${0}', '벡터 화살 vec', '악센트'], ['\\dot{${1}}${0}', '점 미분 dot', '악센트'], ['\\ddot{${1}}${0}', '두 점 이계 미분', '악센트'],
  ['\\tilde{${1}}${0}', '물결 tilde', '악센트'], ['\\underline{${1}}${0}', '밑줄 underline', '악센트'],
  ['\\left( ${1} \\right)${0}', '괄호 크기 자동 소괄호', '괄호'], ['\\left[ ${1} \\right]${0}', '대괄호 크기 자동', '괄호'],
  ['\\left\\\\{ ${1} \\right\\\\}${0}', '중괄호 크기 자동', '괄호'], ['\\left| ${1} \\right|${0}', '절댓값 크기 자동', '괄호'],
  ['\\langle ${1} \\rangle ${0}', '꺾쇠 내적 angle', '괄호'], ['\\lfloor ${1} \\rfloor ${0}', '바닥 함수 floor 가우스', '괄호'], ['\\lceil ${1} \\rceil ${0}', '천장 함수 ceil', '괄호'],
  ['\\begin{pmatrix}\n\t${1}\n\\end{pmatrix}${0}', '행렬 소괄호 pmatrix', '행렬'], ['\\begin{bmatrix}\n\t${1}\n\\end{bmatrix}${0}', '행렬 대괄호 bmatrix', '행렬'],
  ['\\begin{vmatrix}\n\t${1}\n\\end{vmatrix}${0}', '행렬식 determinant', '행렬'], ['\\begin{cases}\n\t${1}\n\\end{cases}${0}', '경우 연립 cases', '행렬'],
  ['\\begin{aligned}\n\t${1}\n\\end{aligned}${0}', '정렬 여러 줄 aligned', '행렬'],
  ['\\sin ', '사인', '함수'], ['\\cos ', '코사인', '함수'], ['\\tan ', '탄젠트', '함수'], ['\\log ', '로그', '함수'], ['\\ln ', '자연로그', '함수'],
  ['\\exp ', '지수함수', '함수'], ['\\max ', '최댓값', '함수'], ['\\min ', '최솟값', '함수'], ['\\det ', '행렬식 det', '함수'],
  ['\\dots ', '점점점 말줄임 …', '기타'], ['\\cdots ', '가운데 점점점 ⋯', '기타'], ['\\vdots ', '세로 점점점', '기타'], ['\\ddots ', '대각 점점점', '기타'],
  ['\\angle ', '각 ∠', '기타'], ['\\triangle ', '삼각형 △', '기타'], ['\\degree', '도 각도 °', '기타'], ['\\hbar', '플랑크 상수 hbar', '기타'], ['\\ell', '엘 ℓ', '기타'],
  ['\\text{${1}}${0}', '글자 text 한글', '기타'], ['\\boxed{${1}}${0}', '상자 boxed', '기타'], ['\\cancel{${1}}${0}', '지우기 약분 cancel', '기타'],
  ['\\ce{${1}}${0}', '화학식 ce 분자식 H2O', '화학'], ['\\ce{${1} -> ${2}}${0}', '화학 반응식 화살표 ->', '화학'],
  ['\\ce{${1} <=> ${2}}${0}', '가역 반응 평형 <=>', '화학'], ['\\ce{${1}^{${2}+}}${0}', '이온 전하 양이온', '화학'],
  ['\\pu{${1} ${2:kJ/mol}}${0}', '단위 pu 물리량', '화학']
];
// 팔레트에서 보여 줄 모양 (칸은 □)
export const symbolPreview = (tpl, field) => tpl.replace(/\$\{\d+:([^{}]*)\}/g, '$1').replace(/\$\{0\}/g, '').replace(/\$\{\d+\}/g, field == null ? '{\\color{gray}\\text{□}}' : field).replace(/\\\\([{}])/g, '\\$1').replace(/\n\t?/g, ' ');
/** 기호 넣기: 수식 안이면 그대로, 밖이면 $ $ 로 감싸서 */
export function insertSymbol(view, tpl) {
  const sel = view.state.selection.main;
  const math = mathAt(view.state, sel.head);
  let t = tpl;
  if (!math) {
    if (/\n/.test(t)) t = '$$\n' + t.replace(/\$\{0\}/g, '') + '\n$$${0}';
    else t = '$' + (/\$\{\d/.test(t) ? t.replace(/\$\{0\}/g, '') : t.replace(/\s+$/, '')) + '$${0}';
  } else if (/\\[A-Za-z]+$/.test(t)) t += ' ';                  // \beta 뒤에 글자가 바로 붙지 않게 (겹 공백은 입력 때 하나로)
  view.dispatch({ annotations: isolateHistory.of('after') });
  applyTemplate(view, sel.from, sel.to, t);
  view.focus();
  return true;
}

/* ------------------------------------------------------------------
 * 수식 미리보기 말풍선
 * ------------------------------------------------------------------ */
const setMathTip = StateEffect.define();
const mathTipField = StateField.define({
  create: () => null,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setMathTip)) return e.value;
    // 고치는 동안에는 지우지 않고 자리만 옮긴다 – 지웠다가 다시 띄우면 칠 때마다 깜박인다 (내용은 tipPlugin 이 곧 바꾸고, 수식 밖으로 나가면 지운다)
    if (v && tr.docChanged) return Object.assign({}, v, { from: tr.changes.mapPos(v.from) });
    return v;
  },
  provide: (f) => showTooltip.from(f, (v) => v && {
    pos: v.from,
    above: true,
    strictSide: false,          // 문서 맨 위처럼 위에 자리가 없으면 아래로 (편집 영역 밖 · 제목 위로 나가지 않게)
    arrow: false,
    create() {
      const dom = document.createElement('div');
      dom.className = 'cm-fl-math-tip';
      dom.innerHTML = v.html;
      return { dom };
    }
  })
});

/* ------------------------------------------------------------------
 * 확장 본체.  getOpts() → { suite, autoFraction, subscript, functions, tabout, matrix, tip, tipDelay, custom: [[트리거, 글], …] }
 * ------------------------------------------------------------------ */
export function latexSuite(getOpts, getRender) {
  const opt = () => Object.assign({ suite: true, autoFraction: true, subscript: true, functions: true, postfix: true, tabout: true, matrix: true, tip: true, tipDelay: 400, custom: [], disabled: [] }, getOpts() || {});

  const apply = applyTemplate;
  let lastAuto = null;   // 마지막으로 이름 앞에 \ 를 붙인 자리 (sin → sinh 이어 치기)
  let lastSpace = null;  // 펼치며 저절로 붙인 뒤 공백(\max␣ · \alpha␣)의 자리 – 바로 _ ^ ( , 등을 치면 공백을 지운다
  const NO_SPACE_BEFORE = new Set(['_', '^', '(', ')', '[', ']', '{', '}', ',', '.', ';', ':', "'", '|', '!']);

  const handleInput = (view, from, to, text) => {
    const o = opt();
    if (!o.suite || view.composing || text.length !== 1 || view.state.readOnly) return false;
    const state = view.state;
    if (state.selection.ranges.length > 1) return false;
    const line = state.doc.lineAt(from);
    const before = state.sliceDoc(line.from, from);       // 커서 앞(같은 줄)
    const math = mathAt(state, from);

    // 글자를 고른 채 / U O … → 감싸기
    if (from !== to && math && VISUAL[text]) {
      const sel = state.sliceDoc(from, to);
      return apply(view, from, to, VISUAL[text].replace('SEL', escTpl(sel)));
    }
    if (from !== to) return false;

    if (!math) {
      // 글 안: mk, dm  (코드 안에서는 하지 않는다)
      const ex = expansionAt(state, from, text, o);
      if (!ex) return false;
      return expandTyped(view, from, text, ex);
    }
    if (from > math.inner.to || from < math.inner.from) return false;
    const mBefore = state.sliceDoc(Math.max(math.inner.from, line.from), from);   // 수식 안 커서 앞
    if (inTextCmd(mBefore) || NAME_ARG.test(mBefore)) return false;

    // 방금 \sin␣ 으로 펼친 바로 뒤에 h 를 치면 \sinh␣ (빈칸을 친 뒤라면 \sin h 그대로)
    const pend = lastAuto; lastAuto = null;
    if (pend && pend.view === view && pend.doc === state.doc && pend.head === from && /[A-Za-z]/.test(text) && AUTO_NAMES.includes(pend.name + text)) {
      const start = from - pend.name.length - 2;
      if (state.sliceDoc(start, from) === '\\' + pend.name + ' ') {
        const ins = '\\' + pend.name + text + ' ';
        view.dispatch({ changes: { from: start, to: from, insert: ins }, selection: { anchor: start + ins.length }, userEvent: 'input.type' });
        lastAuto = { view, doc: view.state.doc, head: start + ins.length, name: pend.name + text };
        lastSpace = { view, doc: view.state.doc, head: start + ins.length };
        return true;
      }
    }
    // 저절로 붙인 공백 바로 뒤에 _ ^ ( , … → 공백 대신 그 글자 (\max␣_ 가 아니라 \max_ , \sin␣( 가 아니라 \sin()
    const sp = lastSpace; lastSpace = null;
    if (sp && sp.view === view && sp.doc === state.doc && sp.head === from && NO_SPACE_BEFORE.has(text) && state.sliceDoc(from - 1, from) === ' ') {
      view.dispatch({ changes: { from: from - 1, to: from, insert: text }, selection: { anchor: from }, userEvent: 'input.type' });
      return true;
    }
    // 자동으로 붙인 명령 뒤 공백(\alpha␣) 뒤에 또 공백을 치면 하나로
    if (text === ' ' && /\\[A-Za-z]+ $/.test(mBefore)) return true;

    // 내 스니펫이 먼저 (v1, a/ 같은 트리거도 아래첨자·분수보다 앞선다)
    const mine = expansionAt(state, from, text, o, 'custom');
    if (mine) return expandTyped(view, from, text, mine);

    // 글자 아래첨자: x1 → x_{1}, x_{1} + 2 → x_{12}
    if (o.subscript && /[0-9]/.test(text)) {
      const m = /(^|[^A-Za-z\\_^])([A-Za-z])$/.exec(mBefore);
      if (m) return expandTyped(view, from, text, { from: from - 1, to: from, template: m[2] + '_{' + text + '}' });
      const m2 = /[A-Za-z]_\{(\d+)\}$/.exec(mBefore);
      if (m2) { view.dispatch({ changes: { from: from - 1, insert: text }, selection: { anchor: from + 1 }, userEvent: 'input' }); return true; }
    }
    // 자동 분수
    if (o.autoFraction && text === '/' && !mBefore.endsWith('/')) {
      const f = findNumerator(mBefore);
      if (f) return expandTyped(view, from, text, { from: from - (mBefore.length - f.start), to: from, template: '\\frac{' + escTpl(f.numer) + '}{${1}}${0}' });
    }
    // 스니펫, 함수 이름 앞의 \
    const ex = expansionAt(state, from, text, o);
    if (ex) {
      const r = expandTyped(view, from, text, ex);
      const head = view.state.selection.main.head;
      if (ex.auto) lastAuto = { view, doc: view.state.doc, head, name: ex.auto };
      if (r && view.state.selection.main.empty && view.state.sliceDoc(head - 1, head) === ' ' && !/\s$/.test(text)) lastSpace = { view, doc: view.state.doc, head };
      return r;
    }
    return false;
  };
  const inputHandler = EditorView.inputHandler.of(handleInput);

  // 바깥 {바깥} 환경(\begin{pmatrix} … \end{pmatrix}) 안인지
  function gridEnvAt(state, pos, math) {
    const text = state.sliceDoc(math.inner.from, pos);
    const stack = [];
    const re = /\\(begin|end)\{([A-Za-z*]+)\}/g;
    let m;
    while ((m = re.exec(text))) { if (m[1] === 'begin') stack.push(m[2]); else if (stack.length && stack[stack.length - 1] === m[2]) stack.pop(); }
    const top = stack[stack.length - 1];
    return top && GRID_ENV.test(top) ? top : null;
  }

  const tab = (dir) => (view) => {
    const o = opt();
    if (!o.suite) return false;
    const state = view.state;
    if (dir > 0 && hasNextSnippetField(state)) return false;       // 스니펫의 다음 칸이 있으면 그쪽으로
    const sel = state.selection.main;
    if (state.selection.ranges.length > 1) return false;
    if (dir > 0 && sel.empty) {                                      // Tab 으로 펼치는 내 스니펫
      const ex = expansionAt(state, sel.head, '', o, 'tab');
      if (ex) return expandTyped(view, sel.head, '', ex);
    }
    const math = mathAt(state, sel.head);
    if (!math) return false;
    if (dir > 0 && o.matrix && sel.empty && gridEnvAt(state, sel.head, math)) {
      const line = state.doc.lineAt(sel.head);
      const next = state.sliceDoc(sel.head, line.to);
      // 칸 끝에서 Tab → 다음 칸 (이미 & 가 바로 뒤에 있으면 그 뒤로)
      const m = /^\s*&\s?/.exec(next);
      if (m) { view.dispatch({ selection: { anchor: sel.head + m[0].length }, scrollIntoView: true }); return true; }
      view.dispatch({ changes: { from: sel.head, insert: ' & ' }, selection: { anchor: sel.head + 3 }, scrollIntoView: true, userEvent: 'input' });
      return true;
    }
    if (dir > 0 && o.tabout && sel.empty) {
      // 닫는 괄호·$ 밖으로 나가기
      const line = state.doc.lineAt(sel.head);
      const rest = state.sliceDoc(sel.head, line.to);
      const m = /^(\s*)(\\right\s*[)\]}|.]|\\right\\[}|]|\\[rR]angle|\\[rR]ceil|\\[rR]floor|[)\]}]|\$\$|\$)/.exec(rest);
      if (m) { view.dispatch({ selection: { anchor: sel.head + m[0].length }, scrollIntoView: true }); return true; }
    }
    return false;
  };

  const enter = (view) => {
    const o = opt();
    if (!o.suite || !o.matrix) return false;
    const state = view.state;
    const sel = state.selection.main;
    if (!sel.empty || state.selection.ranges.length > 1) return false;
    const math = mathAt(state, sel.head);
    if (!math) return false;
    const line = state.doc.lineAt(sel.head);
    if (sel.head !== line.to) return false;
    const env = gridEnvAt(state, sel.head, math);
    if (!env) return false;
    if (/\\(begin|end)\{[^}]*\}\s*$/.test(line.text) || /\\\\\s*$/.test(line.text) || !line.text.replace(/^[\s>]+/, '').trim()) return false;
    const indent = /^[\s>]*/.exec(line.text)[0];
    view.dispatch({ changes: { from: sel.head, insert: ' \\\\\n' + indent }, selection: { anchor: sel.head + 4 + indent.length }, scrollIntoView: true, userEvent: 'input' });
    return true;
  };

  // 인라인 수식에 커서를 잠시 두면 말풍선. 떠 있는 동안 고치면 곧바로 따라 바뀐다 (= 로 끝난 수식은 노트의 정의로 계산한 답까지)
  let timer = 0;
  let dismissed = null;        // Esc 로 닫은 수식의 시작 – 커서가 그 수식을 떠날 때까지 다시 띄우지 않는다
  const hideTip = (view) => setTimeout(() => { if (view.dom.isConnected && view.state.field(mathTipField, false)) view.dispatch({ effects: setMathTip.of(null) }); }, 0);
  const tipPlugin = EditorView.updateListener.of((u) => {
    if (!u.selectionSet && !u.docChanged && !u.focusChanged) return;
    clearTimeout(timer);
    const o = opt();
    const view = u.view;
    const shown = u.state.field(mathTipField, false);
    const m = o.suite && o.tip && view.hasFocus && u.state.selection.ranges.length === 1 ? mathAt(view.state, view.state.selection.main.head) : null;
    if (!m || m.kind !== 'InlineMath') { dismissed = null; if (shown) hideTip(view); return; }
    if (dismissed != null && u.docChanged) dismissed = u.changes.mapPos(dismissed);
    if (dismissed === m.from) return;
    dismissed = null;
    const head = view.state.selection.main.head;
    timer = setTimeout(() => {
      if (!view.dom.isConnected || !view.hasFocus || view.state.selection.main.head !== head) return;
      const m2 = mathAt(view.state, head);
      if (!m2 || m2.kind !== 'InlineMath') return;
      const tex = view.state.sliceDoc(m2.inner.from, m2.inner.to).trim();
      const render = getRender();
      if (!render) return;
      if (!tex) { if (view.state.field(mathTipField, false)) view.dispatch({ effects: setMathTip.of(null) }); return; }
      view.dispatch({ effects: setMathTip.of({ from: m2.from, html: render(tex, false, view.state.doc) }) });
    }, shown ? 60 : Math.max(100, +o.tipDelay || 400));
  });
  // Esc: 떠 있는 말풍선을 닫는다 (자동완성 목록이 열려 있으면 그쪽이 먼저 닫힌다)
  const tipKeys = keymap.of([{ key: 'Escape', run: (view) => {
    const v = view.state.field(mathTipField, false);
    if (!v) return false;
    dismissed = v.from;
    view.dispatch({ effects: setMathTip.of(null) });
    return true;
  } }]);

  // 휴대폰 키보드·IME 처럼 글자를 조합해 넣으면 inputHandler 를 거치지 않는다.
  //  조합이 끝났을 때 커서 바로 앞이 트리거(dm, mk, sum, @a …)면 그때 펼친다
  // 휴대폰 키보드(Gboard 등)·IME 는 영어도 낱말 단위로 조합해 넣어 inputHandler 를 거치지 않는다.
  //  조합이 끝나면 확정된 낱말을 한 글자씩 다시 넣으며 같은 규칙(x1 → x_{1}, alpha → \alpha, a/b → 분수, mk …)을 적용한다.
  //  먼저 가짜 편집기에서 다시 쳐 보고, 무언가 바뀔 때만 실제 편집기에 적용한다 (바뀔 것이 없으면 키보드를 건드리지 않음)
  let comp = null;                       // { start, ended } 조합이 시작된 자리
  function retype(target, start, word) {
    target.dispatch({ changes: { from: start, to: start + word.length }, selection: { anchor: start }, userEvent: 'input.type.compose' });
    for (const ch of word) {
      const pos = target.state.selection.main.head;
      if (!handleInput(target, pos, pos, ch)) target.dispatch({ changes: { from: pos, insert: ch }, selection: { anchor: pos + ch.length }, userEvent: 'input.type' });
    }
  }
  function replayComposed(view, start) {
    const o = opt();
    if (!o.suite || view.composing || !view.dom.isConnected || view.state.readOnly) return;
    const sel = view.state.selection;
    if (sel.ranges.length > 1 || !sel.main.empty) return;
    const head = sel.main.head;
    if (start == null || start > head || head - start > 80) return;
    const word = view.state.sliceDoc(start, head);
    if (!word || /\n/.test(word) || !/[A-Za-z0-9@\/^_|\\=<>!.,;:+\-*()[\]{}]/.test(word)) return;   // 한글만인 낱말은 그대로
    const shim = { composing: false, state: view.state, dispatch(spec) { this.state = this.state.update(spec).state; } };
    try { retype(shim, start, word); } catch (e) { return; }
    if (shim.state.doc.eq(view.state.doc) && shim.state.selection.main.head === head) return;
    retype(view, start, word);
  }
  // 조합 시작·끝을 편집기 상태(view.composing)로 지켜본다.
  //  Android Chrome 은 EditContext 를 써서 compositionstart/end 이벤트가 편집기 요소로 오지 않기 때문
  let compTimer = 0;
  function watchComposition(view) {
    if (compTimer) return;
    compTimer = setInterval(() => {
      if (!comp) { clearInterval(compTimer); compTimer = 0; return; }
      if (view.composing) return;
      clearInterval(compTimer); compTimer = 0;
      // 확정 글자가 늦게 들어오는 경우를 위해 한 박자 쉬고
      const c = comp;
      setTimeout(() => {
        if (comp !== c) return;
        if (view.composing) { watchComposition(view); return; }     // 곧바로 다음 낱말 조합이 시작됨 – 끝날 때까지 이어서 지켜본다
        comp = null; replayComposed(view, c.start);
      }, 30);
    }, 60);
  }
  const composeTrack = EditorView.updateListener.of((u) => {
    if (!opt().suite) { comp = null; return; }
    if (comp && u.docChanged) comp.start = u.changes.mapPos(comp.start, -1);
    if (u.view.composing && !comp && u.docChanged) {
      let start = Infinity;
      u.changes.iterChangedRanges((fA, tA, fB) => { start = Math.min(start, fB); });
      if (start < Infinity) { comp = { start }; watchComposition(u.view); }
    } else if (comp && !u.view.composing && u.docChanged) {
      // 다음 글자(빈칸 등)가 들어오며 조합이 끝난 것을 알게 된 경우 – 바로 처리
      const c = comp; comp = null;
      setTimeout(() => replayComposed(u.view, c.start), 0);
    }
  });

  return [
    mathTipField,
    tipKeys,
    inputHandler,
    composeTrack,
    tipPlugin,
    Prec.highest(keymap.of([
      { key: 'Tab', run: tab(1) },
      { key: 'Enter', run: enter }
    ]))
  ];
}
