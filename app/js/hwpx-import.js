/* ==========================================================================
 * Fluorite – 한글 문서(.hwpx) 가져오기
 *
 *   FluoriteHwpxImport.hwpToLatex(script)          한글 수식 편집기 스크립트 → LaTeX
 *   FluoriteHwpxImport.toMarkdown(entries, opts)   ZIP 항목 [{ name, data }] → { markdown, images, stats }
 *       opts.imageName(i, ext) → 노트에 적을 그림 경로 (앱이 첨부 폴더에 저장한다)
 *       opts.pictureInfo(data) → { w, h } 그림의 본래 크기. 있으면 문서에서 줄이거나 늘려 놓은 그림에 너비를 적는다
 *       opts.title             문서 맨 앞의 제목이 이것과 같으면 뺀다 (노트 이름이 이미 보이므로)
 *
 *   한글 문서의 문단 · 글자 모양을 마크다운으로 옮긴다.
 *   - 제목: 개요 문단(개요 1~7 스타일 · 개요 번호), 또는 본문보다 크고 굵은 한 줄
 *   - 목록: 글머리표 · 번호 문단, “• ◦ ▪ ‐ - · 1. 가. ☐” 로 시작하는 문단 (들여쓰기로 겹침, 항목 안의 문단 · 표 · 코드도)
 *   - 글자: 굵게 · 기울임 · 밑줄 · 취소선 · 위/아래 첨자 · 형광(음영) · 고정폭 글꼴은 코드
 *   - 표(합친 칸은 빈칸으로), 수식 → $LaTeX$ (번호가 달린 것은 \tag), 그림 → ![[그림]], 각주 · 미주 → [^1], 링크, 덧말 → {바탕|읽기}
 *   - 왼쪽 선만 있는 문단 · 글상자처럼 쓴 한 칸 표 → 인용(>) · 콜아웃
 *   .hwp(옛 형식)는 한글에서 “다른 이름으로 저장 → HWPX” 한 뒤 가져온다.
 * ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FluoriteHwpxImport = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- 한글 수식 → LaTeX ---------- */
  function table(text) { var o = {}; text.split(' ').forEach(function (w, k, all) { if (k % 2) o[all[k - 1]] = w; }); return o; }
  var GREEK = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega vartheta varphi varepsilon varpi varrho varsigma'.split(' ');
  var GREEK_UP = table('GAMMA \\Gamma DELTA \\Delta THETA \\Theta LAMBDA \\Lambda XI \\Xi PI \\Pi SIGMA \\Sigma UPSILON \\Upsilon PHI \\Phi PSI \\Psi OMEGA \\Omega ' +
    'ALPHA A BETA B EPSILON E ZETA Z ETA H IOTA I KAPPA K MU M NU N OMICRON O RHO P TAU T CHI X');
  // 대소문자로 뜻이 갈리는 것: 소문자 화살표는 한 줄, 대문자는 두 줄
  var CASED = table('rarrow \\rightarrow larrow \\leftarrow lrarrow \\leftrightarrow RARROW \\Rightarrow LARROW \\Leftarrow LRARROW \\Leftrightarrow uparrow \\uparrow downarrow \\downarrow UPARROW \\Uparrow ' +
    'DOWNARROW \\Downarrow udarrow \\updownarrow UDARROW \\Updownarrow VERT \\| vert | LINE | line |');
  var WORDS = table('times \\times cdot \\cdot div \\div leq \\leq le \\leq geq \\geq ge \\geq neq \\neq ne \\neq approx \\approx equiv \\equiv sim \\sim simeq \\simeq cong \\cong propto \\propto prop \\propto ' +
    'in \\in notin \\notin owns \\ni ni \\ni subset \\subset supset \\supset subseteq \\subseteq supseteq \\supseteq nsubset \\not\\subset nsupset \\not\\supset inter \\bigcap union \\bigcup bigcap \\bigcap bigcup \\bigcup ' +
    'smallinter \\cap smallunion \\cup cap \\cap cup \\cup partial \\partial nabla \\nabla hbar \\hbar ell \\ell emptyset \\emptyset aleph \\aleph forall \\forall exist \\exists exists \\exists lnot \\neg neg \\neg not \\not ' +
    'cdots \\cdots ldots \\ldots vdots \\vdots ddots \\ddots dots \\ldots therefore \\therefore because \\because angle \\angle triangle \\triangle circ \\circ bullet \\bullet star \\star ast \\ast diamond \\diamond ' +
    'oplus \\oplus otimes \\otimes odot \\odot vee \\vee wedge \\wedge land \\land lor \\lor mapsto \\mapsto prec \\prec succ \\succ dagger \\dagger bot \\perp perp \\perp top \\top parallel \\parallel pm \\pm mp \\mp ' +
    'inf \\infty infty \\infty infinity \\infty nearrow \\nearrow searrow \\searrow nwarrow \\nwarrow swarrow \\swarrow exarrow \\rightleftharpoons rightarrow \\rightarrow leftarrow \\leftarrow leftrightarrow \\leftrightarrow ' +
    'lbrace \\{ rbrace \\} langle \\langle rangle \\rangle lfloor \\lfloor rfloor \\rfloor lceil \\lceil rceil \\rceil prime \\prime deg ^{\\circ} centigrade ^{\\circ}\\mathrm{C} sum \\sum prod \\prod coprod \\coprod smallsum \\sum smallprod \\prod ' +
    'int \\int oint \\oint dint \\iint tint \\iiint odint \\oiint iint \\iint iiint \\iiint lim \\lim max \\max min \\min sup \\sup liminf \\liminf limsup \\limsup sin \\sin cos \\cos tan \\tan cot \\cot sec \\sec csc \\csc ' +
    'sinh \\sinh cosh \\cosh tanh \\tanh coth \\coth arcsin \\arcsin arccos \\arccos arctan \\arctan log \\log ln \\ln lg \\lg exp \\exp det \\det dim \\dim gcd \\gcd mod \\bmod');
  var OPS = { '<=': '\\leq', '>=': '\\geq', '!=': '\\neq', '==': '\\equiv', '+-': '\\pm', '-+': '\\mp', '->': '\\to', '<-': '\\leftarrow', '<->': '\\leftrightarrow',
    '<<': '\\ll', '>>': '\\gg', '<<<': '\\lll', '>>>': '\\ggg', '=>': '\\Rightarrow', '||': '\\|' };
  var ACCENT = { bar: '\\overline', vec: '\\vec', hat: '\\hat', tilde: '\\tilde', dot: '\\dot', ddot: '\\ddot', check: '\\check', acute: '\\acute', grave: '\\grave', breve: '\\breve',
    under: '\\underline', overline: '\\overline', underline: '\\underline', dyad: '\\overleftrightarrow', arch: '\\overset{\\frown}', box: '\\boxed' };
  var MATRIX = { matrix: 'matrix', pmatrix: 'pmatrix', bmatrix: 'bmatrix', dmatrix: 'vmatrix', cases: 'cases', eqalign: 'aligned', pile: 'gathered', lpile: 'l', rpile: 'r' };
  var DELIM = { '(': '(', ')': ')', '[': '[', ']': ']', '{': '\\{', '}': '\\}', '|': '|', '||': '\\|', '/': '/', '.': '.', '<': '\\langle', '>': '\\rangle', lbrace: '\\{', rbrace: '\\}', langle: '\\langle', rangle: '\\rangle',
    lfloor: '\\lfloor', rfloor: '\\rfloor', lceil: '\\lceil', rceil: '\\rceil', line: '|', vert: '|' };
  var ARROWS = { '\\to': 'xrightarrow', '\\rightarrow': 'xrightarrow', '\\leftarrow': 'xleftarrow', '\\leftrightarrow': 'xleftrightarrow', '\\Rightarrow': 'xRightarrow', '\\Leftarrow': 'xLeftarrow',
    '\\Leftrightarrow': 'xLeftrightarrow', '\\rightleftharpoons': 'xrightleftharpoons', '\\mapsto': 'xmapsto' };
  var NAMED = { inf: '\\inf', sup: '\\sup', 'lim sup': '\\limsup', 'lim inf': '\\liminf', arg: '\\arg', deg: '\\deg', hom: '\\hom', ker: '\\ker', Pr: '\\Pr' };

  // 낱말이 없어 글자로 넣은 기호 → 명령
  var CHARS = table('\u211D \\mathbb{R} \u2115 \\mathbb{N} \u2124 \\mathbb{Z} \u211A \\mathbb{Q} \u2102 \\mathbb{C} \u2119 \\mathbb{P} \u210D \\mathbb{H} \u212C \\mathcal{B} \u2130 \\mathcal{E} \u2131 \\mathcal{F} ' +
    '\u210B \\mathcal{H} \u2110 \\mathcal{I} \u2112 \\mathcal{L} \u2133 \\mathcal{M} \u211B \\mathcal{R} \u211C \\Re \u2111 \\Im \u2118 \\wp \u2284 \\not\\subset \u2285 \\not\\supset \u2288 \\nsubseteq \u2289 \\nsupseteq ' +
    '\u2226 \\nparallel \u2224 \\nmid \u2262 \\not\\equiv \u2241 \\nsim \u2249 \\not\\approx \u2247 \\ncong \u2270 \\nleq \u2271 \\ngeq \u220C \\not\\ni \u2204 \\nexists \u226E \\nless \u226F \\ngtr \u228E \\uplus \u22A8 \\models \u02DA \\circ ' +
    '\u2016 \\| \u230A \\lfloor \u230B \\rfloor \u2308 \\lceil \u2309 \\rceil \u27E8 \\langle \u27E9 \\rangle \u2103 ^{\\circ}\\mathrm{C} \u00B7 \\cdot');

  function tokenize(s) {
    var out = [], i = 0, m;
    while (i < s.length) {
      var c = s.charAt(i);
      if (/\s/.test(c)) { i++; continue; }
      if (c === '~' || c === '`') { out.push({ t: 'space', v: c }); i++; continue; }
      if (c === '"') { var e = s.indexOf('"', i + 1); if (e < 0) e = s.length; out.push({ t: 'text', v: s.slice(i + 1, e) }); i = e + 1; continue; }
      if ((m = /^[A-Za-z]+/.exec(s.slice(i)))) { out.push({ t: 'word', v: m[0] }); i += m[0].length; continue; }
      if ((m = /^\d+(\.\d+)?/.exec(s.slice(i)))) { out.push({ t: 'num', v: m[0] }); i += m[0].length; continue; }
      if ((m = /^(<<<|>>>|<->|<=|>=|!=|==|\+-|-\+|->|<-|<<|>>|=>|\|\|)/.exec(s.slice(i)))) { out.push({ t: 'op', v: m[0] }); i += m[0].length; continue; }
      if ((m = /^[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]+/.exec(s.slice(i)))) { out.push({ t: 'text', v: m[0] }); i += m[0].length; continue; }      // 따옴표 없이 적은 한글
      out.push({ t: 'ch', v: c }); i++;
    }
    return out;
  }
  function escTeX(s) { return s.replace(/\\/g, '\u0001').replace(/[{}%$&#_]/g, '\\$&').replace(/~/g, '\\textasciitilde{}').replace(/\^/g, '\\textasciicircum{}').replace(/\u0001/g, '\\textbackslash{}'); }
  // display: 홀로 선 수식 – 끝에 붙은 번호를 \tag 로 읽는다
  function hwpToLatex(script, display) {
    var tk = tokenize(String(script || '').replace(/\r?\n/g, ' ')), p = 0, depth = 0, up = false;
    var peek = function () { return tk[p]; };
    var isWord = function (t, w) { return !!t && t.t === 'word' && t.v.toLowerCase() === w; };
    var isCh = function (t, c) { return !!t && t.t === 'ch' && t.v === c; };
    // 조각: { s: LaTeX, k: 'text'(v 글) · 'bf'(굵은 글) · 'space' · 'let'(글자 하나짜리 변수) · '' }
    function piece(s, k, v) { return { s: s, k: k || '', v: v }; }
    function blank(t) { return piece(t.v === '~' ? '\\ ' : '\\,', 'space', t.v === '~' ? ' ' : '\\,'); }
    function textOf(list) { return list.map(function (x) { return x.k === 'text' ? escTeX(x.v) : x.k === 'bf' ? '\\textbf{' + escTeX(x.v) + '}' : x.v; }).join(''); }
    // 조각들을 잇는다. 글과 글 사이의 빈칸은 \text{…} 하나로, all 이면 앞뒤의 빈칸까지
    function join(list, all) {
      var out = [], k = 0, isText = function (x) { return x.k === 'text' || x.k === 'bf'; };
      while (k < list.length) {
        if (!isText(list[k]) && !(all && list[k].k === 'space')) { out.push(list[k].s); k++; continue; }
        for (var e = k, last = -1; e < list.length && (isText(list[e]) || list[e].k === 'space'); e++) if (isText(list[e])) last = e;
        if (last < 0) { for (; k < e; k++) out.push(list[k].s); continue; }
        if (!all) e = last + 1;
        var run = list.slice(k, e), t = textOf(run);
        out.push(NAMED[t] || (run.length === 1 && run[0].k === 'text' && /^[$&#_%]$/.test(run[0].v) ? '\\' + run[0].v : run.length === 1 && run[0].k === 'bf' ? t : '\\text{' + t + '}'));
        k = e;
      }
      return trim(out.join(' ').replace(/\s+([\^_'])/g, '$1').replace(/ +/g, ' '));
    }
    function trim(s) { return s.replace(/^\s+/, '').replace(/(^|[^\\])\s+$/, '$1'); }      // 끝의 \␣ 는 남긴다
    function one(x) { return join([x]); }
    function group(inRow) {          // { … } 안 – 닫는 } 까지
      if (++depth > 60) throw new Error('너무 깊은 수식');
      var list = seq(function (t) { return isCh(t, '}'); }, inRow);
      if (isCh(peek(), '}')) p++;
      depth--;
      return list;
    }
    // 첨자 · 분자처럼 묶음이 필요한 자리의 속 (바깥 { } 는 벗긴다)
    function inner(x) { return x.list ? join(x.list, x.all) : one(x); }
    // 원자 하나: { … }, 낱말, 숫자, 기호 – 뒤의 ^ _ 까지
    function atom(noScripts) {
      var t = tk[p++], x;
      if (!t) return piece('');
      if (isCh(t, '{')) {
        var list = group();
        if (list.length === 1 && !list[0].list) { x = list[0]; if (x.k === 'let' || /^[^\\]/.test(x.s) && x.s.length > 1 && x.k !== 'text' || x.k === 'space') x = { s: '{' + x.s + '}', k: '', list: list }; }
        else x = { s: '{' + join(list) + '}', k: '', list: list };
        // 화살표 위 · 아래의 글: {->} ^{k} → \xrightarrow{k}
        var ar = list.length === 1 && ARROWS[list[0].s.trim()];
        if (ar && !noScripts && (isCh(peek(), '^') || isCh(peek(), '_'))) {
          var hi = '', lo = '';
          while (isCh(peek(), '^') || isCh(peek(), '_')) { var which = tk[p++].v, v = inner(atom(true)); if (which === '^') hi = v; else lo = v; }
          return piece('\\' + ar + (lo ? '[' + lo + ']' : '') + '{' + hi + '}');
        }
      }
      else if (t.t === 'text') x = piece('', 'text', t.v);
      else if (t.t === 'num') x = piece(t.v);
      else if (t.t === 'space') return blank(t);
      else if (t.t === 'op') x = piece(OPS[t.v] || t.v);
      else if (t.t === 'ch') x = piece(t.v === '\\' ? '\\backslash' : t.v === '%' || t.v === '$' ? '\\' + t.v : CHARS[t.v] || t.v);
      else x = wordAtom(t.v);
      return noScripts ? x : scripts(x);
    }
    function scripts(x) {
      var list = function (add, pre) { var s = x.k === 'text' || x.k === 'bf' ? one(x) : x.s; x = piece((pre || '') + s + add); };
      for (;;) {
        var t = peek(), n = tk[p + 1];
        if (isCh(t, '^') || isCh(t, '_')) { p++; list(t.v + '{' + inner(atom(true)) + '}'); }
        else if (isWord(t, 'sup') && n && !isCh(n, '}')) { p++; list('^{' + inner(atom(true)) + '}'); }
        else if (isWord(t, 'sub') || isWord(t, 'from')) { p++; list('_{' + inner(atom(true)) + '}'); }        // sum from {k=1} to {n}
        else if (isWord(t, 'to') && /\\(sum|prod|int|iint|iiint|oint|lim|bigcup|bigcap|coprod)\b|_\{/.test(x.s)) { p++; list('^{' + inner(atom(true)) + '}'); }
        else if (isWord(t, 'lsub') || isWord(t, 'lsup')) { p++; list('', '{}' + (isWord(t, 'lsub') ? '_' : '^') + '{' + inner(atom(true)) + '}'); }      // C LSUB {3}
        else if (isCh(t, "'") || isWord(t, 'prime')) { p++; list("'"); }
        else return x;
      }
    }
    // rm … it: 사이의 글자를 곧게. it 가 없으면 바로 뒤의 { } 만, 그것도 아니면 묶음 끝까지
    function romanRun() {
      var d = 0, k = p, end = -1;
      for (; k < tk.length; k++) { if (isCh(tk[k], '{')) d++; else if (isCh(tk[k], '}')) { if (--d < 0) break; } else if (!d && isWord(tk[k], 'it')) { end = k; break; } }
      var old = up, list; up = true;
      if (end < 0 && isCh(peek(), '{')) { p++; list = group(); } else list = seq(function (t) { return end < 0 ? isCh(t, '}') || isCh(t, '#') || isCh(t, '&') : p >= end; }, true);
      up = old;
      if (end >= 0) p = end + 1;
      while (list.length === 1 && list[0].list) list = list[0].list;
      if (!list.length) return piece('');
      if (list.every(function (x) { return x.k === 'text' || x.k === 'bf' || x.k === 'space'; })) return list.length === 1 ? list[0] : { s: join(list, true), k: '', roman: list };
      if (list.length === 1 && /^\\mathbf\{/.test(list[0].s)) return list[0];
      // 이어진 글자는 붙여 쓴다: N a → \mathrm{Na}
      var out = '', prev = null;
      list.forEach(function (x) { out += (prev && !(prev.k === 'let' && /^[A-Za-z]/.test(x.s)) ? ' ' : '') + (x.k === 'text' || x.k === 'bf' ? one(x) : x.s); prev = x; });
      return piece('\\mathrm{' + out.replace(/\s+([\^_'])/g, '$1') + '}');
    }
    function matrix(lw) {
      var env = MATRIX[lw];
      if (!isCh(peek(), '{')) return piece('');
      p++;
      var rows = [[[]]];
      group(true).forEach(function (x) { if (x.k === 'row') rows.push([[]]); else if (x.k === 'col') rows[rows.length - 1].push([]); else { var r = rows[rows.length - 1]; r[r.length - 1].push(x); } });
      rows = rows.map(function (r) { return r.map(function (c) { return join(c); }); });
      if (rows.length > 1 && rows[rows.length - 1].join('') === '') rows.pop();
      if (env === 'gathered' && !display) env = 'matrix';
      if (env === 'aligned' && !rows.some(function (r) { return r.length > 1; })) rows.forEach(function (r) { r.unshift(''); });
      // 세로줄만 든 열은 array 의 열 정의로
      var bars = [], cols = Math.max.apply(null, rows.map(function (r) { return r.length; }));
      if (env === 'matrix' && rows.length) for (var c = 1; c < cols - 1; c++) if (rows.every(function (r) { return r[c] === '|'; })) bars[c] = 1;
      var body = rows.map(function (r) { return r.filter(function (x, k) { return !bars[k]; }).join(' & '); }).join(' \\\\ ').replace(/ +/g, ' ').trim(), spec = '';
      if (bars.length) for (c = 0; c < cols; c++) spec += bars[c] ? '|' : 'c';
      if (env === 'l' || env === 'r') { spec = new Array(cols + 1).join(env); env = 'matrix'; }
      return piece('\\begin{' + (spec ? 'array}{' + spec : env) + '} ' + body + ' \\end{' + (spec ? 'array' : env) + '}', 'env');
    }
    function wordAtom(w) {
      var lw = w.toLowerCase(), a;
      if (GREEK.indexOf(w) >= 0) return piece('\\' + w);
      if (GREEK_UP[w]) return piece(GREEK_UP[w]);
      if (CASED[w]) return piece(CASED[w]);
      if (lw === 'sqrt') return piece('\\sqrt{' + inner(atom(true)) + '}');
      if (lw === 'root') { a = inner(atom(true)); if (!isWord(peek(), 'of')) return piece('\\sqrt{' + a + '}'); p++; return piece('\\sqrt[' + a + ']{' + inner(atom(true)) + '}'); }
      if (ACCENT[lw]) return piece(ACCENT[lw] + '{' + inner(atom(true)) + '}');
      if (lw === 'rm' || lw === 'roman') return romanRun();
      if (lw === 'bold') {
        a = atom(true); while (a.list && a.list.length === 1) a = a.list[0];
        return a.k === 'text' ? piece('', 'bf', a.v) : a.list && a.list.every(function (x) { return x.k === 'text' || x.k === 'space'; }) ? piece('\\textbf{' + textOf(a.list) + '}') : piece((up ? '\\mathbf{' : '\\boldsymbol{') + inner(a) + '}');
      }
      if (lw === 'it' || lw === 'right') return piece('');
      if (lw === 'left') {
        var l = delim(), list = seq(function (t) { return isWord(t, 'right'); });
        if (isWord(peek(), 'right')) p++;
        return piece('\\left' + l + ' ' + join(list) + ' \\right' + delim());
      }
      if (MATRIX[lw]) return matrix(lw);
      if (lw === 'binom') { a = inner(atom(true)); return piece('\\binom{' + a + '}{' + inner(atom(true)) + '}'); }
      if (WORDS[lw] != null) return piece(WORDS[lw]);
      if (/^(large|small|bigg?|color|scale)$/.test(lw)) return piece('');
      return piece(w, w.length === 1 ? 'let' : '');                                   // 그 밖의 글자들은 그대로 (변수 이름 xy 등)
    }
    function delim() {
      var t = tk[p++];
      if (!t) return '.';
      return t.v === 'VERT' ? '\\|' : DELIM[t.t === 'word' ? t.v.toLowerCase() : t.v] || '.';
    }
    // 차례: 원자들, 사이의 over · atop · choose 는 앞뒤 원자를 묶는다
    function seq(stop, inRow) {
      var list = [];
      while (p < tk.length) {
        var t = peek();
        if (stop && stop(t)) break;
        if (isWord(t, 'over') || isWord(t, 'atop') || isWord(t, 'choose')) {
          p++;
          var num = list.length ? inner(list.pop()) : '', den = atom(), k = t.v.toLowerCase(); den = inner(den);
          list.push(piece(k === 'over' ? '\\frac{' + num + '}{' + den + '}' : k === 'choose' ? '\\binom{' + num + '}{' + den + '}' : '{' + num + ' \\atop ' + den + '}'));
          continue;
        }
        if (isCh(t, '#')) { p++; list.push(piece('\\\\', inRow ? 'row' : 'br')); continue; }
        if (isCh(t, '&')) { p++; list.push(piece('&', inRow ? 'col' : '')); continue; }
        if (isCh(t, '}')) { p++; continue; }      // 짝이 없는 }
        var x = atom();
        if (x.s || x.k === 'text' || x.k === 'bf') list.push(x);
      }
      return list;
    }
    var list = seq(null), out = '', tag = '';
    while (list.length === 1 && list[0].list) list = list[0].list;
    // 끝에 붙은 번호: … ~~~~ {rm "(1)" it} · … ~~ ( {rm "1" it} )
    var number = function (tex) {
      var m = /^([\s\S]*?\S)\s*(?:\\ ){3,}\\text\{\(([^{}()]+)\)\}$/.exec(tex) || /^([\s\S]*?\S)\s*(?:\\ ){2}\( \\text\{([^{}()]+)\} \)$/.exec(tex);
      if (m) return m[1] + ' \\tag{' + m[2] + '}';
      m = /^([\s\S]*?\S)\s*(?:\\ ){3,}\\text\{([^{}]+)\}$/.exec(tex);
      return m ? m[1] + ' \\tag*{' + m[2] + '}' : tex;
    };
    out = join(list);
    if (list.some(function (x) { return x.k === 'br'; })) { var env = /(^|[^\\])&/.test(list.filter(function (x) { return x.k !== 'env'; }).map(function (x) { return x.s; }).join(' ')) ? 'aligned' : 'gathered'; out = '\\begin{' + env + '} ' + out + ' \\end{' + env + '}'; }      // 줄 나눔(#)이 바깥에 있으면 여러 줄
    if (display) {
      var m = list.length === 1 && /^\\begin\{(aligned|gathered)\} ([\s\S]*) \\end\{\1\}$/.exec(out);
      if (m) { var lines = m[2].split(' \\\\ '), marked = lines.map(number); if (marked.some(function (l, k) { return l !== lines[k]; })) { tag = m[1] === 'aligned' ? 'align' : 'gather'; out = '\\begin{' + tag + '} ' + marked.map(function (l, k) { return l === lines[k] ? l + ' \\notag' : l; }).join(' \\\\ ') + ' \\end{' + tag + '}'; } }
      else out = number(out);
    }
    return trim(out.replace(/\{\s+/g, '{').replace(/([^\\])\s+\}/g, '$1}').replace(/ +/g, ' '));
  }

  /* ---------- XML 도우미 ---------- */
  function kids(el, name) { var o = []; if (!el) return o; for (var c = el.firstElementChild; c; c = c.nextElementSibling) if (!name || c.localName === name) o.push(c); return o; }
  function first(el, name) { if (!el) return null; var l = el.getElementsByTagNameNS('*', name); return l.length ? l[0] : null; }
  function all(el, name) { return el ? Array.prototype.slice.call(el.getElementsByTagNameNS('*', name)) : []; }
  function attr(el, n) { return el ? el.getAttribute(n) : null; }

  /* ---------- 문서 모양 (header.xml) ---------- */
  var MONO = /consolas|courier|mono|d2coding|굴림체|돋움체|바탕체|궁서체|lucida console|menlo/i;
  function readHeader(xml) {
    var H = { char: {}, para: {}, style: {}, border: {}, numbering: {} };
    if (!xml) return H;
    var fonts = {};
    all(xml, 'fontface').forEach(function (ff) { var lang = (attr(ff, 'lang') || '').toLowerCase(); fonts[lang] = {}; kids(ff, 'font').forEach(function (f) { fonts[lang][attr(f, 'id')] = attr(f, 'face') || ''; }); });
    all(xml, 'charPr').forEach(function (c) {
      var fr = first(c, 'fontRef'), face = fr ? ((fonts.latin || {})[attr(fr, 'latin')] || '') + ' ' + ((fonts.hangul || {})[attr(fr, 'hangul')] || '') : '';
      var u = first(c, 'underline'), st = first(c, 'strikeout'), shade = (attr(c, 'shadeColor') || 'none').toUpperCase();
      H.char[attr(c, 'id')] = {
        size: +attr(c, 'height') || 1000, b: !!first(c, 'bold'), i: !!first(c, 'italic'),
        u: !!u && attr(u, 'type') && attr(u, 'type') !== 'NONE', s: !!st && attr(st, 'shape') && attr(st, 'shape') !== 'NONE' && attr(st, 'shape') !== '3D',
        sup: !!first(c, 'supscript'), sub: !!first(c, 'subscript'), mono: MONO.test(face) && !/^\s*$/.test(face) && MONO.test((fonts.latin || {})[attr(fr, 'latin')] || ''),
        shade: shade !== 'NONE' && shade !== '#FFFFFF' && shade !== '' ? shade : null
      };
    });
    all(xml, 'numbering').forEach(function (n) { H.numbering[attr(n, 'id')] = kids(n, 'paraHead').map(function (h) { var s = attr(h, 'start'); return s == null || s === '' ? 1 : +s || 0; }); });
    all(xml, 'paraPr').forEach(function (pp) {
      var hd = first(pp, 'heading'), left = first(pp, 'left'), intent = first(pp, 'intent'), al = first(pp, 'align'), bd = first(pp, 'border');
      H.para[attr(pp, 'id')] = {
        head: hd ? attr(hd, 'type') : 'NONE', level: hd ? +attr(hd, 'level') || 0 : 0, ref: hd ? attr(hd, 'idRef') : '', left: left ? +attr(left, 'value') || 0 : 0, intent: intent ? +attr(intent, 'value') || 0 : 0,
        align: al ? attr(al, 'horizontal') : '', border: bd ? attr(bd, 'borderFillIDRef') : null
      };
    });
    all(xml, 'style').forEach(function (s) { H.style[attr(s, 'id')] = { name: attr(s, 'name') || '', eng: attr(s, 'engName') || '', para: attr(s, 'paraPrIDRef'), char: attr(s, 'charPrIDRef') }; });
    all(xml, 'borderFill').forEach(function (b) {
      var side = function (n) { var e = first(b, n + 'Border'); return !!e && attr(e, 'type') && attr(e, 'type') !== 'NONE'; };
      var wb = first(b, 'winBrush'), face = wb ? (attr(wb, 'faceColor') || '').toUpperCase() : '';
      H.border[attr(b, 'id')] = { left: side('left'), right: side('right'), top: side('top'), bottom: side('bottom'), fill: face && face !== 'NONE' && face !== '#FFFFFF' ? face : null, bar: (attr(first(b, 'leftBorder'), 'color') || '').toUpperCase() };
    });
    return H;
  }

  /* ---------- 마크다운으로 ---------- */
  // 마크다운 기호로 읽힐 글자에 \ 를 붙인다 (인터넷 주소는 그대로)
  function escText(s) {
    return s.split(/(https?:\/\/[^\s<>"'()\u3131-\uD79D]+)/).map(function (t, k) {
      return k % 2 ? t : t.replace(/\\/g, '\\\\').replace(/([*_`$\[\]<])/g, '\\$1').replace(/(==|\+\+|~~|%%|\{\{)/g, function (m) { return '\\' + m.charAt(0) + m.charAt(1); })
        .replace(/(^|[\s(])#(?=[\p{L}\p{N}])/gu, '$1\\#').replace(/(\S)\^(\S)/g, '$1\\^$2').replace(/~(?=[^\s~\\]+~)/g, '\\~').replace(/\{(?=[^{}|\n]+\|[^{}\n]*\})/g, '\\{')
        .replace(/(^|[^\w\\])U\+(?=[0-9A-Fa-f]{4,6}(?![0-9A-Za-z]))/g, '$1\\U+');
    }).join('');
  }
  // 코드 글자: 안에 ` 가 있으면 더 긴 ` 로 감싼다
  function codeSpan(s) {
    var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s), t = m[2], f = '`';
    while (t.indexOf(f) >= 0) f += '`';
    if (f.length > 1) t = (t.charAt(0) === '`' ? ' ' : '') + t + (t.slice(-1) === '`' ? ' ' : '');
    return t ? m[1] + f + (t.charAt(0) === ' ' && t.slice(-1) !== ' ' ? t + ' ' : t.charAt(0) !== ' ' && t.slice(-1) === ' ' ? ' ' + t : t) + f + m[3] : s;
  }
  // 줄 머리에 오면 제목 · 인용 · 목록 · 구분선이 되는 글
  function escLine(s) { return s.replace(/^(\s*)(?=[>+]\s|#{1,6}\s|(-{3,}|={3,}|\*{3,}|_{3,})\s*$)/, '$1\\'); }
  function wrapMark(s, mark, close) {          // 앞뒤 공백은 기호 밖으로
    var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
    return m[2] ? m[1] + mark + m[2] + (close || mark) + m[3] : s;
  }
  function repeat(s, n) { return new Array(n + 1).join(s); }
  // 음영 색 → 형광펜 색 이름 ('' 은 노랑)
  var SHADES = { '#FFF3A3': '', '#C9F2D4': 'green', '#CFE3FF': 'blue', '#FFD0D0': 'red', '#FFD6EC': 'pink', '#E6D9FF': 'purple', '#FFE0B8': 'orange', '#C8F1F6': 'cyan', '#DEDEDE': 'gray' };
  function shadeName(c) {
    if (SHADES[c] != null) return SHADES[c];
    var v = parseInt(c.slice(1), 16), r = v >> 16 & 255, g = v >> 8 & 255, b = v & 255, hi = Math.max(r, g, b), d = hi - Math.min(r, g, b);
    if (!/^#[0-9A-F]{6}$/.test(c)) return '';
    if (d < 24) return 'gray';
    var h = (hi === r ? (g - b) / d + 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 % 360;
    return h < 15 || h >= 345 ? 'red' : h < 42 ? 'orange' : h < 70 ? '' : h < 165 ? 'green' : h < 200 ? 'cyan' : h < 250 ? 'blue' : h < 290 ? 'purple' : 'pink';
  }
  var CALLOUT = { '#027AFF': 'note', '#53DFDD': 'tip', '#44CF6E': 'success', '#EC7500': 'warning', '#E93147': 'danger', '#7852EE': 'example', '#9E9E9E': 'quote' };
  var CALLOUT_NAME = /^(note|abstract|info|todo|tip|success|question|warning|failure|danger|bug|example|quote|hint|important|summary|caution|error)$/i;

  function toMarkdown(entries, opts) {
    opts = opts || {};
    var byName = {};
    (entries || []).forEach(function (e) { byName[e.name.replace(/\\/g, '/')] = e.data; });
    var dec = new TextDecoder('utf-8');
    var parse = function (name) { var d = byName[name]; return d ? new DOMParser().parseFromString(dec.decode(d), 'application/xml') : null; };
    var mimetype = byName.mimetype ? dec.decode(byName.mimetype).trim() : '';
    var names = Object.keys(byName).filter(function (n) { return /^Contents\/section\d+\.xml$/i.test(n); }).sort(function (a, b) { return +a.match(/(\d+)\.xml$/i)[1] - +b.match(/(\d+)\.xml$/i)[1]; });
    if (!names.length) throw new Error(mimetype === 'application/hwp+zip' ? '본문이 없는 한글 문서입니다' : '한글 문서(.hwpx)가 아닙니다');
    var sections = names.map(parse), H = readHeader(parse('Contents/header.xml'));
    // 그림: 목록(content.hpf)의 id → BinData 파일
    var manifest = {};
    var hpf = parse('Contents/content.hpf') || parse('content.hpf');
    all(hpf, 'item').forEach(function (it) { manifest[attr(it, 'id')] = attr(it, 'href'); });
    var images = [], imageOf = {}, stats = { paragraphs: 0, headings: 0, tables: 0, equations: 0, images: 0, footnotes: 0, failed: [] };
    var notes = [], counts = {}, marks = {};

    // 본문 글자 크기 (가장 많이 쓴 크기) – 제목 판단의 기준. 책갈피가 있는 문단 → 문서 안 링크가 가리키는 제목
    var sizeCount = {};
    sections.forEach(function (sec) {
      all(sec, 'run').forEach(function (r) { var c = H.char[attr(r, 'charPrIDRef')]; var len = kids(r, 't').reduce(function (a, t) { return a + t.textContent.length; }, 0); if (c && len) sizeCount[c.size] = (sizeCount[c.size] || 0) + len; });
      all(sec, 'bookmark').forEach(function (b) { for (var p = b; p && p.localName !== 'p';) p = p.parentNode; if (p) marks[attr(b, 'name')] = all(p, 't').map(function (t) { return t.textContent; }).join('').trim(); });
    });
    var baseSize = +Object.keys(sizeCount).sort(function (a, b) { return sizeCount[b] - sizeCount[a]; })[0] || 1000;

    // 그림 → ![[이름]]. 문서에서 줄이거나 늘려 놓은 그림은 그 너비(px)도, 그림 설명도 함께
    function image(el, caption) {
      var img = first(el, 'img'), id = img && attr(img, 'binaryItemIDRef');
      if (!id) return '';
      var im = imageOf[id];
      if (!im) {
        var href = manifest[id] || Object.keys(byName).filter(function (n) { return n.indexOf('BinData/' + id + '.') === 0; })[0];
        var data = href && (byName[href] || byName[href.replace(/^\.?\//, '')]);
        if (!data) return '';
        var ext = ((href.match(/\.(\w+)$/) || [])[1] || 'png').toLowerCase(), info = opts.pictureInfo && opts.pictureInfo(data);
        im = imageOf[id] = { id: id, name: opts.imageName ? opts.imageName(images.length + 1, ext) : 'image' + (images.length + 1) + '.' + ext, data: data, ext: ext, w: info ? info.w : 0 };
        images.push(im); stats.images++;
      }
      var w = Math.round((+attr(kids(el, 'sz')[0], 'width') || 0) / 75), cap = kids(el, 'caption')[0];
      if (!caption && cap) caption = kids(first(cap, 'subList'), 'p').map(function (q) { return paragraph(q, [], true).plain; }).join(' ');
      caption = (caption || '').replace(/[|\[\]\n]/g, ' ').replace(/ +/g, ' ').trim();
      return '![[' + im.name + (im.w && w && Math.abs(w / im.w - 1) > 0.04 ? '|' + w : '') + (caption ? '|' + caption : '') + ']]';
    }
    function equation(script, display) {
      try { return hwpToLatex(script, display); } catch (e) { return null; }
    }
    function command(s) {      // 링크 필드의 주소: 첫 ; 앞까지, \ 는 벗긴다
      var m = /^((?:\\[\s\S]|[^\\;])*)/.exec(s || '');
      return m[1].replace(/\\([\s\S])/g, '$1');
    }
    // 문단 하나 → { text, info }  (표는 blocks 로 따로)
    function paragraph(p, blocks, inCell) {
      var pp = H.para[attr(p, 'paraPrIDRef')] || {}, st = H.style[attr(p, 'styleIDRef')] || {};
      var pieces = [], link = null;                    // { s, f, l } 글 조각 또는 { raw, l }
      var put = function (o) { o.l = link; pieces.push(o); };
      kids(p, 'run').forEach(function (run) {
        var f = H.char[attr(run, 'charPrIDRef')] || {};
        kids(run).forEach(function (c) {
          var n = c.localName;
          if (n === 't') {
            var s = '';
            for (var k = c.firstChild; k; k = k.nextSibling) {
              if (k.nodeType === 3) s += k.nodeValue;
              else if (k.localName === 'lineBreak') s += '\n';
              else if (k.localName === 'tab') s += '\t';
              else if (k.localName === 'nbSpace' || k.localName === 'fwSpace') s += ' ';
              else if (k.localName === 'hyphen') s += '-';
            }
            var ref = f.sup && /^(\d+)\)$/.exec(s.trim());
            if (ref && +ref[1] && +ref[1] <= notes.length) put({ raw: '[^' + ref[1] + ']' });      // 이미 나온 각주를 다시 가리키는 번호
            else if (s) put({ s: s, f: f });
          } else if (n === 'equation') {
            var sc = first(c, 'script'), script = sc ? sc.textContent : '', tex = script.trim() && equation(script);
            if (!script.trim()) return;
            stats.equations++;
            if (tex == null) stats.failed.push(script);
            put({ raw: tex == null ? codeSpan(script) : '$' + tex + '$', eq: tex != null && script });
          }
          else if (n === 'pic') { var im = image(c); if (im) put({ raw: im, img: c }); }
          else if (n === 'dutmal') {
            var main = (first(c, 'mainText') || { textContent: '' }).textContent.trim(), sub = (first(c, 'subText') || { textContent: '' }).textContent.trim();
            if (main && sub && !/[{}|`$\n]/.test(main + sub)) put({ raw: '{' + main + (attr(c, 'posType') === 'BOTTOM' ? '||' : '|') + sub + '}' }); else if (main) put({ s: main + (sub ? '(' + sub + ')' : ''), f: f });
          }
          else if (n === 'tbl') { if (inCell) put({ s: cellText(table(c, true)), f: f }); else blocks.push(c); }
          else if (n === 'ctrl') {
            kids(c).forEach(function (x) {
              if (x.localName === 'fieldBegin' && attr(x, 'type') === 'HYPERLINK') {
                var par = function (w) { return (all(x, 'stringParam').filter(function (q) { return attr(q, 'name') === w; })[0] || { textContent: '' }).textContent.trim(); };
                var to = command(par('Command')), at = /^\?(#?)/.test(to) && marks[to.replace(/^\?#?/, '')];
                try { if (/%[89A-F]/i.test(to) && !/[\s()<>%]/.test(decodeURI(to))) to = decodeURI(to); } catch (e) { /* 그대로 */ }      // 주소의 한글은 읽을 수 있게
                link = at ? { head: at } : /^(https?:|mailto:|ftp:|tel:)/i.test(to) ? { url: to } : /^(https?:|mailto:|ftp:)/i.test(par('Path')) ? { url: par('Path') } : null;
              } else if (x.localName === 'fieldEnd') link = null;
              else if (x.localName === 'footNote' || x.localName === 'endNote') {
                var at2 = notes.push('') - 1;
                notes[at2] = kids(first(x, 'subList'), 'p').map(function (q) { return paragraph(q, [], true).text.trim(); }).filter(Boolean).join(' ').trim();
                stats.footnotes++;
                put({ raw: '[^' + (at2 + 1) + ']' });
              }
            });
          } else if (n === 'container' || n === 'rect' || n === 'ellipse' || n === 'drawText') {
            all(c, 'pic').forEach(function (x) { var im2 = image(x); if (im2) put({ raw: im2, img: x }); });
            all(c, 'p').forEach(function (q) { var t2 = paragraph(q, [], true).text; if (t2) put({ s: t2 + ' ', f: {}, rawText: true }); });
          }
        });
      });
      // 같은 모양끼리 붙여 마크다운 기호로
      var textOnly = '', bold = true, any = false, maxSize = 0, mono = true;
      var runs = [];
      pieces.forEach(function (x) {
        if (x.raw != null) { runs.push(x); return; }
        var last = runs[runs.length - 1], key = JSON.stringify([!!x.f.b, !!x.f.i, !!x.f.u, !!x.f.s, !!x.f.sup, !!x.f.sub, x.f.mono && !inCell ? 1 : !!x.f.mono, x.f.shade || '']);
        if (last && last.key === key && last.l === x.l && !x.rawText) last.s += x.s; else runs.push({ s: x.s, f: x.f, key: key, rawText: x.rawText, l: x.l });
      });
      runs.forEach(function (x) { if (x.raw == null && x.s.trim()) { any = true; textOnly += x.s; if (!x.f.b) bold = false; if (!x.f.mono) mono = false; maxSize = Math.max(maxSize, x.f.size || 1000); } });
      var mark = function (x, light) {
        if (x.raw != null) return x.raw;
        var s = x.s;
        if (x.rawText) return s;
        if (x.f.mono && s.trim()) return codeSpan(s);
        var t = escText(s).replace(/\t/g, ' ').replace(/\n/g, inCell ? '<br>' : '\\\n');
        if (x.f.sup && t.trim() && !/\s/.test(t.trim())) t = wrapMark(t, '^');
        else if (x.f.sub && t.trim() && !/\s/.test(t.trim())) t = wrapMark(t, '~');
        if (x.f.shade && !x.f.mono) { var hl = shadeName(x.f.shade); t = wrapMark(t, hl ? '=={' + hl + '}' : '==', '=='); }
        if (x.f.s) t = wrapMark(t, '~~');
        if (x.f.u && !x.l) t = wrapMark(t, '++');
        if (x.f.i) t = wrapMark(t, '*');
        if (x.f.b && !light) t = wrapMark(t, '**');
        return t;
      };
      // light: 굵게는 빼고 (제목 · 표의 머리줄 · 콜아웃 제목은 그 자리만으로 굵다)
      var render = function (light) {
        for (var k = 0, out = ''; k < runs.length;) {
          var l = runs[k].l, body = '', shown = '';
          if (!l) { out += mark(runs[k++], light); continue; }
          for (; k < runs.length && runs[k].l === l; k++) { body += mark(runs[k], light); shown += runs[k].s || ''; }
          shown = shown.trim();
          if (!body.trim()) continue;
          if (l.head) out += /[\[\]|#^]/.test(l.head) ? body : '[[#' + l.head + (shown === l.head ? '' : (inCell ? '\\|' : '|') + shown.replace(/[\[\]|]/g, '')) + ']]';
          else out += shown === l.url || shown + '/' === l.url ? shown : 'mailto:' + shown === l.url ? '<' + shown + '>' : wrapMark(body, '[', '](' + (/[\s()]/.test(l.url) ? '<' + l.url + '>' : l.url) + ')');
        }
        return out.replace(/\*\*\*\*/g, '').replace(/[ \t]+$/g, '');
      };
      return { text: render(), light: render(any && bold), plain: textOnly, bold: any && bold, mono: any && mono, size: maxSize, pp: pp, st: st,
        onlyEq: !any && runs.length === 1 && runs[0].eq || '', onlyImg: !any && runs.length > 0 && runs.every(function (r) { return r.img; }) ? runs : null };
    }
    function cellText(md) { return md.replace(/\n+/g, ' ').trim(); }
    function cells(tbl) { return kids(tbl, 'tr').reduce(function (o, tr) { return o.concat(kids(tr, 'tc')); }, []); }
    function inside(tc) { return kids(first(tc, 'subList'), 'p'); }
    function table(tbl, flat) {
      stats.tables++;
      var rowsN = +attr(tbl, 'rowCnt') || 0, colsN = +attr(tbl, 'colCnt') || 0;
      var grid = [], sides = [];
      kids(tbl, 'tr').forEach(function (tr, ri) {
        kids(tr, 'tc').forEach(function (tc) {
          var addr = first(tc, 'cellAddr'), span = first(tc, 'cellSpan');
          // 칸 안에 표가 있으면 그 표의 cellAddr 이 먼저 잡힌다 – 칸 바로 아래의 것을 읽는다
          addr = kids(tc, 'cellAddr')[0] || addr; span = kids(tc, 'cellSpan')[0] || span;
          var r = addr ? +attr(addr, 'rowAddr') : ri, c = addr ? +attr(addr, 'colAddr') : (grid[ri] || []).length;
          var paras = inside(tc).map(function (q) { var d = paragraph(q, [], true), t = (r ? d.text : d.light).trim(); if (t && ri) (sides[c] = sides[c] || []).push(d.pp.align || ''); return t; }).filter(Boolean);
          (grid[r] = grid[r] || [])[c] = paras.join('<br>').replace(/^(\s*<br>)+|(<br>\s*)+$/g, '').replace(/\\?\|/g, '\\|');
          var cs = span ? +attr(span, 'colSpan') || 1 : 1, rs = span ? +attr(span, 'rowSpan') || 1 : 1;
          for (var y = 0; y < rs; y++) for (var x = 0; x < cs; x++) if (x || y) { (grid[r + y] = grid[r + y] || [])[c + x] = (grid[r + y] || [])[c + x] || ''; }
          colsN = Math.max(colsN, c + cs); rowsN = Math.max(rowsN, r + rs);
        });
      });
      if (flat) return grid.map(function (row) { return (row || []).filter(Boolean).join(' · '); }).join(' / ');
      var lines = [];
      for (var r = 0; r < Math.max(rowsN, 1); r++) {
        var row = [];
        for (var c = 0; c < Math.max(colsN, 1); c++) row.push(((grid[r] || [])[c] || '').trim() || ' ');
        lines.push('| ' + row.join(' | ') + ' |');
        if (r === 0) {
          // 열의 정렬: 본문 칸이 모두 가운데 · 오른쪽이면
          lines.push('|' + row.map(function (x, n) { var s = sides[n] || [], is = function (a) { return s.length && s.every(function (v) { return v === a; }); }; return is('CENTER') ? ' :---: ' : is('RIGHT') ? ' ---: ' : ' --- '; }).join('|') + '|');
        }
      }
      return lines.join('\n');
    }

    var BULLET = /^\s*([•◦▪▫■□●○◆◇‣⁃∙·\-‐–])\s+/;
    var NUMBERED = /^\s*((?:\d{1,3}|[가-하]|[a-z]|[ⅰ-ⅹ]|[①-⑳])[.)]|\(\d{1,3}\)|[①-⑳])\s+/;
    var CHECK = /^\s*([☐☑☒])\s+/;
    function headingLevel(par) {
      var name = (par.st.name || '') + ' ' + (par.st.eng || '');
      var m = /(?:개요|outline)\s*(\d)/i.exec(name);
      if (m) return Math.min(6, +m[1]);
      if (par.pp.head === 'OUTLINE') return Math.min(6, par.pp.level + 1);
      if (/^(제목|title)\b/i.test(par.st.name || '') || /^title/i.test(par.st.eng || '')) return 1;
      var t = par.plain.trim();
      if (!t || t.length > 80 || /\n/.test(t) || /[.。]$/.test(t) && t.length > 40) return 0;
      var r = par.size / baseSize;
      if (r >= 1.6) return 1;
      if (r >= 1.38 && (par.bold || r >= 1.45)) return 2;
      if (r >= 1.22 && par.bold) return 3;
      if (r >= 1.1 && par.bold) return 4;
      return 0;
    }
    // 글이 있는 부분이 모두 고정폭 글꼴인 문단인가
    function isMono(p) {
      var on = false;
      return kids(p, 'run').every(function (r) { var t = kids(r, 't').map(function (x) { return x.textContent; }).join(''); if (!t.trim()) return true; on = true; return (H.char[attr(r, 'charPrIDRef')] || {}).mono; }) && on;
    }
    // 번호가 끝에 달린 수식(선 없는 한 줄 표: 빈칸 | 수식 | (1)) → \tag
    function numberedEquation(tbl) {
      var cs = cells(tbl), eq = '', label = '';
      if (+attr(tbl, 'rowCnt') !== 1 || cs.length < 2 || cs.length > 3) return '';
      for (var k = 0; k < cs.length; k++) {
        var b = H.border[attr(cs[k], 'borderFillIDRef')] || {}, e = all(cs[k], 'equation'), t = all(cs[k], 't').map(function (x) { return x.textContent; }).join('').trim();
        if (b.left || b.right || b.top || b.bottom || e.length && t || e.length > 1) return '';
        if (e.length) { if (eq) return ''; eq = first(e[0], 'script').textContent; } else if (t) { if (!eq || t.length > 24 || k !== cs.length - 1) return ''; label = t; }
      }
      var tex = eq && label ? equation(eq, true) : null, m = /^\(([^()]+)\)$/.exec(label);
      if (!tex || /\\tag/.test(tex)) return '';
      stats.equations++;
      return tex + ' \\tag' + (m ? '{' + m[1] : '*{' + label) + '}';
    }

    // 문단들 → 마크다운. 글상자처럼 쓴 한 칸 표 안도 이것으로 푼다
    function convert(ps, top) {
      var out = [], prev = '', items = [], kinds = [], code = null, quote = null;      // items: 지금 열린 목록 항목들의 왼쪽 자리, kinds: 그 목록의 기호와 마지막 번호
      // 덩어리를 넣는다. 목록 항목의 글 자리만큼 들어간 것은 그 항목 안에 둔다
      function push(block, kind, left) {
        var ind = '';
        while (items.length && !(left >= items[items.length - 1] + 500)) items.pop();
        kinds.length = Math.min(kinds.length, items.length); ind = items.length ? kinds[items.length - 1].ind : '';
        if (out.length && !(ind && prev === 'empty')) out.push('');        // 덩어리 사이에는 빈 줄 (글머리만 있는 항목의 내용은 바로 아랫줄에서 시작해야 한다)
        out.push(ind ? block.replace(/^(?=.)/gm, ind) : block);
        prev = ind ? 'in' : kind;
      }
      // 목록 항목. n: 번호 (글머리면 null)
      function item(left, n, body) {
        while (items.length && items[items.length - 1] > left + 300) items.pop();
        if (!items.length || left > items[items.length - 1] + 600) items.push(left);      // 왼쪽 여백이 커지면 한 단계 안쪽
        var at = items.length - 1, old = kinds[at], mark = n == null ? '-' : old && old.mark !== '-' && n === old.n + 1 ? old.mark : old && old.mark === '.' ? ')' : '.';
        // 항목끼리는 붙인다. 종류가 바뀌거나 1 이 아닌 번호로 시작하는 목록은 빈 줄이 있어야 새 목록으로 읽힌다
        if (out.length && (!/^(list|empty)$/.test(prev) || (old ? old.mark !== mark : n != null && n !== 1))) out.push('');
        var ind = at ? kinds[at - 1].ind : '', head = n == null ? '-' : n + mark;
        kinds.length = at; kinds[at] = { mark: mark, n: n, ind: ind + repeat(' ', Math.max(4, head.length + 1)) };      // 항목 안의 것은 네 칸 (100. 처럼 긴 번호는 그만큼 더) 들여 쓴다
        out.push(ind + head + (body ? ' ' + body : ''));
        prev = body ? 'list' : 'empty';
      }
      function count(pp) {      // 한글이 매기는 번호를 따라 센다
        var c = counts[pp.ref] = counts[pp.ref] || [], lv = pp.level, from = (H.numbering[pp.ref] || [])[lv];
        c[lv] = c[lv] == null ? (from == null ? 1 : from) : c[lv] + 1; c.length = lv + 1;
        return c[lv];
      }
      function end() {        // 모으던 코드 · 인용을 낸다
        if (code) {
          var l = code.lines, fence = '```';
          while (l.length && !l[l.length - 1].trim()) l.pop();
          while (l.some(function (x) { return x.indexOf(fence) >= 0; })) fence += '`';
          if (l.length) push(fence + code.lang + '\n' + l.join('\n') + '\n' + fence, 'code', code.left);
          code = null;
        }
        if (quote) { push(quote.lines.join('\n'), 'quote', quote.left); quote = null; }
      }
      function box(tbl, left) {
        var tc = cells(tbl)[0], ps2 = inside(tc), b = H.border[attr(tc, 'borderFillIDRef')] || {}, bar = b.left && !b.right && !b.top && !b.bottom, type = bar && b.fill && CALLOUT[b.bar];
        if (!bar && ps2.filter(function (q) { return all(q, 't').some(function (t) { return t.textContent.trim(); }) || first(q, 'equation') || first(q, 'pic') || first(q, 'tbl'); }).length < 2) return false;
        var head = '';
        if (type) {
          var tp = paragraph(ps2[0], [], false), title = tp.light.trim();
          if (CALLOUT_NAME.test(title)) { type = title.toLowerCase(); title = ''; }
          head = '[!' + type + ']' + (title ? ' ' + title : ''); ps2 = ps2.slice(1);
        }
        var body = convert(ps2);
        push((head ? [head] : []).concat(body ? body.split('\n') : []).map(function (l) { return l ? '> ' + l : '>'; }).join('\n') || '>', 'box', left);
        return true;
      }
      ps.forEach(function (p, at) {
        var blocks = [], par = paragraph(p, blocks, false), text = par.text, plain = par.plain, pp = par.pp, left = pp.left || 0;
        stats.paragraphs++;
        var bd = pp.border && H.border[pp.border], filled = bd && bd.fill;
        if (code && !(filled && pp.border === code.border && (par.mono || !text.trim()))) end();
        if (quote && !(text.trim() && pp.border === quote.border)) end();
        if (text.trim() && !(par.onlyEq && blocks.length)) {
          var hl = headingLevel(par), next = ps[at + 1];
          if (top && !at && hl === 1 && plain.trim() === opts.title) { /* Fluorite 로 내보낸 문서는 맨 앞에 노트 이름이 있다 – 노트 이름과 같으면 뺀다 */ }
          else if (pp.head === 'BULLET' || pp.head === 'NUMBER') item(left, pp.head === 'NUMBER' ? count(pp) : null, (hl && /개요|outline/i.test(par.st.name + par.st.eng) ? repeat('#', hl) + ' ' + par.light : text).trim().replace(/\\\n/g, '<br>'));
          else if (par.onlyEq) push('$$\n' + equation(par.onlyEq, true) + '\n$$', 'p', left);   // 수식만 있는 문단은 가운데 수식
          else if (par.onlyImg) {
            // 그림 다음의 캡션 문단은 그림 설명으로
            var cap = next && /^(캡션|caption)/i.test((H.style[attr(next, 'styleIDRef')] || {}).name || '') && par.onlyImg.length === 1 && paragraph(next, [], true).plain.trim();
            if (cap) { text = image(par.onlyImg[0].img, cap); next._flDone = true; }
            push(text, 'p', left);
          }
          else if (p._flDone) { /* 그림 설명으로 이미 넣은 캡션 */ }
          else if (hl) {
            stats.headings++;
            push(repeat('#', hl) + ' ' + par.light.replace(/\\\n/g, ' ').trim(), 'h', left);
          } else if (par.mono && filled) {
            if (!code) code = { lang: '', lines: [], border: pp.border, left: left - 600 };
            plain.split('\n').forEach(function (l) { code.lines.push(l); });
          } else if (filled && !code && /^[\w+#.-]{1,24}$/.test(plain.trim()) && next && (H.para[attr(next, 'paraPrIDRef')] || {}).border === pp.border && isMono(next)) code = { lang: plain.trim().toLowerCase(), lines: [], border: pp.border, left: left - 600 };      // 코드 위의 언어 이름
          else if (bd && bd.left && !bd.right && !bd.top && !bd.bottom) {
            if (!quote) quote = { lines: [], border: pp.border, left: left - 1200 }; else quote.lines.push('>');
            escLine(text).split('\n').forEach(function (l) { quote.lines.push('> ' + l); });
          } else {
            var ck = CHECK.exec(plain), bm = !ck && BULLET.exec(plain), nm = !ck && !bm && NUMBERED.exec(plain), nn = nm && /^\s*(\d{1,3})[.)]\s+/.exec(plain), body = text.trim().replace(/\\\n/g, '<br>');
            if (ck) item(left, null, '[' + (ck[1] === '☐' ? ' ' : 'x') + '] ' + body.replace(/^[☐☑☒]\s+/, ''));
            else if (bm) item(left, null, body.replace(/^(?:\\?[•◦▪▫■□●○◆◇‣⁃∙·\-‐–])\s+/, ''));
            else if (nm) item(left, nn ? +nn[1] : null, nn ? body.replace(/^\S+\s+/, '') : body);
            else push(escLine(text), 'p', left);
          }
        } else if (code) code.lines.push('');        // 코드 안의 빈 줄
        else if ((pp.head === 'BULLET' || pp.head === 'NUMBER') && !blocks.length) item(left, pp.head === 'NUMBER' ? count(pp) : null, '');        // 글머리만 있는 줄 (다음에 표 · 코드가 오는 항목)
        else if (bd && bd.bottom && !bd.left && !bd.top && !bd.right && !blocks.length) push('---', 'hr', left);
        blocks.forEach(function (tbl) {
          var pos = kids(tbl, 'pos')[0], x = (pos && attr(pos, 'treatAsChar') !== '1' ? +attr(pos, 'horzOffset') || 0 : left), eq = numberedEquation(tbl);
          if (eq) push('$$\n' + eq + '\n$$', 'p', x);
          else if (!(cells(tbl).length === 1 && box(tbl, x))) push(table(tbl), 'table', x);
        });
      });
      end();
      return out.join('\n');
    }
    var ps = [];
    sections.forEach(function (sec) { ps = ps.concat(kids(first(sec, 'sec') || sec.documentElement, 'p')); });
    var md = convert(ps, true).trim() + '\n';
    if (notes.length) md += '\n' + notes.map(function (n, i) { return '[^' + (i + 1) + ']: ' + n; }).join('\n') + '\n';
    return { markdown: md, images: images, stats: stats };
  }

  return { hwpToLatex: hwpToLatex, toMarkdown: toMarkdown };
});
