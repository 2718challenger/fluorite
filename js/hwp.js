/* ==========================================================================
 * Fluorite – 한글(HWPX) 내보내기
 *
 *  1. latexToHwp(tex)   LaTeX 수식 → 한글 수식 편집기 스크립트
 *     사용자의 한글 매크로 “LatextoHwp v4” 의 convert() 를 옮기고 조금 넓혔다
 *     (큰 연산자 from/to, \\ 줄바꿈, align · gather 환경, \big 류 무시, \text 를 따옴표 글자로 …).
 *     모르는 명령을 만나면 예외를 던지고, 부르는 쪽이 원래 LaTeX 를 글자로 남긴다.
 *  2. measure(script)   한글이 수식 상자에 줄 크기(너비 · 높이 · 기준선)를 어림한다.
 *     한글은 파일에 적힌 상자 크기로 줄을 배치하므로 너무 작으면 겹치고 크면 틈이 생긴다.
 *     python-hwpx 의 equation/measure.py (Apache-2.0, airmang) 를 줄여 옮겼다.
 *  3. build(html)       내보내기용 HTML(읽기 보기와 같은 것)을 한글 문서(.hwpx) 바이트로 만든다.
 *     제목 · 문단 · 굵게/기울임/밑줄/취소선 · 형광펜 · 인라인 코드 · 목록 · 할 일 · 인용 · 콜아웃 ·
 *     코드 블록 · 표 · 가로줄 · 수식(한글 수식 개체) · 그림(opts.pictures 로 받은 것. 못 읽은 그림은 [그림: 설명] 글자로 남긴다).
 * ========================================================================== */
