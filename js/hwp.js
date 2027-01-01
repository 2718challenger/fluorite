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
  var ALIASES = {
    'in': 'IN', infty: 'inf', le: 'leq', ge: 'geq', ne: 'neq', leqslant: 'leq', geqslant: 'geq', lt: '<', gt: '>',
    to: '->', rightarrow: '->', leftarrow: '<-', gets: '<-', leftrightarrow: '<->', Rightarrow: 'RARROW', Leftarrow: 'LARROW',
    Leftrightarrow: 'LRARROW', implies: 'RARROW', iff: 'LRARROW', longrightarrow: '->', longleftarrow: '<-',
    Longrightarrow: 'RARROW', Longleftarrow: 'LARROW', Longleftrightarrow: 'LRARROW',
    dfrac: 'frac', tfrac: 'frac', cfrac: 'frac', dbinom: 'binom', tbinom: 'binom',
    overline: 'bar', widehat: 'hat', widetilde: 'tilde', underline: 'under',
    cap: 'SMALLINTER', cup: 'SMALLUNION', bigcap: 'INTER', bigcup: 'UNION', pm: '+-', mp: '-+', Gamma: 'GAMMA', Delta: 'DELTA', Theta: 'THETA', Lambda: 'LAMBDA', Xi: 'XI', Pi: 'PI',
    Sigma: 'SIGMA', Upsilon: 'UPSILON', Phi: 'PHI', Psi: 'PSI', Omega: 'OMEGA',
    exists: 'exist', iint: 'dint', iiint: 'tint', ni: 'owns', varnothing: 'emptyset', perp: 'bot', neg: 'lnot', lnot: 'lnot',
    land: 'wedge', lor: 'vee', ll: '<<', gg: '>>', dots: 'ldots', mid: '|', overrightarrow: 'vec', vec: 'vec',
    lvert: '|', rvert: '|', vert: '|', cdotp: 'cdot', rightleftharpoons: 'LRARROW', leftrightarrows: 'LRARROW', colon: ':', setminus: '-', hbar: 'hbar'
  };
  var SIMPLE = ' alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega ' +
    'GAMMA DELTA THETA LAMBDA XI PI SIGMA UPSILON PHI PSI OMEGA vartheta varpi varsigma varphi varepsilon varrho inf times cdot div ' +
    '+- -+ leq geq neq approx equiv sim propto -> <- <-> << >> RARROW LARROW LRARROW sum prod coprod int oint dint tint lim ' +
    'sin cos tan cot sec csc sinh cosh tanh coth arcsin arccos arctan log ln lg exp max min det dim gcd mod IN notin owns subset supset ' +
    'subseteq supseteq SMALLINTER SMALLUNION INTER UNION partial forall exist emptyset aleph circ bullet ast star simeq cong oplus otimes ' +
    'odot prec succ vee wedge bot top lnot therefore because cdots ldots vdots ddots angle triangle prime dagger mapsto uparrow downarrow ' +
    '| nabla hbar parallel langle rangle < > : - ';
  var ACCENT_CMDS = ' bar vec hat tilde dot ddot under check acute grave ';
  var ENVS = {
    matrix: 'matrix', pmatrix: 'pmatrix', bmatrix: 'bmatrix', vmatrix: 'dmatrix', cases: 'cases',
    aligned: 'eqalign', align: 'eqalign', 'align*': 'eqalign', split: 'eqalign', alignedat: 'eqalign',
    gathered: 'pile', gather: 'pile', 'gather*': 'pile', equation: '', 'equation*': '', array: 'matrix'
  };
  var BB = { R: '\u211D', N: '\u2115', Z: '\u2124', Q: '\u211A', C: '\u2102', P: '\u2119', H: '\u210D' };

  /* 화학식 \ce{…} · 단위 \pu{…} (mhchem) → 보통 LaTeX
     한글 수식과 Word 수식은 mhchem 을 모르므로, 원소는 바른 글자·숫자는 아래 첨자·전하는 위 첨자로 풀어 쓴다 */
  var CE_ARROWS = [['<=>>', '\\rightleftharpoons'], ['<<=>', '\\rightleftharpoons'], ['<=>', '\\rightleftharpoons'], ['<->', '\\leftrightarrow'],
    ['->', '\\rightarrow'], ['<-', '\\leftarrow'], ['=', '='], ['+', '+']];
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
      else if (c === '(' || c === ')' || c === '[' || c === ']') out += c;
      else if (/[a-z]/.test(c)) out += '\\mathrm{' + c + '}';
      else out += c;
      k++;
    }
    return out;
  }
  function ceToLatex(src) {
    var parts = String(src).trim().split(/\s+/), out = [];
    for (var p = 0; p < parts.length; p++) {
      var w = parts[p];
      if (!w) continue;
      var arrow = null;
      for (var a = 0; a < CE_ARROWS.length; a++) if (w.indexOf(CE_ARROWS[a][0]) === 0) { arrow = CE_ARROWS[a]; break; }
      if (arrow && (w === arrow[0] || w.charAt(arrow[0].length) === '[')) { out.push(arrow[1]); continue; }   // 화살표 위 글자([…])는 뺀다
      if (w === 'v') { out.push('\\downarrow'); continue; }
      if (w === '^') { out.push('\\uparrow'); continue; }
      out.push(ceSpecies(w));
    }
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

  function latexToHwp(src) {
    // 앱이 넣어 준 매크로 펼치기 (\newcommand · 보관함의 정의 · \si · \dv …) – 한글 수식은 매크로를 모른다
    if (root.FluoriteHwp && typeof root.FluoriteHwp.expand === 'function') { try { src = root.FluoriteHwp.expand(src); } catch (e) { /* 그대로 */ } }
    var s = String(/\\(ce|pu)\b/.test(src) ? expandChem(src) : src).replace(/\r\n|\r|\n/g, ' ');
    var i = 0, depth = 0;
    function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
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
      enter(); var out = '';
      while (i < s.length) {
        if (stop === '}' && at('}')) { i++; leave(); return out; }
        if (stop === ']' && at(']')) { i++; leave(); return out; }
        if (stop === 'right' && commandAt('right')) { leave(); return out; }
        if (stop === 'cell' && (at('&') || at('\\\\') || commandAt('end'))) { leave(); return out; }
        out += atom();
      }
      leave(); if (stop) throw new Error('닫히지 않음: ' + stop); return out;
    }
    function delim() {
      ws(); var c = s.charAt(i++), m;
      if (c === '\\') {
        m = /^[A-Za-z]+/.exec(s.substring(i));
        if (m) { i += m[0].length; c = m[0]; } else c = s.charAt(i++);
        var ds = { '{': 'lbrace', '}': 'rbrace', lbrace: 'lbrace', rbrace: 'rbrace', lvert: '|', rvert: '|', vert: '|', '|': '|',
          lbrack: '[', rbrack: ']', langle: 'langle', rangle: 'rangle' };
        if (own(ds, c)) return ds[c]; throw new Error('지원하지 않는 괄호 ' + c);
      }
      if (c && '()[]|.'.indexOf(c) >= 0) return c;
      throw new Error('지원하지 않는 괄호 ' + c);
    }
    function environment() {
      var name = nameGroup(); if (!own(ENVS, name)) throw new Error('지원하지 않는 환경 ' + name);
      if (name === 'alignedat') { ws(); if (at('{')) { i++; seq('}'); } }
      if (name === 'array') { ws(); if (at('{')) { var cl = s.indexOf('}', i); if (cl < 0) throw new Error('array 열 정의'); i = cl + 1; } }   // 열 정의 {cc|c} 는 버린다
      var rows = [], row = [], c, end, k, cols = -1, uneven = /^(cases|aligned|align\*?|split|alignedat|equation\*?)$/.test(name);
      while (true) {
        c = seq('cell').replace(/^\s+|\s+$/g, ''); row.push(c);
        if (at('&')) { if (/^gather/.test(name)) throw new Error('gather 안의 &'); i++; continue; }
        if (at('\\\\')) {
          i += 2; ws();
          if (at('[')) { var sp = /^\[[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:pt|em|ex|mm|cm|in)\]/.exec(s.substring(i)); if (!sp) throw new Error('줄 간격'); i += sp[0].length; ws(); }
          rows.push(row); row = []; if (commandAt('end')) break; continue;
        }
        if (commandAt('end')) { rows.push(row); break; }
        throw new Error('닫히지 않은 환경 ' + name);
      }
      i += 4; end = nameGroup(); if (end !== name) throw new Error('환경 이름이 맞지 않음 ' + name);
      rows = rows.filter(function (r) { return r.length > 1 || r[0] !== ''; });
      for (k = 0; k < rows.length; k++) {
        if (cols < 0) cols = rows[k].length;
        if (!uneven && rows[k].length !== cols) throw new Error('행렬 열 수가 다름');
        if (name === 'cases' && rows[k].length > 2) throw new Error('cases 열이 너무 많음');
        rows[k] = rows[k].join(' & ');
      }
      if (ENVS[name] === '') { if (rows.length > 1) return ' ' + rows.join(' # ') + ' '; return ' ' + (rows[0] || '') + ' '; }
      return ' ' + ENVS[name] + ' { ' + rows.join(' # ') + ' } ';
    }
    // 글자 그대로: 낱말마다 따옴표로 묶어 명령으로 읽히지 않게 하고, 빈칸은 ~ 로
    function textArg() {
      ws(); if (s.charAt(i) !== '{') throw new Error('\\text 인수');
      i++; var d = 1, j = i;
      while (j < s.length && d) { if (s.charAt(j) === '{') d++; else if (s.charAt(j) === '}') d--; j++; }
      if (d) throw new Error('\\text 가 닫히지 않음');
      var t = s.slice(i, j - 1).replace(/\\([{}%$&#_ ])/g, '$1').replace(/\\[A-Za-z]+\s*/g, '').replace(/"/g, '');
      i = j;
      var words = t.split(/\s+/).filter(Boolean).map(function (w) { return '"' + w + '"'; });
      return ' {rm ' + (words.join(' ~ ') || '~') + '} ';
    }
    function atom() {
      var c = s.charAt(i++), m, n, a, b;
      if (c === '{') return '{' + seq('}') + '}';
      if (c === '}' || c === '$' || c === '&' || c === '#' || c === '%' || c === '"' || c === '`') throw new Error('지원하지 않는 기호 ' + c);
      if (c === '~') return ' ~ ';
      if (c === '^' || c === '_') return ' ' + c + '{' + arg() + '}';
      if (/[A-Za-z]/.test(c)) return ' ' + c + ' ';   // 낱글자: 이어 붙으면 한글이 명령(in, pi …)으로 읽는다
      if (/\s/.test(c)) return ' ';
      // + - = < > 는 띄어 쓴다: 붙이면 +- (±) · -> (→) 처럼 다른 기호로 읽힌다
      if ('+-=<>'.indexOf(c) >= 0) return ' ' + c + ' ';
      if (c !== '\\') return c;
      m = /^[A-Za-z]+/.exec(s.substring(i));
      if (!m) {
        c = s.charAt(i++);
        if (c === ',') return ' ` ';
        if (c === ';' || c === ':' || c === ' ' || c === '>') return ' ~ ';
        if (c === '!') return '';
        if (c === '|') return ' \u2016 ';
        if (c === '{') return ' lbrace '; if (c === '}') return ' rbrace ';
        if (c === '%') return '%';
        if (c === '\\') { if (depth > 1) throw new Error('묶음 안의 줄바꿈'); return ' # '; }
        throw new Error('지원하지 않는 이스케이프 \\' + c);
      }
      n = m[0]; i += n.length; if (own(ALIASES, n)) n = ALIASES[n];
      if (n === 'frac' || n === 'binom') { a = arg(); b = arg(); return '{{' + a + '} ' + (n === 'frac' ? 'over' : 'choose') + ' {' + b + '}}'; }
      if (n === 'sqrt') { ws(); if (at('[')) { i++; a = seq(']'); if (!/\S/.test(a)) throw new Error('빈 거듭제곱근 지수'); return '{root {' + a + '} of {' + arg() + '}}'; } return ' sqrt {' + arg() + '}'; }
      if (n === 'begin') return environment();
      if (n === 'left') { a = delim(); b = seq('right'); i += 6; return ' LEFT ' + a + ' ' + b + ' RIGHT ' + delim() + ' '; }
      if (n === 'right' || n === 'end') throw new Error('짝이 없는 \\' + n);
      if (ACCENT_CMDS.indexOf(' ' + n + ' ') >= 0) return ' ' + n + ' {' + arg() + '}';
      if (n === 'operatorname' || n === 'text' || n === 'textrm' || n === 'mbox' || n === 'textnormal') return textArg();
      if (n === 'textbf') return ' {bold' + textArg() + '} ';
      if (n === 'mathsf' || n === 'mathrm') return ' {rm ' + arg() + ' it} ';
      if (n === 'mathit') return ' {it ' + arg() + '} ';
      if (n === 'mathbf' || n === 'boldsymbol' || n === 'bm') return ' {bold ' + arg() + '} ';
      if (n === 'mathcal' || n === 'mathscr' || n === 'mathfrak') return ' {' + arg() + '} ';
      if (n === 'mathbb') { a = arg().replace(/\s+/g, ''); if (own(BB, a)) return ' ' + BB[a] + ' '; return ' {bold ' + a + '} '; }
      if (n === 'quad') return ' ~ '; if (n === 'qquad') return ' ~~ ';
      if (/^(displaystyle|textstyle|scriptstyle|limits|nolimits|big|Big|bigg|Bigg|bigl|bigr|Bigl|Bigr|biggl|biggr|Biggl|Biggr|middle)$/.test(n)) return ' ';
      if (n === 'lbrace') return ' lbrace '; if (n === 'rbrace') return ' rbrace ';
      if (n === 'lbrack') return '['; if (n === 'rbrack') return ']';
      if (n === 'pmod') return ' ~ ( mod ~ ' + arg() + ' ) ';
      if (n === 'bmod') return ' mod ';
      if (n === 'degree') return ' ^{circ} ';
      // 한글 수식에 꼭 맞는 명령이 없는 것들은 뜻이 남도록 가까운 꼴로 바꾼다
      if (n === 'lfloor') return ' \u230A '; if (n === 'rfloor') return ' \u230B ';
      if (n === 'lceil') return ' \u2308 '; if (n === 'rceil') return ' \u2309 ';
      if (n === 'overbrace' || n === 'underbrace' || n === 'cancel' || n === 'bcancel' || n === 'xcancel' || n === 'boxed' || n === 'phantom') return ' {' + arg() + '} ';   // 뒤의 ^ · _ 는 묶음의 첨자가 된다
      if (n === 'stackrel' || n === 'overset' || n === 'underset') { a = arg(); b = arg(); return ' {' + b + '} ' + (n === 'underset' ? '_' : '^') + '{' + a + '} '; }
      if (n === 'xrightarrow' || n === 'xleftarrow') {
        ws(); var below = ''; if (at('[')) { i++; below = seq(']'); }
        a = arg(); return ' {' + (n === 'xrightarrow' ? '->' : '<-') + '} ' + (below.trim() ? '_{' + below + '} ' : '') + (a.trim() ? '^{' + a + '} ' : '');
      }
      if (n === 'label' || n === 'nonumber' || n === 'notag') { if (n === 'label') textArg(); return ' '; }   // 번호 붙이기용 이름은 감춘다
      if (n === 'tag') { ws(); var star = at('*'); if (star) i++; a = textArg(); return star ? ' ~~ ' + a : ' ~~ ( ' + a + ' ) '; }
      if (n === 'eqref') return ' ( ' + textArg() + ' ) ';
      if (n === 'ref') return textArg();
      if (n === 'color') { textArg(); return ' '; }   // 색은 버리고 글자만 남긴다
      if (n === 'textcolor' || n === 'colorbox') { textArg(); return ' {' + arg() + '} '; }
      if (SIMPLE.indexOf(' ' + n + ' ') >= 0) return ' ' + n + ' ';
      throw new Error('지원하지 않는 명령 \\' + n);
    }
    var result = seq('').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
    if (!result) throw new Error('빈 수식');
    return result;
  }

  /* ------------------------------------------------------------------
   * 2. 수식 상자 크기 (python-hwpx equation/measure.py 를 줄여 옮김, Apache-2.0)
   *    너비는 기본 크기의 em 단위. 한글 2024(Windows)에서 잰 값에 맞춘 것이라 조금 넉넉하다.
   * ------------------------------------------------------------------ */
  var K = {
    DIGIT: 0.48, LOWER: 0.57, UPPER: 0.81, UP_LOWER: 0.54, UP_UPPER: 0.74, GREEK: 0.57, GREEK_UPPER: 0.78, HANGUL: 0.96,
    PUNCT: 0.18, PERCENT: 0.8, COMMA_SPACE: 0.17, BRACKET: 0.35, SQUARE: 0.26, SAFETY: 0.05, BAR: 0.45, PRIME: 0.2,
    OP_GLYPH: 1.03, OP_SPACE: 0.18, FUNCTION_PAD: 0.16, LIMIT_WORD_PAD: 0.32, CALL_GAP: 0.1, ACCENT_PAD: 0.06,
    AFTER_SCRIPT: 0.19, BEFORE_FUNCTION: 0.08, SPACE: 0.52, THIN: 0.15, OTHER: 0.36, SYMBOL: 1.05,
    SCRIPT_SCALE: 0.55, SCRIPT_WIDTH: 0.75, SCRIPT_RAISE: 0.48, SUB_DROP: -0.2,
    FRAC_PAD: 0.25, FRAC_GAP: 0.34, AXIS: 0.37, ROOT_SIGN: 1.21, ROOT_INDEX_ROOM: 0.41, ROOT_TOP: 0.14,
    BIG_OP: 1.24, BIG_OP_H: 1.25, INT_SIGN: 0.88, INT_SPACE: 0.36, INT_H: 2.27, INT_LIMIT_EXTRA: 0.2,
    LIMIT_SCALE: 0.75, LIMIT_WIDTH: 0.67, LIMIT_GAP: 0.035, ACCENT_TOP: 0.25, COL_GAP: 0.2, ROW_GAP: 0.25, LINE_GAP: 0.3,
    ASCENT: 0.85, DESCENT: 0.14, CAP_BASE_SCRIPT: 0.12
  };
  function set(str) { var o = {}; str.split(' ').forEach(function (w) { if (w) o[w] = 1; }); return o; }
  var LETTER_W = { a: 0.48, b: 0.41, c: 0.41, d: 0.55, e: 0.46, f: 0.55, g: 0.40, h: 0.54, i: 0.33, j: 0.40, k: 0.48, l: 0.36, m: 0.82, n: 0.55, o: 0.48, p: 0.48, q: 0.42, r: 0.41, s: 0.46, t: 0.33, u: 0.54, v: 0.48, w: 0.68, x: 0.54, y: 0.48, z: 0.48,
    A: 0.75, B: 0.71, C: 0.74, D: 0.77, E: 0.72, F: 0.66, G: 0.51, H: 0.80, I: 0.39, J: 0.53, K: 0.80, L: 0.45, M: 0.94, N: 0.80, O: 0.78, P: 0.71, Q: 0.78, R: 0.70, S: 0.58, T: 0.79, U: 0.79, V: 0.80, W: 1.02, X: 0.79, Y: 0.80, Z: 0.65 };
  var UPRIGHT_W = { a: 0.48, b: 0.54, c: 0.47, d: 0.54, e: 0.52, f: 0.39, g: 0.54, h: 0.54, i: 0.26, j: 0.25, k: 0.55, l: 0.27, m: 0.82, n: 0.55, o: 0.52, p: 0.54, q: 0.54, r: 0.40, s: 0.46, t: 0.34, u: 0.54, v: 0.54, w: 0.75, x: 0.60, y: 0.54, z: 0.46,
    A: 0.75, B: 0.67, C: 0.61, D: 0.69, E: 0.67, F: 0.61, G: 0.68, H: 0.75, I: 0.33, J: 0.40, K: 0.75, L: 0.61, M: 0.89, N: 0.75, O: 0.68, P: 0.61, Q: 0.68, R: 0.68, S: 0.60, T: 0.74, U: 0.74, V: 0.75, W: 0.96, X: 0.74, Y: 0.75, Z: 0.60 };
  var STRETCHED = { '(': 0.39, ')': 0.39, '[': 0.44, ']': 0.44, '|': 0.44, '{': 0.58, '}': 0.58, lbrace: 0.58, rbrace: 0.58, langle: 0.39, rangle: 0.39, '.': 0 };
  var OP_GLYPHS = { '+': 0.65, '-': 0.69, '=': 0.71, '<': 0.8, '>': 0.8, times: 0.61 };
  var ROOM = {
    '+-': 1.04, '-+': 1.24, times: 1.04, cdot: 1.02, div: 1.04, ast: 1.24, star: 1.24, circ: 1.30, bullet: 1.24, oplus: 0.97, otimes: 0.97, odot: 0.97,
    leq: 1.39, geq: 1.39, neq: 1.24, equiv: 1.24, approx: 1.24, sim: 1.24, simeq: 1.24, cong: 1.24, propto: 0.97, '<<': 0.56, '>>': 0.97,
    IN: 0.97, notin: 1.24, owns: 0.97, subset: 1.39, subseteq: 1.39, supset: 1.39, supseteq: 1.39, SMALLUNION: 0.97, SMALLINTER: 0.97, emptyset: 0.97,
    forall: 0.97, exist: 0.97, lnot: 0.63, wedge: 0.97, vee: 0.97, inf: 0.97, partial: 0.49, nabla: 0.97, angle: 0.97, triangle: 0.97,
    therefore: 0.97, because: 0.97, cdots: 1.39, ldots: 1.39, vdots: 1.39, ddots: 1.39, mapsto: 0.97, uparrow: 0.97, downarrow: 0.97,
    RARROW: 0.97, LARROW: 0.97, LRARROW: 0.97, bot: 0.97, top: 0.97, parallel: 0.49, prec: 0.97, succ: 0.97,
    '->': 0.97, '<-': 0.97, '<->': 0.97, '+': 1.04, '-': 1.04, '=': 1.19, '<': 1.26, '>': 1.26, ':': 0.71,
    ',': 0.36, ';': 0.28, '!': 0.28, '/': 0.49, '|': 0.21, '\u2016': 0.49
  };
  var SIGNS = set('+ - +- -+');
  var GREEK_W = { alpha: 0.61, beta: 0.55, gamma: 0.49, delta: 0.42, epsilon: 0.40, varepsilon: 0.48, zeta: 0.42, eta: 0.48, theta: 0.48, vartheta: 0.61, iota: 0.33, kappa: 0.54, lambda: 0.54, mu: 0.55, nu: 0.49, xi: 0.48, omicron: 0.48, pi: 0.55, varpi: 0.82, rho: 0.49, varrho: 0.27, sigma: 0.55, varsigma: 0.40, tau: 0.43, upsilon: 0.54, phi: 0.55, varphi: 0.61, chi: 0.60, psi: 0.62, omega: 0.61,
    GAMMA: 0.64, DELTA: 0.81, THETA: 0.74, LAMBDA: 0.74, XI: 0.70, PI: 0.83, SIGMA: 0.76, UPSILON: 0.60, PHI: 0.62, PSI: 0.63, OMEGA: 0.75 };
  var FUNCTIONS = set('sin cos tan cot sec csc sinh cosh tanh coth arcsin arccos arctan log ln lg exp det dim gcd mod');
  var LIMIT_WORDS = set('lim max min');
  var BIG_OPS = set('sum prod coprod INTER UNION');
  var INTEGRALS = { int: 1, oint: 1, dint: 2, tint: 3 };
  var ACCENTS = set('bar vec hat tilde dot ddot under check acute grave');
  var MATRICES = { matrix: ['', 0], pmatrix: ['(', 2], bmatrix: ['[', 2], dmatrix: ['|', 2], cases: ['{', 1], eqalign: ['', 0], pile: ['', 0] };
  var RELATIONS = set('= < > + - +- -+ times cdot div leq geq neq approx equiv sim simeq cong propto IN notin owns subset supset subseteq supseteq SMALLINTER SMALLUNION -> <- <-> RARROW LARROW LRARROW << >> circ bullet ast star oplus otimes odot vee wedge therefore because mapsto prec succ');
  var ORDINARY = set('inf angle triangle partial nabla hbar emptyset aleph forall exist lnot cdots ldots vdots ddots dagger');
  var FONT_SWITCHES = set('rm it bold');
  var ATOM_END = set('} & # RIGHT ^ _ over atop choose');

  function Box(w, a, d) { return { w: w, a: a, d: d }; }
  function height(b) { return b.a + b.d; }
  function row(items) { var r = Box(0, K.ASCENT, K.DESCENT); items.forEach(function (b) { r = Box(r.w + b.w, Math.max(r.a, b.a), Math.max(r.d, b.d)); }); return r; }
  function stack(lines, gap) {
    var h = lines.reduce(function (t, l) { return t + height(l); }, 0) + gap * (lines.length - 1);
    return Box(Math.max.apply(null, lines.map(function (l) { return l.w; })), lines[0].a, h - lines[0].a);
  }
  function fraction(n, d) { return Box(Math.max(n.w, d.w) + 2 * K.FRAC_PAD, height(n) + K.FRAC_GAP / 2 + K.AXIS, height(d) + K.FRAC_GAP / 2 - K.AXIS); }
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
      else if (tok === 'over') { var n = items.length ? items.pop() : row([]); items.push(fraction(n, this.operand(depth))); }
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
      if ([null, '}', '&', '#', 'RIGHT', ')', ']', 'over', 'choose'].indexOf(this.peek()) < 0) extra += K.AFTER_SCRIPT;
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
  var TEXT_WIDTH = 42520;          // A4 에서 왼쪽 · 오른쪽 여백 30mm 를 뺀 너비 (HWPUNIT, 1pt = 100)
  var PAGE_HEIGHT = 61000;         // 그림의 가장 큰 높이 – 위아래 여백을 뺀 높이(65762)에서 설명 줄 자리를 남긴다
  var FONT_DOTUM = 0, FONT_BATANG = 1, FONT_MONO = 2;
  var LANGS = ['hangul', 'latin', 'hanja', 'japanese', 'other', 'symbol', 'user'];

  function xmlEsc(s) {
    return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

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
  var CELL = ['0.12 mm', '#000000'];
  var BORDERS = [
    { id: 3, xml: borderFill(3, {}, '#F3F4F6') },                                                   // 코드 블록 바탕
    { id: 4, xml: borderFill(4, { left: CELL, right: CELL, top: CELL, bottom: CELL }) },            // 표 칸
    { id: 5, xml: borderFill(5, { left: CELL, right: CELL, top: CELL, bottom: CELL }, '#EEF0F3') }, // 표 머리 칸
    { id: 6, xml: borderFill(6, { left: ['0.5 mm', '#B8BEC8'] }) },                                 // 인용 왼쪽 막대
    { id: 7, xml: borderFill(7, { bottom: ['0.12 mm', '#9AA0A6'] }) },                              // 가로줄
    { id: 8, xml: borderFill(8, { left: CELL, right: CELL, top: CELL, bottom: CELL }) }             // 표 전체
  ];
  var BF = { code: 3, cell: 4, head: 5, quote: 6, hr: 7, table: 8 };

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

  function Doc(pictures) {
    this.sources = pictures || []; this.bin = []; this.binOf = {};
    this.charPrs = []; this.charKeys = {};
    this.paraPrs = []; this.paraKeys = {};
    this.pid = 1000; this.oid = 1; this.z = 0;
    this.stats = { equations: 0, pictures: 0, missing: 0, failed: [] };
  }
  Doc.prototype.charPr = function (f) {
    var key = JSON.stringify(f);
    if (this.charKeys[key] != null) return this.charKeys[key];
    var id = 7 + this.charPrs.length, font = f.font != null ? f.font : FONT_BATANG;
    var langs = function (v) { return LANGS.map(function (l) { return l + '="' + v + '"'; }).join(' '); };
    var xml = '<hh:charPr id="' + id + '" height="' + (f.size || 1000) + '" textColor="' + (f.color || '#000000') + '" shadeColor="' + (f.shade || 'none') +
      '" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="2">' +
      '<hh:fontRef ' + langs(font) + '/><hh:ratio ' + langs(100) + '/><hh:spacing ' + langs(0) + '/>' +
      '<hh:relSz ' + langs(100) + '/><hh:offset ' + langs(0) + '/>' +
      (f.i ? '<hh:italic/>' : '') + (f.b ? '<hh:bold/>' : '') +
      '<hh:underline type="' + (f.u ? 'BOTTOM' : 'NONE') + '" shape="SOLID" color="' + (f.color || '#000000') + '"/>' +
      '<hh:strikeout shape="' + (f.s ? 'SOLID' : 'NONE') + '" color="#000000"/><hh:outline type="NONE"/>' +
      '<hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/>' +
      (f.sup ? '<hh:supscript/>' : '') + (f.sub ? '<hh:subscript/>' : '') + '</hh:charPr>';
    this.charPrs.push(xml);
    this.charKeys[key] = id;
    return id;
  };
  Doc.prototype.paraPr = function (p) {
    var q = { align: p.align || 'JUSTIFY', left: p.left || 0, intent: p.intent || 0, prev: p.prev || 0, next: p.next || 0, line: p.line || 160,
      border: p.border || 2, connect: p.connect ? 1 : 0, keep: p.keep ? 1 : 0, bl: p.bl || 0 };
    var key = JSON.stringify(q);
    if (this.paraKeys[key] != null) return this.paraKeys[key];
    var id = 20 + this.paraPrs.length;
    var m = function (k, v) { return '<hc:' + k + ' value="' + v + '" unit="HWPUNIT"/>'; };
    // 한글이 만든 파일처럼 기본(hp:default) 쪽 여백은 두 배로 적는다
    var margin = function (f) { return '<hh:margin>' + m('intent', q.intent * f) + m('left', q.left * f) + m('right', 0) + m('prev', q.prev * f) + m('next', q.next * f) + '</hh:margin><hh:lineSpacing type="PERCENT" value="' + q.line + '" unit="HWPUNIT"/>'; };
    this.paraPrs.push('<hh:paraPr id="' + id + '" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0" textDir="LTR">' +
      '<hh:align horizontal="' + q.align + '" vertical="BASELINE"/><hh:heading type="NONE" idRef="0" level="0"/>' +
      '<hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="KEEP_WORD" widowOrphan="0" keepWithNext="' + q.keep + '" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/>' +
      '<hh:autoSpacing eAsianEng="0" eAsianNum="0"/><hp:switch><hp:case hp:required-namespace="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar">' + margin(1) +
      '</hp:case><hp:default>' + margin(2) + '</hp:default></hp:switch>' +
      '<hh:border borderFillIDRef="' + q.border + '" offsetLeft="' + q.bl + '" offsetRight="0" offsetTop="0" offsetBottom="0" connect="' + q.connect + '" ignoreMargin="0"/></hh:paraPr>');
    this.paraKeys[key] = id;
    return id;
  };
  Doc.prototype.equation = function (tex, display, size, color) {
    var script;
    try { script = latexToHwp(tex); } catch (e) { this.stats.failed.push(tex); return null; }
    this.stats.equations++;
    var unit = size || 1000, sz = measure(script, unit);
    return '<hp:equation id="' + (this.oid++) + '" zOrder="' + (this.z++) + '" numberingType="EQUATION" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None"' +
      ' version="Equation Version 60" baseLine="' + sz.baseLine + '" textColor="' + (color || '#000000') + '" baseUnit="' + unit + '" lineMode="CHAR" font="HancomEQN">' +
      '<hp:sz width="' + sz.width + '" widthRelTo="ABSOLUTE" height="' + sz.height + '" heightRelTo="ABSOLUTE" protect="0"/>' +
      '<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="PARA" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>' +
      '<hp:outMargin left="56" right="56" top="0" bottom="0"/><hp:shapeComment>수식입니다.</hp:shapeComment><hp:script>' + xmlEsc(script) + '</hp:script></hp:equation>';
  };
  // <img data-pic="번호" width height> → 문서에 넣을 그림과 크기(px). 같은 그림은 한 번만 넣는다
  Doc.prototype.picture = function (el) {
    var key = el.getAttribute('data-pic'), src = key != null && this.sources[+key];
    if (!src) return null;
    if (!this.binOf[key]) { this.binOf[key] = 'image' + (this.bin.length + 1); this.bin.push({ id: this.binOf[key], ext: src.ext, data: src.data }); }
    var w = parseFloat(el.getAttribute('width')), h = parseFloat(el.getAttribute('height'));
    if (!(w > 0)) w = h > 0 ? h * src.w / src.h : src.w;
    if (!(h > 0)) h = w * src.h / src.w;
    return { id: this.binOf[key], w: w, h: h };
  };
  // 그림 개체 (글자처럼). 한글이 저장한 문서의 차례와 값을 따른다. room: 넣을 수 있는 너비 – 넘치면 비율대로 줄인다
  Doc.prototype.pictureXml = function (pic, room) {
    var w = pic.w * 75, h = pic.h * 75, k = Math.min(1, Math.max(room, 1500) / w, PAGE_HEIGHT / h);      // 1px = 1/96 인치 = 75 HWPUNIT
    w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k));
    var id = this.oid++, size = 'width="' + w + '" height="' + h + '"';
    var matrix = function (t) { return '<hc:' + t + ' e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/>'; };
    this.stats.pictures++;
    return '<hp:pic id="' + id + '" zOrder="' + (this.z++) + '" numberingType="PICTURE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" href="" groupLevel="0" instid="' + id + '" reverse="0">' +
      '<hp:offset x="0" y="0"/><hp:orgSz ' + size + '/><hp:curSz ' + size + '/><hp:flip horizontal="0" vertical="0"/>' +
      '<hp:rotationInfo angle="0" centerX="' + Math.floor(w / 2) + '" centerY="' + Math.floor(h / 2) + '" rotateimage="1"/>' +
      '<hp:renderingInfo>' + matrix('transMatrix') + matrix('scaMatrix') + matrix('rotMatrix') + '</hp:renderingInfo>' +
      '<hp:imgRect><hc:pt0 x="0" y="0"/><hc:pt1 x="' + w + '" y="0"/><hc:pt2 x="' + w + '" y="' + h + '"/><hc:pt3 x="0" y="' + h + '"/></hp:imgRect>' +
      '<hp:imgClip left="0" right="' + w + '" top="0" bottom="' + h + '"/><hp:inMargin left="0" right="0" top="0" bottom="0"/>' +
      '<hp:imgDim dimwidth="' + w + '" dimheight="' + h + '"/><hc:img binaryItemIDRef="' + pic.id + '" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/><hp:effects/>' +
      '<hp:sz width="' + w + '" widthRelTo="ABSOLUTE" height="' + h + '" heightRelTo="ABSOLUTE" protect="0"/>' +
      '<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>' +
      '<hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:shapeComment>그림입니다.</hp:shapeComment></hp:pic>';
  };
  Doc.prototype.header = function (skel) {
    var h = skel.header;
    // 고정폭 글꼴(id 2)을 언어마다 덧붙인다
    h = h.replace(/<hh:fontface lang="(\w+)" fontCnt="(\d+)">([\s\S]*?)<\/hh:fontface>/g, function (all, lang, cnt, body) {
      var face = lang === 'LATIN' ? 'Consolas' : '굴림체';
      return '<hh:fontface lang="' + lang + '" fontCnt="' + (+cnt + 1) + '">' + body +
        '<hh:font id="' + cnt + '" face="' + face + '" type="TTF" isEmbedded="0"><hh:typeInfo familyType="FCAT_GOTHIC" weight="5" proportion="0" contrast="0" strokeVariation="0" armStyle="0" letterform="0" midline="0" xHeight="0"/></hh:font></hh:fontface>';
    });
    var add = function (src, tag, list) {
      var re = new RegExp('<hh:' + tag + ' itemCnt="(\\d+)">([\\s\\S]*?)</hh:' + tag + '>');
      return src.replace(re, function (all, n, body) { return '<hh:' + tag + ' itemCnt="' + (+n + list.length) + '">' + body + list.join('') + '</hh:' + tag + '>'; });
    };
    h = add(h, 'borderFills', BORDERS.map(function (b) { return b.xml; }));
    h = add(h, 'charProperties', this.charPrs);
    h = add(h, 'paraProperties', this.paraPrs);
    return h;
  };

  // 글자 모양 (HWPUNIT 크기, 글꼴, 굵게 …)
  var BASE = { size: 1000 };
  var HEADINGS = { H1: [1800, 1400, 600], H2: [1500, 1200, 500], H3: [1300, 1000, 400], H4: [1150, 800, 300], H5: [1050, 600, 200], H6: [1000, 600, 200] };
  var BLOCK_TAGS = set('P DIV H1 H2 H3 H4 H5 H6 UL OL LI BLOCKQUOTE PRE TABLE HR SECTION ARTICLE HEADER FOOTER ASIDE NAV FIGURE FIGCAPTION DETAILS SUMMARY DL DT DD MAIN THEAD TBODY TFOOT TR TD TH');
  var SKIP = set('SCRIPT STYLE SVG BUTTON TEMPLATE IFRAME');

  function Builder(doc) { this.doc = doc; this.paras = []; this.buf = []; }
  Builder.prototype = {
    fmtWith: function (f, extra) { var o = {}, k; for (k in f) o[k] = f[k]; for (k in extra) o[k] = extra[k]; return o; },
    // 한 덩어리 블록 안의 글자 · 수식 모으기
    inline: function (node, ctx, f) {
      var self = this;
      if (node.nodeType === 3) {
        var t = ctx.pre ? node.nodeValue : node.nodeValue.replace(/[\t\n\r ]+/g, ' ');
        if (t) this.buf.push({ t: 'text', s: t, f: f });
        return;
      }
      if (node.nodeType !== 1) return;
      var el = node, tag = el.tagName, cls = el.classList;
      if (SKIP[tag] || cls.contains('fl-code-copy') || cls.contains('block-id') || cls.contains('callout-icon') || el.getAttribute('aria-hidden') === 'true' && !cls.contains('katex-html')) return;
      if (cls.contains('math')) {
        var ann = el.querySelector('annotation[encoding="application/x-tex"]'), srcEl = el.querySelector('.math-source');
        var tex = ann ? ann.textContent : srcEl ? srcEl.textContent : el.textContent;
        this.buf.push({ t: 'eq', tex: tex, display: cls.contains('math-display') || cls.contains('math-block'), f: f });
        return;
      }
      if (cls.contains('katex')) {
        var a2 = el.querySelector('annotation[encoding="application/x-tex"]');
        this.buf.push({ t: 'eq', tex: a2 ? a2.textContent : el.textContent, display: false, f: f });
        return;
      }
      if (tag === 'BR') { this.buf.push({ t: 'br' }); return; }
      if (tag === 'AUDIO' || tag === 'VIDEO') { var mt = (el.getAttribute('title') || '').split('/').pop(); this.buf.push({ t: 'text', s: '[' + (tag === 'AUDIO' ? '소리' : '영상') + (mt ? ': ' + mt : '') + ']', f: this.fmtWith(f, { color: '#6B7280' }) }); return; }
      // 설명이 달린 그림은 가운데에, 설명은 그 아랫줄에
      if (cls.contains('fl-figure')) {
        var im = el.querySelector('img'), cap = el.querySelector('.fl-figcaption'), fp = im && this.doc.picture(im);
        if (fp) { this.buf.push({ t: 'pic', pic: fp, own: true, cap: cap ? cap.textContent.trim() : '', f: f }); return; }
      }
      if (tag === 'IMG') {
        var pic = this.doc.picture(el), alt = el.getAttribute('alt');
        if (pic) { this.buf.push({ t: 'pic', pic: pic, f: f }); return; }
        this.doc.stats.missing++;
        this.buf.push({ t: 'text', s: '[그림' + (alt ? ': ' + alt : '') + ']', f: this.fmtWith(f, { color: '#6B7280' }) });
        return;
      }
      if (tag === 'INPUT' && el.type === 'checkbox') { this.buf.push({ t: 'text', s: el.checked ? '☑ ' : '☐ ', f: f }); return; }
      var g = f;
      if (tag === 'STRONG' || tag === 'B') g = this.fmtWith(f, { b: 1 });
      else if (tag === 'EM' || tag === 'I' || tag === 'CITE') g = this.fmtWith(f, { i: 1 });
      else if (tag === 'U' || tag === 'INS') g = this.fmtWith(f, { u: 1 });
      else if (tag === 'S' || tag === 'DEL' || tag === 'STRIKE') g = this.fmtWith(f, { s: 1 });
      else if (tag === 'SUP') g = this.fmtWith(f, { sup: 1 });
      else if (tag === 'SUB') g = this.fmtWith(f, { sub: 1 });
      else if (tag === 'CODE' || tag === 'KBD' || tag === 'SAMP') g = ctx.pre ? f : this.fmtWith(f, { font: FONT_MONO, shade: '#ECEEF1', size: Math.round((f.size || 1000) * 0.95) });
      else if (tag === 'MARK') g = this.fmtWith(f, { shade: markColor(el) });
      else if (tag === 'A') g = this.fmtWith(f, { color: '#1D4ED8', u: 1 });
      if (tag === 'RT' || tag === 'RP') return;
      if (tag === 'RUBY') {
        // 바탕(읽기) – 위아래 루비({東京|とう|きょう||Tō|kyō})는 안쪽 루비마다 아래 읽기를 바로 붙인다: 東(とう)(Tō)京(きょう)(kyō)
        var rest = [], prevRuby = false;
        Array.prototype.forEach.call(el.childNodes, function (c) {
          if (c.tagName === 'RP') return;
          if (c.tagName === 'RT') { if (prevRuby) self.buf.push({ t: 'text', s: '(' + c.textContent + ')', f: g }); else rest.push(c.textContent); prevRuby = false; return; }
          self.inline(c, ctx, g);
          prevRuby = c.tagName === 'RUBY';
        });
        // 글자마다 읽기는 이어 붙인다 (螢石(형석)), 로마자는 띄운다 (Tō kyō)
        if (rest.length) this.buf.push({ t: 'text', s: '(' + rest.join(rest.every(function (x) { return /^[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+$/.test(x); }) ? '' : ' ') + ')', f: g });
        return;
      }
      Array.prototype.forEach.call(el.childNodes, function (c) {
        if (c.nodeType === 1 && BLOCK_TAGS[c.tagName]) self.block(c, ctx, g);
        else self.inline(c, ctx, g);
      });
    },
    // 모은 글을 문단으로 내보낸다 (가운데 수식은 따로 한 문단)
    flush: function (ctx) {
      var items = this.buf; this.buf = [];
      var parts = [], cur = [];
      items.forEach(function (it) { if (it.own || it.t === 'eq' && it.display) { parts.push(cur); parts.push([it]); cur = []; } else cur.push(it); });
      parts.push(cur);
      var self = this;
      // 줄바꿈 앞뒤의 빈칸은 화면에서처럼 없앤다 (<br> 뒤의 줄 끝이 빈칸이 되어 둘째 줄이 한 칸 밀려 있었다)
      var trim = function (p, k, step) { for (k += step; p[k] && p[k].t === 'text'; k += step) { p[k].s = p[k].s.replace(step > 0 ? /^ +/ : / +$/, ''); if (p[k].s) break; } };
      parts.forEach(function (p, at) {
        if (!ctx.pre) p.forEach(function (it, k) { if (it.t === 'br') { trim(p, k, 1); trim(p, k, -1); } });
        p = p.filter(function (it) { return it.t !== 'text' || it.s; });
        // 따로 문단이 된 수식 · 그림 옆의 줄바꿈은 빈 줄이 되므로 뺀다
        while (at > 0 && p.length && p[0].t === 'br') p.shift();
        while (at < parts.length - 1 && p.length && p[p.length - 1].t === 'br') p.pop();
        // 앞뒤 빈칸 정리
        while (p.length && p[0].t === 'text' && !ctx.pre && !(p[0].s = p[0].s.replace(/^ +/, ''))) p.shift();
        while (p.length && p[p.length - 1].t === 'text' && !ctx.pre && !(p[p.length - 1].s = p[p.length - 1].s.replace(/ +$/, ''))) p.pop();
        if (!p.length) return;
        if (p[0].own) { self.figure(ctx, p[0]); return; }
        var display = p.length === 1 && p[0].t === 'eq' && p[0].display;
        self.para(ctx, p, display);
      });
    },
    figure: function (ctx, it) {
      // 목록 안에서는 글머리와 떨어지지 않게 왼쪽에
      var cp = ctx.para || {}, look = function (next, line) { return { align: ctx.level ? 'LEFT' : 'CENTER', left: ctx.left, next: next, line: line, keep: next < 400 ? 1 : 0, border: cp.border, connect: cp.connect, bl: cp.bl }; };
      var cf = this.fmtWith(ctx.fmt, { size: 900, color: '#4B5563' }), pc = this.child(ctx, { para: look(it.cap ? 100 : 400, ctx.line) });
      if (ctx.prefix && cp.intent) pc.para.intent = cp.intent;
      this.para(pc, [it]); ctx.prefix = null;
      if (it.cap) this.para(this.child(ctx, { prefix: null, fmt: cf, para: look(400, 140) }), [{ t: 'text', s: it.cap, f: cf }]);
    },
    para: function (ctx, items, display) {
      var doc = this.doc, room = (ctx.width || TEXT_WIDTH) - ctx.left;
      var cp = ctx.para || {};
      var pp = display ? doc.paraPr({ align: 'CENTER', left: ctx.left, prev: 200, next: 400, line: ctx.line, border: cp.border, connect: cp.connect, bl: cp.bl }) : doc.paraPr(ctx.para || { left: ctx.left, next: 400, line: 160 });
      var runs = [];
      if (ctx.prefix) { runs.push({ t: 'text', s: ctx.prefix, f: ctx.prefixFmt || ctx.fmt }); ctx.prefix = null; }
      items.forEach(function (it) { runs.push(it); });
      var xml = '', last = null, text = '';
      var close = function () { if (last != null) { xml += '<hp:run charPrIDRef="' + last + '"><hp:t>' + text + '</hp:t></hp:run>'; last = null; text = ''; } };
      runs.forEach(function (it) {
        if (it.t === 'text') {
          var id = doc.charPr(it.f);
          if (id !== last) { close(); last = id; }
          text += xmlEsc(it.s);
        } else if (it.t === 'br') {
          if (last == null) last = doc.charPr(ctx.fmt);
          text += '<hp:lineBreak/>';
        } else if (it.t === 'pic') {
          close();
          xml += '<hp:run charPrIDRef="' + doc.charPr(it.f || ctx.fmt) + '">' + doc.pictureXml(it.pic, room) + '<hp:t/></hp:run>';
        } else if (it.t === 'eq') {
          var f = it.f || ctx.fmt, eq = doc.equation(it.tex, it.display, f.size || 1000, f.color);
          if (eq) { close(); xml += '<hp:run charPrIDRef="' + doc.charPr(f) + '">' + eq + '</hp:run>'; } else {
            var fid = doc.charPr({ font: FONT_MONO, size: f.size || 1000, color: '#B45309' });
            if (fid !== last) { close(); last = fid; }
            text += xmlEsc(it.display ? '$$' + it.tex + '$$' : '$' + it.tex + '$');
          }
        }
      });
      close();
      this.paras.push({ pp: pp, xml: xml });
    },
    raw: function (pp, xml) { this.paras.push({ pp: pp, xml: xml }); },
    blocks: function (el, ctx) {
      var self = this;
      Array.prototype.forEach.call(el.childNodes, function (c) {
        if (c.nodeType === 1 && BLOCK_TAGS[c.tagName]) { self.flush(ctx); self.block(c, ctx, ctx.fmt); } else self.inline(c, ctx, ctx.fmt);
      });
      this.flush(ctx);
    },
    child: function (ctx, extra) { var o = {}, k; for (k in ctx) o[k] = ctx[k]; for (k in extra) o[k] = extra[k]; return o; },
    block: function (el, ctx, f) {
      var tag = el.tagName, cls = el.classList, self = this, doc = this.doc;
      this.flush(ctx);
      if (SKIP[tag]) return;
      if (HEADINGS[tag]) {
        var h = HEADINGS[tag], hf = { size: h[0], b: 1, font: FONT_DOTUM, color: tag === 'H1' || tag === 'H2' ? '#111827' : '#1F2937' };
        this.blocks(el, this.child(ctx, { fmt: hf, para: { left: ctx.left, prev: h[1], next: h[2], line: 150, keep: 1, align: 'LEFT' } }));
        return;
      }
      if (cls.contains('math') && (cls.contains('math-block') || cls.contains('math-display'))) { this.inline(el, ctx, f); this.flush(ctx); return; }
      if (tag === 'HR') { this.raw(doc.paraPr({ left: ctx.left, prev: 200, next: 400, border: BF.hr, line: 100 }), '<hp:run charPrIDRef="' + doc.charPr({ size: 500 }) + '"><hp:t/></hp:run>'); return; }
      if (tag === 'PRE' || cls.contains('fl-code')) { this.code(el, ctx); return; }
      if (tag === 'TABLE') { this.table(el, ctx); return; }
      if (tag === 'UL' || tag === 'OL') { this.list(el, ctx); return; }
      if (tag === 'BLOCKQUOTE') { this.blocks(el, this.quote(ctx)); return; }
      if (cls.contains('callout')) {
        var color = (el.getAttribute('style') || '').match(/--callout-color:\s*([\d\s,]+)/);
        var rgb = color ? '#' + color[1].split(',').map(function (x) { return (+x).toString(16).padStart(2, '0'); }).join('') : '#2563EB';
        var qc = this.quote(ctx);
        var title = el.querySelector('.callout-title');
        if (title) this.blocks(title, this.child(qc, { fmt: { size: 1000, b: 1, color: rgb, font: FONT_DOTUM } }));
        var content = el.querySelector('.callout-content');
        if (content) this.blocks(content, qc);
        return;
      }
      if (tag === 'DETAILS') {
        Array.prototype.forEach.call(el.children, function (c) {
          if (c.tagName === 'SUMMARY') self.blocks(c, self.child(ctx, { fmt: self.fmtWith(ctx.fmt, { b: 1 }) })); else self.block(c, ctx, f);
        });
        return;
      }
      if (tag === 'DT') { this.blocks(el, this.child(ctx, { fmt: this.fmtWith(ctx.fmt, { b: 1 }), para: { left: ctx.left, next: 100 } })); return; }
      if (tag === 'DD') { this.blocks(el, this.child(ctx, { left: ctx.left + 1200, para: { left: ctx.left + 1200, next: 300 } })); return; }
      if (tag === 'P' || tag === 'FIGCAPTION') { this.blocks(el, ctx); return; }
      if (tag === 'LI') { this.blocks(el, ctx); return; }
      this.blocks(el, ctx);
    },
    quote: function (ctx) {
      var left = ctx.left + 800;
      return this.child(ctx, { left: left, fmt: this.fmtWith(ctx.fmt, { color: '#4B5563' }), para: { left: left, next: 200, border: BF.quote, connect: 1, bl: 400, line: ctx.line } });
    },
    list: function (el, ctx) {
      var ordered = el.tagName === 'OL', n = ordered ? +(el.getAttribute('start') || 1) : 0, self = this;
      var level = (ctx.level || 0) + 1, bullets = ['•', '◦', '▪'];
      Array.prototype.forEach.call(el.children, function (li) {
        if (li.tagName !== 'LI') return;
        var task = li.classList.contains('task-list-item') || !!li.querySelector(':scope > input[type=checkbox], :scope > p > input[type=checkbox]');
        var prefix = task ? '' : ordered ? (n++) + '. ' : bullets[(level - 1) % 3] + ' ';
        var hang = ordered ? 1300 : 900, left = ctx.left + hang;
        var c = self.child(ctx, { level: level, left: left, prefix: prefix, prefixFmt: ctx.fmt, para: { left: left, intent: task ? 0 : -hang, next: 150, line: ctx.line, border: ctx.para && ctx.para.border, connect: ctx.para && ctx.para.connect, bl: ctx.para && ctx.para.bl } });
        // 둘째 문단부터는 내어쓰기 없이 글머리 너비만큼 들여 쓴다
        if (!prefix) c.prefix = null;
        var cont = self.child(c, { prefix: null, para: self.fmtWith(c.para, { intent: 0 }) });
        var cur = function () { return c.prefix != null ? c : cont; };
        Array.prototype.forEach.call(li.childNodes, function (k) {
          if (k.nodeType === 1 && BLOCK_TAGS[k.tagName]) {
            self.flush(cur());
            if (k.tagName === 'P' && cur() === c) { self.blocks(k, c); return; }
            if (cur() === c) self.para(c, []);   // 글머리만 있는 첫 줄
            self.block(k, cont, cont.fmt);
          } else self.inline(k, cur(), ctx.fmt);
        });
        self.flush(cur());
        if (c.prefix != null) self.para(c, []);  // 빈 항목
      });
    },
    code: function (el, ctx) {
      var pre = el.tagName === 'PRE' ? el : el.querySelector('pre');
      var label = el.querySelector && el.querySelector('.fl-code-lang');
      var doc = this.doc, left = ctx.left + 300;
      var pp = doc.paraPr({ left: left, line: 130, border: BF.code, connect: 1, bl: 300, align: 'LEFT' });
      if (label) this.raw(doc.paraPr({ left: left, line: 130, border: BF.code, connect: 1, bl: 300, align: 'LEFT' }), '<hp:run charPrIDRef="' + doc.charPr({ size: 850, color: '#6B7280', font: FONT_DOTUM }) + '"><hp:t>' + xmlEsc(label.textContent) + '</hp:t></hp:run>');
      var cf = doc.charPr({ font: FONT_MONO, size: 900, color: '#1F2937' });
      var lines = (pre ? pre.textContent : el.textContent).replace(/\n$/, '').split('\n');
      var self = this;
      lines.forEach(function (line) { self.raw(pp, '<hp:run charPrIDRef="' + cf + '">' + (line ? '<hp:t>' + xmlEsc(line.replace(/\t/g, '    ')) + '</hp:t>' : '<hp:t/>') + '</hp:run>'); });
      // 코드 블록 뒤 간격
      this.raw(doc.paraPr({ left: ctx.left, line: 100 }), '<hp:run charPrIDRef="' + doc.charPr({ size: 500 }) + '"><hp:t/></hp:run>');
    },
    table: function (el, ctx) {
      var doc = this.doc, self = this;
      var rows = Array.prototype.filter.call(el.querySelectorAll('tr'), function (tr) { return tr.closest('table') === el; });
      if (!rows.length) return;
      var cols = Math.max.apply(null, rows.map(function (tr) { return tr.children.length; }));
      var width = TEXT_WIDTH - ctx.left, cw = Math.floor(width / cols), rowH = 1000;
      var headRows = el.querySelector(':scope > thead') ? el.querySelectorAll(':scope > thead > tr').length : 0;
      var body = '';
      rows.forEach(function (tr, r) {
        body += '<hp:tr>';
        for (var c = 0; c < cols; c++) {
          var td = tr.children[c], isHead = !!td && td.tagName === 'TH';
          var align = td && (td.getAttribute('style') || '').match(/text-align:\s*(left|center|right)/);
          var sub = new Builder(doc);
          var cctx = { left: 0, width: cw - 1020, fmt: isHead ? { b: 1, size: 950 } : { size: 950 }, line: 140,
            para: { left: 0, next: 0, line: 140, align: align ? align[1].toUpperCase() : (isHead ? 'CENTER' : 'LEFT') } };
          if (td) sub.blocks(td, cctx);
          var ps = sub.paras.length ? sub.paras : [{ pp: doc.paraPr(cctx.para), xml: '<hp:run charPrIDRef="' + doc.charPr(cctx.fmt) + '"><hp:t/></hp:run>' }];
          body += '<hp:tc name="" header="' + (isHead ? 1 : 0) + '" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="' + (isHead ? BF.head : BF.cell) + '">' +
            '<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">' +
            ps.map(function (p) { return self.pXml(p); }).join('') + '</hp:subList>' +
            '<hp:cellAddr colAddr="' + c + '" rowAddr="' + r + '"/><hp:cellSpan colSpan="1" rowSpan="1"/><hp:cellSz width="' + cw + '" height="' + rowH + '"/>' +
            '<hp:cellMargin left="510" right="510" top="141" bottom="141"/></hp:tc>';
        }
        body += '</hp:tr>';
      });
      var tbl = '<hp:tbl id="' + (doc.oid++) + '" zOrder="' + (doc.z++) + '" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="' + (headRows ? 1 : 0) + '" rowCnt="' + rows.length + '" colCnt="' + cols + '" cellSpacing="0" borderFillIDRef="' + BF.table + '" noAdjust="0">' +
        '<hp:sz width="' + cw * cols + '" widthRelTo="ABSOLUTE" height="' + rowH * rows.length + '" heightRelTo="ABSOLUTE" protect="0"/>' +
        '<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>' +
        '<hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:inMargin left="510" right="510" top="141" bottom="141"/>' + body + '</hp:tbl>';
      this.raw(doc.paraPr({ left: ctx.left, next: 400, align: 'LEFT' }), '<hp:run charPrIDRef="' + doc.charPr(BASE) + '">' + tbl + '<hp:t/></hp:run>');
    },
    pXml: function (p, first) {
      return '<hp:p id="' + (this.doc.pid++) + '" paraPrIDRef="' + p.pp + '" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">' +
        (first || '') + (p.xml || '<hp:run charPrIDRef="' + this.doc.charPr(BASE) + '"><hp:t/></hp:run>') + '</hp:p>';
    }
  };
  function markColor(m) {
    var hl = { yellow: '#FFF3A3', green: '#C9F2D4', blue: '#CFE3FF', red: '#FFD0D0', pink: '#FFD6EC', purple: '#E6D9FF', orange: '#FFE0B8', cyan: '#C8F1F6' };
    var name = (m.className.match(/hl-(\w+)/) || [])[1];
    if (name && hl[name]) return hl[name];
    var c = (m.getAttribute('style') || '').match(/--hl-rgb:\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
    if (c) return '#' + [c[1], c[2], c[3]].map(function (v) { return Math.round(+v * 0.45 + 255 * 0.55).toString(16).padStart(2, '0'); }).join('');
    return '#FFF3A3';
  }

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
    var doc = new Doc(opts.pictures), b = new Builder(doc);
    var tpl = document.createElement('template');
    tpl.innerHTML = html;
    var ctx = { left: 0, fmt: BASE, line: 160, para: { left: 0, next: 400, line: 160 } };
    if (opts.title) b.raw(doc.paraPr({ align: 'LEFT', next: 600, line: 150, keep: 1 }), '<hp:run charPrIDRef="' + doc.charPr({ size: 2000, b: 1, font: FONT_DOTUM, color: '#111827' }) + '"><hp:t>' + xmlEsc(opts.title) + '</hp:t></hp:run>');
    b.blocks(tpl.content, ctx);
    if (!b.paras.length) b.raw(doc.paraPr({}), '');
    // 첫 문단에 구역 설정(용지 · 여백)을 넣는다
    var sec = skel.secOpen + b.paras.map(function (p, k) { return b.pXml(p, k === 0 ? '<hp:run charPrIDRef="0">' + skel.secPr + '</hp:run>' : ''); }).join('') + '</hs:sec>';
    var header = doc.header(skel);
    var plain = tpl.content.textContent.replace(/\s+/g, ' ').trim().slice(0, 1000);
    var stamp = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    var hpf = skel.hpf.replace('<opf:title/>', '<opf:title>' + xmlEsc(opts.title || '') + '</opf:title>')
      .replace(/synthetic-fixture-author/g, 'Fluorite').replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ/g, stamp)
      .replace(/<opf:meta name="date" content="text">[^<]*<\/opf:meta>/, '<opf:meta name="date" content="text">' + stamp + '</opf:meta>');
    hpf = hpf.replace('<opf:item id="section0"', doc.bin.map(function (x) {
      return '<opf:item id="' + x.id + '" href="BinData/' + x.id + '.' + x.ext + '" media-type="image/' + (x.ext === 'jpg' ? 'jpeg' : x.ext) + '" isEmbeded="1"/>';
    }).join('') + '<opf:item id="section0"');
    var bytes = zip([
      { name: 'mimetype', data: 'application/hwp+zip' },
      { name: 'version.xml', data: skel.version },
      { name: 'Contents/header.xml', data: header }
    ].concat(doc.bin.map(function (x) { return { name: 'BinData/' + x.id + '.' + x.ext, data: x.data }; }), [
      { name: 'Contents/section0.xml', data: sec },
      { name: 'Preview/PrvText.txt', data: plain },
      { name: 'settings.xml', data: XML_HEAD + '<ha:HWPApplicationSetting xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0"><ha:CaretPosition listIDRef="0" paraIDRef="0" pos="0"/></ha:HWPApplicationSetting>' },
      { name: 'META-INF/container.rdf', data: XML_HEAD + '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about=""><ns0:hasPart xmlns:ns0="http://www.hancom.co.kr/hwpml/2016/meta/pkg#" rdf:resource="Contents/header.xml"/></rdf:Description><rdf:Description rdf:about="Contents/header.xml"><rdf:type rdf:resource="http://www.hancom.co.kr/hwpml/2016/meta/pkg#HeaderFile"/></rdf:Description><rdf:Description rdf:about=""><ns0:hasPart xmlns:ns0="http://www.hancom.co.kr/hwpml/2016/meta/pkg#" rdf:resource="Contents/section0.xml"/></rdf:Description><rdf:Description rdf:about="Contents/section0.xml"><rdf:type rdf:resource="http://www.hancom.co.kr/hwpml/2016/meta/pkg#SectionFile"/></rdf:Description><rdf:Description rdf:about=""><rdf:type rdf:resource="http://www.hancom.co.kr/hwpml/2016/meta/pkg#Document"/></rdf:Description></rdf:RDF>' },
      { name: 'Contents/content.hpf', data: hpf },
      { name: 'META-INF/container.xml', data: XML_HEAD + '<ocf:container xmlns:ocf="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf"><ocf:rootfiles><ocf:rootfile full-path="Contents/content.hpf" media-type="application/hwpml-package+xml"/><ocf:rootfile full-path="Preview/PrvText.txt" media-type="text/plain"/><ocf:rootfile full-path="META-INF/container.rdf" media-type="application/rdf+xml"/></ocf:rootfiles></ocf:container>' },
      { name: 'META-INF/manifest.xml', data: XML_HEAD + '<odf:manifest xmlns:odf="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>' }
    ]));
    return { bytes: bytes, equations: doc.stats.equations, pictures: doc.stats.pictures, missing: doc.stats.missing, failed: doc.stats.failed };
  }

  root.FluoriteHwp = { puToLatex: puToLatex, pictureInfo: pictureInfo, latexToHwp: latexToHwp, expandChem: expandChem, measure: measure, build: build, zip: zip, NS: NS };
})(typeof window !== 'undefined' ? window : this);
