/* ==========================================================================
 * Fluorite – 한글 문서(.hwpx) 가져오기
 *
 *   FluoriteHwpxImport.hwpToLatex(script)          한글 수식 편집기 스크립트 → LaTeX
 *   FluoriteHwpxImport.toMarkdown(entries, opts)   ZIP 항목 [{ name, data }] → { markdown, images, stats }
 *       opts.imageName(i, ext) → 노트에 적을 그림 경로 (앱이 첨부 폴더에 저장한다)
 *
 *   한글 문서의 문단 · 글자 모양을 마크다운으로 옮긴다.
 *   - 제목: 개요 문단(개요 1~7 스타일 · 개요 번호), 또는 본문보다 크고 굵은 한 줄
 *   - 목록: 글머리표 · 번호 문단, “• ◦ ▪ ‐ - · 1. 가.” 로 시작하는 문단 (들여쓰기로 겹침)
 *   - 글자: 굵게 · 기울임 · 밑줄 · 취소선 · 위/아래 첨자 · 형광(음영) · 고정폭 글꼴은 코드
 *   - 표(합친 칸은 빈칸으로), 수식 → $LaTeX$, 그림 → ![[그림]], 각주 · 미주 → [^1]
 *   .hwp(옛 형식)는 한글에서 “다른 이름으로 저장 → HWPX” 한 뒤 가져온다.
 * ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FluoriteHwpxImport = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- 한글 수식 → LaTeX ---------- */
  var GREEK = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega'.split(' ');
  var GREEK_UP = { GAMMA: '\\Gamma', DELTA: '\\Delta', THETA: '\\Theta', LAMBDA: '\\Lambda', XI: '\\Xi', PI: '\\Pi', SIGMA: '\\Sigma', UPSILON: '\\Upsilon', PHI: '\\Phi', PSI: '\\Psi', OMEGA: '\\Omega',
    ALPHA: 'A', BETA: 'B', EPSILON: 'E', ZETA: 'Z', ETA: 'H', IOTA: 'I', KAPPA: 'K', MU: 'M', NU: 'N', OMICRON: 'O', RHO: 'P', TAU: 'T', CHI: 'X' };
  var WORDS = {   // 대소문자 가리지 않는 낱말 (그리스 글자는 위에서 따로)
    times: '\\times', cdot: '\\cdot', div: '\\div', leq: '\\leq', le: '\\leq', geq: '\\geq', ge: '\\geq', neq: '\\neq', ne: '\\neq', approx: '\\approx', equiv: '\\equiv',
    sim: '\\sim', simeq: '\\simeq', cong: '\\cong', propto: '\\propto', 'in': '\\in', notin: '\\notin', owns: '\\ni', subset: '\\subset', supset: '\\supset',
    subseteq: '\\subseteq', supseteq: '\\supseteq', inter: '\\bigcap', union: '\\bigcup', smallinter: '\\cap', smallunion: '\\cup', partial: '\\partial', nabla: '\\nabla',
    hbar: '\\hbar', emptyset: '\\emptyset', aleph: '\\aleph', forall: '\\forall', exist: '\\exists', lnot: '\\neg', cdots: '\\cdots', ldots: '\\ldots', vdots: '\\vdots',
    ddots: '\\ddots', therefore: '\\therefore', because: '\\because', angle: '\\angle', triangle: '\\triangle', circ: '\\circ', bullet: '\\bullet', star: '\\star', ast: '\\ast',
    oplus: '\\oplus', otimes: '\\otimes', odot: '\\odot', vee: '\\vee', wedge: '\\wedge', mapsto: '\\mapsto', prec: '\\prec', succ: '\\succ', dagger: '\\dagger', bot: '\\perp',
    inf: '\\infty', infinity: '\\infty', rarrow: '\\Rightarrow', larrow: '\\Leftarrow', lrarrow: '\\Leftrightarrow', uparrow: '\\uparrow', downarrow: '\\downarrow',
    lbrace: '\\{', rbrace: '\\}', langle: '\\langle', rangle: '\\rangle', lfloor: '\\lfloor', rfloor: '\\rfloor', lceil: '\\lceil', rceil: '\\rceil',
    prime: "'", deg: '^{\\circ}', sum: '\\sum', prod: '\\prod', coprod: '\\coprod', 'int': '\\int', oint: '\\oint', dint: '\\iint', tint: '\\iiint', odint: '\\oiint',
    lim: '\\lim', max: '\\max', min: '\\min', sup: '\\sup', liminf: '\\liminf', limsup: '\\limsup',
    sin: '\\sin', cos: '\\cos', tan: '\\tan', cot: '\\cot', sec: '\\sec', csc: '\\csc', sinh: '\\sinh', cosh: '\\cosh', tanh: '\\tanh', coth: '\\coth',
    arcsin: '\\arcsin', arccos: '\\arccos', arctan: '\\arctan', log: '\\log', ln: '\\ln', lg: '\\lg', exp: '\\exp', det: '\\det', dim: '\\dim', gcd: '\\gcd', mod: '\\bmod'
  };
  var OPS = { '<=': '\\leq', '>=': '\\geq', '!=': '\\neq', '==': '\\equiv', '+-': '\\pm', '-+': '\\mp', '->': '\\to', '<-': '\\leftarrow', '<->': '\\leftrightarrow',
    '<<': '\\ll', '>>': '\\gg', '<<<': '\\lll', '>>>': '\\ggg', '=>': '\\Rightarrow' };
  var ACCENT = { bar: '\\overline', vec: '\\vec', hat: '\\hat', tilde: '\\tilde', dot: '\\dot', ddot: '\\ddot', check: '\\check', acute: '\\acute', grave: '\\grave',
    under: '\\underline', dyad: '\\overleftrightarrow', arch: '\\overset{\\frown}' };
  var MATRIX = { matrix: 'matrix', pmatrix: 'pmatrix', bmatrix: 'bmatrix', dmatrix: 'vmatrix', cases: 'cases', eqalign: 'aligned', pile: 'matrix', lpile: 'matrix', rpile: 'matrix' };
  var DELIM = { '(': '(', ')': ')', '[': '[', ']': ']', '{': '\\{', '}': '\\}', '|': '|', '||': '\\|', '.': '.', lbrace: '\\{', rbrace: '\\}', langle: '\\langle', rangle: '\\rangle',
    lfloor: '\\lfloor', rfloor: '\\rfloor', lceil: '\\lceil', rceil: '\\rceil' };

  function tokenize(s) {
    var out = [], i = 0, m;
    while (i < s.length) {
      var c = s.charAt(i);
      if (/\s/.test(c)) { i++; continue; }
      if (c === '~' || c === '`') { out.push({ t: 'space', v: c === '~' ? '\\ ' : '\\,' }); i++; continue; }
      if (c === '"') { var e = s.indexOf('"', i + 1); if (e < 0) e = s.length; out.push({ t: 'text', v: s.slice(i + 1, e) }); i = e + 1; continue; }
      if ((m = /^[A-Za-z]+/.exec(s.slice(i)))) { out.push({ t: 'word', v: m[0] }); i += m[0].length; continue; }
      if ((m = /^\d+(\.\d+)?/.exec(s.slice(i)))) { out.push({ t: 'num', v: m[0] }); i += m[0].length; continue; }
      if ((m = /^(<<<|>>>|<->|<=|>=|!=|==|\+-|-\+|->|<-|<<|>>|=>|\|\|)/.exec(s.slice(i)))) { out.push({ t: 'op', v: m[0] }); i += m[0].length; continue; }
      out.push({ t: 'ch', v: c }); i++;
    }
    return out;
  }
  function hwpToLatex(script) {
    var tk = tokenize(String(script || '').replace(/\r?\n/g, ' ')), p = 0, depth = 0;
    var peek = function () { return tk[p]; };
    var isWord = function (t, w) { return t && t.t === 'word' && t.v.toLowerCase() === w; };
    function group(stopRow) {          // { … } 안 – 닫는 } 까지
      depth++; if (depth > 60) throw new Error('너무 깊은 수식');
      var r = seq(function (t) { return t.t === 'ch' && t.v === '}'; }, stopRow);
      if (peek() && peek().t === 'ch' && peek().v === '}') p++;
      depth--;
      return r;
    }
    // 원자 하나: { … }, 낱말, 숫자, 기호 – 뒤의 ^ _ 까지
    function atom(noScripts) {
      var t = tk[p++];
      if (!t) return '';
      var s;
      if (t.t === 'ch' && t.v === '{') { var g = group(); s = oneCommand(g) ? g : '{' + g + '}'; }   // {{a} over {b}} → \frac{a}{b}
      else if (t.t === 'text') s = '\\text{' + t.v.replace(/[{}\\]/g, '') + '}';
      else if (t.t === 'num') s = t.v;
      else if (t.t === 'space') s = t.v;
      else if (t.t === 'op') s = OPS[t.v] || t.v;
      else if (t.t === 'ch') s = t.v === '#' || t.v === '&' ? t.v : t.v === '\\' ? '\\backslash' : t.v;
      else s = wordAtom(t.v);
      return noScripts ? s : scripts(s);
    }
    function scripts(s) {
      for (;;) {
        var t = peek();
        if (t && t.t === 'ch' && (t.v === '^' || t.v === '_')) { p++; s += t.v + '{' + bare(atom(true)) + '}'; continue; }
        if (isWord(t, 'sup') && tk[p + 1] && !(tk[p + 1].t === 'ch' && tk[p + 1].v === '}')) { p++; s += '^{' + bare(atom(true)) + '}'; continue; }
        if (isWord(t, 'sub')) { p++; s += '_{' + bare(atom(true)) + '}'; continue; }
        if (isWord(t, 'from')) { p++; s += '_{' + bare(atom(true)) + '}'; continue; }        // sum from {k=1} to {n}
        if (isWord(t, 'to') && /\\(sum|prod|int|iint|iiint|oint|lim|bigcup|bigcap|coprod)\b|_\{/.test(s)) { p++; s += '^{' + bare(atom(true)) + '}'; continue; }
        return s;
      }
    }
    // \frac{…}{…} · \sqrt[…]{…} 처럼 명령 하나로 된 덩어리인지
    function oneCommand(g) {
      var m = /^\\(frac|sqrt|binom|mathrm|mathbf|text|overline|vec|hat|tilde|dot|ddot|underline)(?![A-Za-z])/.exec(g);
      if (!m) return false;
      var k = m[0].length;
      for (;;) {
        var open = g.charAt(k), close = open === '{' ? '}' : open === '[' ? ']' : null;
        if (!close) break;
        for (var d = 0; k < g.length; k++) { var ch = g.charAt(k); if (ch === '\\') { k++; continue; } if (ch === open) d++; else if (ch === close && --d === 0) { k++; break; } }
      }
      return k === g.length;
    }
    // 바깥 { } 한 겹 벗기기 (그 { 가 끝에서 닫힐 때만)
    function bare(s) {
      s = s.trim();
      if (s.charAt(0) !== '{' || s.charAt(s.length - 1) !== '}') return s;
      for (var d = 0, k = 0; k < s.length; k++) { var ch = s.charAt(k); if (ch === '\\') { k++; continue; } if (ch === '{') d++; else if (ch === '}' && --d === 0 && k < s.length - 1) return s; }
      return s.slice(1, -1);
    }
    function wordAtom(w) {
      var lw = w.toLowerCase();
      if (GREEK.indexOf(w) >= 0) return '\\' + w + ' ';
      if (w === 'vartheta' || w === 'varphi' || w === 'varepsilon' || w === 'varpi' || w === 'varrho' || w === 'varsigma') return '\\' + w + ' ';
      if (GREEK_UP[w]) return GREEK_UP[w] + ' ';
      if (lw === 'sqrt') return '\\sqrt{' + bare(atom()) + '}';
      if (lw === 'root') { var n = bare(atom()); if (isWord(peek(), 'of')) p++; return '\\sqrt[' + n + ']{' + bare(atom()) + '}'; }
      if (ACCENT[lw]) return ACCENT[lw] + '{' + bare(atom()) + '}';
      if (lw === 'rm' || lw === 'roman') { var ra = bare(atom()); return /^\\text\{[^{}]*\}$/.test(ra) ? ra : '\\mathrm{' + ra + '}'; }
      if (lw === 'bold') return '\\mathbf{' + bare(atom()) + '}';
      if (lw === 'it') return '';
      if (lw === 'left') {
        var d = delim(), inner = seq(function (t) { return isWord(t, 'right'); });
        if (isWord(peek(), 'right')) p++;
        return '\\left' + d + ' ' + inner + ' \\right' + delim();
      }
      if (lw === 'right') return '';
      if (MATRIX[lw]) {
        var env = MATRIX[lw];
        if (peek() && peek().t === 'ch' && peek().v === '{') {
          p++;
          var body = group(true).replace(/\s*#\s*/g, ' \\\\ ');
          if (lw === 'eqalign' && body.indexOf('&') < 0) body = body.replace(/(^|\\\\ )/g, '$1&');
          return '\\begin{' + env + '} ' + body + ' \\end{' + env + '}';
        }
        return '';
      }
      if (lw === 'binom') { var a = bare(atom()); return '\\binom{' + a + '}{' + bare(atom()) + '}'; }
      if (WORDS[lw] != null) return WORDS[lw] + (/^\\[a-z]+$/i.test(WORDS[lw]) ? ' ' : '');
      if (lw === 'large' || lw === 'small' || lw === 'bigg' || lw === 'big' || lw === 'color' || lw === 'it' || lw === 'scale') return '';
      return w;                                   // 그 밖의 글자들은 그대로 (변수 이름 xy 등)
    }
    function delim() {
      var t = tk[p++];
      if (!t) return '.';
      var v = t.t === 'word' ? t.v.toLowerCase() : t.v;
      return DELIM[v] || DELIM[t.v] || '.';
    }
    // 차례: 원자들, 사이의 over · atop · choose 는 앞뒤 원자를 묶는다
    function seq(stop, inRow) {
      var parts = [];
      while (p < tk.length) {
        var t = peek();
        if (stop && stop(t)) break;
        if (isWord(t, 'over') || isWord(t, 'atop') || isWord(t, 'choose')) {
          p++;
          var num = parts.length ? parts.pop() : '', den = atom(), k = t.v.toLowerCase();
          parts.push(k === 'over' ? '\\frac{' + bare(num) + '}{' + bare(den) + '}' : k === 'choose' ? '\\binom{' + bare(num) + '}{' + bare(den) + '}' : '{' + bare(num) + ' \\atop ' + bare(den) + '}');
          continue;
        }
        if (!inRow && t.t === 'ch' && t.v === '#') { p++; parts.push(' \\\\ '); continue; }
        parts.push(atom());
      }
      return parts.join(' ').replace(/\s+/g, ' ').trim();
    }
    var out = bare(seq(null, false));
    // 줄 나눔(#)이 바깥에 있으면 여러 줄 정렬
    if (/\\\\/.test(out.replace(/\\begin\{(\w+)\}[\s\S]*?\\end\{\1\}/g, ''))) out = '\\begin{' + (out.indexOf('&') >= 0 ? 'aligned' : 'gathered') + '} ' + out + ' \\end{' + (out.indexOf('&') >= 0 ? 'aligned' : 'gathered') + '}';
    return out.replace(/\s+([\^_])/g, '$1').replace(/\{\s+/g, '{').replace(/\s+\}/g, '}').replace(/ +/g, ' ').trim();
  }

  /* ---------- XML 도우미 ---------- */
  function kids(el, name) { var o = []; if (!el) return o; for (var c = el.firstElementChild; c; c = c.nextElementSibling) if (!name || c.localName === name) o.push(c); return o; }
  function first(el, name) { if (!el) return null; var l = el.getElementsByTagNameNS('*', name); return l.length ? l[0] : null; }
  function all(el, name) { return el ? Array.prototype.slice.call(el.getElementsByTagNameNS('*', name)) : []; }
  function attr(el, n) { return el ? el.getAttribute(n) : null; }

  /* ---------- 문서 모양 (header.xml) ---------- */
  var MONO = /consolas|courier|mono|d2coding|굴림체|돋움체|바탕체|궁서체|lucida console|menlo/i;
  function readHeader(xml) {
    var H = { char: {}, para: {}, style: {}, border: {} };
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
    all(xml, 'paraPr').forEach(function (pp) {
      var hd = first(pp, 'heading'), left = first(pp, 'left'), intent = first(pp, 'intent'), al = first(pp, 'align'), bd = first(pp, 'border');
      H.para[attr(pp, 'id')] = {
        head: hd ? attr(hd, 'type') : 'NONE', level: hd ? +attr(hd, 'level') || 0 : 0, left: left ? +attr(left, 'value') || 0 : 0, intent: intent ? +attr(intent, 'value') || 0 : 0,
        align: al ? attr(al, 'horizontal') : '', border: bd ? attr(bd, 'borderFillIDRef') : null
      };
    });
    all(xml, 'style').forEach(function (s) { H.style[attr(s, 'id')] = { name: attr(s, 'name') || '', eng: attr(s, 'engName') || '', para: attr(s, 'paraPrIDRef'), char: attr(s, 'charPrIDRef') }; });
    all(xml, 'borderFill').forEach(function (b) {
      var side = function (n) { var e = first(b, n + 'Border'); return !!e && attr(e, 'type') && attr(e, 'type') !== 'NONE'; };
      var wb = first(b, 'winBrush'), face = wb ? (attr(wb, 'faceColor') || '').toUpperCase() : '';
      H.border[attr(b, 'id')] = { left: side('left'), right: side('right'), top: side('top'), bottom: side('bottom'), fill: face && face !== 'NONE' && face !== '#FFFFFF' ? face : null };
    });
    return H;
  }

  /* ---------- 마크다운으로 ---------- */
  function escText(s) {
    return s.replace(/\\/g, '\\\\').replace(/([*_`$\[\]<])/g, '\\$1').replace(/(==|\+\+|~~|%%|\{\{)/g, function (m) { return '\\' + m.charAt(0) + m.charAt(1); })
      .replace(/(^|[\s(])#(?=[\p{L}\p{N}])/gu, '$1\\#').replace(/(\S)\^(\S)/g, '$1\\^$2');
  }
  function wrapMark(s, mark) {          // 앞뒤 공백은 기호 밖으로
    var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
    return m[2] ? m[1] + mark + m[2] + mark + m[3] : s;
  }

  function toMarkdown(entries, opts) {
    opts = opts || {};
    var byName = {};
    (entries || []).forEach(function (e) { byName[e.name.replace(/\\/g, '/')] = e.data; });
    var dec = new TextDecoder('utf-8');
    var parse = function (name) { var d = byName[name]; return d ? new DOMParser().parseFromString(dec.decode(d), 'application/xml') : null; };
    var mimetype = byName.mimetype ? dec.decode(byName.mimetype).trim() : '';
    var sections = Object.keys(byName).filter(function (n) { return /^Contents\/section\d+\.xml$/i.test(n); }).sort(function (a, b) { return +a.match(/(\d+)\.xml$/i)[1] - +b.match(/(\d+)\.xml$/i)[1]; });
    if (!sections.length) throw new Error(mimetype === 'application/hwp+zip' ? '본문이 없는 한글 문서입니다' : '한글 문서(.hwpx)가 아닙니다');
    var H = readHeader(parse('Contents/header.xml'));
    // 그림: 목록(content.hpf)의 id → BinData 파일
    var manifest = {};
    var hpf = parse('Contents/content.hpf') || parse('content.hpf');
    all(hpf, 'item').forEach(function (it) { manifest[attr(it, 'id')] = attr(it, 'href'); });
    var images = [], imageOf = {}, stats = { paragraphs: 0, headings: 0, tables: 0, equations: 0, images: 0, footnotes: 0, failed: [] };
    var notes = [];

    // 본문 글자 크기 (가장 많이 쓴 크기) – 제목 판단의 기준
    var sizeCount = {};
    sections.forEach(function (n) { all(parse(n), 'run').forEach(function (r) { var c = H.char[attr(r, 'charPrIDRef')]; var len = all(r, 't').reduce(function (a, t) { return a + t.textContent.length; }, 0); if (c && len) sizeCount[c.size] = (sizeCount[c.size] || 0) + len; }); });
    var baseSize = +Object.keys(sizeCount).sort(function (a, b) { return sizeCount[b] - sizeCount[a]; })[0] || 1000;

    function image(el) {
      var img = first(el, 'img'), id = img && attr(img, 'binaryItemIDRef');
      if (!id) return '';
      if (imageOf[id]) return '![[' + imageOf[id] + ']]';
      var href = manifest[id] || Object.keys(byName).filter(function (n) { return n.indexOf('BinData/' + id + '.') === 0; })[0];
      var data = href && (byName[href] || byName[href.replace(/^\.?\//, '')]);
      if (!data) return '';
      var ext = (href.match(/\.(\w+)$/) || [])[1] || 'png';
      var name = opts.imageName ? opts.imageName(images.length + 1, ext.toLowerCase()) : 'image' + (images.length + 1) + '.' + ext;
      images.push({ id: id, name: name, data: data, ext: ext.toLowerCase() });
      imageOf[id] = name; stats.images++;
      return '![[' + name + ']]';
    }
    function equation(el) {
      var sc = first(el, 'script'), script = sc ? sc.textContent : '';
      if (!script.trim()) return '';
      stats.equations++;
      try { return '$' + hwpToLatex(script) + '$'; } catch (e) { stats.failed.push(script); return '`' + script.replace(/`/g, "'") + '`'; }
    }
    // 문단 하나 → { text, info }  (표는 blocks 로 따로)
    function paragraph(p, blocks, inCell) {
      var pp = H.para[attr(p, 'paraPrIDRef')] || {}, st = H.style[attr(p, 'styleIDRef')] || {};
      var pieces = [];                    // { s, f } 글 조각 또는 { raw }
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
            if (s) pieces.push({ s: s, f: f });
          } else if (n === 'equation') pieces.push({ raw: equation(c), eq: true });
          else if (n === 'pic') { var im = image(c); if (im) pieces.push({ raw: im, img: true }); }
          else if (n === 'tbl') { if (inCell) pieces.push({ s: cellText(table(c, true)), f: f }); else blocks.push(table(c)); }
          else if (n === 'ctrl') {
            kids(c).forEach(function (x) {
              if (x.localName === 'footNote' || x.localName === 'endNote') {
                var body = kids(first(x, 'subList'), 'p').map(function (q) { return paragraph(q, [], true).text; }).join(' ').trim();
                notes.push(body); stats.footnotes++;
                pieces.push({ raw: '[^' + notes.length + ']' });
              }
            });
          } else if (n === 'container' || n === 'rect' || n === 'ellipse' || n === 'drawText') {
            all(c, 'pic').forEach(function (x) { var im2 = image(x); if (im2) pieces.push({ raw: im2, img: true }); });
            all(c, 'p').forEach(function (q) { var t2 = paragraph(q, [], true).text; if (t2) pieces.push({ s: t2 + ' ', f: {} , rawText: true }); });
          }
        });
      });
      // 같은 모양끼리 붙여 마크다운 기호로
      var out = '', textOnly = '', bold = true, any = false, maxSize = 0, mono = true;
      var runs = [];
      pieces.forEach(function (x) {
        if (x.raw != null) { runs.push(x); return; }
        var last = runs[runs.length - 1], key = JSON.stringify([!!x.f.b, !!x.f.i, !!x.f.u, !!x.f.s, !!x.f.sup, !!x.f.sub, x.f.mono && !inCell ? 1 : !!x.f.mono, x.f.shade || '']);
        if (last && last.key === key && !x.rawText) last.s += x.s; else runs.push({ s: x.s, f: x.f, key: key, rawText: x.rawText });
      });
      runs.forEach(function (x) {
        if (x.raw != null) { out += x.raw; return; }
        var s = x.s;
        if (s.trim()) { any = true; textOnly += s; if (!x.f.b) bold = false; if (!x.f.mono) mono = false; maxSize = Math.max(maxSize, x.f.size || 1000); }
        if (x.rawText) { out += s; return; }
        if (x.f.mono && s.trim()) { out += wrapMark(s.replace(/`/g, "'"), '`'); return; }
        var t = escText(s).replace(/\t/g, ' ').replace(/\n/g, inCell ? '<br>' : '\\\n');
        if (x.f.sup && t.trim() && !/\s/.test(t.trim())) t = wrapMark(t, '^');
        else if (x.f.sub && t.trim() && !/\s/.test(t.trim())) t = wrapMark(t, '~');
        if (x.f.shade && !x.f.mono) t = wrapMark(t, '==');
        if (x.f.s) t = wrapMark(t, '~~');
        if (x.f.u) t = wrapMark(t, '++');
        if (x.f.i) t = wrapMark(t, '*');
        if (x.f.b) t = wrapMark(t, '**');
        out += t;
      });
      return { text: out.replace(/\*\*\*\*/g, '').replace(/[ \t]+$/g, ''), plain: textOnly, bold: any && bold, mono: any && mono, size: maxSize, pp: pp, st: st,
        onlyEq: !any && runs.length === 1 && runs[0].eq, onlyImg: !any && runs.every(function (r) { return r.img; }) && runs.length > 0 };
    }
    function cellText(md) { return md.replace(/\n+/g, ' ').trim(); }
    function table(tbl, flat) {
      stats.tables++;
      var rowsN = +attr(tbl, 'rowCnt') || 0, colsN = +attr(tbl, 'colCnt') || 0;
      var grid = [];
      kids(tbl, 'tr').forEach(function (tr, ri) {
        kids(tr, 'tc').forEach(function (tc) {
          var addr = first(tc, 'cellAddr'), span = first(tc, 'cellSpan');
          var r = addr ? +attr(addr, 'rowAddr') : ri, c = addr ? +attr(addr, 'colAddr') : (grid[ri] || []).length;
          var paras = kids(first(tc, 'subList'), 'p').map(function (q) { return paragraph(q, [], true).text.trim(); }).filter(Boolean);
          (grid[r] = grid[r] || [])[c] = paras.join('<br>').replace(/^(\s*<br>)+|(<br>\s*)+$/g, '').replace(/\|/g, '\\|');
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
          // 머리줄은 이미 굵게 보이므로 칸 전체를 감싼 ** 는 뺀다
          lines[0] = '| ' + row.map(function (x) { return /^\*\*[^*]+\*\*$/.test(x) ? x.slice(2, -2) : x; }).join(' | ') + ' |';
          lines.push('|' + row.map(function () { return ' --- '; }).join('|') + '|');
        }
      }
      return lines.join('\n');
    }

    var BULLET = /^\s*([•◦▪▫■□●○◆◇‣⁃∙·\-‐–])\s+/;
    var NUMBERED = /^\s*((?:\d{1,3}|[가-하]|[a-z]|[ⅰ-ⅹ]|[①-⑳])[.)]|\(\d{1,3}\)|[①-⑳])\s+/;
    var out = [], prev = null, listLefts = [];
    function push(block, kind) {
      // 목록끼리는 붙이고, 나머지 덩어리 사이에는 빈 줄
      if (out.length && !(kind === 'list' && prev === 'list') && !(kind === 'quote' && prev === 'quote') && !(kind === 'code' && prev === 'code')) out.push('');
      if (kind === 'code' && prev === 'code') { out[out.length - 1] = out[out.length - 1].replace(/\n```$/, '\n' + block + '\n```'); }
      else out.push(kind === 'code' ? '```\n' + block + '\n```' : block);
      prev = kind;
    }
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
    sections.forEach(function (name) {
      var sec = parse(name);
      var root = first(sec, 'sec') || sec.documentElement;
      kids(root, 'p').forEach(function (p) {
        var blocks = [];
        var par = paragraph(p, blocks, false);
        var text = par.text;
        var plain = par.plain;
        stats.paragraphs++;
        var bd = par.pp.border && H.border[par.pp.border];
        if (text.trim()) {
          var hl = headingLevel(par);
          if (par.onlyEq && /^\$[\s\S]*\$$/.test(text.trim())) push('$$\n' + text.trim().slice(1, -1) + '\n$$', 'p');   // 수식만 있는 문단은 가운데 수식
          else if (hl) {
            stats.headings++;
            var ht = text.replace(/^\*\*([\s\S]*)\*\*$/, '$1').replace(/\\\n/g, ' ').trim();
            push('#'.repeat(hl) + ' ' + ht, 'h');
          } else if (par.mono && bd && bd.fill) push(plain.replace(/\n$/, ''), 'code');
          else if (bd && bd.left && !bd.right && !bd.top && !bd.bottom) push(text.split('\\\n').map(function (l) { return '> ' + l; }).join('\n'), 'quote');
          else {
            var bm = BULLET.exec(plain), nm = !bm && NUMBERED.exec(plain), isList = par.pp.head === 'BULLET' || par.pp.head === 'NUMBER' || bm || nm;
            if (isList) {
              // 들여쓰기 깊이: 왼쪽 여백이 커지면 한 단계 안쪽
              var left = par.pp.left || 0;
              while (listLefts.length && listLefts[listLefts.length - 1] > left + 300) listLefts.pop();
              if (!listLefts.length || left > listLefts[listLefts.length - 1] + 600) listLefts.push(left);
              var depthIdx = listLefts.length - 1;
              var body = text;
              var marker = '- ';
              if (bm) { body = text.replace(/^\s*(?:\\?[•◦▪▫■□●○◆◇‣⁃∙·\-‐–])\s+/, ''); }
              else if (nm) { var nn = /^\s*(\d{1,3})[.)]\s+/.exec(plain); body = text.replace(/^\s*\S+\s+/, ''); marker = nn ? nn[1] + '. ' : nm[1] + ' '; if (!nn) { marker = '- '; body = text; } }
              else if (par.pp.head === 'NUMBER') marker = '1. ';
              push('    '.repeat(depthIdx) + marker + body.replace(/\\\n/g, '<br>'), 'list');
            } else {
              listLefts = [];
              push(text, 'p');
            }
          }
        } else if (bd && bd.bottom && !bd.left && !bd.top && !bd.right && !blocks.length) {
          push('---', 'hr');
        }
        blocks.forEach(function (b) { push(b, 'table'); });
      });
    });
    // Fluorite 로 내보낸 문서는 맨 앞에 노트 이름 제목이 있다 – 노트 이름과 같으면 뺀다
    if (opts.title && out[0] === '# ' + opts.title) { out.shift(); if (out[0] === '') out.shift(); }
    var md = out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
    if (notes.length) md += '\n' + notes.map(function (n, i) { return '[^' + (i + 1) + ']: ' + n; }).join('\n') + '\n';
    return { markdown: md, images: images, stats: stats };
  }

  return { hwpToLatex: hwpToLatex, toMarkdown: toMarkdown };
});