(function (root) {
  'use strict';

  /* ------------------------------------------------------------------
   * 1. LaTeX → 한글 수식
   * ------------------------------------------------------------------ */
  // 낱말의 철자는 한글 2024 가 기호로 그리는 것을 쓴다 (python-hwpx equation/tokens.py 의 실측: 소문자 forall · iint 는 글자로 찍힌다)
  var ALIASES = {
    'in': 'IN', isin: 'IN', infty: 'inf', infin: 'inf', le: 'leq', ge: 'geq', ne: 'neq', leqslant: 'leq', geqslant: 'geq', lt: '<', gt: '>',
    to: '->', rightarrow: '->', leftarrow: '<-', gets: '<-', leftrightarrow: '<->', Rightarrow: 'RARROW', Leftarrow: 'LARROW',
    Leftrightarrow: 'LRARROW', implies: 'RARROW', impliedby: 'LARROW', iff: 'LRARROW', longrightarrow: '->', longleftarrow: '<-', longleftrightarrow: '<->',
    Longrightarrow: 'RARROW', Longleftarrow: 'LARROW', Longleftrightarrow: 'LRARROW', longmapsto: 'mapsto', Uparrow: 'UPARROW', Downarrow: 'DOWNARROW', updownarrow: 'udarrow',
    nearrow: 'NEARROW', searrow: 'SEARROW', nwarrow: 'NWARROW', swarrow: 'SWARROW', rightleftharpoons: 'EXARROW', rightleftarrows: 'EXARROW', leftrightarrows: 'EXARROW',
    dfrac: 'frac', tfrac: 'frac', cfrac: 'frac', dbinom: 'binom', tbinom: 'binom',
    overline: 'bar', widehat: 'hat', widetilde: 'tilde', underline: 'under', overrightarrow: 'vec', overleftrightarrow: 'dyad', wideparen: 'arch', overgroup: 'arch', boxed: 'box', fbox: 'box',
    cap: 'SMALLINTER', cup: 'SMALLUNION', bigcap: 'INTER', bigcup: 'UNION', pm: '+-', mp: '-+', Gamma: 'GAMMA', Delta: 'DELTA', Theta: 'THETA', Lambda: 'LAMBDA', Xi: 'XI', Pi: 'PI',
    Sigma: 'SIGMA', Upsilon: 'UPSILON', Phi: 'PHI', Psi: 'PSI', Omega: 'OMEGA',
    forall: 'FORALL', exists: 'exist', iint: 'dint', iiint: 'tint', ni: 'owns', varnothing: 'emptyset', perp: 'bot', neg: 'lnot', triangle: 'TRIANGLE',
    land: 'wedge', lor: 'vee', ll: '<<', gg: '>>', dots: 'ldots', dotsc: 'ldots', dotsb: 'cdots', vec: 'vec',
    lvert: '|', rvert: '|', vert: '|', Vert: 'VERT', lVert: 'VERT', rVert: 'VERT', cdotp: 'cdot', colon: ':', setminus: '-', smallsetminus: '-'
  };
  var SIMPLE = set('alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega ' +
    'GAMMA DELTA THETA LAMBDA XI PI SIGMA UPSILON PHI PSI OMEGA vartheta varpi varsigma varphi varepsilon varrho inf times cdot div ' +
    '+- -+ leq geq neq approx equiv sim propto -> <- <-> << >> RARROW LARROW LRARROW UPARROW DOWNARROW udarrow NEARROW SEARROW NWARROW SWARROW EXARROW sum prod coprod int oint dint tint lim ' +
    'sin cos tan cot sec csc sinh cosh tanh coth arcsin arccos arctan log ln lg exp max min det dim gcd mod IN notin owns subset supset ' +
    'subseteq supseteq SMALLINTER SMALLUNION INTER UNION partial FORALL exist emptyset aleph circ bullet ast star simeq cong oplus otimes ' +
    'odot prec succ vee wedge bot top lnot therefore because cdots ldots vdots ddots angle TRIANGLE prime dagger mapsto uparrow downarrow ' +
    '| VERT nabla hbar ell parallel langle rangle < > : -');
  var ACCENT_CMDS = set('bar vec hat tilde dot ddot under check acute grave dyad arch box');
  // 이름이 한글 수식의 다른 기호와 겹치거나(inf 는 ∞, deg 는 °) 없는 것은 곧은 글자로
  var NAMES = { sup: 'sup', inf: 'inf', limsup: 'lim sup', liminf: 'lim inf', arg: 'arg', deg: 'deg', hom: 'hom', ker: 'ker', Pr: 'Pr', argmax: 'arg max', argmin: 'arg min' };
  var ENVS = {
    matrix: 'matrix', pmatrix: 'pmatrix', bmatrix: 'bmatrix', vmatrix: 'dmatrix', cases: 'cases',
    aligned: 'eqalign', align: 'eqalign', 'align*': 'eqalign', split: 'eqalign', alignedat: 'eqalign',
    gathered: 'pile', gather: 'pile', 'gather*': 'pile', equation: '', 'equation*': '', array: 'matrix',
    alignat: 'eqalign', 'alignat*': 'eqalign', dcases: 'cases', rcases: 'matrix', smallmatrix: 'matrix', darray: 'matrix', Bmatrix: 'matrix', Vmatrix: 'matrix'
  };
  var FENCED = { rcases: ['LEFT . ', ' RIGHT rbrace'], Bmatrix: ['LEFT lbrace ', ' RIGHT rbrace'], Vmatrix: ['VERT ', ' VERT'] };
  var BB = { R: '\u211D', N: '\u2115', Z: '\u2124', Q: '\u211A', C: '\u2102', P: '\u2119', H: '\u210D', reals: '\u211D', Reals: '\u211D', natnums: '\u2115', cnums: '\u2102', Complex: '\u2102' };
  var SCRIPT = { B: '\u212C', E: '\u2130', F: '\u2131', H: '\u210B', I: '\u2110', L: '\u2112', M: '\u2133', R: '\u211B' };      // 한글 수식에 필기체가 없어, 글자로 있는 것만
  var NOT = { '=': 'neq', IN: 'notin', equiv: '\u2262', subset: '\u2284', supset: '\u2285', subseteq: '\u2288', supseteq: '\u2289', parallel: '\u2226', '|': '\u2224', sim: '\u2241', approx: '\u2249', cong: '\u2247', leq: '\u2270', geq: '\u2271', owns: '\u220C', exist: '\u2204', '<': '\u226E', '>': '\u226F' };
  var X_ARROWS = { xrightarrow: '->', xleftarrow: '<-', xleftrightarrow: '<->', xRightarrow: 'RARROW', xLeftarrow: 'LARROW', xLeftrightarrow: 'LRARROW', xmapsto: 'mapsto', xrightleftharpoons: 'EXARROW', xlongequal: '=' };
  var PAIRED = { langle: ['<', 'rangle', '>'], lfloor: ['lfloor', 'rfloor', 'rfloor'], lceil: ['lceil', 'rceil', 'rceil'] };

  /* 화학식 \ce{…} · 단위 \pu{…} (mhchem) → 보통 LaTeX
     한글 수식과 Word 수식은 mhchem 을 모르므로, 원소는 바른 글자·숫자는 아래 첨자·전하는 위 첨자로 풀어 쓴다 */
  var CE_ARROWS = [['<=>>', 'xrightleftharpoons'], ['<<=>', 'xrightleftharpoons'], ['<=>', 'xrightleftharpoons'], ['<-->', 'xrightleftharpoons'], ['<->', 'xleftrightarrow'],
    ['->', 'xrightarrow'], ['<-', 'xleftarrow']];
  function ceSpecies(t) {
    var out = '', k = 0, m;
    // 맨 앞의 계수 (2, 1/2)
    m = /^(\d+(?:\/\d+)?|\d*\.\d+)\s*/.exec(t);
    if (m && m[0].length < t.length) { out += m[1].replace(/^(\d+)\/(\d+)$/, '\\frac{$1}{$2}') + ' '; k = m[0].length; }
    while (k < t.length) {
      var rest = t.slice(k);
      if ((m = /^\((s|l|g|aq)\)/.exec(rest))) { out += '\\mathrm{(' + m[1] + ')}'; k += m[0].length; continue; }
      if ((m = /^\^\{?([0-9]*[+-]|[0-9]+)\}?/.exec(rest))) { out += '^{' + m[1] + '}'; k += m[0].length; continue; }
      if ((m = /^_\{?([0-9a-z]+)\}?/.exec(rest))) { out += '_{' + m[1] + '}'; k += m[0].length; continue; }
      if ((m = /^[A-Z][a-z]?/.exec(rest))) { out += '\\mathrm{' + m[0] + '}'; k += m[0].length; continue; }
      if ((m = /^\d+/.exec(rest))) { out += '_{' + m[0] + '}'; k += m[0].length; continue; }
      // 끝에 붙은 전하: Na+, SO4^2-, Cl-
      if ((m = /^([0-9]*[+-])$/.exec(rest))) { out += '^{' + m[1] + '}'; k += m[0].length; continue; }
      var c = rest.charAt(0);
      if (c === '.' || c === '*') {   // 결정수: CuSO4.5H2O – 점 뒤 숫자는 계수
        out += '\\cdot ';
        m = /^\d+/.exec(t.slice(k + 1));
        if (m) { out += m[0]; k += m[0].length; }
      }
      else if (/[()[\]+=]/.test(c)) out += c;
      else if (/[a-z]/.test(c)) out += '\\mathrm{' + c + '}';
      else if (c === '-' && /[A-Za-z)\]\d]$/.test(t.slice(0, k)) && /^[A-Z(]/.test(t.slice(k + 1))) out += '-';      // 결합
      else throw new Error('\\ce 안의 ' + c);      // 나머지(삼중 결합 · 안의 수식 …)는 부른 쪽이 KaTeX 의 것을 읽는다
      k++;
    }
    return out;
  }
  function ceLabel(t) { return !t ? '' : /^\{[^{}\\$]*\}$/.test(t) ? '\\text' + t : /[\\$]/.test(t) ? t.replace(/\$/g, '') : ceToLatex(t); }
  function ceToLatex(src) {
    var s = String(src).trim(), out = [], k = 0, w = '', deep = 0;
    var flush = function () { if (w === 'v') out.push('\\downarrow'); else if (w === '^') out.push('\\uparrow'); else if (w === '=' || w === '+') out.push(w); else if (w) out.push(ceSpecies(w)); w = ''; };
    while (k < s.length) {
      var c = s.charAt(k), arrow = deep ? null : CE_ARROWS.filter(function (a) { return s.substr(k, a[0].length) === a[0]; })[0];
      if (arrow) {
        flush(); k += arrow[0].length;
        for (var labels = [], e; labels.length < 2 && s.charAt(k) === '[' && (e = s.indexOf(']', k)) > 0; k = e + 1) labels.push(ceLabel(s.slice(k + 1, e).trim()));
        out.push('\\' + arrow[1] + (labels[1] ? '[' + labels[1] + ']' : '') + '{' + (labels[0] || '') + '}');
        continue;
      }
      if (/\s/.test(c) && !deep) flush(); else { if (c === '{') deep++; else if (c === '}') deep--; w += c; }
      k++;
    }
    flush();
    return out.join(' ');
  }
  function puToLatex(src) {
    // 6.02e23 mol-1 → 6.02 × 10^23 mol^-1, kJ*mol^-1 → kJ·mol^-1 (KaTeX 가 그리는 것과 같게)
    var m = /^\s*(?:([-+]?[\d.,]*\d)(?:\s*[eE]([-+]?\d+))?(?![A-Za-z\d])|(?=[A-Za-zµμΩ°%]))\s*(.*)$/.exec(String(src));
    if (!m) return '\\text{' + src + '}';
    var unit = m[3].trim(), num = (m[1] || '') + (m[2] ? '\\times 10^{' + m[2].replace('+', '') + '}' : '');
    unit = unit.replace(/([A-Za-zµμΩ°])\^?\{?([-+]?\d+)\}?/g, '$1^{$2}').replace(/\s*[*.]\s*/g, '\\cdot ').replace(/\s+(?![^{]*\})/g, function (sp, at, all) { return /\\cdot$/.test(all.slice(0, at)) ? sp : '\\,'; })
      .replace(/[µμ]/g, '\\mu ').replace(/Ω/g, '\\Omega ').replace(/°/g, '{}^{\\circ}').replace(/%/g, '\\%');
    return num + (unit ? (num ? '\\,' : '') + '\\mathrm{' + unit + '}' : '');
  }
  // 수식 안의 \ce{…}, \pu{…} 를 풀어 쓴다 (중괄호 짝을 맞춰 읽는다)
  function expandChem(tex) {
    var s = String(tex), out = '', i = 0, m;
    while (i < s.length) {
      var re = /\\(ce|pu)\s*\{/g; re.lastIndex = i;
      m = re.exec(s);
      if (!m) { out += s.slice(i); break; }
      out += s.slice(i, m.index);
      var j = m.index + m[0].length, d = 1, k = j;
      while (k < s.length && d) { if (s.charAt(k) === '{') d++; else if (s.charAt(k) === '}') d--; k++; }
      var inner = s.slice(j, d ? s.length : k - 1);
      out += '{' + (m[1] === 'ce' ? ceToLatex(inner) : puToLatex(inner)) + '}';
      i = k;
    }
    return out;
  }

  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function upright(s) { return ' {rm ' + s + ' it} '; }      // rm 은 묶음을 나가서도 이어진다 – it 로 되돌린다
  function blank(s) { var n = Math.round(measure(s, 1100).width / 550); return ' ' + new Array(Math.max(1, Math.min(40, n)) + 1).join('~ '); }

  // labels: 줄마다의 번호 – 있으면 \tag 를 빼고 align · gather 의 줄 끝에 그 번호를 적는다 (없으면 \tag 를 수식 안에 그대로)
  function latexToHwp(src, labels) {
    // 앱이 넣어 준 매크로 펼치기 (\newcommand · 보관함의 정의 · \si · \dv …) – 한글 수식은 매크로를 모른다
    if (root.FluoriteHwp && typeof root.FluoriteHwp.expand === 'function') { try { src = root.FluoriteHwp.expand(src); } catch (e) { /* 그대로 */ } }
    var s = String(/\\(ce|pu)\b/.test(src) ? expandChem(src) : src).replace(/\r\n|\r|\n/g, ' ');
    var i = 0, depth = 0;
    function ws() { while (i < s.length && /\s/.test(s.charAt(i))) i++; }
    function at(x) { return s.substr(i, x.length) === x; }
    function commandAt(n) { return at('\\' + n) && !/[A-Za-z]/.test(s.charAt(i + n.length + 1)); }
    function enter() { if (++depth > 80) throw new Error('너무 깊게 겹친 수식'); }
    function leave() { depth--; }
    function nameGroup() {
      ws(); var m = /^\{([A-Za-z]+\*?)\}/.exec(s.substring(i));
      if (!m) throw new Error('환경 이름이 없음'); i += m[0].length; return m[1];
    }
    function arg() {
      ws(); if (i >= s.length) throw new Error('인수가 없음');
      if (s.charAt(i) === '{') { i++; return seq('}'); }
      if ('}^_&$'.indexOf(s.charAt(i)) >= 0) throw new Error('잘못된 인수');
      return atom();
    }
    function seq(stop) {
      enter(); var out = '', sw, tail;
      while (i < s.length) {
        if (stop === '}' && at('}')) { i++; leave(); return out; }
        if (stop === ']' && at(']')) { i++; leave(); return out; }
        if (stop === 'right' && commandAt('right')) { leave(); return out; }
        if (stop === 'cell' && (at('&') || at('\\\\') || commandAt('end'))) { leave(); return out; }
        if (/^r(angle|floor|ceil)$/.test(stop) && commandAt(stop)) { i += stop.length + 1; leave(); return out; }
        // 뒤의 모든 것에 걸리는 옛 명령: {\rm d} · {a \over b}
        if ((sw = /^\\(rm|bf|it|sf|tt|cal|over|atop|choose)(?![A-Za-z])/.exec(s.substr(i, 9)))) {
          i += sw[0].length; tail = seq(stop); leave();
          if (/^(over|atop|choose)$/.test(sw[1])) return '{{' + out + '} ' + sw[1] + ' {' + tail + '}}';
          return out + (sw[1] === 'bf' ? upright('{bold {' + tail + '}}') : /^(it|cal)$/.test(sw[1]) ? tail : upright(tail));
        }
        tail = atom();
        out += (/^ [_^]\{/.test(tail) && /(^|[+=(,{[]|[^<]-)\s*$/.test(out) ? ' {}' : '') + tail;      // 바탕이 없는 첨자 ^{14}_{6}C 는 빈 묶음에
      }
      leave(); if (stop) throw new Error('닫히지 않음: ' + stop); return out;
    }
    function delim() {
      ws(); var c = s.charAt(i++), m;
      if (c === '\\') {
        m = /^[A-Za-z]+/.exec(s.substring(i));
        if (m) { i += m[0].length; c = m[0]; } else c = s.charAt(i++);
        var ds = { '{': 'lbrace', '}': 'rbrace', lbrace: 'lbrace', rbrace: 'rbrace', lvert: '|', rvert: '|', vert: '|', '|': 'VERT', Vert: 'VERT', lVert: 'VERT', rVert: 'VERT',
          lbrack: '[', rbrack: ']', langle: '<', rangle: '>', lfloor: 'lfloor', rfloor: 'rfloor', lceil: 'lceil', rceil: 'rceil' };
        if (own(ds, c)) return ds[c]; throw new Error('지원하지 않는 괄호 ' + c);
      }
      if (c && '()[]|./<>'.indexOf(c) >= 0) return c;
      throw new Error('지원하지 않는 괄호 ' + c);
    }
    function environment() {
      var name = nameGroup(), bars = []; if (!own(ENVS, name)) throw new Error('지원하지 않는 환경 ' + name);
      if (/^alignedat$|^alignat/.test(name)) { ws(); if (at('{')) { i++; seq('}'); } }
      var marks = labels && labels.length > 1 && depth === 1 && /^(align|alignat|gather|equation)\*?$/.test(name) ? labels : null;
      if (marks) labels = [];
      if (/^(array|darray|matrix\*|pmatrix\*|aligned|gathered|alignedat)$/.test(name) && (ws(), at('['))) { if (s.indexOf(']', i) < 0) throw new Error('환경의 자리'); i = s.indexOf(']', i) + 1; }
      if (name === 'array' || name === 'darray') {      // 열 정의 {cc|c}: 세로줄만 글자로 남긴다
        ws(); if (at('{')) { var spec = group(), n = 0; spec.replace(/[clr|]/g, function (x) { if (x === '|') { if (n) bars[n] = 1; } else n++; return x; }); bars.length = Math.min(bars.length, n); }
      }
      var rows = [], row = [], c, end, k, cols = -1, uneven = /^([dr]?cases|aligned|align\*?|split|alignedat|alignat\*?|equation\*?)$/.test(name);
      while (true) {
        c = seq('cell').replace(/^\s+|\s+$/g, ''); row.push(c);
        if (at('&')) { if (/^gather/.test(name)) throw new Error('gather 안의 &'); i++; continue; }
        if (at('\\\\')) {
          i += 2; if (at('*')) i++; ws();
          if (at('[')) { var sp = /^\[[+-]?(?:\d+(?:\.\d+)?|\.\d+)\s*(?:pt|em|ex|mm|cm|in|mu|px)\]/.exec(s.substring(i)); if (!sp) throw new Error('줄 간격'); i += sp[0].length; ws(); }
          rows.push(row); row = []; if (commandAt('end')) break; continue;
        }
        if (commandAt('end')) { rows.push(row); break; }
        throw new Error('닫히지 않은 환경 ' + name);
      }
      i += 4; end = nameGroup(); if (end !== name) throw new Error('환경 이름이 맞지 않음 ' + name);
      if (marks) rows.forEach(function (r, n) { if (marks[n] && (r.length > 1 || r[0] !== '')) r[r.length - 1] += ' ~~~~ {rm "' + marks[n].replace(/"/g, '') + '" it}'; });
      rows = rows.filter(function (r) { return r.length > 1 || r[0] !== ''; });
      for (k = 0; k < rows.length; k++) {
        if (cols < 0) cols = rows[k].length;
        if (!uneven && rows[k].length !== cols) throw new Error('행렬 열 수가 다름');
        if (/cases$/.test(name) && rows[k].length > 2) throw new Error('cases 열이 너무 많음');
        rows[k] = rows[k].map(function (x, n) { return bars[n] ? '| & ' + x : x; }).join(' & ');
      }
      if (ENVS[name] === '') { if (rows.length > 1) return ' ' + rows.join(' # ') + ' '; return ' ' + (rows[0] || '') + ' '; }
      var body = ENVS[name] + ' { ' + rows.join(' # ') + ' }', fence = own(FENCED, name) ? FENCED[name] : null;
      return ' ' + (fence ? fence[0] + body + fence[1] : body) + ' ';
    }
    // 묶음을 글자 그대로 읽는다
    function group() {
      ws(); if (s.charAt(i) !== '{') throw new Error('\\text 인수');
      for (var j = ++i, d = 1, c; i < s.length && d;) { c = s.charAt(i++); if (c === '\\') i++; else if (c === '{') d++; else if (c === '}') d--; }
      if (d) throw new Error('\\text 가 닫히지 않음');
      return s.slice(j, i - 1);
    }
    // 글: 낱말마다 따옴표로 묶어 명령으로 읽히지 않게 하고, 빈칸은 ~ 로. 안의 $수식$ · \textbf{굵게} 도 그대로 살린다
    function textOf(t, style) {
      var out = '', buf = '', m;
      var flush = function () {
        var w = buf.replace(/"/g, '”').replace(/[^\s`]+/g, '"$&"').replace(/\s+/g, ' ~ ').trim(); buf = '';
        if (w) out += style === 'bf' ? upright('{bold {' + w + '}}') : style === 'it' ? ' {' + w + '} ' : upright(w);
      };
      while (t) {
        if ((m = /^\$((?:[^$\\]|\\[\s\S])*)\$/.exec(t))) { flush(); out += ' ' + latexToHwp(m[1]) + ' '; }
        else if ((m = /^\\(textbf|textit|emph|textrm|text|textsf|texttt|textnormal|mbox)\s*\{/.exec(t))) {
          for (var k = m[0].length, d = 1; k < t.length && d; k++) { if (t.charAt(k) === '\\') k++; else if (t.charAt(k) === '{') d++; else if (t.charAt(k) === '}') d--; }
          flush(); out += textOf(t.slice(m[0].length, k - 1), m[1] === 'textbf' ? 'bf' : /^(textit|emph)$/.test(m[1]) ? 'it' : style);
          t = t.slice(k); continue;
        }
        else if ((m = /^\\([{}%$&#_])/.exec(t))) buf += m[1];
        else if ((m = /^\\,/.exec(t))) buf += '`';
        else if ((m = /^(?:\\[ ;:>~]|~|\\q?quad(?![A-Za-z])|\s)\s*/.exec(t))) buf += ' ';
        else if ((m = /^\\[A-Za-z]+\s*|^[{}]/.exec(t))) { /* 글꼴 명령 · 묶음은 버린다 */ }
        else { m = [t.charAt(0)]; buf += m[0]; }
        t = t.slice(m[0].length);
      }
      flush();
      return out || ' ~ ';
    }
    function textArg(style) { return textOf(group(), style); }
    function atom() {
      var c = s.charAt(i++), m, n, a, b, mark;
      if (c === '{') return '{' + seq('}') + '}';
      if (c === '}' || c === '$' || c === '&' || c === '#' || c === '%' || c === '"' || c === '`') throw new Error('지원하지 않는 기호 ' + c);
      if (c === '~') return ' ~ ';
      if (c === '^' || c === '_') return ' ' + c + '{' + arg() + '}';
      if (/[A-Za-z]/.test(c)) return ' ' + c + ' ';   // 낱글자: 이어 붙으면 한글이 명령(in, pi …)으로 읽는다
      if (/\s/.test(c)) return ' ';
      // + - = < > 는 띄어 쓴다: 붙이면 +- (±) · -> (→) 처럼 다른 기호로 읽힌다
      if ('+-=<>|'.indexOf(c) >= 0) return ' ' + c + ' ';
      if (c !== '\\') return c;
      m = /^[A-Za-z]+/.exec(s.substring(i));
      if (!m) {
        c = s.charAt(i++);
        if (c === ',') return ' ` ';
        if (c === ';' || c === ':' || c === ' ' || c === '>') return ' ~ ';
        if (c === '!') return '';
        if (c === '|') return ' VERT ';
        if (c === '{') return ' lbrace '; if (c === '}') return ' rbrace ';
        if (c === '%') return '%';
        if (c === '$' || c === '&' || c === '#' || c === '_') return ' "' + c + '" ';
        if (c === '\\') { if (depth > 1) throw new Error('묶음 안의 줄바꿈'); return ' # '; }
        throw new Error('지원하지 않는 이스케이프 \\' + c);
      }
      n = m[0]; i += n.length;
      if (own(NAMES, n)) return upright('"' + NAMES[n].replace(' ', '" ~ "') + '"');
      if (own(ALIASES, n)) n = ALIASES[n];
      if (n === 'frac' || n === 'binom') { a = arg(); b = arg(); return '{{' + a + '} ' + (n === 'frac' ? 'over' : 'choose') + ' {' + b + '}}'; }
      if (n === 'sqrt') { ws(); if (at('[')) { i++; a = seq(']'); if (!/\S/.test(a)) throw new Error('빈 거듭제곱근 지수'); return '{root {' + a + '} of {' + arg() + '}}'; } return ' sqrt {' + arg() + '}'; }
      if (n === 'begin') return environment();
      if (n === 'left') {
        a = delim(); b = seq('right'); i += 6; c = delim();
        if (a === 'VERT' && c === 'VERT') return ' VERT ' + b + ' VERT ';      // ‖ 는 LEFT · RIGHT 에 쓸 수 없다
        return ' LEFT ' + (a === 'VERT' ? '. VERT' : a) + ' ' + b + (c === 'VERT' ? ' VERT RIGHT . ' : ' RIGHT ' + c + ' ');
      }
      if (n === 'right' || n === 'end') throw new Error('짝이 없는 \\' + n);
      if (own(PAIRED, n)) {      // \langle x, y \rangle · \lfloor x \rfloor: 짝이 있으면 크기가 따라 커지는 괄호로
        m = [i, depth];
        try { b = seq(PAIRED[n][1]); return ' LEFT ' + PAIRED[n][0] + ' ' + b + ' RIGHT ' + PAIRED[n][2] + ' '; } catch (e) { i = m[0]; depth = m[1]; }
      }
      if (own(ACCENT_CMDS, n)) return ' ' + n + ' {' + arg() + '}';
      if (n === 'operatorname') { if (at('*')) i++; return textArg(); }
      if (n === 'text' || n === 'textrm' || n === 'mbox' || n === 'textnormal' || n === 'textsf' || n === 'texttt') return textArg();
      if (n === 'textbf') return textArg('bf');
      if (n === 'textit' || n === 'emph') return textArg('it');
      if (n === 'mathsf' || n === 'mathrm' || n === 'mathtt') return upright(arg());
      if (n === 'mathit' || n === 'mathnormal') return ' {it ' + arg() + '} ';
      if (n === 'mathbf') return upright('{bold {' + arg() + '}}');      // bold 만 쓰면 기울어진 채로 굵어진다
      if (n === 'boldsymbol' || n === 'bm') return ' {bold {' + arg() + '}} ';
      if (n === 'mathcal' || n === 'mathscr' || n === 'mathfrak') { a = arg(); return own(SCRIPT, a.trim()) && n !== 'mathfrak' ? ' ' + SCRIPT[a.trim()] + ' ' : ' {' + a + '} '; }
      if (n === 'mathbb') { a = arg().replace(/\s+/g, ''); if (own(BB, a)) return ' ' + BB[a] + ' '; return upright('{bold {' + a + '}}'); }
      if (own(BB, n) && !/^[PH]$/.test(n)) return ' ' + BB[n] + ' ';
      if (n === 'mid') return ' ~ | ~ ';
      if (n === 'quad') return ' ~~ '; if (n === 'qquad') return ' ~~~~ ';
      if (n === 'enspace' || n === 'enskip' || n === 'space' || n === 'nobreakspace' || n === 'thickspace' || n === 'medspace') return ' ~ ';
      if (n === 'thinspace') return ' ` '; if (n === 'negthinspace' || n === 'negmedspace' || n === 'negthickspace') return '';
      if (n === 'hspace') { if (at('*')) i++; return /^\s*-/.test(group()) ? ' ' : ' ~ '; }
      if (n === 'phantom' || n === 'hphantom') return blank(arg());
      if (n === 'vphantom') { arg(); return ' '; }
      if (/^(displaystyle|textstyle|scriptstyle|scriptscriptstyle|limits|nolimits|big|Big|bigg|Bigg|bigl|bigr|Bigl|Bigr|biggl|biggr|Biggl|Biggr|bigm|Bigm|biggm|Biggm|middle|hline|hdashline)$/.test(n)) return ' ';
      if (/^math(op|rel|bin|ord|open|close|punct|inner)$/.test(n) || n === 'smash') return ' {' + arg() + '} ';
      if (n === 'lbrace') return ' lbrace '; if (n === 'rbrace') return ' rbrace ';
      if (n === 'lbrack') return '['; if (n === 'rbrack') return ']';
      if (n === 'pmod') return ' ~ ( mod ~ ' + arg() + ' ) ';
      if (n === 'bmod') return ' mod ';
      if (n === 'degree') return ' ^{circ} ';
      if (n === 'not') {
        ws(); m = /^(?:[=<>|]|\\([a-z]+)(?![A-Za-z]))/.exec(s.slice(i));
        a = m && (m[1] === 'mid' ? '|' : m[1] ? (own(ALIASES, m[1]) ? ALIASES[m[1]] : m[1]) : m[0]);
        if (!m || !own(NOT, a)) throw new Error('\\not 뒤의 기호');
        i += m[0].length;
        return ' ' + NOT[a] + ' ';
      }
      // 한글 수식에 꼭 맞는 명령이 없는 것들은 뜻이 남도록 가까운 꼴로 바꾼다
      if (n === 'overbrace' || n === 'underbrace' || n === 'cancel' || n === 'bcancel' || n === 'xcancel') return ' {' + arg() + '} ';   // 뒤의 ^ · _ 는 묶음의 첨자가 된다
      if (n === 'stackrel' || n === 'overset' || n === 'underset') {
        ws(); if (n === 'overset' && (m = /^(?:\{\s*\\frown\s*\}|\\frown(?![A-Za-z]))/.exec(s.slice(i)))) { i += m[0].length; return ' arch {' + arg() + '}'; }      // 호 AB
        a = arg(); b = arg(); return ' {' + b + '} ' + (n === 'underset' ? '_' : '^') + '{' + a + '} ';
      }
      if (own(X_ARROWS, n)) {
        ws(); var below = ''; if (at('[')) { i++; below = seq(']'); }
        a = arg(); return ' ' + (/\S/.test(a + below) ? '{' + X_ARROWS[n] + '}' : X_ARROWS[n]) + ' ' + (below.trim() ? '_{' + below + '} ' : '') + (a.trim() ? '^{' + a + '} ' : '');
      }
      if (n === 'label' || n === 'nonumber' || n === 'notag') { if (n === 'label') group(); return ' '; }   // 번호 붙이기용 이름은 감춘다
      if (n === 'tag') { ws(); mark = at('*'); if (mark) i++; a = textArg(); return labels ? ' ' : mark ? ' ~~ ' + a : ' ~~ ( ' + a + ' ) '; }
      if (n === 'eqref') return ' ( ' + textArg() + ' ) ';
      if (n === 'ref') return textArg();
      if (n === 'color') { group(); return ' '; }   // 색은 버리고 글자만 남긴다
      if (n === 'textcolor' || n === 'colorbox') { group(); return n === 'colorbox' ? textArg() : ' {' + arg() + '} '; }
      if (own(SIMPLE, n)) return ' ' + n + ' ';
      throw new Error('지원하지 않는 명령 \\' + n);
    }
    var result = tidy(seq(''));
    if (!result) throw new Error('빈 수식');
    return result;
  }
  function tidy(s) { return s.replace(/ it\}(\s*)\{rm /g, '$1').replace(/\s+/g, ' ').trim(); }      // 이어진 곧은 글자는 한 묶음으로

  /* KaTeX 이 만든 MathML → 한글 수식. 위의 규칙에 없는 명령이 섞여 있을 때 쓴다 – KaTeX 이 그리는 것이면 모두 바뀐다 */
  var GLYPHS = { '−': '-', '∗': 'ast', '×': 'times', '÷': 'div', '⋅': 'cdot', '·': 'cdot', '±': '+-', '∓': '-+', '≤': 'leq', '⩽': 'leq', '≥': 'geq', '⩾': 'geq', '≠': 'neq', '≡': 'equiv', '≈': 'approx', '∼': 'sim', '≃': 'simeq', '≅': 'cong', '∝': 'propto',
    '≪': '<<', '≫': '>>', '→': '->', '⟶': '->', '←': '<-', '⟵': '<-', '↔': '<->', '⟷': '<->', '⇒': 'RARROW', '⟹': 'RARROW', '⇐': 'LARROW', '⟸': 'LARROW', '⇔': 'LRARROW', '⟺': 'LRARROW', '⇌': 'EXARROW', '↦': 'mapsto', '⟼': 'mapsto',
    '↑': 'uparrow', '↓': 'downarrow', '⇑': 'UPARROW', '⇓': 'DOWNARROW', '↕': 'udarrow', '↗': 'NEARROW', '↘': 'SEARROW', '↖': 'NWARROW', '↙': 'SWARROW', '∞': 'inf', '∂': 'partial', '∇': 'nabla', '∀': 'FORALL', '∃': 'exist', '¬': 'lnot',
    '∧': 'wedge', '∨': 'vee', '∈': 'IN', '∉': 'notin', '∋': 'owns', '⊂': 'subset', '⊃': 'supset', '⊆': 'subseteq', '⊇': 'supseteq', '∩': 'SMALLINTER', '∪': 'SMALLUNION', '∅': 'emptyset', '∘': 'circ', '∙': 'bullet', '⋆': 'star', '⊕': 'oplus', '⊗': 'otimes', '⊙': 'odot',
    '∥': 'parallel', '∣': '|', '⊥': 'bot', '⊤': 'top', '∠': 'angle', '△': 'TRIANGLE', '∴': 'therefore', '∵': 'because', '⋯': 'cdots', '…': 'ldots', '⋮': 'vdots', '⋱': 'ddots', '†': 'dagger', 'ℵ': 'aleph', 'ℏ': 'hbar', 'ℓ': 'ell', '′': "'", '≺': 'prec', '≻': 'succ',
    '∑': 'sum', '∏': 'prod', '∐': 'coprod', '∫': 'int', '∬': 'dint', '∭': 'tint', '∮': 'oint', '⋂': 'INTER', '⋃': 'UNION', '{': 'lbrace', '}': 'rbrace', '⟨': 'langle', '⟩': 'rangle', '⌊': '⌊', '⌋': '⌋', 'ϕ': 'phi', 'φ': 'varphi', 'ϵ': 'epsilon', 'ε': 'varepsilon', 'ϑ': 'vartheta', 'ϖ': 'varpi', 'ϱ': 'varrho', 'ς': 'varsigma' };
  'α alpha β beta γ gamma δ delta ζ zeta η eta θ theta ι iota κ kappa λ lambda μ mu ν nu ξ xi π pi ρ rho σ sigma τ tau υ upsilon χ chi ψ psi ω omega Γ GAMMA Δ DELTA Θ THETA Λ LAMBDA Ξ XI Π PI Σ SIGMA Υ UPSILON Φ PHI Ψ PSI Ω OMEGA'
    .split(' ').forEach(function (w, k, all) { if (k % 2) GLYPHS[all[k - 1]] = w; });
  var OVER = { '^': 'hat', 'ˆ': 'hat', '~': 'tilde', '˜': 'tilde', '¯': 'bar', '‾': 'bar', 'ˉ': 'bar', '_': 'bar', '→': 'vec', '⃗': 'vec', '˙': 'dot', '¨': 'ddot', 'ˇ': 'check', '´': 'acute', 'ˊ': 'acute', '`': 'grave', 'ˋ': 'grave', '↔': 'dyad', '⌢': 'arch', '⏜': 'arch', '⏠': 'arch' };
  function fromMathML(math) {
    function kids(el) { return Array.prototype.filter.call(el.childNodes, function (n) { return n.nodeType === 1; }); }
    function tag(el) { return (el.localName || '').toLowerCase(); }
    function text(el) { return el.textContent.replace(/[\u200b\u2061-\u2064]/g, ''); }
    function put(t) {      // 글자들 → 토큰
      return Array.from(t).map(function (c) { return own(GLYPHS, c) ? ' ' + GLYPHS[c] + ' ' : /[A-Za-z+\-=<>]/.test(c) ? ' ' + c + ' ' : /["#&]/.test(c) ? ' "' + (c === '"' ? '”' : c) + '" ' : /\s/.test(c) ? ' ~ ' : c; }).join('');
    }
    function word(t) { return upright(t.replace(/"/g, '”').replace(/[^\s\u00a0]+/g, '"$&"').replace(/[\s\u00a0]+/g, ' ~ ')); }
    function fence(el) { return el && tag(el) === 'mo' && el.getAttribute('fence') === 'true'; }
    function side(el) { var t = el ? text(el) : ''; return !t ? '.' : t === '∥' ? 'VERT' : { '{': 'lbrace', '}': 'rbrace', '⟨': '<', '⟩': '>', '∣': '|', '⌊': 'lfloor', '⌋': 'rfloor', '⌈': 'lceil', '⌉': 'rceil' }[t] || t; }
    function row(list) {
      var n = list.length, a = fence(list[0]), b = n > 1 && fence(list[n - 1]);
      // 바탕이 빈 첨자(\ce{SO4^2-} · {}_nC_r)는 앞 글자에 붙고, 앞에 아무것도 없으면 빈 묶음에 붙인다
      if (!a && !b) return list.reduce(function (o, x) { var p = conv(x); return o + (/^\s*[_^]/.test(p) && !/[\w)\]}"'가-힣]\s*$/.test(o) ? ' {}' : '') + p; }, '');
      var l = side(a ? list[0] : null), r = side(b ? list[n - 1] : null), body = list.slice(a ? 1 : 0, b ? -1 : n).map(function (x) { return fence(x) ? ' ' + side(x) + ' ' : conv(x); }).join('');
      return ' LEFT ' + (l === 'VERT' ? '. VERT' : l) + ' ' + body + (r === 'VERT' ? ' VERT RIGHT . ' : ' RIGHT ' + r + ' ');
    }
    function table(el) {
      var rows = kids(el).map(function (r) { return kids(r).filter(function (c) { return !/mml-eqn-num|mtr-glue/.test(c.getAttribute('class') || ''); }); }), cols = 0;
      if (el.getAttribute('width') === '100%' && rows.length === 1 && rows[0].length > 1) return conv(rows[0][1]);      // \tag 가 붙은 수식
      var al = (el.getAttribute('columnalign') || '').split(/\s+/), lines = (el.getAttribute('columnlines') || '').split(/\s+/), eq = al[0] === 'right' && al[1] === 'left';
      rows.forEach(function (r) { cols = Math.max(cols, r.length); });
      if (rows.length === 1 && cols === 1) return conv(rows[0][0]);
      return ' ' + (eq ? 'eqalign' : cols === 1 ? 'pile' : 'matrix') + ' { ' + rows.map(function (r) {
        for (var c = 0, out = []; c < cols; c++) { if (c && !eq && /solid|dashed/.test(lines[c - 1] || '')) out.push('|'); out.push(r[c] ? conv(r[c]) : ''); }
        return out.join(' & ');
      }).join(' # ') + ' } ';
    }
    function scripts(base, sub, sup) { return base + (sub && sub.trim() ? ' _{' + sub + '}' : '') + (sup && sup.trim() ? ' ^{' + sup + '}' : ''); }
    function conv(el) {
      var k = kids(el), t, v, a, b, big;
      switch (tag(el)) {
        case 'annotation': case 'annotation-xml': return '';
        case 'semantics': return k.length ? conv(k[0]) : '';
        case 'mi': case 'mn': case 'mo': case 'ms':
          if (k.length) return row(k);      // \stackrel · \overset · \mathop 은 글자 요소 안에 다시 식을 넣는다
          t = text(el); v = el.getAttribute('mathvariant') || '';
          if (!t) return '';
          if (t === '∥' && tag(el) === 'mi') return ' VERT ';
          if (t === '∣' && tag(el) === 'mo') return ' ~ | ~ ';
          if (t.length > 1 && /^[A-Za-z\s\u00a0]+$/.test(t)) return FUNCTIONS[t] || LIMIT_WORDS[t] ? ' ' + t + ' ' : word(t);
          if (/^[\uD800-\uDBFF]/.test(t)) return t;
          t = put(t);
          return v === 'bold' ? upright('{bold {' + t + '}}') : v === 'bold-italic' ? ' {bold {' + t + '}} ' : v === 'double-struck' ? (own(BB, t.trim()) ? ' ' + BB[t.trim()] + ' ' : upright('{bold {' + t + '}}')) : v === 'script' && own(SCRIPT, t.trim()) ? ' ' + SCRIPT[t.trim()] + ' ' : /^(normal|sans-serif|monospace)$/.test(v) && /[A-Za-z]/.test(text(el)) ? upright(t) : t;
        case 'mtext':
          t = el.textContent;
          if (/^[\u200a\u2005\u2009\u205f\u2063]+$/.test(t)) return /\u2063/.test(t) || t === '\u200a' ? ' ' : t.length > 1 ? ' ~ ' : ' ` ';      // \, \: \; (U+2063 이 붙은 것은 당기는 빈칸)
          t = text(el); return t === '\u0338' ? t : /[^\s\u00a0]/.test(t) ? word(t) : t ? ' ~ ' : '';
        case 'mspace': v = parseFloat(el.getAttribute('width') || '0'); return v >= 0.25 ? new Array(Math.max(1, Math.round(v * 2)) + 1).join(' ~') + ' ' : v > 0.1 ? ' ` ' : ' ';
        case 'mphantom': return el.parentNode && tag(el.parentNode) === 'mpadded' ? '' : blank(row(k));
        case 'mfrac': return '{{' + conv(k[0]) + '} ' + (/^0/.test(el.getAttribute('linethickness') || '') ? 'atop' : 'over') + ' {' + conv(k[1]) + '}}';
        case 'msqrt': return ' sqrt {' + row(k) + '}';
        case 'mroot': return '{root {' + conv(k[1]) + '} of {' + conv(k[0]) + '}}';
        case 'menclose': return /box/.test(el.getAttribute('notation') || '') ? ' box {' + row(k) + '}' : ' {' + row(k) + '} ';
        case 'mtable': return table(el);
        case 'msub': case 'msup': case 'msubsup': case 'munder': case 'mover': case 'munderover':
          t = tag(el); a = conv(k[0]); big = /^\s*(sum|prod|coprod|d?int|tint|oint|INTER|UNION|lim|max|min)\s*$/.test(a); v = k[1] ? text(k[1]) : '';
          if (t === 'mover' && own(OVER, v) && !big) return ' ' + OVER[v] + ' {' + a + '}';
          if (t === 'munder' && /^[_¯‾ˉ]$/.test(v)) return ' under {' + a + '}';
          if (/^m(under|over)$/.test(t) && /^[⏞⏟]$/.test(v)) return ' {' + a + '} ';
          b = conv(k[1]);
          if (!big && /^m(under|over)/.test(t) || /\S\s+\S/.test(a.trim()) && !/^\s*(\{[^{}]*\}|[a-z]+ \{[^{}]*\})\s*$/.test(a)) a = ' {' + a + '}';
          return scripts(a, /^(msub|munder)$/.test(t) ? b : k[2] ? b : '', k[2] ? conv(k[2]) : /^(msup|mover)$/.test(t) ? b : '');
        default: return k.length ? row(k) : put(text(el));
      }
    }
    return tidy(conv(math).replace(/\u00a0/g, ' ~ ').replace(/(\S+)\s*\u0338/g, function (all, w) { return own(NOT, w) ? NOT[w] : all; }));      // \not 은 뒤따르는 빗금 글자
  }
  /** LaTeX → 한글 수식. el: KaTeX 이 그린 요소 – 규칙에 없는 명령이 있으면 그 MathML 을 읽는다 (그것도 없으면 예외) */
  function equationScript(tex, el, labels) {
    try { return latexToHwp(tex, labels); } catch (e) {
      var math = el && el.querySelector('math'), r = math ? fromMathML(math) : '';
      if (!r) throw e;
      return r;
    }
  }

  /* ------------------------------------------------------------------
   * 2. 수식 상자 크기 (python-hwpx equation/measure.py 를 줄여 옮김, Apache-2.0)
   *    너비는 기본 크기의 em 단위. 한글 2024(Windows)에서 잰 값에 맞춘 것이라 조금 넉넉하다.
   * ------------------------------------------------------------------ */
  var K = {
    DIGIT: 0.48, LOWER: 0.57, UPPER: 0.81, UP_LOWER: 0.54, UP_UPPER: 0.74, GREEK: 0.57, GREEK_UPPER: 0.78, HANGUL: 0.96,
    PUNCT: 0.18, PERCENT: 0.8, COMMA_SPACE: 0.17, BRACKET: 0.35, SQUARE: 0.26, SAFETY: 0.05, BAR: 0.45, PRIME: 0.2,
    OP_GLYPH: 1.03, OP_SPACE: 0.18, FUNCTION_PAD: 0.16, LIMIT_WORD_PAD: 0.40, CALL_GAP: 0.1, ACCENT_PAD: 0.06,
    AFTER_SCRIPT: 0.19, BEFORE_FUNCTION: 0.08, SPACE: 0.5, THIN: 0.125, ATOP_GAP: 0.14, OTHER: 0.36, SYMBOL: 1.05,
    SCRIPT_SCALE: 0.55, SCRIPT_WIDTH: 0.75, SCRIPT_RAISE: 0.48, SUB_DROP: -0.2,
    FRAC_PAD: 0.25, FRAC_GAP: 0.34, AXIS: 0.37, ROOT_SIGN: 1.21, ROOT_INDEX_ROOM: 0.41, ROOT_TOP: 0.14,
    BIG_OP: 1.24, BIG_OP_H: 1.25, INT_SIGN: 0.88, INT_SPACE: 0.36, INT_H: 2.27, INT_LIMIT_EXTRA: 0.2,
    LIMIT_SCALE: 0.75, LIMIT_WIDTH: 0.67, LIMIT_GAP: 0.035, ACCENT_TOP: 0.25, COL_GAP: 0.2, ROW_GAP: 0.25, LINE_GAP: 0.3,
    ASCENT: 0.85, DESCENT: 0.14, CAP_BASE_SCRIPT: 0.12
  };
  function set(str) { var o = {}; str.split(' ').forEach(function (w) { if (w) o[w] = 1; }); return o; }
  var LETTER_W = { a: 0.48, b: 0.41, c: 0.41, d: 0.55, e: 0.46, f: 0.55, g: 0.41, h: 0.54, i: 0.35, j: 0.41, k: 0.48, l: 0.36, m: 0.82, n: 0.55, o: 0.48, p: 0.48, q: 0.42, r: 0.41, s: 0.46, t: 0.35, u: 0.55, v: 0.48, w: 0.69, x: 0.55, y: 0.48, z: 0.48,
    A: 0.75, B: 0.71, C: 0.74, D: 0.77, E: 0.72, F: 0.66, G: 0.69, H: 0.80, I: 0.39, J: 0.53, K: 0.80, L: 0.62, M: 0.94, N: 0.80, O: 0.78, P: 0.71, Q: 0.78, R: 0.70, S: 0.58, T: 0.79, U: 0.79, V: 0.80, W: 1.02, X: 0.79, Y: 0.80, Z: 0.65 };
  var UPRIGHT_W = { a: 0.48, b: 0.55, c: 0.48, d: 0.55, e: 0.52, f: 0.41, g: 0.55, h: 0.55, i: 0.28, j: 0.25, k: 0.55, l: 0.28, m: 0.82, n: 0.55, o: 0.52, p: 0.55, q: 0.55, r: 0.41, s: 0.46, t: 0.35, u: 0.55, v: 0.55, w: 0.75, x: 0.62, y: 0.55, z: 0.48,
    A: 0.75, B: 0.69, C: 0.62, D: 0.69, E: 0.69, F: 0.62, G: 0.69, H: 0.75, I: 0.35, J: 0.41, K: 0.75, L: 0.62, M: 0.89, N: 0.75, O: 0.69, P: 0.62, Q: 0.69, R: 0.69, S: 0.60, T: 0.75, U: 0.75, V: 0.75, W: 0.96, X: 0.75, Y: 0.75, Z: 0.62 };
  var STRETCHED = { '(': 0.39, ')': 0.39, '[': 0.44, ']': 0.44, '|': 0.44, '{': 0.58, '}': 0.58, lbrace: 0.58, rbrace: 0.58, langle: 0.39, rangle: 0.39, '<': 0.39, '>': 0.39, lfloor: 0.44, rfloor: 0.44, lceil: 0.44, rceil: 0.44, '.': 0 };
  var OP_GLYPHS = { '+': 0.65, '-': 0.69, '=': 0.71, '<': 0.8, '>': 0.8, times: 0.61 };
  var ROOM = {
    '+-': 1.04, '-+': 1.24, times: 1.04, cdot: 1.02, div: 1.04, ast: 1.24, star: 1.24, circ: 1.30, bullet: 1.24, oplus: 0.97, otimes: 0.97, odot: 0.97,
    leq: 1.39, geq: 1.39, neq: 1.24, equiv: 1.24, approx: 1.24, sim: 1.24, simeq: 1.24, cong: 1.24, propto: 0.97, '<<': 0.56, '>>': 0.97,
    IN: 0.97, notin: 1.24, owns: 0.97, subset: 1.39, subseteq: 1.39, supset: 1.39, supseteq: 1.39, SMALLUNION: 0.97, SMALLINTER: 0.97, emptyset: 0.97,
    FORALL: 0.97, exist: 0.97, lnot: 0.63, wedge: 0.97, vee: 0.97, inf: 0.97, partial: 0.49, nabla: 0.97, angle: 0.97, TRIANGLE: 0.97,
    therefore: 0.97, because: 0.97, cdots: 1.39, ldots: 1.39, vdots: 1.39, ddots: 1.39, mapsto: 0.97, uparrow: 0.97, downarrow: 0.97,
    RARROW: 0.97, LARROW: 0.97, LRARROW: 0.97, UPARROW: 0.97, DOWNARROW: 0.97, udarrow: 0.97, NEARROW: 0.97, SEARROW: 0.97, NWARROW: 0.97, SWARROW: 0.97, EXARROW: 0.97, VERT: 0.49, ell: 0.45, bot: 0.97, top: 0.97, parallel: 0.49, prec: 0.97, succ: 0.97,
    '->': 0.97, '<-': 0.97, '<->': 0.97, '+': 1.04, '-': 1.04, '=': 1.19, '<': 1.26, '>': 1.26, ':': 0.71,
    ',': 0.36, ';': 0.28, '!': 0.28, '/': 0.49, '|': 0.21
  };
  var SIGNS = set('+ - +- -+');
  var GREEK_W = { alpha: 0.61, beta: 0.55, gamma: 0.49, delta: 0.42, epsilon: 0.40, varepsilon: 0.48, zeta: 0.42, eta: 0.48, theta: 0.48, vartheta: 0.61, iota: 0.33, kappa: 0.54, lambda: 0.54, mu: 0.55, nu: 0.49, xi: 0.48, omicron: 0.48, pi: 0.55, varpi: 0.82, rho: 0.49, varrho: 0.27, sigma: 0.55, varsigma: 0.40, tau: 0.43, upsilon: 0.54, phi: 0.55, varphi: 0.61, chi: 0.60, psi: 0.62, omega: 0.61,
    GAMMA: 0.64, DELTA: 0.81, THETA: 0.74, LAMBDA: 0.74, XI: 0.70, PI: 0.83, SIGMA: 0.76, UPSILON: 0.60, PHI: 0.62, PSI: 0.63, OMEGA: 0.75 };
  var FUNCTIONS = set('sin cos tan cot sec csc sinh cosh tanh coth arcsin arccos arctan log ln lg exp det dim gcd mod');
  var LIMIT_WORDS = set('lim max min');
  var BIG_OPS = set('sum prod coprod INTER UNION');
  var INTEGRALS = { int: 1, oint: 1, dint: 2, tint: 3 };
  var ACCENTS = set('bar vec hat tilde dot ddot under check acute grave dyad arch box');
  var MATRICES = { matrix: ['', 0], pmatrix: ['(', 2], bmatrix: ['[', 2], dmatrix: ['|', 2], cases: ['{', 1], eqalign: ['', 0], pile: ['', 0] };
  var RELATIONS = set('= < > + - +- -+ times cdot div leq geq neq approx equiv sim simeq cong propto IN notin owns subset supset subseteq supseteq SMALLINTER SMALLUNION -> <- <-> RARROW LARROW LRARROW UPARROW DOWNARROW udarrow NEARROW SEARROW NWARROW SWARROW EXARROW << >> circ bullet ast star oplus otimes odot vee wedge therefore because mapsto prec succ');
  var ORDINARY = set('inf angle TRIANGLE partial nabla hbar emptyset aleph FORALL exist lnot cdots ldots vdots ddots dagger');
  var FONT_SWITCHES = set('rm it bold');
  var ATOM_END = set('} & # RIGHT ^ _ over atop choose');

  function Box(w, a, d) { return { w: w, a: a, d: d }; }
  function height(b) { return b.a + b.d; }
  function row(items) { var r = Box(0, K.ASCENT, K.DESCENT); items.forEach(function (b) { r = Box(r.w + b.w, Math.max(r.a, b.a), Math.max(r.d, b.d)); }); return r; }
  function stack(lines, gap) {
    var h = lines.reduce(function (t, l) { return t + height(l); }, 0) + gap * (lines.length - 1);
    return Box(Math.max.apply(null, lines.map(function (l) { return l.w; })), lines[0].a, h - lines[0].a);
  }
  function fraction(n, d, gap) { return Box(Math.max(n.w, d.w) + 2 * K.FRAC_PAD, height(n) + gap / 2 + K.AXIS, height(d) + gap / 2 - K.AXIS); }
  function grid(rows) {
    if (!rows.length) return row([]);
    var cols = Math.max.apply(null, rows.map(function (r) { return r.length; })), widths = [];
    for (var c = 0; c < cols; c++) widths.push(Math.max.apply(null, [0].concat(rows.filter(function (r) { return c < r.length; }).map(function (r) { return r[c].w; }))));
    var h = rows.reduce(function (t, r) { return t + Math.max.apply(null, r.map(height)); }, 0) + K.ROW_GAP * (rows.length - 1);
    return Box(widths.reduce(function (t, w) { return t + w; }, 0) + K.COL_GAP * (cols - 1), h / 2 + K.AXIS, h / 2 - K.AXIS);
  }
  function binomial(top, bottom) { var b = grid([[top], [bottom]]); return Box(b.w + 2 * STRETCHED['('], b.a, b.d); }
  function script(b) { return Box(b.w * K.SCRIPT_WIDTH, b.a * K.SCRIPT_SCALE, b.d * K.SCRIPT_SCALE); }
  function limitBox(b) { return Box(b.w * K.LIMIT_WIDTH, b.a * K.LIMIT_SCALE, b.d * K.LIMIT_SCALE); }
  function charWidth(ch, upright) {
    if (ch >= '\uAC00' && ch <= '\uD7A3') return K.HANGUL;
    if (/[0-9]/.test(ch)) return K.DIGIT;
    if (ch === '%') return K.PERCENT;
    if (!/[A-Za-z]/.test(ch)) return /[,.;:!'\/|]/.test(ch) ? (ROOM[ch] || 0.3) : 0.6;
    if (upright) return UPRIGHT_W[ch] || (ch === ch.toUpperCase() ? K.UP_UPPER : K.UP_LOWER);
    return LETTER_W[ch] || (ch === ch.toUpperCase() ? K.UPPER : K.LOWER);
  }
  function word(w, upright) { var t = 0; for (var k = 0; k < w.length; k++) t += charWidth(w[k], upright); return t; }
  function isOperator(t) { return !!RELATIONS[t]; }
  function tokenWidth(t, upright, sign) {
    if (t.charAt(0) === '"') return word(t.replace(/"/g, ''), true);
    if (/^[\u211D\u2115\u2124\u211A\u2102\u2119\u210D]$/.test(t)) return 0.93;
    if (ROOM[t] != null) return ROOM[t] - (sign && SIGNS[t] ? K.OP_SPACE : 0);
    if (GREEK_W[t] != null) return GREEK_W[t];
    if (t === 'lbrace' || t === 'rbrace') return 0.56;
    if (t === 'langle' || t === 'rangle') return K.BRACKET;
    if (t === 'prime') return K.PRIME;
    if (isOperator(t)) return (OP_GLYPHS[t] || K.OP_GLYPH) + (sign ? 1 : 2) * K.OP_SPACE;
    if (ORDINARY[t]) return K.SYMBOL;
    if (/^[0-9.]+$/.test(t)) return word(t);
    if (/^[\p{L}]+$/u.test(t)) return word(t, upright);
    if (t === '(' || t === ')') return K.BRACKET;
    if (t === '[' || t === ']') return K.SQUARE;
    if (t === "'") return K.PRIME;
    if (t === '.') return K.PUNCT;
    return K.OTHER;
  }
  function tokenize(src) {
    var out = [], re = /\s+|"[^"]*"|<->|->|<-|<<|>>|\+-|-\+|[0-9.]+|[A-Za-z]+|[\uAC00-\uD7A3]+|[\s\S]/g, m;
    while ((m = re.exec(src))) if (!/^\s+$/.test(m[0])) out.push(m[0]);
    return out;
  }

  function Measurer(tokens) { this.t = tokens; this.p = 0; this.upright = false; this.last = ''; this.tooDeep = false; }
  Measurer.prototype = {
    peek: function () { return this.p < this.t.length ? this.t[this.p] : null; },
    next: function () { var x = this.peek(); if (x !== null) this.p++; return x; },
    sequence: function (depth, stop) {
      var lines = [], items = [], operand = false;
      for (;;) {
        var tok = this.peek();
        if (tok === null || tok === stop || (stop === 'RIGHT' && tok === 'RIGHT')) break;
        this.next();
        if (tok === '#') { lines.push(row(items)); items = []; operand = false; } else if (tok === '&') operand = false;
        else if (!this.infix(tok, items, depth)) {
          if (tok === '(' && operand) items.push(Box(K.CALL_GAP, 0, 0));
          else if (operand && FUNCTIONS[tok]) items.push(Box(K.BEFORE_FUNCTION, 0, 0));
          items.push(this.dispatch(tok, depth, !operand && !!SIGNS[tok]));
          operand = FONT_SWITCHES[tok] ? operand : !(isOperator(tok) || tok === '(' || tok === '[' || tok === ',');
        }
        if (tok !== '^' && tok !== '_') this.last = tok;
      }
      return lines.length ? stack(lines.concat([row(items)]), K.LINE_GAP) : row(items);
    },
    infix: function (tok, items, depth) {
      if (tok === '^' || tok === '_') items.push(this.scripts(items.length ? items.pop() : Box(0, 0, 0), tok, depth));
      else if (tok === 'over' || tok === 'atop') { var n = items.length ? items.pop() : row([]); items.push(fraction(n, this.operand(depth), tok === 'over' ? K.FRAC_GAP : K.ATOP_GAP)); }
      else if (tok === 'choose') { var t = items.length ? items.pop() : row([]); items.push(binomial(t, this.operand(depth))); }
      else return false;
      return true;
    },
    operand: function (depth) { var b = this.atom(depth); while (this.peek() === '^' || this.peek() === '_') b = this.scripts(b, this.next(), depth); return b; },
    atom: function (depth) {
      var tok = this.next();
      while (tok !== null && FONT_SWITCHES[tok]) { this.symbol(tok); if (this.peek() === null || ATOM_END[this.peek()]) return Box(0, 0, 0); tok = this.next(); }
      return tok === null ? Box(0, 0, 0) : this.dispatch(tok, depth);
    },
    group: function (depth) {
      if (depth + 1 > 64) { this.tooDeep = true; return Box(0, 0, 0); }
      var up = this.upright, inner = this.sequence(depth + 1, '}');
      this.upright = up; if (this.peek() === '}') this.next();
      return inner;
    },
    scripts: function (base, op, depth) {
      var extra = 0, last = this.last.replace(/"/g, '');
      if (/^[A-Za-z]+$/.test(last) && /[A-Z]$/.test(last) && !this.upright) extra += K.CAP_BASE_SCRIPT;
      var sc = {}; sc[op] = script(this.atom(depth));
      var f = this.peek();
      if ((f === '^' || f === '_') && f !== op) { this.next(); sc[f] = script(this.atom(depth)); }
      var up = sc['^'], lo = sc['_'];
      if ([null, '}', '&', '#', 'RIGHT', ')', ']', 'over', 'atop', 'choose'].indexOf(this.peek()) < 0) extra += K.AFTER_SCRIPT;
      var w = base.w + extra + Math.max(up ? up.w : 0, lo ? lo.w : 0);
      var top = Math.max(base.a - K.ASCENT, 0), bottom = Math.max(base.d - K.DESCENT, 0);
      return Box(w, up ? Math.max(base.a, top + K.SCRIPT_RAISE + height(up)) : base.a, lo ? Math.max(base.d, bottom + K.SUB_DROP + height(lo)) : base.d);
    },
    dispatch: function (tok, depth, sign) {
      if (tok === '{') return this.group(depth);
      if (tok === 'sqrt' || tok === 'root') return this.root(tok, depth);
      if (ACCENTS[tok]) { var inner = this.atom(depth); return Box(inner.w + K.ACCENT_PAD, inner.a + K.ACCENT_TOP, inner.d); }
      if (MATRICES[tok]) { var b = this.matrix(depth), dl = MATRICES[tok]; return Box(b.w + dl[1] * (STRETCHED[dl[0]] || K.BRACKET), b.a, b.d); }
      if (tok === 'LEFT') return this.delimited(depth);
      if (tok === 'RIGHT') { var d = this.next(); return Box(STRETCHED[d] != null ? STRETCHED[d] : K.BRACKET, K.ASCENT, K.DESCENT); }
      if (INTEGRALS[tok]) return this.integral(tok, depth);
      if (LIMIT_WORDS[tok] && (this.peek() === '_' || this.peek() === 'from')) return this.limit(tok, depth);
      if (BIG_OPS[tok]) return this.bigOp(depth);
      return this.symbol(tok, sign);
    },
    symbol: function (tok, sign) {
      if (FUNCTIONS[tok] || LIMIT_WORDS[tok]) return Box(word(tok, true) + (LIMIT_WORDS[tok] ? K.LIMIT_WORD_PAD : K.FUNCTION_PAD), K.ASCENT, K.DESCENT);
      if (FONT_SWITCHES[tok] || tok === 'of' || tok === '&') { if (tok === 'rm' || tok === 'it') this.upright = tok === 'rm'; return Box(0, 0, 0); }
      if (tok === '~') return Box(K.SPACE, 0, 0);
      if (tok === '`') return Box(K.THIN, 0, 0);
      return Box(tokenWidth(tok, this.upright, sign), K.ASCENT, K.DESCENT);
    },
    root: function (tok, depth) {
      var index = Box(0, 0, 0), inner = this.atom(depth);
      if (tok === 'root' && this.peek() === 'of') { this.next(); index = inner; inner = this.atom(depth); }
      return Box(inner.w + K.ROOT_SIGN + Math.max(0, script(index).w - K.ROOT_INDEX_ROOM), inner.a + K.ROOT_TOP, inner.d);
    },
    delimited: function (depth) {
      var o = this.next(), open = STRETCHED[o] != null ? STRETCHED[o] : K.BRACKET;
      var body = this.sequence(depth, 'RIGHT'), close = 0;
      if (this.peek() === 'RIGHT') { this.next(); var c = this.next(); close = STRETCHED[c] != null ? STRETCHED[c] : K.BRACKET; }
      return Box(body.w + open + close, body.a, body.d);
    },
    integral: function (tok, depth) {
      var w = K.INT_SIGN * INTEGRALS[tok], a = K.INT_H * 0.6, d = K.INT_H * 0.4, lw = 0;
      while (['_', '^', 'from', 'to'].indexOf(this.peek()) >= 0) {
        var upper = ['^', 'to'].indexOf(this.next()) >= 0, l = script(this.atom(depth));
        lw = Math.max(lw, l.w); if (upper) a += K.INT_LIMIT_EXTRA; else d += K.INT_LIMIT_EXTRA;
      }
      return Box(w + lw + K.INT_SPACE, a, d);
    },
    limit: function (tok, depth) {
      this.next(); var l = limitBox(this.atom(depth));
      return Box(Math.max(word(tok, true) + K.LIMIT_WORD_PAD, l.w), K.ASCENT, K.DESCENT + height(l) + K.LIMIT_GAP);
    },
    bigOp: function (depth) {
      var b = Box(K.BIG_OP, K.BIG_OP_H * 0.6, K.BIG_OP_H * 0.4), ls = [];
      while (['_', '^', 'from', 'to'].indexOf(this.peek()) >= 0) { this.next(); ls.push(limitBox(this.atom(depth))); }
      if (!ls.length) return b;
      var extra = ls.reduce(function (t, l) { return t + height(l); }, 0) / 2;
      return Box(Math.max.apply(null, [b.w].concat(ls.map(function (l) { return l.w; }))), b.a + extra, b.d + extra);
    },
    matrix: function (depth) {
      if (this.peek() !== '{') return Box(K.LOWER * 6, K.ASCENT, K.DESCENT);
      this.next();
      var rows = [[]], up = this.upright;
      while (this.peek() !== null && this.peek() !== '}') {
        rows[rows.length - 1].push(this.cell(depth));
        if (this.peek() === '#') { this.next(); rows.push([]); } else if (this.peek() === '&') this.next();
      }
      if (this.peek() === '}') this.next();
      this.upright = up;
      return grid(rows.filter(function (r) { return r.length; }));
    },
    cell: function (depth) {
      var items = [], operand = false;
      while ([null, '}', '&', '#'].indexOf(this.peek()) < 0) {
        var tok = this.next();
        if (!this.infix(tok, items, depth + 1)) {
          if (tok === '(' && operand) items.push(Box(K.CALL_GAP, 0, 0));
          items.push(this.dispatch(tok, depth + 1, !operand && !!SIGNS[tok]));
          operand = FONT_SWITCHES[tok] ? operand : !(isOperator(tok) || tok === '(' || tok === '[' || tok === ',');
        }
        if (tok !== '^' && tok !== '_') this.last = tok;
      }
      return row(items);
    }
  };
  var SIZE_FACTORS = [[800, 1.05], [900, 1.06], [950, 1.03], [1000, 1.08], [1050, 1.05], [1100, 1.0], [1150, 1.09], [1200, 1.06], [1250, 1.04], [1300, 1.09], [1400, 1.04], [1500, 1.09], [1600, 1.11], [2000, 1.08]];
  function sizeFactor(u) {
    for (var k = 0; k < SIZE_FACTORS.length; k++) {
      if (SIZE_FACTORS[k][0] === u) return SIZE_FACTORS[k][1];
      if (k && SIZE_FACTORS[k - 1][0] < u && u < SIZE_FACTORS[k][0]) return Math.max(SIZE_FACTORS[k - 1][1], SIZE_FACTORS[k][1]);
    }
    return 1.11;
  }
  function measure(scriptText, baseUnit) {
    baseUnit = baseUnit || 1000;
    var text = String(scriptText).trim(), box = null, m = new Measurer(tokenize(text));
    try { box = m.sequence(0); } catch (e) { box = null; }
    if (!box || m.tooDeep) box = Box(Math.max(1, text.replace(/[{}\s]/g, '').length) * K.LOWER, K.ASCENT, K.DESCENT);
    var h = Math.max(height(box), K.ASCENT + K.DESCENT);
    return {
      width: Math.max(1, Math.round((box.w + K.SAFETY) * baseUnit * sizeFactor(baseUnit))),
      height: Math.max(1, Math.round(h * baseUnit)),
      baseLine: Math.max(1, Math.min(100, Math.round(100 * box.a / h)))
    };
  }

  /* ------------------------------------------------------------------
   * 3. HWPX 만들기
   * ------------------------------------------------------------------ */
  var NS = 'xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hp10="http://www.hancom.co.kr/hwpml/2016/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:hhs="http://www.hancom.co.kr/hwpml/2011/history" xmlns:hm="http://www.hancom.co.kr/hwpml/2011/master-page" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf/" xmlns:ooxmlchart="http://www.hancom.co.kr/hwpml/2016/ooxmlchart" xmlns:hwpunitchar="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar" xmlns:epub="http://www.idpf.org/2007/ops" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0"';
  var XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>';
  var TW = 5;                      // 1 twip = 5 HWPUNIT (1pt = 100)
  var TEXT_WIDTH = 42520;          // A4 에서 왼쪽 · 오른쪽 여백 30mm 를 뺀 너비
  var PAGE_HEIGHT = 61000;         // 그림의 가장 큰 높이 – 위아래 여백을 뺀 높이(65762)에서 설명 줄 자리를 남긴다
  var DOTUM = 0, BATANG = 1, MONO = 2;
  var D = root.FluoriteDocBuild, mix = D.mix, textEm = D.textEm, xmlEsc = D.esc;
  var LANGS = ['hangul', 'latin', 'hanja', 'japanese', 'other', 'symbol', 'user'];

  // 테두리/배경: id 1 · 2 는 틀에 있는 것, 3 부터 덧붙인다
  function borderFill(id, sides, face) {
    var b = function (name) {
      var s = sides[name];
      return '<hh:' + name + 'Border type="' + (s ? 'SOLID' : 'NONE') + '" width="' + (s ? s[0] : '0.1 mm') + '" color="' + (s ? s[1] : '#000000') + '"/>';
    };
    return '<hh:borderFill id="' + id + '" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0">' +
      '<hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/>' +
      b('left') + b('right') + b('top') + b('bottom') + '<hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>' +
      (face ? '<hc:fillBrush><hc:winBrush faceColor="' + face + '" hatchColor="#999999" alpha="0"/></hc:fillBrush>' : '') + '</hh:borderFill>';
  }
  var THIN = ['0.12 mm', '#000000'];

  // 그림 파일의 종류와 크기 (한글이 여는 PNG · JPG · GIF · BMP 만, 그 밖은 null)
  //   turned: 돌려 찍은 사진(EXIF 방향) – 브라우저는 바로 세워 보여 주지만 한글 · LaTeX 는 누운 채로 넣는다
  function pictureInfo(b) {
    var v = new DataView(b.buffer, b.byteOffset, b.byteLength), n = b.length, r = null;
    var is = function (at, t) { for (var i = 0; i < t.length; i++) if (b[at + i] !== t.charCodeAt(i)) return false; return true; };
    try {
      if (b[0] === 0x89 && is(1, 'PNG')) r = { ext: 'png', w: v.getUint32(16), h: v.getUint32(20) };
      else if (is(0, 'GIF8')) r = { ext: 'gif', w: v.getUint16(6, true), h: v.getUint16(8, true) };
      else if (is(0, 'BM')) r = { ext: 'bmp', w: Math.abs(v.getInt32(18, true)), h: Math.abs(v.getInt32(22, true)) };
      else if (b[0] === 0xFF && b[1] === 0xD8) {
        var turned = false;
        for (var p = 2; p + 9 < n && b[p] === 0xFF;) {
          var m = b[p + 1];
          if (m === 0xFF) { p++; continue; }
          if (m === 0xE1 && is(p + 4, 'Exif')) turned = exifTurn(v, p + 10) > 1;
          if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) { r = { ext: 'jpg', w: v.getUint16(p + 7), h: v.getUint16(p + 5), turned: turned }; break; }
          p += 2 + v.getUint16(p + 2);
        }
      }
    } catch (e) { r = null; }          // 잘린 파일
    return r && r.w > 0 && r.h > 0 ? r : null;
  }
  function exifTurn(v, at) {
    try {
      var le = v.getUint8(at) === 0x49, ifd = at + v.getUint32(at + 4, le);
      for (var i = v.getUint16(ifd, le), e = ifd + 2; i-- > 0; e += 12) if (v.getUint16(e, le) === 0x0112) return v.getUint16(e + 8, le);
    } catch (err) { /* 읽을 수 없는 EXIF */ }
    return 1;
  }

  /* ---------- 문서의 모양 목록 (글자 · 문단 · 테두리 · 번호) ----------
   * 한글은 모양을 id 가 아니라 목록에서의 차례로 찾는다 – 틀에 있는 것 다음부터 차례대로 번호를 붙인다 */
  var FIRST = { borders: 3, chars: 7, paras: 20, numberings: 2, bullets: 1 };
  function Doc(body, pictures) {
    this.begin(body, pictures);
    this.borders = []; this.chars = []; this.paras = []; this.numberings = []; this.bullets = []; this.found = {};
    this.pid = 1000; this.oid = 1; this.z = 0; this.fid = 0; this.plain = '';
    this.outline = this.numbering(null);              // 제목(개요)에는 번호를 찍지 않는다
  }
  Doc.prototype = Object.create(D.Doc.prototype);
  // 같은 모양은 한 번만 적는다
  Doc.prototype.def = function (kind, key, make) {
    var k = kind + JSON.stringify(key), id = this.found[k];
    if (id == null) { id = this.found[k] = FIRST[kind] + this[kind].length; this[kind].push(make(id)); }
    return id;
  };
  // sides: { left: ['0.5 mm', '#B8BEC8'], … }, face: 바탕색
  Doc.prototype.border = function (sides, face) { return this.def('borders', [sides, face || ''], function (id) { return borderFill(id, sides, face); }); };
  function paraHead(level, o) {
    return '<hh:paraHead' + (o.start != null ? ' start="' + o.start + '"' : '') + ' level="' + level + '" align="LEFT" useInstWidth="' + (o.measured ? 1 : 0) + '" autoIndent="' + (o.measured ? 0 : 1) + '" widthAdjust="' + (o.wider || 0) +
      '" textOffsetType="PERCENT" textOffset="' + o.gap + '" numFormat="' + (o.format || 'DIGIT') + '" charPrIDRef="' + (o.char == null ? 4294967295 : o.char) + '" checkable="0"' + (o.text ? '>' + o.text + '</hh:paraHead>' : '/>');
  }
  // 번호 정의. o: { kind: 'a', start, wider(자리가 많은 번호의 너비), char } – null 이면 아무것도 찍지 않는 번호
  Doc.prototype.numbering = function (o) {
    var id = FIRST.numberings + this.numberings.length, xml = '<hh:numbering id="' + id + '" start="' + (o ? o.start : 0) + '">';
    for (var n = 1; n <= 10; n++) xml += paraHead(n, o ? { start: n === 1 ? o.start : 1, wider: o.wider, gap: 30, char: o.char, format: { a: 'LATIN_SMALL', A: 'LATIN_CAPITAL', i: 'ROMAN_SMALL', I: 'ROMAN_CAPITAL' }[o.kind], text: '^' + n + '.' } : { start: 1, measured: true, gap: 0 });
    this.numberings.push(xml + '</hh:numbering>');
    return id;
  };
  Doc.prototype.bullet = function (char, shape) {
    return this.def('bullets', [char, shape], function (id) { return '<hh:bullet id="' + id + '" char="' + char + '" useImage="0">' + paraHead(0, { gap: 10, char: shape }) + '</hh:bullet>'; });
  };
  Doc.prototype.charPr = function (f) {
    return this.def('chars', f, function (id) {
      var all = function (v) { return LANGS.map(function (l) { return l + '="' + v + '"'; }).join(' '); };
      return '<hh:charPr id="' + id + '" height="' + (f.size || 1000) + '" textColor="' + (f.color || '#000000') + '" shadeColor="' + (f.shade || 'none') +
        '" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="2">' +
        '<hh:fontRef ' + all(f.font != null ? f.font : BATANG) + '/><hh:ratio ' + all(100) + '/><hh:spacing ' + all(0) + '/>' +
        '<hh:relSz ' + all(100) + '/><hh:offset ' + all(0) + '/>' +
        (f.i ? '<hh:italic/>' : '') + (f.b ? '<hh:bold/>' : '') +
        '<hh:underline type="' + (f.u ? 'BOTTOM' : 'NONE') + '" shape="SOLID" color="' + (f.color || '#000000') + '"/>' +
        '<hh:strikeout shape="' + (f.s ? 'SOLID' : 'NONE') + '" color="' + (f.s && f.color || '#000000') + '"/><hh:outline type="NONE"/>' +
        '<hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/>' +
        (f.sup ? '<hh:supscript/>' : '') + (f.sub ? '<hh:subscript/>' : '') + '</hh:charPr>';
    });
  };
  // q: align left intent prev next line keep · border connect bl(테두리에서 글까지) · head ref level(개요 · 번호 · 글머리) · tab(내어쓰기 자리에서 멈추는 탭)
  // intent 가 음수면 내어쓰기: 첫 줄은 left 에서, 둘째 줄부터 그만큼 안쪽에서 시작한다 (Word 와 기준이 다르다)
  Doc.prototype.paraPr = function (q) {
    q = { align: q.align || 'JUSTIFY', left: Math.round(q.left || 0), intent: Math.round(q.intent || 0), prev: Math.round(q.prev || 0), next: Math.round(q.next || 0), line: q.line || 160,
      border: q.border || 2, connect: q.connect ? 1 : 0, keep: q.keep ? 1 : 0, bl: q.bl || 0, head: q.head || 'NONE', ref: q.ref || 0, level: q.level || 0, tab: q.tab || 0 };
    return this.def('paras', q, function (id) {
      var m = function (k, v) { return '<hc:' + k + ' value="' + v + '" unit="HWPUNIT"/>'; };
      // 한글이 만든 파일처럼 기본(hp:default) 쪽 여백은 두 배로 적는다
      var margin = function (f) { return '<hh:margin>' + m('intent', q.intent * f) + m('left', q.left * f) + m('right', 0) + m('prev', q.prev * f) + m('next', q.next * f) + '</hh:margin><hh:lineSpacing type="PERCENT" value="' + q.line + '" unit="HWPUNIT"/>'; };
      return '<hh:paraPr id="' + id + '" tabPrIDRef="' + q.tab + '" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0" textDir="LTR">' +
        '<hh:align horizontal="' + q.align + '" vertical="BASELINE"/><hh:heading type="' + q.head + '" idRef="' + q.ref + '" level="' + q.level + '"/>' +
        '<hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="KEEP_WORD" widowOrphan="0" keepWithNext="' + q.keep + '" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/>' +
        '<hh:autoSpacing eAsianEng="0" eAsianNum="0"/><hp:switch><hp:case hp:required-namespace="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar">' + margin(1) +
        '</hp:case><hp:default>' + margin(2) + '</hp:default></hp:switch>' +
        '<hh:border borderFillIDRef="' + q.border + '" offsetLeft="' + q.bl + '" offsetRight="0" offsetTop="0" offsetBottom="0" connect="' + q.connect + '" ignoreMargin="0"/></hh:paraPr>';
    });
  };
  // 수식 상자는 줄을 나눌 수 없다 – 자리(room)보다 넓으면 글자를 줄여 맞춘다 (60 % 까지)
  function fitted(script, unit, room) {
    for (var u = unit; u > unit * 0.6; u -= 25) if (measure(script, u).width + 112 <= room) return u;
    return Math.round(unit * 0.6);
  }
  // 수식 하나의 너비 (em) – 표의 열 너비를 정할 때. size: 글자 크기 (HWPUNIT)
  function formulaEm(el, size) {
    var k = D.has(el, 'katex') ? el : el.querySelector('.katex') || el, ann = el.querySelector('annotation[encoding="application/x-tex"]');
    return (measure(equationScript((ann || el).textContent, k, null), size).width + 130) / size;
  }
  Doc.prototype.equation = function (script, unit, color) {
    var sz = measure(script, unit);
    return { w: sz.width + 112, h: sz.height, xml: '<hp:equation id="' + (this.oid++) + '" zOrder="' + (this.z++) + '" numberingType="EQUATION" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None"' +
      ' version="Equation Version 60" baseLine="' + sz.baseLine + '" textColor="' + (color || '#000000') + '" baseUnit="' + unit + '" lineMode="CHAR" font="HancomEQN">' +
      '<hp:sz width="' + sz.width + '" widthRelTo="ABSOLUTE" height="' + sz.height + '" heightRelTo="ABSOLUTE" protect="0"/>' +
      '<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="PARA" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>' +
      '<hp:outMargin left="56" right="56" top="0" bottom="0"/><hp:shapeComment>수식입니다.</hp:shapeComment><hp:script>' + xmlEsc(script) + '</hp:script></hp:equation>' };
  };
  // 그림 개체 (글자처럼). 한글이 저장한 문서의 차례와 값을 따른다. room: 넣을 수 있는 너비 – 넘치면 비율대로 줄인다
  Doc.prototype.pictureXml = function (pic, room) {
    var w = pic.w * 75, h = pic.h * 75, k = Math.min(1, Math.max(room, 1500) / w, PAGE_HEIGHT / h);      // 1px = 1/96 인치 = 75 HWPUNIT
    w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k));
    var id = this.oid++, size = 'width="' + w + '" height="' + h + '"';
    var matrix = function (t) { return '<hc:' + t + ' e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/>'; };
    this.stats.pictures++;
    return { w: w, h: h, xml: '<hp:pic id="' + id + '" zOrder="' + (this.z++) + '" numberingType="PICTURE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" href="" groupLevel="0" instid="' + id + '" reverse="0">' +
      '<hp:offset x="0" y="0"/><hp:orgSz ' + size + '/><hp:curSz ' + size + '/><hp:flip horizontal="0" vertical="0"/>' +
      '<hp:rotationInfo angle="0" centerX="' + Math.floor(w / 2) + '" centerY="' + Math.floor(h / 2) + '" rotateimage="1"/>' +
      '<hp:renderingInfo>' + matrix('transMatrix') + matrix('scaMatrix') + matrix('rotMatrix') + '</hp:renderingInfo>' +
      '<hp:imgRect><hc:pt0 x="0" y="0"/><hc:pt1 x="' + w + '" y="0"/><hc:pt2 x="' + w + '" y="' + h + '"/><hc:pt3 x="0" y="' + h + '"/></hp:imgRect>' +
      '<hp:imgClip left="0" right="' + w + '" top="0" bottom="' + h + '"/><hp:inMargin left="0" right="0" top="0" bottom="0"/>' +
      '<hp:imgDim dimwidth="' + w + '" dimheight="' + h + '"/><hc:img binaryItemIDRef="' + pic.id + '" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/><hp:effects/>' +
      '<hp:sz width="' + w + '" widthRelTo="ABSOLUTE" height="' + h + '" heightRelTo="ABSOLUTE" protect="0"/>' +
      '<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>' +
      '<hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:shapeComment>그림입니다.</hp:shapeComment></hp:pic>' };
  };
  Doc.prototype.header = function (skel) {
    var h = skel.header;
    // 고정폭 글꼴(id 2)을 언어마다 덧붙인다
    h = h.replace(/<hh:fontface lang="(\w+)" fontCnt="(\d+)">([\s\S]*?)<\/hh:fontface>/g, function (all, lang, cnt, body) {
      var face = lang === 'LATIN' ? 'Consolas' : '굴림체';
      return '<hh:fontface lang="' + lang + '" fontCnt="' + (+cnt + 1) + '">' + body +
        '<hh:font id="' + cnt + '" face="' + face + '" type="TTF" isEmbedded="0"><hh:typeInfo familyType="FCAT_GOTHIC" weight="5" proportion="0" contrast="0" strokeVariation="0" armStyle="0" letterform="0" midline="0" xHeight="0"/></hh:font></hh:fontface>';
    });
    var add = function (tag, list) {
      h = h.replace(new RegExp('<hh:' + tag + ' itemCnt="(\\d+)">([\\s\\S]*?)</hh:' + tag + '>'), function (all, n, body) { return '<hh:' + tag + ' itemCnt="' + (+n + list.length) + '">' + body + list.join('') + '</hh:' + tag + '>'; });
    };
    add('borderFills', this.borders); add('charProperties', this.chars); add('numberings', this.numberings); add('paraProperties', this.paras);
    if (this.bullets.length) { var list = this.bullets; h = h.replace('</hh:numberings>', function (t) { return t + '<hh:bullets itemCnt="' + list.length + '">' + list.join('') + '</hh:bullets>'; }); }
    return h;
  };

  /* ---------- 문단 · 표를 적는 법 (HTML 을 푸는 일은 js/docbuild.js) ---------- */
  // 문단 꼴마다: f 글자, p 문단, sid 한글 스타일 번호(1 본문 · 2~7 개요 1~6 · 15 각주 · 22 캡션 – 틀에 있는 것)
  function heading(n, size, prev, next) { return { f: { size: size, b: 1, font: DOTUM, color: n < 3 ? '#111827' : '#1F2937' }, p: { align: 'LEFT', prev: prev, next: next, line: 150, keep: 1, head: 'OUTLINE', level: n - 1 }, sid: n + 1 }; }
  var STYLES = {
    '': { f: { size: 1000 }, p: { next: 400 }, sid: 1 },
    Title: { f: { size: 2000, b: 1, font: DOTUM, color: '#111827' }, p: { align: 'LEFT', next: 600, line: 150, keep: 1 }, sid: 1 },
    Heading1: heading(1, 1800, 1400, 600), Heading2: heading(2, 1500, 1200, 500), Heading3: heading(3, 1300, 1000, 400),
    Heading4: heading(4, 1150, 800, 300), Heading5: heading(5, 1050, 600, 200), Heading6: heading(6, 1000, 600, 200),
    Quote: { f: { size: 1000, color: '#4B5563' }, p: { next: 300, line: 160, connect: 1, bl: 500, sides: { left: ['0.7 mm', '#C4C9D1'] } }, sid: 1 },
    Caption: { f: { size: 900, color: '#4B5563' }, p: { next: 400, line: 140 }, sid: 22 },
    CodeBlock: { f: { size: 900, font: MONO, color: '#1F2937' }, p: { align: 'LEFT', line: 130, connect: 1, bl: 300, face: '#F3F4F6' }, sid: 1 },
    TableText: { f: { size: 950 }, p: { align: 'LEFT', line: 140 }, sid: 1 },
    HorizontalLine: { f: { size: 500 }, p: { prev: 200, next: 400, line: 100, sides: { bottom: ['0.12 mm', '#9AA0A6'] } }, sid: 1 },
    FootnoteText: { f: { size: 900 }, p: { line: 130 }, sid: 15 },
    Anchor: { f: { size: 500 }, p: { align: 'LEFT', line: 100 }, sid: 1 }      // 표를 매단 문단 · 작은 빈 문단
  };
  function look(f, b) {
    var o = { size: f.size ? f.size * 50 : b.size }, color = f.link ? '1D4ED8' : f.color;
    if (f.code) o.size = Math.round(o.size * 0.95);
    if (color || b.color) o.color = color ? '#' + color : b.color;
    if (f.b != null ? f.b : b.b) o.b = 1;
    if (f.i) o.i = 1;
    if (f.u || f.link) o.u = 1;
    if (f.s) o.s = 1;
    if (f.va) o[f.va === 'subscript' ? 'sub' : 'sup'] = 1;
    if (f.shade || f.code && f.shade == null) o.shade = '#' + (f.shade || 'ECEEF1');
    if (f.code) o.font = MONO; else if (f.label) o.font = DOTUM; else if (b.font != null) o.font = b.font;
    return o;
  }
  // 누를 수 있는 링크: 한글은 주소를 필드의 매개 변수에 적는다 (: ? ; # | \ 앞에는 \ 를 붙인다)
  function fieldBegin(id, l) {
    var e = function (s) { return s.replace(/[:?;#|\\]/g, '\\$&'); }, mail = !l.anchor && /^mailto:/i.test(l.url), text = function (n, v) { return '<hp:stringParam name="' + n + '">' + xmlEsc(v) + '</hp:stringParam>'; };
    return '<hp:ctrl><hp:fieldBegin id="' + id + '" type="HYPERLINK" name="" editable="0" dirty="0" zorder="-1" fieldid="627600491"><hp:parameters cnt="' + (l.anchor ? 5 : 6) + '" name=""><hp:integerParam name="Prop">0</hp:integerParam>' +
      text('Command', l.anchor ? '?' + e(l.anchor) + ';0;0;0;' : mail ? l.url + ';2;0;0' : e(l.url) + ';1;0;0;') + (l.anchor ? '' : text('Path', l.url)) +
      text('Category', 'HWPHYPERLINK_TYPE_' + (l.anchor ? 'HWP' : mail ? 'EMAIL' : 'URL')) + text('TargetType', 'HWPHYPERLINK_TARGET_BOOKMARK') + text('DocOpenType', 'HWPHYPERLINK_JUMP_CURRENTTAB') + '</hp:parameters></hp:fieldBegin></hp:ctrl>';
  }
  function run(shape, xml) { return '<hp:run charPrIDRef="' + shape + '">' + xml + '</hp:run>'; }

  var Builder = D.extend({
    W: TEXT_WIDTH / TW, PAD: 510 / TW, COLS: 256, BASE: 20, LIST: 40, rubyUnder: true,
    sizeOf: function (style) { return (STYLES[style] || STYLES['']).f.size / 50; },
    // 글머리 자리의 너비 – 한글이 재는 법: 글자마다 한 칸(영문 · 숫자는 반 칸) + 너비 조정 + 글과의 사이
    hang: function (o) { return (o.ordered ? 800 + 500 * this.places(o) : 1100) / TW * this.sizeOf(o.p.style) / 20; },
    places: function (o) { return /^i$/i.test(o.kind || '') ? 3 : o.digits; },
    listMark: function (o) {
      var f = mix(STYLES[o.p.style || ''].f, {});
      if (o.fmt.color) f.color = '#' + o.fmt.color;
      if (!o.ordered) return { bullet: 1, id: this.doc.bullet(['•', '◦', '▪'][o.lvl % 3], this.doc.charPr(f)) };
      return o.start ? { id: this.doc.numbering({ kind: o.kind, start: Math.min(65535, o.start), wider: 500 * (this.places(o) - 1), char: this.doc.charPr(f) }) } : { plain: 0 };      // 0 부터 세는 목록은 한글이 1 로 그린다 – 글로 적는다
    },
    math: function (el, display, f) {
      var k = D.has(el, 'katex') ? el : el.querySelector('.katex'), ann = el.querySelector('annotation[encoding="application/x-tex"]') || el.querySelector('.math-source');
      var tex = (ann || el).textContent, labels = k && root.FluoriteOmml ? root.FluoriteOmml.labels(k, this.doc.eqNo) : null, used = (labels || []).filter(Boolean), script;
      try { script = equationScript(tex, k, used.length > 1 ? labels : used.length ? [] : null); } catch (e) {
        this.doc.stats.failed.push(tex);
        this.buf.push({ t: 'text', s: (display ? '$$' + tex + '$$' : '$' + tex + '$').replace(/\s+/g, ' '), f: mix(f, { code: 1, shade: '', color: 'B45309' }), own: display });
        return;
      }
      this.doc.stats.equations++;
      this.buf.push({ t: 'eq', script: script, label: used.length === 1 ? used[0] : '', own: display, f: f });
    },
    noteBody: function (n, fill) {
      var sub = this.sub();
      sub.buf.push({ t: 'raw', lead: true, xml: run(3, '<hp:ctrl><hp:autoNum num="' + n + '" numType="FOOTNOTE"><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/></hp:autoNum></hp:ctrl><hp:t> </hp:t>') });
      fill(sub);
      return '<hp:footNote number="' + n + '" suffixChar="41" instId="' + (1700000000 + n) + '"><hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="TOP" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">' + sub.xml() + '</hp:subList></hp:footNote>';
    },
    // 문단 꼴 → 문단 모양 번호
    shape: function (p) {
      var st = STYLES[p.style || ''], q = mix(st.p, {}), left = (p.left || 0) * TW, hang = (p.hang || 0) * TW;
      if (p.style === 'FootnoteText' && !left && !p.num && !p.jc) return 10;      // 틀에 있는 각주 모양
      if (q.sides || q.face) q.border = this.doc.border(q.sides || {}, q.face);
      if (p.before != null) q.prev = p.before * TW;
      if (p.after != null) q.next = p.after * TW;
      if (p.line) q.line = Math.round(p.line / 2.4);
      if (p.keep) q.keep = 1;
      if (p.jc) q.align = { left: 'LEFT', center: 'CENTER', right: 'RIGHT', both: 'JUSTIFY' }[p.jc];
      if (p.num) { q.head = p.num.bullet ? 'BULLET' : 'NUMBER'; q.ref = p.num.id; q.level = 0; } else if (hang) { q.intent = -hang; q.tab = 1; }
      q.left = left - hang;
      return this.doc.paraPr(q);
    },
    para: function (ctx, items, display) {
      var doc = this.doc, p = mix(ctx.p || {}, {}), room = ((ctx.width || this.W) - (p.left || 0)) * TW, base = STYLES[p.style || ''].f, xml = '', last = null, text = '', open = null, wide = 0, tall = 0, rows = 1, big = base.size;
      if (display && p.num) display = false;             // 목록의 첫 글이 가운데 수식이면 글머리 옆에
      if (display) p = { style: p.style, left: p.left, before: p.style ? 0 : 40, after: p.after == null ? 80 : p.after, jc: 'center' };
      if (p.num && p.num.plain != null) { items = [{ t: 'text', s: (p.num.plain++) + '.', f: {} }, { t: 'tab', f: {} }].concat(items); p.num = null; }
      var close = function () { if (last != null) { xml += run(last, '<hp:t>' + text + '</hp:t>'); last = null; text = ''; } };
      var put = function (f, s) { var o = look(f, base), id = doc.charPr(o); big = Math.max(big, o.size); if (id !== last) { close(); last = id; } text += s; };
      var object = function (f, s) { close(); xml += run(doc.charPr(look(f, base)), s); };
      var link = function (l, f) {
        if (l === open) return;
        close();
        var plain = mix(f || {}, { link: null });
        if (open) object(plain, '<hp:ctrl><hp:fieldEnd beginIDRef="' + (1800000000 + doc.fid) + '" fieldid="627600491"/></hp:ctrl>');
        open = l || null;
        if (l) object(plain, fieldBegin(1800000000 + (++doc.fid), l));
      };
      items.forEach(function (it) {
        var f = it.f || {}, o;
        link(f.link, f);
        switch (it.t) {
          case 'text': put(f, xmlEsc(it.s)); wide += textEm(it.s) * look(f, base).size; if (doc.plain.length < 1000) doc.plain += it.s; break;
          case 'br': put(f, '<hp:lineBreak/>'); rows++; break;
          case 'tab': put(f, '<hp:tab/>'); break;
          case 'check': put(f, it.on ? '☑' : '☐'); break;
          case 'pic': o = doc.pictureXml(it.pic, room); tall = Math.max(tall, o.h); wide += o.w; object(f, o.xml + '<hp:t/>'); break;
          case 'eq':
            o = it.script + (it.label ? ' ~~~~ {rm "' + it.label.replace(/"/g, '') + '" it}' : '');
            o = doc.equation(o, fitted(o, look(mix(f, { code: 0 }), base).size, room), f.color ? '#' + f.color : base.color);
            tall = Math.max(tall, o.h); wide += o.w; object(f, o.xml); break;
          case 'note': object(f, '<hp:ctrl>' + doc.notes[it.id - 1] + '</hp:ctrl>'); wide += 900; break;
          case 'again': put(mix(f, { va: 'superscript' }), it.id + ')'); break;      // 이미 나온 각주는 번호만
          case 'ruby':
            o = it.base.map(function (b) { return b.s; }).join('');
            object((it.base[0] || it).f, '<hp:dutmal posType="' + (it.under ? 'BOTTOM' : 'TOP') + '" szRatio="0" option="0" styleIDRef="0" align="CENTER"><hp:mainText>' + xmlEsc(o) + '</hp:mainText><hp:subText>' + xmlEsc(it.rt) + '</hp:subText></hp:dutmal>');
            wide += textEm(o) * base.size; if (doc.plain.length < 1000) doc.plain += o; break;
          case 'raw': close(); xml += it.xml; break;
        }
      });
      link(null); close();
      if (doc.plain.length < 1000 && !/\n$/.test(doc.plain)) doc.plain += '\r\n';
      this.out.push({ p: p, xml: xml, h: Math.max(tall, big * 1.35) + (rows - 1 + Math.max(0, Math.ceil(wide / Math.max(room, 500)) - 1)) * big * 1.4 });
    },
    xml: function (first) {
      var self = this, doc = this.doc;
      return this.out.map(function (b, k) {
        var st = STYLES[b.p.style || ''], plain = function () { return doc.charPr(st.f); };
        return '<hp:p id="' + (doc.pid++) + '" paraPrIDRef="' + self.shape(b.p) + '" styleIDRef="' + st.sid + '" pageBreak="0" columnBreak="0" merged="0">' + (k ? '' : first || '') +
          (b.mark ? run(plain(), '<hp:ctrl><hp:bookmark name="' + b.mark + '"/></hp:ctrl>') : '') + (b.xml || run(plain(), '<hp:t/>')) + '</hp:p>';
      }).join('');
    },
    // 칸 안: 적어도 한 문단, 마지막 문단 뒤는 띄우지 않는다
    cell: function () {
      if (!this.out.length) this.out.push({ p: { style: 'TableText' }, xml: '', h: 1300 });
      var last = this.out[this.out.length - 1]; last.p = mix(last.p, { after: 0 });
      return this;
    },
    spacer: function () { this.out.push({ p: { style: 'Anchor', after: 0 }, xml: '', h: 500 }); },
    // 표 개체. cells: { r, c, cs, rs, sub, border, head }
    //   본문의 표는 쪽을 넘어가며 나뉘게 한다 – 글자처럼 취급한 표는 한글이 쪽 끝에서 잘라 버린다. 칸 안의 표 · 수식 번호는 글자처럼
    frame: function (ctx, o) {
      var doc = this.doc, cells = o.cells, i, used = {}, rowAt = [], colAt = [], ws = [], hs = [], n, pad = o.pad, left = ((ctx.p || {}).left || 0) * TW, flow = !ctx.inCell && !ctx.inNote && !o.still;
      // 칸이 하나도 시작하지 않는 줄이 있으면 한글이 문서를 열지 못한다 – 그런 줄과 열은 앞의 것에 합친다
      cells.forEach(function (t) { used['r' + t.r] = used['c' + t.c] = 1; });
      for (i = 0, n = -1; i < o.rows; i++) { if (used['r' + i]) { n++; hs[n] = 0; } rowAt[i] = n; } rowAt[o.rows] = n + 1;
      for (i = 0, n = -1; i < o.ws.length; i++) { if (used['c' + i]) { n++; ws[n] = 0; } colAt[i] = n; ws[n] += Math.round(o.ws[i] * TW); } colAt[o.ws.length] = n + 1;
      var span = function (at, a, len) { var e = a + len; while (e < at.length - 1 && at[e] === at[e - 1]) e++; return at[e] - at[a]; };
      cells = cells.map(function (t) {
        var h = pad[2] + pad[3];
        t.sub.out.forEach(function (b, k) { var q = STYLES[b.p.style || ''].p; h += (b.h || 1300) + (k < t.sub.out.length - 1 ? b.p.after != null ? b.p.after * TW : q.next || 0 : 0); });
        return { t: t, r: rowAt[t.r], c: colAt[t.c], rs: span(rowAt, t.r, t.rs), cs: span(colAt, t.c, t.cs), h: Math.round(h) };
      });
      var sum = function (list, a, len) { var s = 0; for (var j = a; j < a + len; j++) s += list[j]; return s; };
      cells.forEach(function (x) { if (x.rs === 1) hs[x.r] = Math.max(hs[x.r], x.h); });
      cells.forEach(function (x) { if (x.rs > 1) { var lack = x.h - sum(hs, x.r, x.rs); if (lack > 0) hs[x.r + x.rs - 1] += lack; } });
      hs = hs.map(function (h) { return Math.max(h, 500); });
      var w = sum(ws, 0, ws.length), h = sum(hs, 0, hs.length), heads = 0, margin = 'left="' + pad[0] + '" right="' + pad[1] + '" top="' + pad[2] + '" bottom="' + pad[3] + '"';
      while (o.heads && heads < hs.length - 1 && heads < rowAt[o.heads]) heads++;
      var xml = '<hp:tbl id="' + (doc.oid++) + '" zOrder="' + (doc.z++) + '" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="' + (heads ? 1 : 0) + '" rowCnt="' + hs.length + '" colCnt="' + ws.length + '" cellSpacing="0" borderFillIDRef="' + o.border + '" noAdjust="0">' +
        '<hp:sz width="' + w + '" widthRelTo="ABSOLUTE" height="' + h + '" heightRelTo="ABSOLUTE" protect="0"/>' +
        '<hp:pos treatAsChar="' + (flow ? 0 : 1) + '" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="' + (flow && o.jc === 'center' ? 'CENTER' : 'LEFT') + '" vertOffset="0" horzOffset="' + (flow && o.jc !== 'center' ? left : 0) + '"/>' +
        '<hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:inMargin ' + margin + '/>';
      for (var r = 0; r < hs.length; r++) {
        xml += '<hp:tr>';
        cells.forEach(function (x) {
          if (x.r !== r) return;
          xml += '<hp:tc name="" header="' + (r < heads ? 1 : 0) + '" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="' + x.t.border + '">' +
            '<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="' + (o.vert || 'CENTER') + '" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">' + x.t.sub.xml() + '</hp:subList>' +
            '<hp:cellAddr colAddr="' + x.c + '" rowAddr="' + r + '"/><hp:cellSpan colSpan="' + x.cs + '" rowSpan="' + x.rs + '"/><hp:cellSz width="' + sum(ws, x.c, x.cs) + '" height="' + sum(hs, r, x.rs) + '"/><hp:cellMargin ' + margin + '/></hp:tc>';
        });
        xml += '</hp:tr>';
      }
      this.out.push({ p: { style: 'Anchor', left: flow ? 0 : left / TW, after: flow ? 20 : o.still ? 80 : 40, jc: o.jc }, xml: run(doc.charPr(STYLES.Anchor.f), xml + '</hp:tbl><hp:t/>'), h: h + (flow ? 500 : 0) });
    },
    // 왼쪽에 굵은 선이 있는 한 칸짜리 표
    box: function (ctx, o, fill) {
      this.unbullet(ctx);
      var w = Math.max(1200, (ctx.width || this.W) - ((ctx.p || {}).left || 0)), sub = this.sub(), v = o.fill ? 500 : 100;
      fill(sub, { left: 0, width: w - 1800 / TW, fmt: mix(ctx.fmt, o.fmt || {}), p: { after: 80 }, after: 80, inNote: ctx.inNote, inCell: true });
      this.frame(ctx, { rows: 1, ws: [w], pad: [1000, 800, v, v], vert: 'TOP', border: this.doc.border({}, ''), cells: [{ r: 0, c: 0, cs: 1, rs: 1, sub: sub.cell(), border: this.doc.border({ left: ['1.0 mm', '#' + o.bar] }, o.fill ? '#' + o.fill : '') }] });
    },
    // 번호 달린 수식: 선 없는 세 칸 표로 (수식은 가운데, 번호는 오른쪽 끝)
    numbered: function (ctx, it) {
      if (ctx.inCell && ctx.width < 4000) { this.para(ctx, [it], true); return; }      // 좁은 칸에서는 수식 뒤에
      var self = this, w = Math.max(1500, (ctx.width || this.W) - ((ctx.p || {}).left || 0)), side = Math.round(Math.max(w * 0.1, textEm(it.label) * 200 + 120)), none = this.doc.border({}, ''), label = it.label;
      var cell = function (c, width, jc, items) { var b = self.sub(); b.para({ width: width, p: { jc: jc } }, items); return { r: 0, c: c, cs: 1, rs: 1, sub: b.cell(), border: none }; };
      it.label = '';
      this.frame(ctx, { rows: 1, ws: [side, w - 2 * side, side], pad: [0, 0, 0, 0], still: true, border: none, cells: [cell(0, side, 'left', []), cell(1, w - 2 * side, 'center', [it]), cell(2, side, 'right', [{ t: 'text', s: label, f: {} }])] });
    },
    grid: function (ctx, g) {
      var doc = this.doc, cells = [], line = g.tt ? ['1.0 mm', '#FFFFFF'] : THIN, sides = { left: line, right: line, top: line, bottom: line };
      for (var r = 0; r < g.rows; r++) for (var c = 0; c < g.cols; c++) {
        var it = g.at[r][c];
        if (it.r === r && it.c === c) { it.sub = g.fill(it).cell(); it.border = doc.border(sides, it.fill ? '#' + it.fill : ''); cells.push(it); }
      }
      this.frame(ctx, { rows: g.rows, ws: g.ws, cells: cells, heads: g.heads, jc: g.jc, pad: [510, 510, 141, 141], border: doc.border(g.tt ? {} : sides, '') });
    }
  });

  /* 압축 없이(store) 묶는 ZIP – mimetype 이 맨 앞이어야 한다 */
  var CRC_TABLE = (function () { var t = [], c, n, k; for (n = 0; n < 256; n++) { c = n; for (k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { var c = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zip(entries) {
    var enc = new TextEncoder(), parts = [], central = [], offset = 0;
    var now = new Date(), time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    entries.forEach(function (e) {
      var name = enc.encode(e.name), data = typeof e.data === 'string' ? enc.encode(e.data) : e.data, crc = crc32(data);
      var h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, time, true); h.setUint16(12, date, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
      h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), name, data);
      var c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
      c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), name);
      offset += 30 + name.length + data.length;
    });
    var csize = central.reduce(function (t, p) { return t + p.length; }, 0);
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
    end.setUint32(12, csize, true); end.setUint32(16, offset, true);
    var all = parts.concat(central, [new Uint8Array(end.buffer)]), total = all.reduce(function (t, p) { return t + p.length; }, 0);
    var out = new Uint8Array(total), pos = 0;
    all.forEach(function (p) { out.set(p, pos); pos += p.length; });
    return out;
  }

  // html: 내보내기용 HTML 조각, opts: { title, pictures: [{ data, ext, w, h }] – <img data-pic="번호"> 가 가리킨다 }
  function build(html, opts) {
    opts = opts || {};
    var skel = root.FluoriteHwpxSkeleton;
    if (!skel) throw new Error('한글 문서 틀(hwpx-skeleton.js)이 없습니다');
    var tpl = document.createElement('template');
    tpl.innerHTML = html;
    var doc = new Doc(tpl.content, opts.pictures), b = new Builder(doc);
    if (opts.title) b.para({ p: { style: 'Title' } }, [{ t: 'text', s: opts.title, f: {} }]);
    b.blocks(tpl.content, { left: 0, width: TEXT_WIDTH / TW, fmt: {}, p: {} });
    if (!b.out.length) b.para({ p: {} }, []);
    // 첫 문단에 구역 설정(용지 · 여백)을 넣는다
    var sec = skel.secOpen + b.xml(run(0, skel.secPr.replace(/outlineShapeIDRef="\d+"/, 'outlineShapeIDRef="' + doc.outline + '"'))) + '</hs:sec>';
    var header = doc.header(skel);
    var stamp = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    var hpf = skel.hpf.replace('<opf:title/>', '<opf:title>' + xmlEsc(opts.title || '') + '</opf:title>')
      .replace(/synthetic-fixture-author/g, 'Fluorite').replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ/g, stamp)
      .replace(/<opf:meta name="date" content="text">[^<]*<\/opf:meta>/, '<opf:meta name="date" content="text">' + stamp + '</opf:meta>');
    hpf = hpf.replace('<opf:item id="section0"', doc.media.map(function (x) {
      return '<opf:item id="' + x.id + '" href="BinData/' + x.name + '" media-type="image/' + (x.ext === 'jpg' ? 'jpeg' : x.ext) + '" isEmbeded="1"/>';
    }).join('') + '<opf:item id="section0"');
    var bytes = zip([
      { name: 'mimetype', data: 'application/hwp+zip' },
      { name: 'version.xml', data: skel.version },
      { name: 'Contents/header.xml', data: header }
    ].concat(doc.media.map(function (x) { return { name: 'BinData/' + x.name, data: x.data }; }), [
      { name: 'Contents/section0.xml', data: sec },
      { name: 'Preview/PrvText.txt', data: doc.plain.slice(0, 1000) },
      { name: 'settings.xml', data: XML_HEAD + '<ha:HWPApplicationSetting xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0"><ha:CaretPosition listIDRef="0" paraIDRef="0" pos="0"/></ha:HWPApplicationSetting>' },
      { name: 'META-INF/container.rdf', data: XML_HEAD + '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about=""><ns0:hasPart xmlns:ns0="http://www.hancom.co.kr/hwpml/2016/meta/pkg#" rdf:resource="Contents/header.xml"/></rdf:Description><rdf:Description rdf:about="Contents/header.xml"><rdf:type rdf:resource="http://www.hancom.co.kr/hwpml/2016/meta/pkg#HeaderFile"/></rdf:Description><rdf:Description rdf:about=""><ns0:hasPart xmlns:ns0="http://www.hancom.co.kr/hwpml/2016/meta/pkg#" rdf:resource="Contents/section0.xml"/></rdf:Description><rdf:Description rdf:about="Contents/section0.xml"><rdf:type rdf:resource="http://www.hancom.co.kr/hwpml/2016/meta/pkg#SectionFile"/></rdf:Description><rdf:Description rdf:about=""><rdf:type rdf:resource="http://www.hancom.co.kr/hwpml/2016/meta/pkg#Document"/></rdf:Description></rdf:RDF>' },
      { name: 'Contents/content.hpf', data: hpf },
      { name: 'META-INF/container.xml', data: XML_HEAD + '<ocf:container xmlns:ocf="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf"><ocf:rootfiles><ocf:rootfile full-path="Contents/content.hpf" media-type="application/hwpml-package+xml"/><ocf:rootfile full-path="Preview/PrvText.txt" media-type="text/plain"/><ocf:rootfile full-path="META-INF/container.rdf" media-type="application/rdf+xml"/></ocf:rootfiles></ocf:container>' },
      { name: 'META-INF/manifest.xml', data: XML_HEAD + '<odf:manifest xmlns:odf="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>' }
    ]));
    return { bytes: bytes, equations: doc.stats.equations, pictures: doc.stats.pictures, missing: doc.stats.missing, failed: doc.stats.failed, notes: doc.notes.length };
  }

  root.FluoriteHwp = { puToLatex: puToLatex, pictureInfo: pictureInfo, latexToHwp: latexToHwp, equationScript: equationScript, fromMathML: fromMathML, expandChem: expandChem, measure: measure, formulaEm: formulaEm, build: build, zip: zip, NS: NS };
})(typeof window !== 'undefined' ? window : this);
