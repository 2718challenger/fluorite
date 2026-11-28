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
  ['ceil', '\\left\\lceil ${1} \\right\\rceil${0}'], ['floor', '\\left\\lfloor ${1} \\right\\rfloor${0}'],
  ['bra', '\\langle ${1} |${0}'], ['ket', '| ${1} \\rangle${0}'], ['brk', '\\langle ${1} | ${2} \\rangle${0}'],
  // 괄호 (크기 자동)
  ['lr(', '\\left( ${1} \\right)${0}'], ['lr[', '\\left[ ${1} \\right]${0}'], ['lr{', '\\left\\\\{ ${1} \\right\\\\}${0}'],
  ['lr|', '\\left| ${1} \\right|${0}'], ['lra', '\\left\\langle ${1} \\right\\rangle${0}'],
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
  ['align', '\\begin{aligned}\n\t${0}\n\\end{aligned}'], ['array', '\\begin{array}{${1}}\n\t${0}\n\\end{array}']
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
          const close = /\$\$[ \t]*$/.exec(state.sliceDoc(n.from, n.to));
          innerTo = close && close.index >= 2 ? n.from + close.index : n.to;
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
    if (text[i] !== '$') continue;
    if (text[i + 1] === '$') { i++; continue; }
    dollars.push(i);
  }
  for (let k = 0; k < dollars.length; k += 2) {
    const open = dollars[k], close = dollars[k + 1];
    if (close == null) {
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
          return { start: j, numer: text.slice(j + 1, i - 1) };
        }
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
export function applyTemplate(view, from, to, template) {
  const fields = new Set();
  template.replace(/[#$]\{(\d*)(?::[^{}]*)?\}/g, (m, d) => { fields.add(d || 'x'); return m; });
  fields.delete('0');
  if (fields.size) { snippet(template)(view, null, from, to); return true; }
  const state = view.state;
  const line = state.doc.lineAt(from);
  const q = /^(\s{0,3}>[ \t]?)+/.exec(line.text);
  const prefix = q ? q[0] : '';                                   // 콜아웃·인용문 줄이면 새 줄에도 > 를 붙인다
  const base = /^\s*/.exec(line.text.slice(prefix.length))[0];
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

/**
 * 커서(from) 앞의 글 + 방금 친 글자(text)가 스니펫이면 { from, to, template } 를 돌려준다.
 * text 가 '' 이면(명령으로 펼치기) 커서 앞의 글만 본다.
 */
export function expansionAt(state, from, text, o) {
  const line = state.doc.lineAt(from);
  const math = mathAt(state, from);
  if (!math) {
    if (inCode(state, from)) return null;
    const cur = state.sliceDoc(line.from, from) + text;
    for (const [t, r] of TEXT_SNIPPETS) {
      if (cur.endsWith(t) && (cur.length === t.length || /[\s(]/.test(cur[cur.length - t.length - 1]) || /^[>\s]*$/.test(cur.slice(0, cur.length - t.length)))) {
        return { from: from - (t.length - text.length), to: from, template: r };
      }
    }
    return null;
  }
  if (from > math.inner.to || from < math.inner.from) return null;
  const mBefore = state.sliceDoc(Math.max(math.inner.from, line.from), from);
  if (inTextCmd(mBefore) || NAME_ARG.test(mBefore)) return null;
  const cur = mBefore + text;
  const after = state.sliceDoc(from, Math.min(line.to, from + 1));
  // 스니펫 (긴 트리거 먼저). 사용자 스니펫이 있으면 먼저
  const list = (o.custom || []).concat(MATH_SNIPPETS).sort((a, b) => b[0].length - a[0].length);
  for (const [t, r] of list) {
    if (!cur.endsWith(t)) continue;
    const prev = cur[cur.length - t.length - 1];
    // 글자로 된 트리거(text, sum …)는 앞이 글자·백슬래시가 아닐 때만. 기호(@a, //, <= …)는 아무 데서나
    if (/^[A-Za-z]/.test(t) && prev && /[A-Za-z\\]/.test(prev)) continue;
    let rep = r;
    if (needsSpace(rep) && !/^\s/.test(after)) rep += ' ';        // \infty 뒤에 글자가 붙지 않게
    return { from: from - (t.length - text.length), to: from, template: rep };
  }
  // 함수 이름 앞에 \
  if (o.functions !== false && (text === '' || /[A-Za-z]/.test(text))) {
    for (const fn of FUNCTIONS) {
      if (!cur.endsWith(fn)) continue;
      const prev = cur[cur.length - fn.length - 1];
      if (prev && /[A-Za-z\\]/.test(prev)) continue;
      return { from: from - (fn.length - text.length), to: from, template: '\\' + fn + ' ' };
    }
  }
  return null;
}

/** 명령: 커서 바로 앞의 트리거(sum, @a, mk …)를 펼친다. 조합 입력(휴대폰 키보드)처럼 글자를 칠 때 바로 안 바뀌는 경우에 쓴다 */
export function expandAtCursor(view, o) {
  const sel = view.state.selection.main;
  if (!sel.empty || view.state.readOnly) return false;
  const ex = expansionAt(view.state, sel.head, '', Object.assign({ functions: true, custom: [] }, o || {}));
  if (!ex) return false;
  applyTemplate(view, ex.from, ex.to, ex.template);
  return true;
}


/** 사용자 스니펫 글(한 줄에 `트리거 => 바꿀 글`)을 목록으로 */
export function parseCustomSnippets(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, '');
    if (!line || line.startsWith('//')) continue;
    const at = line.indexOf(' => ');
    if (at < 1) continue;
    const trig = line.slice(0, at).trim();
    let rep = line.slice(at + 4);
    if (!trig || !rep) continue;
    rep = rep.replace(/\$(\d)/g, (m, d) => '${' + d + '}');      // $0 $1 → ${0} ${1}
    out.push([trig, rep]);
  }
  return out;
}

/* ------------------------------------------------------------------
 * 수식 미리보기 말풍선
 * ------------------------------------------------------------------ */
const setMathTip = StateEffect.define();
const mathTipField = StateField.define({
  create: () => null,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setMathTip)) return e.value;
    if (tr.docChanged || tr.selection) return null;
    return v;
  },
  provide: (f) => showTooltip.from(f, (v) => v && {
    pos: v.from,
    above: true,
    strictSide: true,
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
  const opt = () => Object.assign({ suite: true, autoFraction: true, subscript: true, functions: true, tabout: true, matrix: true, tip: true, tipDelay: 400, custom: [] }, getOpts() || {});

  const apply = applyTemplate;

  const inputHandler = EditorView.inputHandler.of((view, from, to, text) => {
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
      return apply(view, ex.from, ex.to, ex.template);
    }
    if (from > math.inner.to || from < math.inner.from) return false;
    const mBefore = state.sliceDoc(Math.max(math.inner.from, line.from), from);   // 수식 안 커서 앞
    if (inTextCmd(mBefore) || NAME_ARG.test(mBefore)) return false;

    // 자동으로 붙인 명령 뒤 공백(\alpha␣) 뒤에 또 공백을 치면 하나로
    if (text === ' ' && /\\[A-Za-z]+ $/.test(mBefore)) return true;

    // 글자 아래첨자: x1 → x_{1}, x_{1} + 2 → x_{12}
    if (o.subscript && /[0-9]/.test(text)) {
      const m = /(^|[^A-Za-z\\_^])([A-Za-z])$/.exec(mBefore);
      if (m) return apply(view, from - 1, from, m[2] + '_{' + text + '}');
      const m2 = /[A-Za-z]_\{(\d+)\}$/.exec(mBefore);
      if (m2) { view.dispatch({ changes: { from: from - 1, insert: text }, selection: { anchor: from + 1 }, userEvent: 'input' }); return true; }
    }
    // 자동 분수
    if (o.autoFraction && text === '/' && !mBefore.endsWith('/')) {
      const f = findNumerator(mBefore);
      if (f) return apply(view, from - (mBefore.length - f.start), from, '\\frac{' + escTpl(f.numer) + '}{${1}}${0}');
    }
    // 스니펫, 함수 이름 앞의 \
    const ex = expansionAt(state, from, text, o);
    if (ex) return apply(view, ex.from, ex.to, ex.template);
    return false;
  });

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

  // 인라인 수식에 커서를 잠시 두면 말풍선
  let timer = 0;
  const tipPlugin = EditorView.updateListener.of((u) => {
    if (!u.selectionSet && !u.docChanged && !u.focusChanged) return;
    clearTimeout(timer);
    const o = opt();
    if (!o.suite || !o.tip || !u.view.hasFocus || u.state.selection.ranges.length > 1) return;
    const view = u.view;
    const m = mathAt(view.state, view.state.selection.main.head);
    if (!m || m.kind !== 'InlineMath') return;
    const head = view.state.selection.main.head;
    timer = setTimeout(() => {
      if (!view.dom.isConnected || !view.hasFocus || view.state.selection.main.head !== head) return;
      const m2 = mathAt(view.state, head);
      if (!m2 || m2.kind !== 'InlineMath') return;
      const tex = view.state.sliceDoc(m2.inner.from, m2.inner.to).trim();
      const render = getRender();
      if (!tex || !render) return;
      view.dispatch({ effects: setMathTip.of({ from: m2.from, html: render(tex, false) }) });
    }, Math.max(100, +o.tipDelay || 400));
  });

  return [
    mathTipField,
    inputHandler,
    tipPlugin,
    Prec.highest(keymap.of([
      { key: 'Tab', run: tab(1) },
      { key: 'Enter', run: enter }
    ]))
  ];
}
