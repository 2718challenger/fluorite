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
    const cur = state.sliceDoc(line.from, from) + text;
    const list = customFor(o, 'text', only).concat(only ? [] : builtinList(TEXT_SNIPPETS, o)).sort((a, b) => b.t.length - a.t.length);
    for (const sn of list) {
      const t = sn.t;
      if (!cur.endsWith(t)) continue;
      const before = cur.slice(0, cur.length - t.length), prev = before[before.length - 1];
      // 기본(mk, dm): 줄 처음·공백·( 뒤에서만. 사용자: 글자로 시작하는 트리거는 앞이 글자가 아닐 때만
      if (sn.builtin ? !(cur.length === t.length || /[\s(]/.test(prev) || /^[>\s]*$/.test(before)) : (prev && LETTER.test(t[0]) && LETTER.test(prev))) continue;
      return { from: from - (t.length - text.length), to: from, template: sn.r };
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
    if (/^[A-Za-z]/.test(t) && prev && /[A-Za-z\\]/.test(prev)) continue;
    let r = sn.r;
    if (needsSpace(r) && !/^\s/.test(after)) r += ' ';        // \infty 뒤에 글자가 붙지 않게
    return { from: from - (t.length - text.length), to: from, template: r };
  }
  if (only) return null;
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
  const opts = Object.assign({ functions: true, custom: [] }, o || {});
  const ex = expansionAt(view.state, sel.head, '', opts) || expansionAt(view.state, sel.head, '', opts, 'tab');
  if (!ex) return false;
  applyTemplate(view, ex.from, ex.to, ex.template);
  return true;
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
  o = Object.assign({ disabled: [], functions: true, subscript: true }, o || {});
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
    const dup = all.find((b) => b.i < a.i && b.t === a.t && meets(a.scope, b.scope) && b.auto === a.auto);
    if (dup) out.push({ level: 'warn', text: (dup.i + 1) + '번째 스니펫과 트리거가 같아 이 스니펫은 쓰이지 않습니다' });
    const same = builtins.find((b) => b.t === a.t && meets(a.scope, b.scope));
    if (same && a.auto) out.push({ level: 'info', text: '기본 스니펫 “' + a.t + '” 대신 이 스니펫을 씁니다' });
    if (!a.auto) return out;
    // 트리거를 한 글자씩 칠 때, 중간에 다른 트리거가 먼저 바뀌는지
    const others = all.filter((b) => b.i !== a.i && b.t && b.r && b.auto && meets(a.scope, b.scope)).map((b) => ({ t: b.t, label: '내 스니펫 “' + b.t + '”' }))
      .concat(builtins.filter((b) => meets(a.scope, b.scope)).map((b) => ({ t: b.t, label: '기본 스니펫 “' + b.t + '”', builtin: true })));
    if (a.scope !== 'text' && o.functions !== false) for (const fn of FUNCTIONS) others.push({ t: fn, label: '함수 이름 “' + fn + '”' });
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
  const opt = () => Object.assign({ suite: true, autoFraction: true, subscript: true, functions: true, tabout: true, matrix: true, tip: true, tipDelay: 400, custom: [], disabled: [] }, getOpts() || {});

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

    // 내 스니펫이 먼저 (v1, a/ 같은 트리거도 아래첨자·분수보다 앞선다)
    const mine = expansionAt(state, from, text, o, 'custom');
    if (mine) return apply(view, mine.from, mine.to, mine.template);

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
    if (dir > 0 && sel.empty) {                                      // Tab 으로 펼치는 내 스니펫
      const ex = expansionAt(state, sel.head, '', o, 'tab');
      if (ex) return apply(view, ex.from, ex.to, ex.template);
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
